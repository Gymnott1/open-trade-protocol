// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// Three random staked jurors answer one question: "was the claim proven?"
/// TEST ONLY randomness (blockhash). Use a verifiable random source before real money.
contract Jury {
    enum Status { None, AwaitingResponse, AwaitingDraw, Voting, Done }
    enum Ruling { Void, Proven, NotProven }

    struct Case {
        address claimant;
        address respondent;
        address excluded;
        Status status;
        Ruling ruling;
        uint8 attempt;
        uint64 deadline;     // respond-by or draw-by
        uint64 queuedAt;
        uint64 waitLeft;     // seconds of MAX_WAIT not used yet
        uint64 commitBy;
        uint64 revealBy;
        uint256 seedBlock;
        uint256 pot;         // slashed stakes carried between attempts
        address[] jurors;
    }

    uint64 public constant MAX_WAIT = 7 days; // a case waits at most this long for jurors, then it is void

    uint256 public immutable stake;
    uint256 public immutable deposit;
    uint32 public immutable window;          // seconds for each voting phase
    uint32 public immutable answerWindow;    // seconds the respondent has to answer

    uint256 public nextId = 1;
    address[] public pool;
    mapping(address => uint256) private slot;   // index in pool + 1
    mapping(address => uint256) private joinedAt; // block in which the juror last became free
    mapping(address => bool) public registered;
    mapping(uint256 => Case) private cases;
    // Cases waiting for a jury, as a ring that starts and ends at 0. Leaving the ring costs the same
    // wherever the case stands, so finished cases never pile up in front of others.
    mapping(uint256 => uint256) private nextInLine;
    mapping(uint256 => uint256) private prevInLine;
    mapping(uint256 => mapping(uint8 => mapping(address => bytes32))) public commits;
    mapping(uint256 => mapping(uint8 => mapping(address => uint8))) public votes; // 1 proven, 2 not
    mapping(uint256 => mapping(address => bool)) private dropVote;
    mapping(address => uint256) public balances;

    event Opened(uint256 indexed id, address claimant, address respondent);
    event Evidence(uint256 indexed id, address by, bytes32 contentHash);
    event Reseeded(uint256 indexed id, uint256 seedBlock);
    event Drawn(uint256 indexed id, address[] jurors);
    event Ruled(uint256 indexed id, Ruling ruling);

    constructor(uint256 _stake, uint256 _deposit, uint32 _window, uint32 _answerWindow) {
        stake = _stake; deposit = _deposit; window = _window; answerWindow = _answerWindow;
    }

    /// Longest a case can last if someone always acts at the last moment:
    /// the answer, MAX_WAIT in line, up to 3 more windows in line after each of 2 failed juries,
    /// and commit + reveal for 3 juries.
    function maxDuration() external view returns (uint256) {
        return uint256(answerWindow) + MAX_WAIT + (2 * 3 + 3 * 2) * uint256(window);
    }

    // ---- juror pool ----
    function register() external payable {
        require(msg.value == stake, "stake");
        require(!registered[msg.sender], "already");
        registered[msg.sender] = true;
        _add(msg.sender);
    }

    function leave() external {
        require(slot[msg.sender] != 0, "not free");
        _remove(msg.sender);
        registered[msg.sender] = false;
        balances[msg.sender] += stake;
    }

    // ---- case ----
    function open(address claimant, address respondent, address excluded) external payable returns (uint256 id) {
        require(msg.value == deposit, "deposit");
        require(claimant != respondent, "same party");
        id = nextId++;
        Case storage c = cases[id];
        c.claimant = claimant;
        c.respondent = respondent;
        c.excluded = excluded;
        c.status = Status.AwaitingResponse;
        c.deadline = uint64(block.timestamp + answerWindow);
        emit Opened(id, claimant, respondent);
    }

    function respond(uint256 id) external payable {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingResponse && block.timestamp <= c.deadline, "closed");
        require(msg.sender == c.respondent && msg.value == deposit, "respondent + deposit");
        c.waitLeft = MAX_WAIT;
        _joinLine(id, c, prevInLine[0]);        // at the end
    }

    /// Silence has a price: no answer in time means the claim stands.
    function defaultRuling(uint256 id) external {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingResponse && block.timestamp > c.deadline, "not yet");
        balances[c.claimant] += deposit;
        _done(id, c, Ruling.Proven);
    }

    /// Both sides settle before jurors are drawn: deposits come back.
    function drop(uint256 id) external {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingDraw && c.attempt == 0, "too late");
        require(msg.sender == c.claimant || msg.sender == c.respondent, "not a party");
        dropVote[id][msg.sender] = true;
        if (dropVote[id][c.claimant] && dropVote[id][c.respondent]) {
            _leaveLine(id);
            _void(id, c);
        }
    }

    function submitEvidence(uint256 id, bytes32 contentHash) external {
        Case storage c = cases[id];
        require(msg.sender == c.claimant || msg.sender == c.respondent, "not a party");
        require(c.status != Status.Done, "closed");
        emit Evidence(id, msg.sender, contentHash);
    }

    /// The case that must be drawn next, or 0 if none can be. First come, first served, except that a
    /// case is passed over while it is overdue or while its own people leave it fewer than 3 jurors.
    function nextCase() public view returns (uint256 id) {
        uint256 free = pool.length;
        if (free < 3) return 0;
        for (id = nextInLine[0]; id != 0; id = nextInLine[id]) {
            Case storage c = cases[id];
            if (block.timestamp > c.deadline) continue;
            if (free >= 6 || freeJurors(c.claimant, c.respondent, c.excluded) >= 3) return id;
        }
    }

    /// Anyone may draw for the first case in line. If its seed is too old, or older than the jurors
    /// who are free now, this picks a new seed block instead and must be called again after it.
    ///
    /// Every juror gets a score from the seed and the three lowest sit. A score depends on nobody
    /// else, and jurors who became free after the seed block are skipped, so joining or leaving
    /// once the seed is public cannot steer the draw.
    function draw(uint256 id) external {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingDraw && block.number > c.seedBlock, "not ready");
        require(block.timestamp <= c.deadline, "waited too long");
        uint256 first = nextCase();
        require(first != 0, "not enough jurors");
        require(first == id, "not first in line");
        bytes32 seed = blockhash(c.seedBlock);
        if (seed == 0) { _reseed(id, c); return; }

        address[3] memory best;
        uint256[3] memory low = [type(uint256).max, type(uint256).max, type(uint256).max];
        uint256 size = pool.length;
        for (uint256 i; i < size; i++) {
            address j = pool[i];
            if (j == c.claimant || j == c.respondent || j == c.excluded || joinedAt[j] > c.seedBlock) continue;
            uint256 score = uint256(keccak256(abi.encode(seed, id, j)));
            if (score < low[0]) {
                (low[2], low[1], low[0]) = (low[1], low[0], score);
                (best[2], best[1], best[0]) = (best[1], best[0], j);
            } else if (score < low[1]) {
                (low[2], low[1]) = (low[1], score);
                (best[2], best[1]) = (best[1], j);
            } else if (score < low[2]) {
                (low[2], best[2]) = (score, j);
            }
        }
        if (best[2] == address(0)) { _reseed(id, c); return; }
        _leaveLine(id);
        uint256 waited = block.timestamp - c.queuedAt;
        c.waitLeft = waited < c.waitLeft ? c.waitLeft - uint64(waited) : 0;
        delete c.jurors;
        for (uint256 k; k < 3; k++) {
            c.jurors.push(best[k]);
            _remove(best[k]);           // one case at a time
        }
        c.status = Status.Voting;
        c.commitBy = uint64(block.timestamp + window);
        c.revealBy = c.commitBy + window;
        emit Drawn(id, c.jurors);
    }

    /// Court could not be seated in time: nobody is punished.
    function giveUp(uint256 id) external {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingDraw && block.timestamp > c.deadline, "not yet");
        _leaveLine(id);
        _void(id, c);
    }

    function hashVote(uint256 id, uint8 attempt, address juror, uint8 vote, bytes32 salt)
        public view returns (bytes32)
    {
        return keccak256(abi.encode(address(this), block.chainid, id, attempt, juror, vote, salt));
    }

    function commitVote(uint256 id, bytes32 h) external {
        Case storage c = cases[id];
        require(c.status == Status.Voting && block.timestamp <= c.commitBy, "not commit phase");
        require(_seated(c, msg.sender), "not a juror");
        require(commits[id][c.attempt][msg.sender] == 0 && h != 0, "already");
        commits[id][c.attempt][msg.sender] = h;
    }

    function revealVote(uint256 id, uint8 vote, bytes32 salt) external {
        Case storage c = cases[id];
        require(c.status == Status.Voting && block.timestamp <= c.revealBy, "not reveal phase");
        require(block.timestamp > c.commitBy || _allCommitted(id, c), "others still voting");
        require(vote == 1 || vote == 2, "vote");
        require(commits[id][c.attempt][msg.sender] == hashVote(id, c.attempt, msg.sender, vote, salt), "hash mismatch");
        votes[id][c.attempt][msg.sender] = vote;
    }

    function tally(uint256 id) external {
        Case storage c = cases[id];
        require(c.status == Status.Voting, "not voting");
        uint256 yes;
        uint256 no;
        for (uint256 i; i < 3; i++) {
            uint8 v = votes[id][c.attempt][c.jurors[i]];
            if (v == 1) yes++; else if (v == 2) no++;
        }
        require(block.timestamp > c.revealBy || yes + no == 3, "still revealing");
        uint8 win = yes >= 2 ? 1 : (no >= 2 ? 2 : 0);

        address first;
        uint256 winners;
        for (uint256 i; i < 3; i++) {
            address j = c.jurors[i];
            uint8 v = votes[id][c.attempt][j];
            if (v == 0) {                               // silent: loses whole stake
                c.pot += stake;
                registered[j] = false;
            } else if (win != 0 && v != win) {          // wrong side: loses half
                c.pot += stake / 2;
                balances[j] += stake - stake / 2;
                registered[j] = false;
            } else {                                    // stays in the pool
                _add(j);
                if (win != 0) { winners++; if (first == address(0)) first = j; }
            }
        }

        if (win == 0) {                                 // no majority: nobody is paid
            c.attempt++;
            if (c.attempt == 3) _void(id, c); else _joinLine(id, c, 0); // back to the front
            return;
        }

        uint256 fees = c.pot + deposit;                 // loser's deposit + slashed stakes
        c.pot = 0;
        for (uint256 i; i < 3; i++) {
            address j = c.jurors[i];
            if (votes[id][c.attempt][j] == win) balances[j] += fees / winners;
        }
        balances[first] += fees % winners;
        balances[win == 1 ? c.claimant : c.respondent] += deposit;
        _done(id, c, win == 1 ? Ruling.Proven : Ruling.NotProven);
    }

    function withdraw() external {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "nothing");
        balances[msg.sender] = 0;
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }

    function info(uint256 id) external view returns (Case memory) { return cases[id]; }

    /// Jurors who could sit right now on a case between these people.
    function freeJurors(address claimant, address respondent, address excluded) public view returns (uint256 n) {
        n = pool.length;
        if (slot[claimant] != 0) n--;
        if (slot[respondent] != 0 && respondent != claimant) n--;
        if (slot[excluded] != 0 && excluded != claimant && excluded != respondent) n--;
    }

    // ---- internal ----
    function _joinLine(uint256 id, Case storage c, uint256 behind) private {
        uint256 ahead = nextInLine[behind];
        (nextInLine[behind], prevInLine[id]) = (id, behind);
        (nextInLine[id], prevInLine[ahead]) = (ahead, id);
        c.status = Status.AwaitingDraw;
        c.seedBlock = block.number + 5;
        c.queuedAt = uint64(block.timestamp);
        uint256 retry = c.attempt == 0 ? 0 : 3 * uint256(window);   // a new jury always gets some time
        c.deadline = uint64(block.timestamp + (c.waitLeft > retry ? c.waitLeft : retry));
    }

    function _leaveLine(uint256 id) private {
        (uint256 behind, uint256 ahead) = (prevInLine[id], nextInLine[id]);
        (nextInLine[behind], prevInLine[ahead]) = (ahead, behind);
        delete nextInLine[id];
        delete prevInLine[id];
    }

    function _reseed(uint256 id, Case storage c) private {
        c.seedBlock = block.number + 5;
        emit Reseeded(id, c.seedBlock);
    }

    function _void(uint256 id, Case storage c) private {
        uint256 half = c.pot / 2;
        balances[c.claimant] += deposit + half;
        balances[c.respondent] += deposit + (c.pot - half);
        c.pot = 0;
        _done(id, c, Ruling.Void);
    }

    function _done(uint256 id, Case storage c, Ruling r) private {
        c.status = Status.Done;
        c.ruling = r;
        emit Ruled(id, r);
    }

    function _seated(Case storage c, address who) private view returns (bool) {
        for (uint256 i; i < c.jurors.length; i++) if (c.jurors[i] == who) return true;
        return false;
    }

    function _allCommitted(uint256 id, Case storage c) private view returns (bool) {
        for (uint256 i; i < 3; i++) if (commits[id][c.attempt][c.jurors[i]] == 0) return false;
        return true;
    }

    function _add(address j) private { pool.push(j); slot[j] = pool.length; joinedAt[j] = block.number; }

    function _remove(address j) private {
        uint256 i = slot[j] - 1;
        address last = pool[pool.length - 1];
        pool[i] = last;
        slot[last] = i + 1;
        pool.pop();
        slot[j] = 0;
    }
}
