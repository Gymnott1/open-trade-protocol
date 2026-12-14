# Open Trade Protocol: MVP

Status on 14 December 2026: the contracts are written in Solidity 0.8.26 and their tests pass on a local chain, including attack tests and randomised money checks. The contracts are on the Base Sepolia test network, where a full game of the open board has been played. Nothing is audited. Use test money only.

The contracts at these addresses are the version with git tag `testnet-v2`, the same code as in this document. The older `testnet-v1` addresses are in `deployments/84532-testnet-v1.json`.

| Contract | Address on Base Sepolia |
|---|---|
| TradeCore | [`0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4`](https://base-sepolia.blockscout.com/address/0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4) |
| RockPaperScissors | [`0x72c216E0ffE3e1132945790b58fD3A34a72F35e6`](https://base-sepolia.blockscout.com/address/0x72c216E0ffE3e1132945790b58fD3A34a72F35e6) |
| Jury | [`0x5351839280dc36A2cA3126d5930006CC4012ea3c`](https://base-sepolia.blockscout.com/address/0x5351839280dc36A2cA3126d5930006CC4012ea3c) |
| Delivery | [`0x3191369ef2607efcccb88a8Ce68fc32bb880C16e`](https://base-sepolia.blockscout.com/address/0x3191369ef2607efcccb88a8Ce68fc32bb880C16e) |
| OpenRps | [`0xbCDE6f56bf3d99ef053FbDDaeCb45403586E5219`](https://base-sepolia.blockscout.com/address/0xbCDE6f56bf3d99ef053FbDDaeCb45403586E5219) |
| Poll | [`0xeDdb0ad308d32A1d66faaA94599184be7e0C82A9`](https://base-sepolia.blockscout.com/address/0xeDdb0ad308d32A1d66faaA94599184be7e0C82A9) |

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
| Rock paper scissors, 2 to 10 players (2 only if the stake has real value) | Web app and QR codes |
| Waiting line for juries | Pairs knockout for 3 or more players |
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
| Someone never funds | A player who paid can cancel at any time before the last payment, anyone can after 24 hours. Everyone who paid is refunded |
| One cancels while the last player pays | Whichever is in the chain first counts: either the payment is refused, or the game is on |

**Three or more players: test money only.** Friends can gang up on one honest player. If that player reveals first, a friend can hide a losing move so the other friend wins, which cuts the honest player's chance from 33% to 17% with three players. The contract does not block this yet. Future work: play in pairs, knockout style, with a random bye.

**Open board (two players who never met).** On Base Sepolia. One player posts a hidden move with a stake and a 10% deposit. Anyone can claim the seat by paying the same stake, then has 30 minutes to send a move. The poster reveals within 4 or 24 hours. Whoever misses a deadline loses everything they put in. Rules, costs and known ways to cheat: [design/open-board.md](design/open-board.md).

### 4.2 Delivery

| Step | Who | Action |
|---|---|---|
| 1 | Buyer | Creates the order and keeps a new random code; only its hash is stored, and a used hash is rejected |
| 2 | All three | Fund: buyer price + fee, seller bond, rider bond (at least the price) |
| 3 | Seller, then rider | Confirm handover and pickup, within 2 days of the order |
| 4 | Buyer | Shows the code (QR) after receiving the parcel |
| 5 | Rider | Submits the code |
| 6 | Anyone | After the objection window, finalises payment |

| Problem | Result |
|---|---|
| Not everyone has paid | Anyone who paid can cancel; handover is refused until all three have paid |
| No pickup in time | Everyone refunded |
| Rider vanishes with goods | Buyer refunded, seller gets the rider bond |
| Buyer says wrong goods | Buyer against seller; rider is still paid |
| Rider says buyer withholds the code | Rider against buyer, once the rider has waited the minimum time after pickup |
| Nobody acts for 40 days | Everyone refunded, unless a dispute is open |

The order's delivery window must be at least twice the rider's minimum wait (1 hour by default, set at deployment), so the rider always has time to dispute before `claimLate` opens.

**Settling by agreement.** In any trade, everyone can call `agree` with the same split and it settles free. Each offer has a deadline chosen by the person making it. Every step in the trade (start, commit, reveal, new round, handover, pickup, delivery, dispute) cancels all pending offers, so nobody can accept an old offer after learning something new.

### 4.3 Disputes

```mermaid
stateDiagram-v2
  [*] --> AwaitingResponse: claimant deposits
  AwaitingResponse --> Done: no answer, claim stands
  AwaitingResponse --> AwaitingDraw: other side deposits
  AwaitingDraw --> Voting: called from the line, 3 jurors drawn
  AwaitingDraw --> Done: both drop it, or 7 days without a jury, void
  Voting --> Done: majority
  Voting --> AwaitingDraw: no majority, back to its place in line
  Voting --> Done: 3 failed juries, void
```

The claimant must prove the claim. Jurors answer "proven" or "not proven".

| Juror behaviour | Result |
|---|---|
| Votes with the majority | Keeps stake, shares the fees |
| Votes against it | Loses half the stake |
| Does not commit or reveal | Loses the whole stake |

**Deposit.** Each side of a delivery dispute pays 2% of the price, but at least the minimum set at deployment (0.003 ETH by default). The amount is exact, so nobody can price the other side out. The winner gets the deposit back. The loser's deposit pays the jurors. A void case returns both deposits.

| Price | Deposit for each side | Share of the price |
|---|---|---|
| 2 ETH | 0.04 ETH | 2% |
| 0.15 ETH | 0.003 ETH | 2% |
| 0.05 ETH | 0.003 ETH | 6% |
| 0.01 ETH | 0.003 ETH | 30% |

**Time to answer:** 24 hours by default, set at deployment.

**The line.** A dispute is accepted even when no jurors are free, and the order stays frozen.

- A case joins the line when the other side answers. The largest deposit goes first. Equal deposits go in the order the disputes were opened, so answering late gains nothing.
- Anyone may move the line with `draw`, and nobody chooses the case. The first call takes the next case out of the line and fixes its random seed. The second call, 6 or more blocks later, draws the jury.
- A called case can no longer be dropped, and no juror can leave until its jury is drawn. This stops people from holding a place with deposits they then take back.
- A case waits at most 7 days, then it is void. After a failed jury it returns to its own place, with whatever is left of its 7 days or 3 voting windows, whichever is longer.
- Dropped and finished cases leave the line at once. `draw` closes overdue cases it finds at the front. A draw needs at least 6 free jurors: 3 to sit, and 3 who may be people of the case. With fewer, the line waits.
- Jurors who became free after the seed was fixed cannot sit with that seed.

**Void delivery disputes**

| Situation | Result |
|---|---|
| Code was submitted | Paid as a successful delivery |
| Code was not submitted | Buyer refunded; seller gets the price from the rider's bond and the seller's bond back; rider gets the rest |

**Time limits.** The slowest possible dispute, waiting included, ends at least 2 days before the 40-day expiry. `Delivery` refuses to deploy with a jury too slow for that. While a dispute is open, `expire` is blocked; anyone can push the dispute to its end.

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

A new trade type is a new rulebook contract that calls `open` and `settle` on TradeCore, `clearOffers` at every step, and `hold` when a dispute opens. Users must check which rulebook they are funding.

## 7. Known gaps and risks

1. **Randomness is weak.** `blockhash` can be influenced, and a draw can be retried by waiting until its seed expires. Use a verifiable random source before real money.
2. **Juries can be bought, and this is the cheapest attack.** Anyone can register many wallets as jurors for a refundable stake of 0.001 ETH each. In the test, 40 wallets against 7 honest jurors won 28 of 30 false verdicts over three runs on a 2 ETH sale, with 0.04 ETH of stakes that came back (`test/flood.test.js`). More honest jurors or a larger stake only raise the price. Until this is solved, disputes do not protect trades between strangers.
3. **No appeals.** One small jury decides.
4. **No-pickup blame is not decided.** Everyone is refunded, so a seller who never ships does not yet lose the bond. A seller should not let go of the goods until the rider's `pickUp` is on chain.
5. **Agreement during a dispute** settles the trade money but leaves the jury case running. Votes revealed inside the jury do not cancel offers, so use short offer deadlines during a dispute.
6. **Flooding the line.** Fake cases with larger deposits can still push a dispute back until it is void after 7 days. Measured with jurors who use their full 2 hours, against one 2 ETH sale (`test/flood.test.js`):

   | Jurors | Juries at once | Fakes needed | Cost | Times the price |
   |---|---|---|---|---|
   | 7 | 1 | 84 | 3.36 ETH | 1.68 |
   | 12 | 3 | 252 | 10.08 ETH | 5.04 |
   | 20 | 5 | 420 | 16.8 ETH | 8.4 |

   A seller who cheats keeps the price and the bond, so with 7 jurors a flood pays whenever the bond is more than about 0.7 times the price. Other ways it still pays:
   - One flood covers every dispute with the same or a smaller deposit, so cheating several buyers at once, or splitting one sale into parts, makes it cheaper per sale.
   - An attacker who owns jurors pays less.
   - Small trades are served last. In a busy week they may become void without any attack.
7. **The court can run out of jurors.** It needs 6 free ones, and a juror in the minority or silent loses the place until they register again. With 7 jurors, one absent jury or two split juries stop it. In the test, two unclear fakes for 0.08 ETH did this, and a 2 ETH dispute became void. Do not rely on disputes with fewer than about 20 active jurors.
8. **Juror draw cost grows with the pool,** by about 5,300 gas per juror, and each juror takes one case at a time.
9. **Friends can gang up in games of 3 or more.** See 4.1.
10. **Games can be started while a friend is offline** once all have paid. Losing your secret means forfeiting.
11. **Expiry** refunds everyone, after 30 days for games and 40 for deliveries. A winner who never calls `resolve` or `finalize` loses the win.
12. **Void cases can hurt the honest side.** An honest rider pays the price if the buyer withholds the code and no jury decides.
13. **A rulebook can block expiry** by holding a trade. Users must trust the rulebook they fund; `agree` still works.
14. **No audit.** Treat all code as experimental.

## 8. Tools

| Need | Tool |
|---|---|
| Contracts | Solidity 0.8.26 (viaIR, optimiser on) |
| Build and test | Hardhat 3 |
| Client | Node.js, ethers v6 |
| Wallet | MetaMask or any EVM wallet |
| Testnet | Base Sepolia (chain id 84532) |
| Later | Chainlink VRF, IPFS, React, OpenZeppelin, a static analyser such as Slither |

## 9. Roadmap

| Phase | Done when |
|---|---|
| 1. Contracts and tests (done) | All tests pass, including attacks and money accounting |
| 2. Command line (done) | Two friends finish a game on a local chain |
| 3. Testnet (done) | The same game runs on Base Sepolia |
| 4. Web app | Play from a phone browser |
| 5. Hardening | Verifiable randomness, appeals, pairs knockout for 3 or more players, simulation of cheaters, outside audit |

## 10. Legal check before real money

This is not legal advice. In Kenya, the [gambling conduct regulations 2026](https://gra.go.ke/wp-content/uploads/2026/03/18.03.26-GRA-THE-GAMBLING-CONTROL-CONDUCT-OF-GAMBLING-OPERATIONS-REGULATIONS-2026.pdf) (the version found may be a draft) prohibit virtual assets for gambling without approval. Crypto businesses such as custodial wallets and payment processors [need a licence](https://itweb.africa/article/kenya-enforces-mandatory-crypto-licensing/DZQ587V8WxkqzXy2). Ask a lawyer.

## Appendix: code

The code below is copied from the repository by `npm run docs`, and a test checks that it matches.

### contracts/TradeCore.sol

```solidity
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
```

### contracts/RockPaperScissors.sol

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import "./TradeCore.sol";

/// Rulebook for 2-10 players. Moves: 1 rock, 2 paper, 3 scissors.
/// Use 2 players only when the stake has real value: with 3 or more, friends can gang up
/// on an honest player (see "KNOWN GAP" in test/attacks.test.js). Future work: a knockout of pairs.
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
        core.clearOffers(id);
    }

    function reveal(uint256 id, uint8 move, bytes32 salt) external {
        Game storage g = games[id];
        require(g.round > 0 && !g.done && block.timestamp <= g.revealBy, "not reveal phase");
        require(block.timestamp > g.commitBy || _allCommitted(id, g), "others still committing");
        require(alive[id][msg.sender], "not in game");
        require(move >= 1 && move <= 3, "bad move");
        require(commits[id][g.round][msg.sender] == hashMove(id, g.round, msg.sender, move, salt), "hash mismatch");
        moves[id][g.round][msg.sender] = move;
        core.clearOffers(id);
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
        core.clearOffers(id);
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

### contracts/Poll.sol

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;

/// One question, one vote per wallet, no money. Nobody can change, close or reset it.
/// It counts wallets and not people: anyone can make more wallets.
contract Poll {
    string public constant QUESTION =
        "Trade directly with strangers: code holds the money, and randomly picked users who stake money settle disputes. "
        "No company or government controls the code. Laws still apply to users, "
        "and mistakes may be impossible to reverse. Do you like this idea?";
    uint256 public yes;
    uint256 public no;
    mapping(address => bool) public voted;

    event Voted(address indexed voter, bool likes);

    function vote(bool likes) external {
        require(!voted[msg.sender], "already voted");
        voted[msg.sender] = true;
        if (likes) yes++; else no++;
        emit Voted(msg.sender, likes);
    }
}
```

### contracts/OpenRps.sol

```solidity
// SPDX-License-Identifier: MIT
pragma solidity 0.8.26;
import "./TradeCore.sol";

/// Rock paper scissors on an open board. Moves: 1 rock, 2 paper, 3 scissors.
///  1. The poster pays a stake and a 10% deposit and stores a fingerprint of a hidden move.
///  2. Anyone pays the same stake to claim the seat. The claim shows no move, so the poster learns nothing by seeing it.
///  3. The taker sends the move within 30 minutes, or the poster gets everything.
///  4. The poster reveals within the window, or the taker gets everything.
contract OpenRps is IOpenRulebook {
    struct Game {
        address taker;
        uint32 window;          // seconds the poster has to reveal
        uint8 move;             // the taker's; 0 until it is sent
        uint8 shown;            // the poster's once revealed; 4 if a player missed the deadline
        uint64 due;             // the taker's deadline first, then the poster's
        uint64 claimedIn;       // block of the claim
        uint64 postedIn;        // block of the post, where its event can be found
        bytes32 fingerprint;
    }

    /// One line of the board.
    struct Entry {
        uint256 id;
        TradeCore.State state;
        address poster;
        address taker;
        uint256 stake;
        uint32 window;
        uint64 takeBy;
        uint8 move;
        uint8 shown;
        uint64 due;
        uint64 postedIn;
        bytes32 fingerprint;
    }

    uint256 public constant MIN_STAKE = 0.0001 ether;
    uint256 public constant MOVE_TIME = 30 minutes;

    TradeCore public immutable core;
    mapping(uint256 => Game) private games;
    mapping(address => mapping(bytes32 => bool)) public used; // per poster, so nobody can use up another's fingerprint

    /// `label` is any public number. A wallet can use it to work out the secret again.
    event Challenge(uint256 indexed id, address indexed poster, uint256 stake, uint32 window, bytes32 fingerprint, bytes32 label);
    event Claimed(uint256 indexed id, address indexed taker, uint64 moveBy);
    event Moved(uint256 indexed id, uint8 move, uint64 revealBy);
    event Revealed(uint256 indexed id, uint8 move);
    event Missed(uint256 indexed id, address who); // this player missed the deadline

    constructor(TradeCore c) { core = c; }

    /// Contains the poster, so a copy is useless to anyone else, and the window, so a claim names the exact terms.
    function fingerprint(address poster, uint32 window, uint8 move, bytes32 secret) public view returns (bytes32) {
        return keccak256(abi.encode(address(this), block.chainid, poster, window, move, secret));
    }

    function onPost(uint256 id, address poster, uint256 paid, uint256 stake, bytes calldata data)
        external returns (uint64 takeBy, uint64 expiry)
    {
        require(msg.sender == address(core), "only core");
        (uint32 window, bytes32 print, bytes32 label) = abi.decode(data, (uint32, bytes32, bytes32));
        require(window == 4 hours || window == 24 hours, "4 or 24 hours");
        require(stake >= MIN_STAKE, "stake too small");
        require(paid == stake + stake / 10, "stake plus 10% deposit");
        // The same fingerprint twice would mean the same secret twice: revealing one game gives away the other.
        require(print != 0 && !used[poster][print], "fingerprint used");
        used[poster][print] = true;
        Game storage g = games[id];
        g.window = window;
        g.fingerprint = print;
        g.postedIn = uint64(block.number);
        takeBy = uint64(block.timestamp + (window == 4 hours ? 4 hours : 7 days));
        expiry = takeBy + 30 days;
        emit Challenge(id, poster, stake, window, print, label);
    }

    function onTake(uint256 id, address taker, bytes calldata data) external {
        require(msg.sender == address(core), "only core");
        Game storage g = games[id];
        require(abi.decode(data, (bytes32)) == g.fingerprint, "not this challenge");
        g.taker = taker;
        g.due = uint64(block.timestamp + MOVE_TIME);
        g.claimedIn = uint64(block.number);
        emit Claimed(id, taker, g.due);
    }

    /// The taker's move. Never in the block of the claim: a wallet that sends both together would show
    /// the move before the seat is taken, and the poster could still cancel.
    function play(uint256 id, uint8 move) external {
        Game storage g = games[id];
        require(msg.sender == g.taker && g.move == 0, "not your move");
        require(block.number > g.claimedIn, "claim first");
        require(block.timestamp <= g.due, "too late to move");
        require(core.isActive(id), "not active");
        require(move >= 1 && move <= 3, "bad move");
        g.move = move;
        g.due = uint64(block.timestamp + g.window);
        core.clearOffers(id); // the poster now knows the result, so earlier offers to split no longer count
        emit Moved(id, move, g.due);
    }

    /// Anyone who knows the secret may send it. It decides nothing: only the true move fits the fingerprint,
    /// and the money goes to the players.
    function reveal(uint256 id, uint8 move, bytes32 secret) external {
        Game storage g = games[id];
        require(g.move != 0 && core.isActive(id), "nothing to reveal");
        require(block.timestamp <= g.due, "too late to reveal");
        require(move >= 1 && move <= 3, "bad move");
        TradeCore.Trade memory t = core.info(id);
        require(fingerprint(t.parties[0], g.window, move, secret) == g.fingerprint, "does not fit");
        uint256 result = (move + 3 - g.move) % 3; // 0 draw, 1 the poster wins, 2 the taker wins
        uint256 stake = t.amounts[1];
        g.shown = move;
        emit Revealed(id, move);
        _split(id, result == 0 ? stake : result == 1 ? 0 : 2 * stake, t.pot);
    }

    /// Someone missed the deadline: the other player gets everything. Anyone may call.
    function finish(uint256 id) external {
        Game storage g = games[id];
        require(g.taker != address(0) && block.timestamp > g.due, "not yet");
        require(core.isActive(id), "not active");
        TradeCore.Trade memory t = core.info(id);
        g.shown = 4;
        emit Missed(id, g.move == 0 ? g.taker : t.parties[0]);
        _split(id, g.move == 0 ? 0 : t.pot, t.pot);
    }

    function game(uint256 id) external view returns (Game memory) { return games[id]; }

    /// The newest challenges with a number below `before` (0: from the top), at most `count`. Free to read, no server needed.
    function page(uint256 before, uint256 count) external view returns (Entry[] memory list) {
        list = new Entry[](count);
        uint256 found;
        for (uint256 id = before == 0 ? core.nextId() : before; id > 1 && found < count; ) {
            Game storage g = games[--id];
            if (g.fingerprint == 0) continue; // another kind of trade
            TradeCore.Trade memory t = core.info(id);
            list[found++] = Entry(id, t.state, t.parties[0], t.parties[1], t.amounts[1], g.window, t.fundBy, g.move, g.shown, g.due, g.postedIn, g.fingerprint);
        }
        assembly { mstore(list, found) }
    }

    function _split(uint256 id, uint256 toTaker, uint256 pot) private {
        uint256[] memory shares = new uint256[](2);
        (shares[0], shares[1]) = (pot - toTaker, toTaker);
        core.settle(id, shares);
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

    uint256 public constant MIN_FREE = 6;     // 3 to sit, and 3 who may be people of the case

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
    event Withdrawn(address indexed who, uint256 amount);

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

    /// The case that will be called next: the largest deposit, then the dispute that was opened first,
    /// whenever it was answered. 0 if none can be called now, because fewer than 6 jurors are free or
    /// because draw() first has to close an overdue case.
    function nextCase() external view returns (uint256) {
        if (line.length == 0 || pool.length < MIN_FREE) return 0;
        uint256 id = _idAt(0);
        return block.timestamp > cases[id].deadline ? 0 : id;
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
            if (closed > 0 && (line.length == 0 || pool.length < MIN_FREE)) return;
            require(line.length > 0, "nothing to draw");
            require(pool.length >= MIN_FREE, "needs 6 free jurors");
            id = _idAt(0);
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
        // MIN_FREE jurors were free when the case was called and none can have left since. At most 3 are
        // its own people, so 3 others are always found.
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
        emit Withdrawn(msg.sender, amount);
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "send failed");
    }

    function info(uint256 id) external view returns (Case memory) { return cases[id]; }

    function freeJurors() external view returns (uint256) { return pool.length; }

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
```

### hardhat.config.js

```js
import { defineConfig } from "hardhat/config";
import toolbox from "@nomicfoundation/hardhat-toolbox-mocha-ethers";

const solidity = {
  version: "0.8.26",
  settings: {
    viaIR: true,
    optimizer: { enabled: true, runs: 200 },
    evmVersion: "paris",
  },
};

export default defineConfig({
  plugins: [toolbox],
  networks: {
    // Only used to check source code on the explorer. The scripts in scripts/ connect by themselves.
    baseSepolia: { type: "http", chainType: "op", chainId: 84532, url: "https://sepolia.base.org" },
  },
  // Public deployments and verification use "production". If it is left out, Hardhat fills it in
  // without the settings above, and the deployed code is not the code that was tested.
  solidity: { profiles: { default: solidity, production: { ...solidity, isolated: true } } },
});
```

### Other files

These are part of the repository and not repeated here.

| File | Purpose |
|---|---|
| `scripts/deploy.js` | Deploys the contracts and records their addresses in `deployments/` |
| `scripts/play.js` | The command line game: `new`, `join`, `start`, `commit`, `reveal`, `resolve`, `status`, `withdraw` |
| `scripts/wallet.js` | Makes a test-only wallet in `.env` |
| `scripts/verify.js` | Publishes the source code of the testnet contracts |
| `scripts/testnet-game.js` | Plays one full game on Base Sepolia |
| `PLAY.md` | How to play with a friend on Base Sepolia |
| `scripts/sync-docs.js` | Keeps this appendix equal to the code (`npm run docs`) |
| `lib/chain.js`, `lib/secrets.js` | Connection, test-network check, secret storage |
| `test/` | `mvp` basics, `flaws` fixed bugs, `queue` jury line, `offers` agreements, `attacks`, `cancel` early refunds and events, `deposit` dispute deposits, `flood` fake cases, `fuzz` randomised, `cli` whole games |
| `contracts/mocks/Puppet.sol` | Attacker contract used only by the tests |
