<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Security

**No audit has been done. Test network only. Never use real money.**

The contracts can't be paused, repaired or upgraded, by anyone. That removes one kind of risk, an owner who steals, and adds another: a bug stays.

## Before real money

1. **Audit** by an outside firm. Not done.
2. **Legal review** of games for stakes, escrow and juries. Not done.
3. **Randomness** that nobody can influence, for drawing juries. Not built: today it's `blockhash`.
4. **Jury buying.** Not solved: see below.

## What cheating costs on the open board

S is the stake. Fees are calculated at 0.006 gwei, the price on Base Sepolia on 14 December 2026. The tests named here are in [board.test.js](../test/board.test.js).

| Attack | Cost to the attacker | Does it pay? | Tested |
|---|---|---|---|
| Cancel or dodge after seeing the taker's move | Fee | No. The claim shows no move, and after it nothing can be undone | Yes |
| Change the move, or copy a fingerprint | Fee, or 1.1 S | No. It doesn't fit | Yes |
| Claim and never move | **S** | No. The poster gains S | Yes |
| Lose and refuse to reveal | 0.1 S | No. The taker waits for the window, then gets everything | Yes |
| **Claim from posters who forget to come back** | Fee, S locked | **Yes.** Gains 1.1 S for each one who forgets. At S = 0.001 it pays if 1 in 900 forgets | Yes, as KNOWN GAP |
| **Hold back a taker's move for 30 minutes** | Needs control of the taker's connection or wallet provider | **Yes.** The poster gains S | Yes, as KNOWN GAP |
| **Play against people with habits** | Fee | **Yes.** Against someone who plays rock 40% of the time, about 10% of S per game. Against random moves, nothing | Partly |
| Get the backup signature with a fake site | A convincing site | **Yes.** Opens that player's hidden moves. It can't move money out of their wallet | No |
| Fake wins and rankings | 0.0000038 ETH per game | Takes nobody's money. Makes rankings worthless | Yes, as KNOWN GAP |
| Flood the list | About 0.011 ETH in fees for 5,000 posts | Takes nobody's money. Hides real challenges | Calculated |

**Cheapest foul play left:** waiting for posters who forget. Reminders and a 24-hour window help. Nothing in the contract can, because it can't tell someone asleep from someone who refuses to reveal.

**Accidents cost as much as attacks.** A player loses the stake if the phone loses its connection, the wallet runs out of ETH for fees, or Base stops for longer than the deadline. Base stopped for 33 minutes in [August 2025](https://www.theblock.co/post/365732/base-network-sequencer-failure), longer than the 30 minutes a taker has.

## Juries

They concern `Delivery`, not the open board.

| Weakness | Numbers from [flood.test.js](../test/flood.test.js) |
|---|---|
| **They can be bought. This is the cheapest attack in the project** | 40 wallets of one attacker against 7 honest jurors won 28 of 30 false cases on a sale of 2 ETH. The stakes were 0.04 ETH, and they came back |
| **Randomness is weak** | `blockhash` can be influenced by whoever makes blocks. A draw can also be tried again by waiting until its seed is too old |
| A dispute can be pushed back until it's void after 7 days | With 7 jurors: 84 fake cases, 3.36 ETH |
| The court can close | It needs 6 free jurors. With 7, two split juries stop it, for 0.08 ETH |
| No appeal | One jury of 3 decides |
| **No juror has registered on Base Sepolia** (15 December 2026) | Every answered dispute there would end void |

**Conclusion:** disputes don't protect strangers today.

## Other known weaknesses

| Weakness | Consequence |
|---|---|
| Friends can gang up in private games of 3 or more | With three players, the honest one wins 17% instead of 33%. Use 2 players |
| A rulebook decides how a pot is split | Anyone can write an unfair one. It can't pay outsiders, but check which one you pay into |
| A rulebook can hold a trade and block the safety exit | Money can be stuck until both agree |
| Seller never ships, in `Delivery` | Everyone is refunded, and the seller keeps the bond |
| Agreeing during a dispute | Pays out the trade, but the jury case goes on |
| Everything on the chain is public for good | Wallets, stakes and moves can be linked. This is pseudonymous, not anonymous |
| Network servers and relays | See IP addresses, and can show wrong lists |
| The website host | A changed site could steal hidden moves. GitHub Pages also can't stop other sites from showing ours in a frame |

The full list with reasons: [MVP.md](../MVP.md), part 7, and [open-board.md](../design/open-board.md), parts 6 and 8. Bots and floods: [scale-and-bots.md](../design/scale-and-bots.md).

## What has been checked

- 184 contract tests, with attacks, hostile contracts, and random games compared with a model.
- 13 bugs planted on purpose in a copy. The tests found all 13.
- Static analysis with Slither 0.11.6: nothing of high importance.
- The published source on Blockscout matches all six deployed contracts.

These were run on 15 December 2026. They are the authors' own checks and **don't replace an audit**.

## Rules the contracts keep

- A pot is only ever split among the people who paid in, and always completely.
- No owner, no admin key, no pause, no upgrade.
- State changes before money moves, and people collect their own money.

## Report a weakness

See [CONTRIBUTING.md](../CONTRIBUTING.md#report-a-weakness).
