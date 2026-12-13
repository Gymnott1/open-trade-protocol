# Open Trade Protocol: MVP

Status on 13 December 2026: the four contracts below **compile** with Solidity 0.8.26. The tests are written but **have not completed a run**. Nothing is audited or deployed. Use test money only.

## 1. The idea

A protocol nobody has to supervise, for any trade except loans.

> Each side promises and stakes, each promise is proven, anyone may object within a time limit, then it pays out.

- **Expensive to cheat:** cheats lose deposits.
- **Cheap to be fair:** no objection means no jury and no dispute cost.
- **Universal:** one money engine, with a separate rulebook for each kind of trade.

## 2. MVP scope

| In | Later |
|---|---|
| Core escrow | Token and stablecoin support |
| Rock paper scissors, 2 to 10 players | Web app and QR codes |
| Delivery with buyer, seller and rider | Services with milestones |
| 3-juror disputes with secret voting | Appeals, bigger juries |
| Mutual agreement refund | Reputation and deposits sized to risk |
| Command line play on a testnet | Verifiable randomness |

The first test is rock paper scissors. Delivery and the jury prove the same core works for other trades.

## 3. Architecture

```mermaid
flowchart TD
  U[Players, buyers, sellers, riders] --> A[App or command line with a wallet]
  A --> R[Rulebook contracts: RockPaperScissors, Delivery]
  A --> C[TradeCore: holds money]
  R --> C
  R --> J[Jury: disputes and votes]
  J --> P[Staked juror pool]
  A -.evidence files.-> S[IPFS or other storage, only the hash goes on chain]
  C --> N[Public blockchain nodes]
  J --> N
```

| Part | Does | Never does |
|---|---|---|
| TradeCore | Takes deposits, splits the pot, refunds | Judge who is right |
| Rulebook | Checks proofs, proposes the split | Pay anyone outside the trade |
| Jury | Picks jurors, counts votes, slashes | Touch trade money |
| Nodes | Re-run every step and agree on the result | See the physical world |

**Distributed:** the contracts run on an existing public chain, so there is no server to control and no new chain to secure. Delivery "hashes in real time" are contract events that each wallet or app listens for.

**Anonymity:** users are wallet addresses, so this is **pseudonymous, not anonymous**. Amounts, addresses and moves (after reveal) are public for good. Never put names, phone numbers, addresses or photos on chain.

## 4. End-to-end flows

### 4.1 Rock paper scissors

```mermaid
sequenceDiagram
  participant A as Player A
  participant B as Player B
  participant G as Rulebook
  participant C as TradeCore
  A->>G: create(players, stake, time limit, max rounds)
  G->>C: open trade
  A->>C: fund
  B->>C: fund
  A->>G: start
  A->>G: commit(hash of move + secret)
  B->>G: commit(hash of move + secret)
  A->>G: reveal(move, secret)
  B->>G: reveal(move, secret)
  A->>G: resolve
  G->>C: settle(winner gets pot)
  A->>C: withdraw
```

| Situation | Result |
|---|---|
| One move beats the other | Losers are knocked out |
| All same, or all three shown | Replay |
| Player does not commit or reveal | Knocked out, stake stays in the pot |
| Nobody reveals | Split between those still in |
| Max rounds reached | Survivors split the pot |
| Someone never funds | Everyone who paid is refunded |

### 4.2 Delivery

| Step | Who | Action |
|---|---|---|
| 1 | Buyer | Creates the order and keeps a secret code; only its hash is stored |
| 2 | All three | Fund: buyer price + fee, seller bond, rider bond (at least the price) |
| 3 | Seller, then rider | Confirm handover and pickup |
| 4 | Buyer | Shows the code (QR) after receiving the parcel |
| 5 | Rider | Submits the code |
| 6 | Anyone | After the objection window, finalises payment |

| Problem | Result |
|---|---|
| No pickup in time | Everyone refunded |
| Rider vanishes with goods | Buyer refunded, seller gets the rider bond |
| Buyer says wrong goods | Buyer against seller; rider is still paid |
| Rider says buyer withholds the code | Rider against buyer |
| Everyone agrees on a split | Settles free |

### 4.3 Disputes

```mermaid
stateDiagram-v2
  [*] --> AwaitingResponse: claimant deposits
  AwaitingResponse --> Done: no answer, claim stands
  AwaitingResponse --> AwaitingDraw: other side deposits
  AwaitingDraw --> Voting: 3 jurors drawn
  AwaitingDraw --> Done: both drop it, or no jury seated
  Voting --> Done: majority
  Voting --> AwaitingDraw: no majority, new jurors
  Voting --> Done: 3 failed juries, void
```

