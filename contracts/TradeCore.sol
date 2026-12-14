// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// What a rulebook needs if its trades may be posted for anyone to take. Both may only be called by TradeCore.
interface IOpenRulebook {
    /// Checks the terms of a new offer. Says until when it can be taken, and when the safety exit opens.
    function onPost(uint256 id, address poster, uint256 paid, uint256 wanted, bytes calldata data)
        external returns (uint64 takeBy, uint64 expiry);
    /// Somebody paid for the open seat.
    function onTake(uint256 id, address taker, bytes calldata data) external;
}

/// Holds the money for every kind of trade. It knows nothing about shoes or games.
/// Core rule: a module may only divide a pot among the people who paid into it.
contract TradeCore {
    enum State { None, Funding, Active, Closed, Posted }

    struct Trade {
        address module;      // the rulebook for this trade
        State state;
        uint64 fundBy;       // for a posted offer: the last second it can be taken
        uint64 expiry;       // safety exit if a rulebook gets stuck
        bool held;           // a dispute is open: expire() must wait for its result
        uint256 pot;
        address[] parties;
        uint256[] amounts;
    }

    struct Offer {
        bytes32 hash;        // the split and the offerEpoch it was made in
        uint64 validUntil;
    }

    uint256 public nextId = 1;
    mapping(uint256 => Trade) private trades;
    mapping(uint256 => mapping(address => bool)) public funded;
    mapping(uint256 => mapping(address => Offer)) private offers;
    mapping(uint256 => uint256) public offerEpoch; // goes up when the trade moves on, which cancels all offers
    mapping(address => uint256) public balances;

    event Opened(uint256 indexed id, address indexed module, address[] parties, uint256[] amounts);
    event Funded(uint256 indexed id, address indexed party);
    event Posted(uint256 indexed id, address indexed module, address indexed poster, uint256 paid, uint256 wanted, uint64 takeBy);
    event Taken(uint256 indexed id, address indexed taker);
    event Offered(uint256 indexed id, address indexed party, uint256[] shares, uint64 validUntil);
    event Held(uint256 indexed id);
    event Closed(uint256 indexed id, uint256[] shares);
    event Cancelled(uint256 indexed id, address by);     // everyone who paid is refunded
    event Withdrawn(address indexed who, uint256 amount);

    function open(address[] calldata parties, uint256[] calldata amounts, uint64 fundBy, uint64 expiry)
        external returns (uint256 id)
    {
        require(parties.length >= 2 && parties.length <= 10, "2-10 parties");
        require(parties.length == amounts.length, "length");
        require(fundBy > block.timestamp && expiry > fundBy, "deadlines");
        for (uint256 i; i < parties.length; i++) {
            require(amounts[i] > 0, "zero amount");
            for (uint256 j; j < i; j++) require(parties[i] != parties[j], "duplicate");
        }
        id = nextId++;
        trades[id] = Trade(msg.sender, State.Funding, fundBy, expiry, false, 0, parties, amounts);
        emit Opened(id, msg.sender, parties, amounts);
    }

    function fund(uint256 id) external payable {
        Trade storage t = trades[id];
        require(t.state == State.Funding && block.timestamp <= t.fundBy, "not funding");
        require(!funded[id][msg.sender], "already funded");
        require(msg.value == t.amounts[_index(t, msg.sender)], "wrong amount");
        funded[id][msg.sender] = true;
        t.pot += msg.value;
        emit Funded(id, msg.sender);
        for (uint256 i; i < t.parties.length; i++) if (!funded[id][t.parties[i]]) return;
        t.state = State.Active;
    }

    /// Open a trade with one free seat and pay your own part at once. Whoever pays `wanted` first gets the seat.
    /// Players pay this contract and not the rulebook, so a rulebook never holds money it could keep.
    function post(address module, uint256 wanted, bytes calldata data) external payable returns (uint256 id) {
        require(msg.value > 0 && wanted > 0, "zero amount");
        id = nextId++;
        (uint64 takeBy, uint64 expiry) = IOpenRulebook(module).onPost(id, msg.sender, msg.value, wanted, data);
        require(takeBy > block.timestamp && expiry > takeBy, "deadlines");
        address[] memory parties = new address[](2);
        uint256[] memory amounts = new uint256[](2);
        (parties[0], amounts[0], amounts[1]) = (msg.sender, msg.value, wanted);
        trades[id] = Trade(module, State.Posted, takeBy, expiry, false, msg.value, parties, amounts);
        funded[id][msg.sender] = true;
        emit Posted(id, module, msg.sender, msg.value, wanted, takeBy);
    }

    /// Pay for the free seat. Name the rulebook you expect; `data` lets the rulebook check the terms you saw.
    function take(uint256 id, address module, bytes calldata data) external payable {
        Trade storage t = trades[id];
        require(t.state == State.Posted && block.timestamp <= t.fundBy, "not open");
        require(t.module == module, "other rulebook");
        require(t.parties[0] != msg.sender, "own offer");
        require(msg.value == t.amounts[1], "wrong amount");
        t.parties[1] = msg.sender;
        funded[id][msg.sender] = true;
        t.pot += msg.value;
        t.state = State.Active;
        emit Taken(id, msg.sender);
        IOpenRulebook(module).onTake(id, msg.sender, data);
    }

    /// Not everyone has paid: give the others their money back. Someone who paid may do this at any
    /// time, anyone may after the deadline. Once the last party has paid it is no longer possible.
    function cancel(uint256 id) external {
        Trade storage t = trades[id];
        require(t.state == State.Funding || t.state == State.Posted, "cannot cancel");
        require(funded[id][msg.sender] || block.timestamp > t.fundBy, "cannot cancel");
        t.state = State.Closed;
        emit Cancelled(id, msg.sender);
        for (uint256 i; i < t.parties.length; i++)
            if (funded[id][t.parties[i]]) balances[t.parties[i]] += t.amounts[i];
    }

    /// The rulebook decides the split.
    function settle(uint256 id, uint256[] calldata shares) external {
        require(msg.sender == trades[id].module, "not module");
        _close(id, shares);
    }

    /// The trade moved on, so offers made before this step no longer count.
    function clearOffers(uint256 id) external {
        require(msg.sender == trades[id].module, "not module");
        offerEpoch[id]++;
    }

    /// A dispute is open: from now on only settle() or agree() can close the trade.
    /// A rulebook must only call this if anyone can push its dispute to an end.
    function hold(uint256 id) external {
        require(msg.sender == trades[id].module, "not module");
        trades[id].held = true;
        emit Held(id);
    }

    /// Free way out of any trade: every party submits the identical split before the others' offers end.
    /// `epoch` is the offerEpoch the caller saw, so an answer that arrives after a step in the trade is rejected.
    function agree(uint256 id, uint256[] calldata shares, uint64 validUntil, uint256 epoch) external {
        Trade storage t = trades[id];
        require(t.state == State.Active, "not active");
        require(block.timestamp <= validUntil, "offer expired");
        require(epoch == offerEpoch[id], "trade moved on");
        _index(t, msg.sender);
        bytes32 h = keccak256(abi.encode(epoch, shares));
        offers[id][msg.sender] = Offer(h, validUntil);
        emit Offered(id, msg.sender, shares, validUntil);
        for (uint256 i; i < t.parties.length; i++) {
            Offer storage o = offers[id][t.parties[i]];
            if (o.hash != h || block.timestamp > o.validUntil) return;
        }
        _close(id, shares);
    }

    function expire(uint256 id) external {
        Trade storage t = trades[id];
        require(!t.held, "dispute open");
        require(t.state == State.Active && block.timestamp > t.expiry, "not expired");
        _close(id, t.amounts);
    }

    function withdraw() external {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "nothing");
        balances[msg.sender] = 0;
        emit Withdrawn(msg.sender, amount);
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }

    function info(uint256 id) external view returns (Trade memory) { return trades[id]; }
    function isActive(uint256 id) external view returns (bool) { return trades[id].state == State.Active; }

    function _close(uint256 id, uint256[] memory shares) private {
        Trade storage t = trades[id];
        require(t.state == State.Active, "not active");
        require(shares.length == t.parties.length, "length");
        uint256 sum;
        for (uint256 i; i < shares.length; i++) {
            sum += shares[i];
            balances[t.parties[i]] += shares[i];
        }
        require(sum == t.pot, "must split whole pot");
        t.state = State.Closed;
        emit Closed(id, shares);
    }

    function _index(Trade storage t, address who) private view returns (uint256) {
        for (uint256 i; i < t.parties.length; i++) if (t.parties[i] == who) return i;
        revert("not a party");
    }
}
