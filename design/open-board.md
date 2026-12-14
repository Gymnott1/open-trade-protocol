# Open board: contract design

Built in step 3, on the local chain only: `contracts/OpenRps.sol`, plus two new actions in `contracts/TradeCore.sol`. Not deployed.

**In one sentence:** a poster locks a stake, a deposit and a hidden move; the first taker pays to claim the seat and then sends a move; the poster reveals, and the pot is split between those two people.

Gas was measured on the local chain. Fees use 0.006 gwei, the price on Base Sepolia on 14 December 2026, and leave out Base's small extra charge for storing data on Ethereum.

## 1. How a challenge runs

| Step | Who | Deadline | What happens |
|---|---|---|---|
| Post | Poster | | Pays stake + 10% deposit, stores a fingerprint (hash) of the move, picks a window of 4 or 24 hours |
| Cancel | Poster | Until someone claims | Everything comes back |
| Claim | Anyone | 4 hours or 7 days after posting | Pays the same stake. **Shows no move.** From now on nobody can cancel or claim |
| Move | Taker | 5 minutes after the claim | The move becomes public. The poster's window starts now |
| Reveal | Anyone holding the secret | 4 or 24 hours after the move | The contract checks the fingerprint and divides the pot |
| Finish | Anyone | After a missed deadline | The player who was on time gets the whole pot |
| Collect | Each player | Any time | Takes out their money. One call collects many games |

A challenge nobody claimed in time can be refunded by anyone, always to the poster.

### Who gets what

Stake S = 0.001, deposit D = 0.0001. The pot is always 2S + D = 0.0021.

| Result | Poster gets | Taker gets |
|---|---|---|
| Poster wins | 0.0021 | 0 |
| Taker wins | 0.0001 | 0.0020 |
| Draw | 0.0011 | 0.0010 |
| Taker never moves | 0.0021, without revealing | 0 |
| Poster never reveals | 0 | 0.0021 |
| Cancelled or never claimed | 0.0011 | not involved |

Every row adds up to what was paid in, and only to people who paid in.

### Rules that settle the edge cases

- **Cancel against claim:** whichever is included first counts, the other one fails. A taker who comes second keeps the stake and pays only the fee.
- **Deadlines include their last second.** Finishing starts one second later, so no moment belongs to both players or to neither.
- **No move in the same block as the claim.** See part 6.
- **Offers to split the pot that were made before the move stop counting** when the move arrives. Otherwise a poster who now knows they lost could accept an old refund offer.
- **Nothing can be revealed before the taker's move.**
- **An invalid hidden move** (for example "4") can never be revealed, so that poster loses by deadline.
- **The same fingerprint twice** is refused. A double click could otherwise post two challenges with one secret. This is counted per poster, because otherwise a stranger could copy a waiting post and block it.
- **The claim names the exact challenge and rulebook.** If the chain reorders and that number now belongs to something else, the claim fails.
- **Collecting is separate from revealing.** Otherwise a taker who refuses money could block the reveal and win by deadline.

## 2. The contracts

**TradeCore has an open seat.** Two new actions: post and take (the claim). Players pay TradeCore directly, never the rulebook. TradeCore writes down who paid and then tells the rulebook. The only two parties are the two addresses the money came from, so even a bad rulebook cannot send the pot to anyone else.

**The rulebook sets the closing time and the safety exit,** not the poster. A poster could otherwise choose an exit so short that a lost game turns into a refund.

**Reading the board needs no server and no event search.** The contract returns the newest 100 challenges, then the 100 before that. Reading is free.

### Other trades later

| | Game | Selling shoes |
|---|---|---|
| Poster locks | Stake + reveal deposit | Seller's good-faith deposit |
| Terms | Hidden move, window | Fingerprint of the description, delivery time |
| Taker locks | The same stake | The price |
| Rulebook decides | Who won | Delivered, refunded, or sent to the jury |

Limits: exactly one open seat, exact amounts, no bidding, ETH only. Delivery with a rider needs a second seat and is not covered.