The claimant must prove the claim. Jurors answer "proven" or "not proven".

| Juror behaviour | Result |
|---|---|
| Votes with the majority | Keeps stake, shares the fees |
| Votes against it | Loses half the stake |
| Does not commit or reveal | Loses the whole stake |

The winner gets the deposit back. The loser's deposit pays the jurors. A void case returns both deposits.

## 5. Proof and risk

| Strength | Proof | Example |
|---|---|---|
| 1. Maths | Contract checks it | Game moves |
| 2. Counterparty | Other side signs or gives a secret | Delivery code |
| 3. Neutral witness | Independent person with a stake | Rider confirms sealed parcel |
| 4. Own evidence | Photos, files | Never enough alone if disputed |

To make cheating lose money on average: `deposit > gain × (chance of escaping ÷ chance of being caught)`. The catch chances must be measured; they are not known yet. The MVP uses fixed or user-chosen deposits and does not enforce this formula.

## 6. Trades the design can cover

| Category | Examples |
|---|---|
| Goods | Online order, second-hand sale, produce, wholesale, furniture, vehicle, spare parts |
| Transport | Parcel, food, boda ride, moving, freight, errands |
| In person | Salon, cleaning, repairs, tailoring, catering, photography, construction |
| Digital work | Website, app, design, video, translation, writing, data entry, bug bounty |
| Digital goods | Licence, e-book, music, domain, game item, dataset, compute |
| Games and events | Rock paper scissors, chess, tournament, sports bet, prediction, raffle, challenge |
| Rentals | Room, car, equipment, venue, parking |
| Bookings and learning | Appointment, ticket, tutoring, course, consultation |
| Groups and conditions | Group buying, crowdfunding, shared pot, prize, reward, subscription, warranty, currency swap |

A new trade type is a new rulebook contract that calls `open` and `settle` on TradeCore. Users must check which rulebook they are funding.

## 7. Known gaps and risks

1. **Randomness is weak.** `blockhash` can be influenced, and a draw can be retried by waiting until it expires. Use a verifiable random source before real money.
2. **Juries can be bought.** One person can register many jurors. Trade value must stay well below the cost of controlling the pool.
3. **No appeals.** One small jury decides.
4. **No-pickup blame is not decided.** Everyone is refunded, so a seller who never ships does not yet lose the bond.
5. **Agreement during a dispute** settles the trade money but leaves the jury case running.
6. **Juror draw cost grows with the pool,** and each juror takes one case at a time.
7. **Games can be started while a friend is offline** once all have paid. Losing your secret means forfeiting.
8. **30-day expiry** refunds everyone. A winner who never calls `resolve` or `finalize` loses the win.
9. **No audit.** Treat all code as experimental.

## 8. Tools

| Need | Tool |
|---|---|
| Contracts | Solidity 0.8.26 (viaIR, optimiser on) |
| Build and test | Hardhat or Foundry |
| Client | Node.js, ethers v6 |
| Wallet | MetaMask or any EVM wallet |
| Testnet | Base Sepolia (chain id 84532) |
| Later | Chainlink VRF, IPFS, React, OpenZeppelin, a static analyser such as Slither |

## 9. Roadmap

| Phase | Done when |
|---|---|
| 1. Contracts and tests | All tests pass, including attacks and money accounting |
| 2. Command line | Two friends finish a game on a local chain |
| 3. Testnet | The same game runs on Base Sepolia |
| 4. Web app | Play from a phone browser |
| 5. Hardening | Verifiable randomness, appeals, simulation of cheaters, outside audit |

## 10. Legal check before real money

