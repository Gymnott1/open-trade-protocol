// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import "./TradeCore.sol";
import "./Jury.sol";

/// Rulebook for buyer + seller + rider. Same core as the game.
contract Delivery {
    enum Stage { None, Ordered, PickedUp, Delivered, Disputed, Done }

    struct Order {
        address buyer;
        address seller;
        address rider;
        uint256 price;
        uint256 fee;
        uint256 sellerBond;
        uint256 riderBond;
        bytes32 codeHash;    // hash of the buyer's secret delivery code
        uint32 window;
        uint64 deadline;
        bool sellerReady;
        Stage stage;
        uint256 caseId;
    }

    TradeCore public immutable core;
    Jury public immutable jury;
    uint32 public immutable riderWait;   // seconds after pickup before the rider may dispute
    mapping(uint256 => Order) private orders;
    mapping(bytes32 => bool) public codeUsed;

    uint256 private constant PICKUP_LIMIT = 2 days;
    uint256 private constant MAX_WINDOW = 1 days;
    uint256 private constant EXPIRY = 40 days;
    uint256 private constant DEPOSIT_PERCENT = 2;
    uint256 private constant SPARE = 2 days;  // slack for people to send the closing transactions

    event Ordered(uint256 indexed id, address buyer, address seller, address rider);
    event StageChanged(uint256 indexed id, Stage stage);

    constructor(TradeCore c, Jury j, uint32 _riderWait) {
        require(_riderWait > 0 && 2 * uint256(_riderWait) <= MAX_WINDOW, "rider wait");
        // Latest pickup + latest delivery + latest objection + slowest case, waiting in line
        // included, must end before expiry.
        require(PICKUP_LIMIT + 2 * MAX_WINDOW + j.maxDuration() + SPARE <= EXPIRY, "jury too slow");
        core = c; jury = j; riderWait = _riderWait;
    }

    /// The buyer creates the order, so only the buyer knows the code.
    function create(address seller, address rider, uint256 price, uint256 fee,
                    uint256 sellerBond, uint256 riderBond, bytes32 codeHash, uint32 window)
        external returns (uint256 id)
    {
        // At least half the window is left for the rider to dispute before claimLate opens.
        require(window >= 60 && window >= 2 * uint256(riderWait) && window <= MAX_WINDOW, "window");
        require(!codeUsed[codeHash], "code already used");
        codeUsed[codeHash] = true;
        require(riderBond >= price, "rider bond below price");
        address[] memory p = new address[](3);
        (p[0], p[1], p[2]) = (msg.sender, seller, rider);
        uint256[] memory a = new uint256[](3);
        (a[0], a[1], a[2]) = (price + fee, sellerBond, riderBond);
        id = core.open(p, a, uint64(block.timestamp + 1 days), uint64(block.timestamp + EXPIRY));
        orders[id] = Order(msg.sender, seller, rider, price, fee, sellerBond, riderBond,
                           codeHash, window, uint64(block.timestamp + PICKUP_LIMIT), false, Stage.Ordered, 0);
        emit Ordered(id, msg.sender, seller, rider);
    }

    function handOver(uint256 id) external {
        Order storage o = orders[id];
        require(msg.sender == o.seller && o.stage == Stage.Ordered, "seller only");
        require(core.isActive(id), "not funded"); // once everyone has paid, the order can no longer be cancelled
        o.sellerReady = true;
        core.clearOffers(id);
    }

    function pickUp(uint256 id) external {
        Order storage o = orders[id];
        require(msg.sender == o.rider && o.stage == Stage.Ordered && o.sellerReady, "not ready");
        require(core.isActive(id) && block.timestamp <= o.deadline, "not funded or late");
        o.deadline = uint64(block.timestamp + o.window);
        _to(id, o, Stage.PickedUp);
    }

    function noPickup(uint256 id) external {
        Order storage o = orders[id];
        require(o.stage == Stage.Ordered && block.timestamp > o.deadline, "not yet");
        _refundAll(id, o);
    }

    function hashCode(bytes32 code) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), code));
    }

    function deliver(uint256 id, bytes32 code) external {
        Order storage o = orders[id];
        require(msg.sender == o.rider && o.stage == Stage.PickedUp, "rider only");
        require(block.timestamp <= o.deadline, "late");
        require(hashCode(code) == o.codeHash, "wrong code");
        o.deadline = uint64(block.timestamp + o.window);
        _to(id, o, Stage.Delivered);
    }

    /// Nobody objected in time.
    function finalize(uint256 id) external {
        Order storage o = orders[id];
        require(o.stage == Stage.Delivered && block.timestamp > o.deadline, "not yet");
        _paySuccess(id, o);
    }

    /// Rider took the goods and vanished.
    function claimLate(uint256 id) external {
        Order storage o = orders[id];
        require(o.stage == Stage.PickedUp && block.timestamp > o.deadline, "not yet");
        _payRiderFailed(id, o);
    }

    /// What each side of a dispute about this order must put up.
    function disputeDeposit(uint256 id) public view returns (uint256) {
        uint256 share = orders[id].price * DEPOSIT_PERCENT / 100;
        uint256 least = jury.minDeposit();
        return share > least ? share : least;
    }

    /// Buyer: "wrong goods" (after delivery). Rider: "buyer will not give the code".
    function dispute(uint256 id) external payable {
        Order storage o = orders[id];
        address other;
        address third;
        if (msg.sender == o.buyer && o.stage == Stage.Delivered) (other, third) = (o.seller, o.rider);
        else if (msg.sender == o.rider && o.stage == Stage.PickedUp) (other, third) = (o.buyer, o.seller);
        else revert("cannot dispute");
        require(core.isActive(id), "trade closed");
        require(block.timestamp <= o.deadline, "window closed");
        // deadline = pickup time + window while the stage is PickedUp
        require(msg.sender == o.buyer || block.timestamp + o.window >= uint256(o.deadline) + riderWait, "too early");
        // Exact, because the other side must match it or lose: nobody can be priced out of answering.
        require(msg.value == disputeDeposit(id), "deposit");
        _to(id, o, Stage.Disputed);
        core.hold(id);
        o.caseId = jury.open{value: msg.value}(msg.sender, other, third);
    }

    function resolve(uint256 id) external {
        Order storage o = orders[id];
        require(o.stage == Stage.Disputed, "no dispute");
        Jury.Case memory c = jury.info(o.caseId);
        require(c.status == Jury.Status.Done, "jury not done");
        bool proven = c.ruling == Jury.Ruling.Proven;
        if (c.ruling == Jury.Ruling.Void) {
            // Only the buyer can dispute after the code was submitted, only the rider before it.
            if (c.claimant == o.buyer) _paySuccess(id, o);
            else _pay(id, o, o.price + o.fee, o.price + o.sellerBond, o.riderBond - o.price);
        } else if (c.claimant == o.buyer) {
            if (proven) _pay(id, o, o.price + o.sellerBond, 0, o.fee + o.riderBond);
            else _paySuccess(id, o);
        } else {
            if (proven) _paySuccess(id, o);
            else _payRiderFailed(id, o);
        }
    }

    function order(uint256 id) external view returns (Order memory) { return orders[id]; }

    function _paySuccess(uint256 id, Order storage o) private {
        _pay(id, o, 0, o.price + o.sellerBond, o.fee + o.riderBond);
    }

    function _payRiderFailed(uint256 id, Order storage o) private {
        _pay(id, o, o.price + o.fee, o.riderBond + o.sellerBond, 0);
    }

    function _refundAll(uint256 id, Order storage o) private {
        _to(id, o, Stage.Done);
        if (core.isActive(id)) core.settle(id, core.info(id).amounts);
    }

    function _pay(uint256 id, Order storage o, uint256 b, uint256 s, uint256 r) private {
        _to(id, o, Stage.Done);
        if (!core.isActive(id)) return;   // already closed by agreement or expiry
        uint256[] memory shares = new uint256[](3);
        (shares[0], shares[1], shares[2]) = (b, s, r);
        core.settle(id, shares);
    }

    function _to(uint256 id, Order storage o, Stage s) private {
        o.stage = s;
        core.clearOffers(id);
        emit StageChanged(id, s);
    }
}