**This needs new contracts.** The ones on Base Sepolia cannot be changed.

## 3. The reveal deposit: 10%, smallest stake 0.0001

The poster learns the result first. One who won or drew gains by revealing. One who lost has nothing left to gain, and without a deposit could make the taker wait the full window for free.

At the smallest stake the deposit is 0.00001, **14.7 times the fee for revealing**. If fees rise more than that, a losing poster at the smallest stake no longer gains by revealing. The taker is still paid, only later. Nobody can adjust the number, because there is no owner.

**What it costs an honest poster:** no money if they reveal, and no extra transaction. 10% more is locked. If they miss the deadline they lose 1.1 stakes instead of 1, even if they had won.

## 4. Letting anyone with the secret reveal

**Safe after the taker's move. Dangerous before.**

After the move, only the true move fits the fingerprint, so a helper cannot change the result. The money goes to the two players, never to the helper. Someone who copies a waiting reveal and gets in first only costs the poster a fee.

**Before that, the secret is worth the stake.** Whoever has it can claim the challenge and play the winning move. So the contract refuses early reveals, and the site never sends the secret anywhere. This helps a second device of your own. It does not give you a safe "reveal for me while I sleep" service.

A refused early reveal still shows the secret to whoever sees the transaction. The site must never send one.

## 5. Getting the secret back from the wallet (step 4)

The secret must be a long random number. With a weak one, the taker tries all three moves and sees which fits.

**Proposal:** the wallet signs one fixed message, once per device. Each challenge also gets a random public label, which the contract publishes. Secret = hash(signature, label). On another device, the same wallet signs the same message, the site reads the label from the chain and tries the three moves. The secret is also saved in the browser, so this is only the backup. The contract does not know or care how the secret was made.

