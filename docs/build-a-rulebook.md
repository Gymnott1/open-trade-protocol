<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Build a rulebook

A rulebook is one contract with the rules of one kind of trade. `TradeCore` holds the money, so your contract never touches it.

The example is [JobEscrow.sol](../examples/job-escrow/JobEscrow.sol): a client pays for a job, a worker puts up a bond. It's under 120 lines, and **an example only: not deployed, not audited**.

## Run it

```bash
npm ci
npm run test:examples
```

## What TradeCore and your rulebook do

```mermaid
sequenceDiagram
  participant A as Client
  participant C as TradeCore
  participant R as Your rulebook
  participant B as Worker
  A->>C: post(rulebook, bond, data), pays the price
  C->>R: onPost(id, client, price, bond, data)
  R-->>C: takeBy and expiry
  B->>C: take(id, rulebook, data), pays the bond
  C->>R: onTake(id, worker, data)
  B->>R: your steps, such as deliver
  R->>C: clearOffers(id)
  A->>R: your steps, such as approve
  R->>C: settle(id, shares)
  B->>C: withdraw()
```

## Step by step

**1. Implement the two functions TradeCore calls.** Refuse every other caller. `data` is yours: put any terms in it.

```solidity
contract JobEscrow is IOpenRulebook {
    function onPost(uint256 id, address client, uint256 price, uint256 bond, bytes calldata data)
        external returns (uint64 takeBy, uint64 expiry) {
        require(msg.sender == address(core), "only core");
        // check the terms, remember them, answer with the two times
    }
    function onTake(uint256 id, address worker, bytes calldata data) external {
        require(msg.sender == address(core), "only core");
        // start the first deadline
    }
}
```

**2. Check all terms in `onPost`.** It's the only moment you can refuse them. Both amounts must be above zero, so the taker always puts something in.

**3. Choose `expiry` after your last possible deadline, with time to spare.** After it, `expire` gives both people their own money back. If it comes too early, a loser simply waits for it.

**4. Let the taker name the terms in `onTake`.** The example compares a hash. Otherwise someone can pay for a trade they never read.

**5. Give every step a deadline, and every missed deadline a result.** Let anyone call the function that ends it. A trade that needs a missing person is stuck.

**6. Call `core.clearOffers(id)` whenever someone learns something new.** People can agree on a split at any time with `core.agree`. An old offer must not count after the facts changed.

**7. End with one `core.settle(id, shares)`.** Shares must add up to the whole pot, in the order of the parties: poster first, taker second. Change your own state before you call it.

**8. If a person has to judge, call `core.hold(id)` first.** It blocks `expire`, so only do this if anyone can push the dispute to its end. [Delivery.sol](../contracts/Delivery.sol) shows this with the jury.

## What TradeCore does for you

- Only the two people who paid can receive money, and the whole pot is always paid out.
- A trade settles once. A second `settle` fails.
- Refunds before someone takes it, agreement between the two, and withdrawals.

## What it can't do for you

- **It can't make your rules fair.** It splits as you say.
- **It can't see the outside world.** It doesn't know if a logo is any good.
- One free seat, exact amounts, ETH only. For people known in advance use `open` and `fund`, with 2 to 10 people: see [RockPaperScissors.sol](../contracts/RockPaperScissors.sol).

## What cheating costs in the example

Write this table for your own rulebook, with a test for each line. These are in [JobEscrow.test.js](../examples/job-escrow/JobEscrow.test.js).

| Cheat | Cost | Does it pay? |
|---|---|---|
| Client rejects good work | A fee | **Yes.** Gets half the price back, and has seen the work |
| Worker hands in rubbish | A fee | **Yes.** Gets half the price, or all of it if the client doesn't look in time |
| Worker takes the job and does nothing | The whole bond, at least 10% of the price | No |
| Client rejects after the review time | | Impossible |
| Accepting a refund offer from before the work was handed in | | Impossible |

**The honest conclusion:** this example only suits small jobs between people who want to work together again. A contract can't tell good work from bad. A jury could, but today's jury can be bought ([security.md](security.md)).

An honest client locks the price for as long as the job and the review last. An honest worker locks the bond for the same time. Both pay network fees.

## Before you offer it to others

- Test every deadline at its last second and one second later.
- Test calls from strangers, in the wrong order, and twice.
- Check that money in equals money out for every ending.
- Say plainly which cheats still pay.
- Get an audit before real money.