This is not legal advice. In Kenya, the [gambling conduct regulations 2026](https://gra.go.ke/wp-content/uploads/2026/03/18.03.26-GRA-THE-GAMBLING-CONTROL-CONDUCT-OF-GAMBLING-OPERATIONS-REGULATIONS-2026.pdf) (the version found may be a draft) prohibit virtual assets for gambling without approval. Crypto businesses such as custodial wallets and payment processors [need a licence](https://itweb.africa/article/kenya-enforces-mandatory-crypto-licensing/DZQ587V8WxkqzXy2). Ask a lawyer.

## Appendix: code

### contracts/TradeCore.sol

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// Holds the money for every kind of trade. It knows nothing about shoes or games.
/// Core rule: a module may only divide a pot among the people who paid into it.
contract TradeCore {
    enum State { None, Funding, Active, Closed }

    struct Trade {
        address module;      // the rulebook for this trade
        State state;
        uint64 fundBy;
        uint64 expiry;       // safety exit if a rulebook gets stuck
        uint256 pot;
        address[] parties;
        uint256[] amounts;
    }

    uint256 public nextId = 1;
    mapping(uint256 => Trade) private trades;
    mapping(uint256 => mapping(address => bool)) public funded;
    mapping(uint256 => mapping(address => bytes32)) private agreed;
    mapping(address => uint256) public balances;

    event Opened(uint256 indexed id, address indexed module, address[] parties, uint256[] amounts);
    event Funded(uint256 indexed id, address indexed party);
    event Closed(uint256 indexed id, uint256[] shares);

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
        trades[id] = Trade(msg.sender, State.Funding, fundBy, expiry, 0, parties, amounts);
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

    /// Someone never paid: give everyone else their money back.
    function cancel(uint256 id) external {
        Trade storage t = trades[id];
        require(t.state == State.Funding && block.timestamp > t.fundBy, "cannot cancel");
        t.state = State.Closed;
        for (uint256 i; i < t.parties.length; i++)
            if (funded[id][t.parties[i]]) balances[t.parties[i]] += t.amounts[i];
    }

    /// The rulebook decides the split.
    function settle(uint256 id, uint256[] calldata shares) external {
        require(msg.sender == trades[id].module, "not module");
        _close(id, shares);
    }

    /// Free way out of any trade: every party submits the identical split.
    function agree(uint256 id, uint256[] calldata shares) external {
        Trade storage t = trades[id];
        require(t.state == State.Active, "not active");
        _index(t, msg.sender);
        bytes32 h = keccak256(abi.encode(shares));
        agreed[id][msg.sender] = h;
        for (uint256 i; i < t.parties.length; i++) if (agreed[id][t.parties[i]] != h) return;
        _close(id, shares);
    }

    function expire(uint256 id) external {
        Trade storage t = trades[id];
        require(t.state == State.Active && block.timestamp > t.expiry, "not expired");
        _close(id, t.amounts);
    }

    function withdraw() external {
        uint256 amount = balances[msg.sender];
        require(amount > 0, "nothing");
        balances[msg.sender] = 0;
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
```

### contracts/RockPaperScissors.sol

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import "./TradeCore.sol";

/// Rulebook for 2-10 players. Moves: 1 rock, 2 paper, 3 scissors.
contract RockPaperScissors {
    struct Game {
        uint8 round;
        uint8 maxRounds;
        uint32 window;      // seconds for each phase
        uint64 commitBy;
        uint64 revealBy;
        bool done;
        address[] players;
    }

    TradeCore public immutable core;
    mapping(uint256 => Game) private games;
    mapping(uint256 => mapping(address => bool)) public alive;
    mapping(uint256 => mapping(uint8 => mapping(address => bytes32))) public commits;
    mapping(uint256 => mapping(uint8 => mapping(address => uint8))) public moves;

    event Created(uint256 indexed id, address[] players, uint256 stake);
    event RoundStarted(uint256 indexed id, uint8 round, uint64 commitBy, uint64 revealBy);
    event Revealed(uint256 indexed id, uint8 round, address player, uint8 move);
    event Finished(uint256 indexed id, address[] winners);

    constructor(TradeCore c) { core = c; }

    function create(address[] calldata players, uint256 stake, uint32 window, uint8 maxRounds)
        external returns (uint256 id)
    {
        require(window >= 30 && window <= 1 days, "window");
        require(maxRounds >= 1 && maxRounds <= 10, "rounds");
        uint256[] memory amounts = new uint256[](players.length);
        for (uint256 i; i < players.length; i++) amounts[i] = stake;
        id = core.open(players, amounts, uint64(block.timestamp + 1 days), uint64(block.timestamp + 30 days));
        Game storage g = games[id];
        g.window = window;
        g.maxRounds = maxRounds;
        g.players = players;
        for (uint256 i; i < players.length; i++) alive[id][players[i]] = true;
        emit Created(id, players, stake);
    }

    function start(uint256 id) external {
        Game storage g = games[id];
        require(g.round == 0 && g.players.length > 0 && core.isActive(id), "cannot start");
        _nextRound(id, g);
    }

    /// Hash binds the move to this contract, chain, game, round and player, so copying is useless.
    function hashMove(uint256 id, uint8 round, address player, uint8 move, bytes32 salt)
        public view returns (bytes32)
    {
        return keccak256(abi.encode(address(this), block.chainid, id, round, player, move, salt));
    }

    function commit(uint256 id, bytes32 h) external {
        Game storage g = games[id];
        require(g.round > 0 && !g.done && block.timestamp <= g.commitBy, "not commit phase");
        require(alive[id][msg.sender], "not in game");
        require(commits[id][g.round][msg.sender] == 0 && h != 0, "already committed");
        commits[id][g.round][msg.sender] = h;
    }

    function reveal(uint256 id, uint8 move, bytes32 salt) external {
        Game storage g = games[id];
        require(g.round > 0 && !g.done && block.timestamp <= g.revealBy, "not reveal phase");
        require(block.timestamp > g.commitBy || _allCommitted(id, g), "others still committing");
        require(alive[id][msg.sender], "not in game");
        require(move >= 1 && move <= 3, "bad move");
        require(commits[id][g.round][msg.sender] == hashMove(id, g.round, msg.sender, move, salt), "hash mismatch");
        moves[id][g.round][msg.sender] = move;
        emit Revealed(id, g.round, msg.sender, move);
    }

    /// Anyone may call. No referee needed.
    function resolve(uint256 id) external {
        Game storage g = games[id];
        require(g.round > 0 && !g.done, "not running");
        require(core.isActive(id), "trade closed");

        uint8 mask;
        uint256 living;
        uint256 shown;
        for (uint256 i; i < g.players.length; i++) {
            address p = g.players[i];
            if (!alive[id][p]) continue;
            living++;
            uint8 m = moves[id][g.round][p];
            if (m != 0) { shown++; mask |= uint8(1 << (m - 1)); }
        }
        require(block.timestamp > g.revealBy || shown == living, "still revealing");

        // Nobody revealed: split between those still in.
        if (shown == 0) { _finish(id, g); return; }

        uint8 winning;                  // 0 means draw
        if (mask == 3) winning = 2;     // rock + paper
        else if (mask == 5) winning = 1; // rock + scissors
        else if (mask == 6) winning = 3; // paper + scissors

        uint256 survivors;
        for (uint256 i; i < g.players.length; i++) {
            address p = g.players[i];
            if (!alive[id][p]) continue;
            uint8 m = moves[id][g.round][p];
            if (m == 0 || (winning != 0 && m != winning)) alive[id][p] = false;
            else survivors++;
        }

        if (survivors == 1 || g.round == g.maxRounds) _finish(id, g);
        else _nextRound(id, g);
    }

    function game(uint256 id) external view returns (Game memory) { return games[id]; }

    function _nextRound(uint256 id, Game storage g) private {
        g.round++;
        g.commitBy = uint64(block.timestamp + g.window);
        g.revealBy = g.commitBy + g.window;
        emit RoundStarted(id, g.round, g.commitBy, g.revealBy);
    }

    function _allCommitted(uint256 id, Game storage g) private view returns (bool) {
        for (uint256 i; i < g.players.length; i++) {
            address p = g.players[i];
            if (alive[id][p] && commits[id][g.round][p] == 0) return false;
        }
        return true;
    }

    function _finish(uint256 id, Game storage g) private {
        g.done = true;
        uint256 n;
        for (uint256 i; i < g.players.length; i++) if (alive[id][g.players[i]]) n++;
        uint256 pot = core.info(id).pot;
        uint256[] memory shares = new uint256[](g.players.length);
        address[] memory winners = new address[](n);
        uint256 k;
        for (uint256 i; i < g.players.length; i++) {
            if (!alive[id][g.players[i]]) continue;
            shares[i] = pot / n + (k == 0 ? pot % n : 0);
            winners[k++] = g.players[i];
        }
        core.settle(id, shares);
        emit Finished(id, winners);
    }
}
```

### contracts/Jury.sol

```solidity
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
        uint64 commitBy;
        uint64 revealBy;
        uint256 seedBlock;
        uint256 pot;         // slashed stakes carried between attempts
        address[] jurors;
    }

    uint256 public immutable stake;
    uint256 public immutable deposit;
    uint32 public immutable window;

    uint256 public nextId = 1;
    address[] public pool;
    mapping(address => uint256) private slot;   // index in pool + 1
    mapping(address => bool) public registered;
    mapping(uint256 => Case) private cases;
    mapping(uint256 => mapping(uint8 => mapping(address => bytes32))) public commits;
    mapping(uint256 => mapping(uint8 => mapping(address => uint8))) public votes; // 1 proven, 2 not
    mapping(uint256 => mapping(address => bool)) private dropVote;
    mapping(address => uint256) public balances;

    event Opened(uint256 indexed id, address claimant, address respondent);
    event Evidence(uint256 indexed id, address by, bytes32 contentHash);
    event Drawn(uint256 indexed id, address[] jurors);
    event Ruled(uint256 indexed id, Ruling ruling);

    constructor(uint256 _stake, uint256 _deposit, uint32 _window) {
        stake = _stake; deposit = _deposit; window = _window;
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
        c.deadline = uint64(block.timestamp + window);
        emit Opened(id, claimant, respondent);
    }

    function respond(uint256 id) external payable {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingResponse && block.timestamp <= c.deadline, "closed");
        require(msg.sender == c.respondent && msg.value == deposit, "respondent + deposit");
        _queueDraw(c);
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
        if (dropVote[id][c.claimant] && dropVote[id][c.respondent]) _void(id, c);
    }

    function submitEvidence(uint256 id, bytes32 contentHash) external {
        Case storage c = cases[id];
        require(msg.sender == c.claimant || msg.sender == c.respondent, "not a party");
        require(c.status != Status.Done, "closed");
        emit Evidence(id, msg.sender, contentHash);
    }

    function draw(uint256 id) external {
        Case storage c = cases[id];
        require(c.status == Status.AwaitingDraw && block.number > c.seedBlock, "not ready");
        bytes32 seed = blockhash(c.seedBlock);
        if (seed == 0) { c.seedBlock = block.number + 5; return; }

        address[] memory eligible = new address[](pool.length);
        uint256 n;
        for (uint256 i; i < pool.length; i++) {
            address j = pool[i];
            if (j != c.claimant && j != c.respondent && j != c.excluded) eligible[n++] = j;
        }
        require(n >= 3, "not enough jurors");
        delete c.jurors;
        for (uint256 k; k < 3; k++) {
            uint256 r = k + uint256(keccak256(abi.encode(seed, id, k))) % (n - k);
            (eligible[k], eligible[r]) = (eligible[r], eligible[k]);
            c.jurors.push(eligible[k]);
            _remove(eligible[k]);       // one case at a time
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
            if (c.attempt == 3) _void(id, c); else _queueDraw(c);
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

    // ---- internal ----
    function _queueDraw(Case storage c) private {
        c.status = Status.AwaitingDraw;
        c.seedBlock = block.number + 5;
        c.deadline = uint64(block.timestamp + 3 * uint256(window));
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

    function _add(address j) private { pool.push(j); slot[j] = pool.length; }

    function _remove(address j) private {
        uint256 i = slot[j] - 1;
        address last = pool[pool.length - 1];
        pool[i] = last;
        slot[last] = i + 1;
        pool.pop();
        slot[j] = 0;
    }
}
```

### contracts/Delivery.sol

```solidity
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
    mapping(uint256 => Order) private orders;

    event Ordered(uint256 indexed id, address buyer, address seller, address rider);
    event StageChanged(uint256 indexed id, Stage stage);

    constructor(TradeCore c, Jury j) { core = c; jury = j; }

    /// The buyer creates the order, so only the buyer knows the code.
    function create(address seller, address rider, uint256 price, uint256 fee,
                    uint256 sellerBond, uint256 riderBond, bytes32 codeHash, uint32 window)
        external returns (uint256 id)
    {
        require(window >= 60 && window <= 1 days, "window");
        require(riderBond >= price, "rider bond below price");
        address[] memory p = new address[](3);
        (p[0], p[1], p[2]) = (msg.sender, seller, rider);
        uint256[] memory a = new uint256[](3);
        (a[0], a[1], a[2]) = (price + fee, sellerBond, riderBond);
        id = core.open(p, a, uint64(block.timestamp + 1 days), uint64(block.timestamp + 30 days));
        orders[id] = Order(msg.sender, seller, rider, price, fee, sellerBond, riderBond,
                           codeHash, window, uint64(block.timestamp + 2 days), false, Stage.Ordered, 0);
        emit Ordered(id, msg.sender, seller, rider);
    }

    function handOver(uint256 id) external {
        Order storage o = orders[id];
        require(msg.sender == o.seller && o.stage == Stage.Ordered, "seller only");
        o.sellerReady = true;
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

    /// Buyer: "wrong goods" (after delivery). Rider: "buyer will not give the code".
    function dispute(uint256 id) external payable {
        Order storage o = orders[id];
        address other;
        address third;
        if (msg.sender == o.buyer && o.stage == Stage.Delivered) (other, third) = (o.seller, o.rider);
        else if (msg.sender == o.rider && o.stage == Stage.PickedUp) (other, third) = (o.buyer, o.seller);
        else revert("cannot dispute");
        require(block.timestamp <= o.deadline, "window closed");
        o.caseId = jury.open{value: msg.value}(msg.sender, other, third);
        _to(id, o, Stage.Disputed);
    }

    function resolve(uint256 id) external {
        Order storage o = orders[id];
        require(o.stage == Stage.Disputed, "no dispute");
        Jury.Case memory c = jury.info(o.caseId);
        require(c.status == Jury.Status.Done, "jury not done");
        bool proven = c.ruling == Jury.Ruling.Proven;
        if (c.ruling == Jury.Ruling.Void) _refundAll(id, o);
        else if (c.claimant == o.buyer) {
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
        emit StageChanged(id, s);
    }
}
```

The compile script and draft tests follow. The tests used Ganache and did not finish within two minutes; the cause was not found.

### scripts/compile.js

```js
const fs = require('fs'), path = require('path'), solc = require('solc');
const dir = path.join(__dirname, '..', 'contracts');
module.exports = function compile() {
  const sources = Object.fromEntries(fs.readdirSync(dir).map(f => [f, { content: fs.readFileSync(path.join(dir, f), 'utf8') }]));
  const out = JSON.parse(solc.compile(JSON.stringify({
    language: 'Solidity', sources,
    settings: { viaIR: true, optimizer: { enabled: true, runs: 200 }, evmVersion: 'paris',
      outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] } } }
  })));
  const errors = (out.errors || []).filter(e => e.severity === 'error');
  if (errors.length) throw new Error(errors.map(e => e.formattedMessage).join('\n'));
  (out.errors || []).forEach(e => console.warn(e.formattedMessage));
  const all = {};
  for (const file of Object.values(out.contracts))
    for (const [n, c] of Object.entries(file)) all[n] = { abi: c.abi, bytecode: '0x' + c.evm.bytecode.object, size: c.evm.deployedBytecode.object.length / 2 };
  return all;
};
```

### test/test.js

```js
const assert = require('assert');
const ganache = require('ganache');
const { ethers } = require('ethers');
const compile = require('../scripts/compile');

const E = ethers.parseEther;
const [ROCK, PAPER, SCISSORS] = [1, 2, 3];
let provider, eth, signers, core, rps, jury, delivery;
const salt = () => ethers.hexlify(ethers.randomBytes(32));
const send = async p => (await p).wait();
const fails = async (p, why) => assert.rejects(async () => send(p()), undefined, why);
const skip = async s => { await eth.request({ method: 'evm_increaseTime', params: [s] }); await eth.request({ method: 'evm_mine', params: [] }); };
const mine = async n => { for (let i = 0; i < n; i++) await eth.request({ method: 'evm_mine', params: [] }); };
const bal = who => core.balances(who.address);
const eventId = (rc, c, name) => rc.logs.map(l => { try { return c.interface.parseLog(l); } catch { return null; } }).find(e => e?.name === name).args.id;

async function deploy(art, ...args) {
  const f = new ethers.ContractFactory(art.abi, art.bytecode, signers[0]);
  const c = await f.deploy(...args); await c.waitForDeployment(); return c;
}

async function setup() {
  eth = ganache.provider({ logging: { quiet: true }, wallet: { totalAccounts: 20, defaultBalance: 1000 } });
  provider = new ethers.BrowserProvider(eth, undefined, { cacheTimeout: -1 });
  provider.pollingInterval = 20;
  signers = await Promise.all([...Array(20).keys()].map(i => provider.getSigner(i)));
  const a = compile();
  core = await deploy(a.TradeCore);
  rps = await deploy(a.RockPaperScissors, core.target);
  jury = await deploy(a.Jury, E('0.1'), E('0.3'), 3600);
  delivery = await deploy(a.Delivery, core.target, jury.target);
}

async function newGame(players, maxRounds = 3) {
  const rc = await send(rps.create(players.map(p => p.address), E('1'), 60, maxRounds));
  const id = eventId(rc, rps, 'Created');
  for (const p of players) await send(core.connect(p).fund(id, { value: E('1') }));
  await send(rps.start(id));
  return id;
}

// null move = that player stays silent
async function playRound(id, players, picks) {
  const round = (await rps.game(id)).round;
  const salts = players.map(salt);
  for (const [i, p] of players.entries()) if (picks[i])
    await send(rps.connect(p).commit(id, await rps.hashMove(id, round, p.address, picks[i], salts[i])));
  if (picks.some(x => !x)) await skip(61);
  for (const [i, p] of players.entries()) if (picks[i]) await send(rps.connect(p).reveal(id, picks[i], salts[i]));
  if (picks.some(x => !x)) await skip(61);
  await send(rps.resolve(id));
}

async function order() {
  const [buyer, seller, rider] = [signers[1], signers[2], signers[3]];
  const code = salt();
  const hash = await delivery.hashCode(code);
  const rc = await send(delivery.connect(buyer).create(seller.address, rider.address, E('2'), E('0.2'), E('1'), E('2'), hash, 600));
  const id = eventId(rc, delivery, 'Ordered');
  await send(core.connect(buyer).fund(id, { value: E('2.2') }));
  await send(core.connect(seller).fund(id, { value: E('1') }));
  await send(core.connect(rider).fund(id, { value: E('2') }));
  await send(delivery.connect(seller).handOver(id));
  await send(delivery.connect(rider).pickUp(id));
  return { id, code, buyer, seller, rider };
}

const jurorSigners = () => signers.slice(10, 17);
async function openAndSeat(id, claimant, respondent) {
  await send(delivery.connect(claimant).dispute(id, { value: E('0.3') }));
  const caseId = (await delivery.order(id)).caseId;
  await send(jury.connect(respondent).respond(caseId, { value: E('0.3') }));
  return caseId;
}
async function seat(caseId) {
  await mine(6); await send(jury.draw(caseId));
  const seated = (await jury.info(caseId)).jurors;
  return seated.map(a => jurorSigners().find(s => s.address === a));
}
async function vote(caseId, jurors, ballot) {
  const attempt = (await jury.info(caseId)).attempt;
  const salts = jurors.map(salt);
  for (const [i, j] of jurors.entries()) if (ballot[i])
    await send(jury.connect(j).commitVote(caseId, await jury.hashVote(caseId, attempt, j.address, ballot[i], salts[i])));
  if (ballot.some(x => !x)) await skip(3601);
  for (const [i, j] of jurors.entries()) if (ballot[i]) await send(jury.connect(j).revealVote(caseId, ballot[i], salts[i]));
  if (ballot.some(x => !x)) await skip(3601);
  await send(jury.tally(caseId));
}

const tests = {
  async 'RPS: winner takes the pot and can withdraw'() {
    const p = [signers[1], signers[2]];
    const id = await newGame(p);
    await playRound(id, p, [ROCK, SCISSORS]);
    assert.equal(await bal(p[0]), E('2'));
    assert.equal(await bal(p[1]), 0n);
    await send(core.connect(p[0]).withdraw());
    await fails(() => core.connect(p[0]).withdraw(), 'no double withdraw');
  },
  async 'RPS: draw replays, then winner'() {
    const p = [signers[1], signers[2]];
    const id = await newGame(p);
    await playRound(id, p, [ROCK, ROCK]);
    assert.equal((await rps.game(id)).round, 2n);
    await playRound(id, p, [PAPER, ROCK]);
    assert.equal(await bal(p[0]), E('2'));
  },
  async 'RPS: four players, knockout over rounds'() {
    const p = signers.slice(1, 5);
    const id = await newGame(p);
    await playRound(id, p, [ROCK, ROCK, SCISSORS, SCISSORS]);
    await playRound(id, p.slice(0, 2), [PAPER, ROCK]);
    assert.equal(await bal(p[0]), E('4'));
  },
  async 'RPS: max rounds reached, survivors split'() {
    const p = [signers[1], signers[2]];
    const id = await newGame(p, 1);
    await playRound(id, p, [ROCK, ROCK]);
    assert.equal(await bal(p[0]), E('1'));
    assert.equal(await bal(p[1]), E('1'));
  },
  async 'RPS: quitting does not save a loser'() {
    const p = [signers[1], signers[2]];
    const id = await newGame(p);
    await playRound(id, p, [ROCK, null]);
    assert.equal(await bal(p[0]), E('2'));
  },
  async 'RPS: copied commit and changed move are rejected'() {
    const [a, b] = [signers[1], signers[2]];
    const id = await newGame([a, b]);
    const s = salt(), h = await rps.hashMove(id, 1, a.address, ROCK, s);
    await send(rps.connect(a).commit(id, h));
    await send(rps.connect(b).commit(id, h));                    // copy
    await fails(() => rps.connect(b).reveal(id, ROCK, s), 'copy');
    await fails(() => rps.connect(a).reveal(id, PAPER, s), 'changed move');
    await fails(() => rps.connect(signers[5]).commit(id, h), 'outsider');
  },
  async 'Core: unfunded trade refunds; outsiders cannot settle'() {
    const [a, b] = [signers[1], signers[2]];
    const id = eventId(await send(rps.create([a.address, b.address], E('1'), 60, 1)), rps, 'Created');
    await send(core.connect(a).fund(id, { value: E('1') }));
    await fails(() => core.cancel(id), 'too early');
    await skip(86401);
    await send(core.cancel(id));
    assert.equal(await bal(a), E('1'));
    const id2 = await newGame([a, b]);
    await fails(() => core.settle(id2, [E('2'), 0n]), 'not module');
  },
  async 'Core: refund needs everyone to agree'() {
    const [a, b] = [signers[1], signers[2]];
    const id = await newGame([a, b]);
    await send(core.connect(a).agree(id, [E('1'), E('1')]));
    assert.equal(await bal(a), 0n);
    await send(core.connect(b).agree(id, [E('1'), E('1')]));
    assert.equal(await bal(a), E('1'));
  },
  async 'Delivery: code releases payment after objection window'() {
    const { id, code, buyer, seller, rider } = await order();
    await fails(() => delivery.connect(rider).deliver(id, salt()), 'wrong code');
    await send(delivery.connect(rider).deliver(id, code));
    await fails(() => delivery.finalize(id), 'window still open');
    await skip(601);
    await send(delivery.finalize(id));
    assert.equal(await bal(buyer), 0n);
    assert.equal(await bal(seller), E('3'));
    assert.equal(await bal(rider), E('2.2'));
  },
  async 'Delivery: rider vanishes, buyer and seller are covered'() {
    const { id, buyer, seller, rider } = await order();
    await skip(601);
    await send(delivery.claimLate(id));
    assert.equal(await bal(buyer), E('2.2'));
    assert.equal(await bal(seller), E('3'));
    assert.equal(await bal(rider), 0n);
  },
  async 'Dispute: wrong goods proven, lazy and wrong jurors pay'() {
    for (const j of jurorSigners()) await send(jury.connect(j).register({ value: E('0.1') }));
    const { id, code, buyer, seller, rider } = await order();
    await send(delivery.connect(rider).deliver(id, code));
    const caseId = await openAndSeat(id, buyer, seller);
    const j = await seat(caseId);
    await vote(caseId, j, [1, 1, 2]);
    await send(delivery.resolve(id));
    assert.equal(await bal(buyer), E('3'));
    assert.equal(await bal(seller), 0n);
    assert.equal(await bal(rider), E('2.2'), 'rider not in the fight');
    assert.equal(await jury.balances(buyer.address), E('0.3'), 'winner deposit back');
    assert.equal(await jury.balances(j[0].address), E('0.175'));
    assert.equal(await jury.balances(j[2].address), E('0.05'), 'wrong vote loses half');
  },
  async 'Dispute: silent jury is slashed and replaced'() {
    const { id, buyer, seller, rider } = await order();
    const caseId = await openAndSeat(id, rider, buyer);
    const first = await seat(caseId);
    await vote(caseId, first, [null, null, null]);
    for (const x of first) assert.equal(await jury.registered(x.address), false);
    assert.equal((await jury.info(caseId)).attempt, 1n);
    for (const x of jurorSigners()) if (!(await jury.registered(x.address))) await send(jury.connect(x).register({ value: E('0.1') }));
    await vote(caseId, await seat(caseId), [2, 2, 2]);
    await send(delivery.resolve(id));
    assert.equal(await bal(buyer), E('2.2'));
    assert.equal(await bal(seller), E('3'));
    assert.equal(await bal(rider), 0n);
  },
  async 'Dispute: no answer means the claim stands'() {
    const { id, rider, seller } = await order();
    await send(delivery.connect(rider).dispute(id, { value: E('0.3') }));
    const caseId = (await delivery.order(id)).caseId;
    await skip(3601);
    await send(jury.defaultRuling(caseId));
    await send(delivery.resolve(id));
    assert.equal(await bal(rider), E('2.2'));
    assert.equal(await bal(seller), E('3'));
  },
  async 'Accounting: contracts hold exactly what they owe'() {
    const p = signers.slice(1, 4);
    const id = await newGame(p, 1);
    await playRound(id, p, [ROCK, PAPER, SCISSORS]);   // 3 ether, 3 survivors
    let owed = 0n;
    for (const s of signers) owed += await bal(s);
    assert.equal(await provider.getBalance(core.target), owed);
    for (const x of jurorSigners()) if (await jury.registered(x.address)) await send(jury.connect(x).leave());
    let juryOwed = 0n;
    for (const s of signers) juryOwed += await jury.balances(s.address);
    assert.equal(await provider.getBalance(jury.target), juryOwed);
  },
};

(async () => {
  let failed = 0;
  for (const [name, fn] of Object.entries(tests)) {
    // fresh chain per test, except the accounting check which audits the jury tests before it
    if (!name.startsWith('Dispute: silent') && !name.startsWith('Dispute: no answer') && !name.startsWith('Accounting')) await setup();
    try { await fn(); console.log('PASS', name); }
    catch (e) { failed++; console.log('FAIL', name, '\n  ', e.shortMessage || e.message); }
  }
  console.log(`${Object.keys(tests).length - failed}/${Object.keys(tests).length} passed`);
  process.exit(failed ? 1 : 0);
})();
```
