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
        uint256 deposit;     // paid by each side; a larger one is served sooner
        uint256 pot;         // slashed stakes carried between attempts
        address[] jurors;
    }

    uint64 public constant MAX_WAIT = 7 days; // a case waits at most this long for jurors, then it is void

    uint256 public immutable stake;
    uint256 public immutable minDeposit;
    uint32 public immutable window;          // seconds for each voting phase
    uint32 public immutable answerWindow;    // seconds the respondent has to answer

    uint256 public nextId = 1;
    address[] public pool;
    mapping(address => uint256) private slot;   // index in pool + 1
    mapping(address => uint256) private joinedAt; // block in which the juror last became free
    mapping(address => bool) public registered;
    mapping(uint256 => Case) private cases;
    // Cases waiting for a jury, as a binary heap with the next one at index 0. Joining and leaving cost
    // the logarithm of its length, so nobody can make them too dear, and finished cases never pile up.
    uint256[] private line;                        // deposit << 64 | (2^64 - 1 - case id): larger goes first
    mapping(uint256 => uint256) private lineSlot;  // case id -> index in line + 1
    uint256 public called;                         // taken from the line, its jury is about to be drawn
    mapping(uint256 => mapping(uint8 => mapping(address => bytes32))) public commits;
    mapping(uint256 => mapping(uint8 => mapping(address => uint8))) public votes; // 1 proven, 2 not
    mapping(uint256 => mapping(address => bool)) private dropVote;
    mapping(address => uint256) public balances;

    event Opened(uint256 indexed id, address claimant, address respondent);
    event Evidence(uint256 indexed id, address by, bytes32 contentHash);
    event Called(uint256 indexed id, uint256 seedBlock);   // again if the seed became too old
    event Drawn(uint256 indexed id, address[] jurors);
    event Ruled(uint256 indexed id, Ruling ruling);

    constructor(uint256 _stake, uint256 _deposit, uint32 _window, uint32 _answerWindow) {
        stake = _stake; minDeposit = _deposit; window = _window; answerWindow = _answerWindow;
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
        require(called == 0, "draw in progress");       // or jurors could leave to spoil a known result
        _remove(msg.sender);
        registered[msg.sender] = false;
        balances[msg.sender] += stake;
    }

    // ---- case ----
    function open(address claimant, address respondent, address excluded) external payable returns (uint256 id) {
        require(msg.value >= minDeposit, "deposit");
        require(claimant != respondent, "same party");
        id = nextId++;
        Case storage c = cases[id];
        c.claimant = claimant;
        c.respondent = respondent;
        c.excluded = excluded;
        c.deposit = msg.value;
        c.status = Status.AwaitingResponse;
        c.deadline = uint64(block.timestamp + answerWindow);
        emit Opened(id, claimant, respondent);
    }

    function respond(uint256 id) external payable {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingResponse && block.timestamp <= c.deadline, "closed");
        require(msg.sender == c.respondent && msg.value == c.deposit, "respondent + deposit");
        c.waitLeft = MAX_WAIT;
        _joinLine(id, c);
    }

    /// Silence has a price: no answer in time means the claim stands.
    function defaultRuling(uint256 id) external {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingResponse && block.timestamp > c.deadline, "not yet");
        balances[c.claimant] += c.deposit;
        _done(id, c, Ruling.Proven);
    }

    /// Both sides settle before jurors are drawn: deposits come back.
    function drop(uint256 id) external {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingDraw && c.attempt == 0 && id != called, "too late");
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

    /// The case that will be called next, or 0 if none can be. The largest deposit goes first, then the
    /// dispute that was opened first, whenever it was answered. A case is passed over while it is overdue
    /// or while its own people leave it fewer than 3 jurors (only possible with fewer than 6 free).
    /// KNOWN GAP: a few hundred cases passed over like that make this too dear to run. See test/flood.
    function nextCase() public view returns (uint256 id) {
        uint256 size = line.length;
        if (pool.length < 3 || size == 0) return 0;
        id = _idAt(0);
        if (_canSeat(id)) return id;

        // Rare: walk the heap in order. `next` holds the places whose parent was passed over.
        uint256[] memory next = new uint256[](size + 1);
        uint256 n = 1;
        while (n > 0) {
            uint256 best;
            for (uint256 i = 1; i < n; i++) if (line[next[i]] > line[next[best]]) best = i;
            uint256 at = next[best];
            id = _idAt(at);
            if (_canSeat(id)) return id;
            next[best] = next[--n];
            for (uint256 child = 2 * at + 1; child <= 2 * at + 2 && child < size; child++) next[n++] = child;
        }
        return 0;
    }

    /// Anyone may move the line. The first call takes the next case, whichever it is by then, and fixes
    /// its seed block. The second, 6 or more blocks later, draws its jury. A called case cannot be
    /// dropped any more, so deposits cannot be used to hold a place and then be taken back.
    ///
    /// Every juror gets a score from the seed and the three lowest sit. A score depends on nobody
    /// else, jurors who became free after the seed block are skipped, and none can leave in between,
    /// so joining or leaving once the seed is public cannot steer the draw.
    function draw() external {
        uint256 id = called;
        if (id == 0) {
            // Close overdue cases at the front, some per call, so that many of them cannot stop the line.
            uint256 closed;
            while (line.length > 0 && block.timestamp > cases[_idAt(0)].deadline) {
                if (closed++ == 20) return;
                _giveUp(_idAt(0));
            }
            id = nextCase();
            if (id == 0 && closed > 0) return;
            require(id != 0, "nothing to draw");
            _leaveLine(id);
            called = id;
            _seed(id, cases[id]);
            return;
        }
        Case storage c = cases[id];
        require(block.number > c.seedBlock, "not ready");
        bytes32 seed = blockhash(c.seedBlock);
        if (seed == 0) { _seed(id, c); return; }
        called = 0;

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
        // At least 3 could sit when the case was called, and none of them can have left since.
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
        require(c.status == Status.AwaitingDraw && block.timestamp > c.deadline && id != called, "not yet");
        _giveUp(id);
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
            if (c.attempt == 3) _void(id, c); else _joinLine(id, c);
            return;
        }

        uint256 fees = c.pot + c.deposit;                 // loser's deposit + slashed stakes
        c.pot = 0;
        for (uint256 i; i < 3; i++) {
            address j = c.jurors[i];
            if (votes[id][c.attempt][j] == win) balances[j] += fees / winners;
        }
        balances[first] += fees % winners;
        balances[win == 1 ? c.claimant : c.respondent] += c.deposit;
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
    function _joinLine(uint256 id, Case storage c) private {
        c.status = Status.AwaitingDraw;
        c.queuedAt = uint64(block.timestamp);
        uint256 retry = c.attempt == 0 ? 0 : 3 * uint256(window);   // a new jury always gets some time
        c.deadline = uint64(block.timestamp + (c.waitLeft > retry ? c.waitLeft : retry));
        line.push();
        _siftUp(line.length - 1, c.deposit << 64 | (type(uint64).max - id));
    }

    function _leaveLine(uint256 id) private {
        uint256 at = lineSlot[id] - 1;
        uint256 last = line[line.length - 1];
        line.pop();
        delete lineSlot[id];
        if (at == line.length) return;
        // The last case fills the gap, then moves to where it belongs.
        if (at > 0 && line[(at - 1) / 2] < last) _siftUp(at, last); else _siftDown(at, last);
    }

    function _siftUp(uint256 at, uint256 key) private {
        while (at > 0) {
            uint256 parent = (at - 1) / 2;
            uint256 other = line[parent];
            if (other >= key) break;
            _place(at, other);
            at = parent;
        }
        _place(at, key);
    }

    function _siftDown(uint256 at, uint256 key) private {
        uint256 size = line.length;
        while (true) {
            uint256 child = 2 * at + 1;
            if (child >= size) break;
            uint256 other = line[child];
            if (child + 1 < size && line[child + 1] > other) other = line[++child];
            if (other <= key) break;
            _place(at, other);
            at = child;
        }
        _place(at, key);
    }

    function _place(uint256 at, uint256 key) private {
        line[at] = key;
        lineSlot[_idOf(key)] = at + 1;
    }

    function _idOf(uint256 key) private pure returns (uint256) { return type(uint64).max - uint64(key); }
    function _idAt(uint256 at) private view returns (uint256) { return _idOf(line[at]); }

    /// Still in time, and at least 3 free jurors who are not its own people.
    function _canSeat(uint256 id) private view returns (bool) {
        Case storage c = cases[id];
        return block.timestamp <= c.deadline
            && (pool.length >= 6 || freeJurors(c.claimant, c.respondent, c.excluded) >= 3);
    }

    function _giveUp(uint256 id) private {
        _leaveLine(id);
        _void(id, cases[id]);
    }

    function _seed(uint256 id, Case storage c) private {
        c.seedBlock = block.number + 5;
        emit Called(id, c.seedBlock);
    }

    function _void(uint256 id, Case storage c) private {
        uint256 half = c.pot / 2;
        balances[c.claimant] += c.deposit + half;
        balances[c.respondent] += c.deposit + (c.pot - half);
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
