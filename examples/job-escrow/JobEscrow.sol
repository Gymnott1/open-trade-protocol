// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import "../../contracts/TradeCore.sol";

/// EXAMPLE ONLY. Not deployed, not audited, test money only.
/// A client pays for a job, a worker takes it and puts up a bond.
///  1. The client posts the price and the hash of the job description.
///  2. A worker takes the job and pays the bond.
///  3. The worker hands in the work (its hash) in time, or the client gets everything.
///  4. The client approves, rejects, or stays silent. Silence pays the worker.
/// A rejection splits the price in half: the contract can't see the work, so it can't know who is right. See the tests for what that costs.
contract JobEscrow is IOpenRulebook {
    enum Stage { None, Open, Working, Review, Done }

    struct Job {
        address worker;
        uint32 workTime;      // seconds the worker has
        uint32 reviewTime;    // seconds the client has to look at the work
        uint64 due;           // the worker's deadline first, then the client's
        Stage stage;
        bytes32 terms;        // hash of the description both sides agreed to
        bytes32 work;         // hash of what was handed in
    }

    uint256 public constant MIN_PRICE = 0.0001 ether;
    uint256 public constant TAKE_TIME = 7 days;
    uint256 public constant SPARE = 7 days;   // time left to send the last step before the safety exit opens

    TradeCore public immutable core;
    mapping(uint256 => Job) private jobs;

    event JobPosted(uint256 indexed id, address indexed client, uint256 price, uint256 bond, bytes32 terms, uint32 workTime, uint32 reviewTime);
    event JobTaken(uint256 indexed id, address indexed worker, uint64 due);
    event Delivered(uint256 indexed id, bytes32 work, uint64 reviewBy);
    event Finished(uint256 indexed id, uint256 toClient, uint256 toWorker);

    constructor(TradeCore c) { core = c; }

    // ---- called by TradeCore ----
    function onPost(uint256 id, address client, uint256 price, uint256 bond, bytes calldata data)
        external returns (uint64 takeBy, uint64 expiry)
    {
        require(msg.sender == address(core), "only core");
        (bytes32 terms, uint32 workTime, uint32 reviewTime) = abi.decode(data, (bytes32, uint32, uint32));
        require(terms != 0, "no terms");
        require(price >= MIN_PRICE, "price too small");
        require(bond >= price / 10 && bond <= price, "bond 10% to 100%");
        require(workTime >= 1 hours && workTime <= 30 days, "work time");
        require(reviewTime >= 1 days && reviewTime <= 14 days, "review time");
        jobs[id] = Job(address(0), workTime, reviewTime, 0, Stage.Open, terms, 0);
        takeBy = uint64(block.timestamp + TAKE_TIME);
        // The safety exit must come after every deadline, or a loser could wait for a refund.
        expiry = uint64(takeBy + workTime + reviewTime + SPARE);
        emit JobPosted(id, client, price, bond, terms, workTime, reviewTime);
    }

    function onTake(uint256 id, address worker, bytes calldata data) external {
        require(msg.sender == address(core), "only core");
        Job storage j = jobs[id];
        require(abi.decode(data, (bytes32)) == j.terms, "other terms"); // the worker says which job they read
        j.worker = worker;
        j.stage = Stage.Working;
        j.due = uint64(block.timestamp + j.workTime);
        emit JobTaken(id, worker, j.due);
    }

    // ---- the steps ----
    function deliver(uint256 id, bytes32 work) external {
        Job storage j = jobs[id];
        require(msg.sender == j.worker && j.stage == Stage.Working, "not your turn");
        require(block.timestamp <= j.due, "too late");
        require(work != 0, "no work");
        require(core.isActive(id), "not active");
        j.work = work;
        j.stage = Stage.Review;
        j.due = uint64(block.timestamp + j.reviewTime);
        core.clearOffers(id); // offers to split made before the work was seen no longer count
        emit Delivered(id, work, j.due);
    }

    function approve(uint256 id) external {
        (Job storage j, TradeCore.Trade memory t) = _asClient(id);
        _finish(id, j, t, 0);
    }

    function reject(uint256 id) external {
        (Job storage j, TradeCore.Trade memory t) = _asClient(id);
        require(block.timestamp <= j.due, "too late");
        _finish(id, j, t, t.amounts[0] / 2); // the bond goes back to the worker
    }

    /// A deadline has passed. Anyone may call: the one who was on time gets everything.
    function finish(uint256 id) external {
        Job storage j = jobs[id];
        require(j.stage == Stage.Working || j.stage == Stage.Review, "nothing to finish");
        require(block.timestamp > j.due, "not yet");
        TradeCore.Trade memory t = core.info(id);
        _finish(id, j, t, j.stage == Stage.Working ? t.pot : 0);
    }

    function job(uint256 id) external view returns (Job memory) { return jobs[id]; }

    function _asClient(uint256 id) private view returns (Job storage j, TradeCore.Trade memory t) {
        j = jobs[id];
        t = core.info(id);
        require(j.stage == Stage.Review && msg.sender == t.parties[0], "not your turn");
    }

    /// Writes its own state first and calls out last. TradeCore refuses a second settlement and any split that is not the whole pot.
    function _finish(uint256 id, Job storage j, TradeCore.Trade memory t, uint256 toClient) private {
        j.stage = Stage.Done;
        uint256[] memory shares = new uint256[](2);
        (shares[0], shares[1]) = (toClient, t.pot - toClient);
        emit Finished(id, toClient, shares[1]);
        core.settle(id, shares);
    }
}