It only works if the wallet gives the *same* signature every time. The Ethereum standard for such messages does not promise that: normal signatures contain a random number, and [RFC 6979](https://www.rfc-editor.org/rfc/rfc6979) describes how to avoid it.

| Where it fails | What happens | What the site does |
|---|---|---|
| Wallets that sign differently each time (passkey wallets, shared-key wallets) | Wrong secret, deadline missed | Asks for the signature twice on first use. If they differ: no wallet backup, the player saves a backup code instead |
| Smart accounts that change their keys | Old secret cannot be rebuilt | Treated the same: backup code |
| Wallet updated to sign in another way between post and reveal | Backup fails | Nothing. The copy in the browser still works |
| **A fake site asks for the same signature** | **It learns the secrets of all your open challenges and can claim them and win. Your wallet itself is safe** | The message says in plain words what it opens. A wallet cannot stop this |
| Lost or different wallet | No secret | Nothing can help |

No real wallet has been tested yet.

## 6. What cheating costs

Every row with a test is marked ✔ and runs in `test/board.test.js`.

| Attack | Cost to the cheater | Result |
|---|---|---|
| ✔ Dodge a losing take by cancelling | Fee | **Gains nothing.** The claim is the same whatever the taker will play, and after it nothing can be undone |
| ✔ Dodge by claiming it with a second wallet | Fee | **Gains nothing**, for the same reason |
| ✔ Change the move, or use another secret | Fee | Impossible: the fingerprint does not fit |
| ✔ Copy someone's fingerprint | Stake + deposit | Useless: it contains the poster's address |
| ✔ Claim and never move | **The whole stake** | The poster waits 5 minutes and gains a stake |
| Lose and refuse to reveal | Deposit (10%) | The taker waits for the window, then gets everything |
| Wait until the last minute to reveal | **Nothing** | **Works.** The taker's stake is locked for up to the whole window |
| ✔ Play against yourself | 0.0000037 in fees | **Works.** Fake games and fake leaderboard wins. A second wallet is free |
| ✔ Fill the board with 1,000 challenges | 0.11 locked and refundable, 0.0023 in fees | **Works for a while:** newest-first buries the others. The site will show at most 3 per wallet. Many wallets get around it |
| Bots that claim everything | Fee | No edge against a random move. A small edge against people who favour one |

**How the dodging test works.** It plays all nine pairs of moves against the strongest possible cheater: one who sees every waiting transaction and always gets in first. In the one-transaction design we rejected, that cheater gains 3 stakes in 9 games, both ways. In the new design the gain is exactly 0. When the move itself is waiting, the cheater also tries cancel, claim, move, finish, exit and settle, all ahead of the taker. All fail.

### New attacks the two steps create

1. **Holding back the taker's move. This one profits.** If the move does not arrive within 5 minutes, the poster gains the whole stake. A wallet's network provider working with a poster could drop it on purpose. The taker can send it again through another provider, if they notice.
   - Filling Base's blocks for 5 minutes instead would cost at least 0.9 ETH, and more because fees rise with every full block. Not worth it at the stakes the site offers.
2. **An honest taker can lose a whole stake by accident:** the second approval is missed, the wallet has no money left for the second fee, the phone loses its connection, or Base stops. Base stopped for 33 minutes in [August 2025](https://www.theblock.co/post/365732/base-network-sequencer-failure), and for about 116 and 20 minutes in [June 2026](https://cointelegraph.com/news/base-post-mortem-reveals-sequencer-bug-behind-back-to-back-outages).
3. **Sending claim and move together brings dodging back.** Some wallets can bundle transactions. The contract refuses a move in the block of the claim, so a bundle fails as a whole and the taker keeps the stake. But two separate transactions sent quickly one after the other are still both visible while they wait. The site must wait until the claim is in a block before asking for the move.
4. **Choosing your opponent.** A waiting claim shows the taker's address. If that address always plays rock, a poster who hid scissors can cancel in time. The test shows a gain of 1 stake in 3 games against such a player, and none against a random one. The site will offer "choose for me".

**Recommendation: 30 minutes instead of 5 for the move.** The taker learns nothing while waiting, so a longer time gives a cheater nothing. The poster waits longer only when the taker fails, and is paid a whole stake for it. It would make points 1 and 2 much rarer.

### The cheapest foul play left: hunting sleeping posters

Claim 4-hour challenges at night and hope the poster does not return. When the poster does, it was a fair game. When not, the taker gains 1.1 stakes. At a stake of 0.001 this pays if more than about 1 poster in 900 forgets. Challenges that close after 4 hours limit it, and 24 hours is the default on the site.

## 7. What an honest user pays

| | Poster | Taker |
|---|---|---|
| Fees, whole game | 0.0000028 | 0.0000012 |
| Locked | 1.1 stakes while open, plus up to 5 minutes and the window | 1 stake, up to 5 minutes and the window |
| Time | **Must come back within the window** | **Must stay for the second step**, and come back to collect |
| Approvals in the wallet | Post, reveal, collect | Claim, move, collect |

| Step | Gas |
|---|---|
| Post | 331,554 |
| Claim | 106,561 |
| Move | 63,342 |
| Reveal | 113,186 |
| Finish | 72,415 |
| Cancel | 49,990 |
| Collect | 29,892 |

There is no server, so nobody can send the poster a message that their challenge was claimed. The site can only alert them while it is open.

## 8. What can still go wrong

- **Safety exit:** 30 days after a challenge closes for claims, anyone can return both payments if the game was never finished. A player whose opponent missed a deadline must finish before then. Anyone can do it for them.
- **Offers to split** still exist for every trade. After the move the poster knows the result and the taker does not, so a poster who lost could offer "let's both take our money back". The site will not show such offers.
- **Foreign rulebooks:** anyone can write one that always favours the poster. It can only divide that pot, but the taker would still lose. The site shows only our own.
- **Windows and outages:** a 4-hour window survives every Base outage listed above. A longer one could still cost an honest poster the game.
- **Bugs:** nobody can pause or repair the contracts. That is the price of having no owner. They have not been audited.
