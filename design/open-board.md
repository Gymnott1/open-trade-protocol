# Open board: contract design

Built in steps 3 and 4: `contracts/OpenRps.sol`, plus two new actions in `contracts/TradeCore.sol`. On Base Sepolia since 14 December 2026 (git tag `testnet-v2`).

**In one sentence:** a poster locks a stake, a deposit and a hidden move; the first taker pays to claim the seat and then sends a move; the poster reveals, and the pot is split between those two people.

Gas was measured on the local chain. Fees use 0.006 gwei, the price on Base Sepolia on 14 December 2026, and leave out Base's small extra charge for storing data on Ethereum.

## 1. How a challenge runs

| Step | Who | Deadline | What happens |
|---|---|---|---|
| Post | Poster | | Pays stake + 10% deposit, stores a fingerprint (hash) of the move, picks a window of 4 or 24 hours |
| Cancel | Poster | Until someone claims | Everything comes back |
| Claim | Anyone | 4 hours or 7 days after posting | Pays the same stake. **Shows no move.** From now on nobody can cancel or claim |
| Move | Taker | 30 minutes after the claim | The move becomes public. The poster's window starts now |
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

**Reading the board needs no server and no event search.** The contract returns the newest 100 challenges, then the 100 before that. Reading is free. Each line also says how the game ended (the poster's move, or that someone missed a deadline). That costs about 3,000 gas once per game, and lets anyone compute the stats and the leaderboard from the contract alone.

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

At the smallest stake the deposit is 0.00001, **14.3 times the fee for revealing**. If fees rise more than that, a losing poster at the smallest stake no longer gains by revealing. The taker is still paid, only later. Nobody can adjust the number, because there is no owner.

**What it costs an honest poster:** no money if they reveal, and no extra transaction. 10% more is locked. If they miss the deadline they lose 1.1 stakes instead of 1, even if they had won.

## 4. Letting anyone with the secret reveal

**Safe after the taker's move. Dangerous before.**

After the move, only the true move fits the fingerprint, so a helper cannot change the result. The money goes to the two players, never to the helper. Someone who copies a waiting reveal and gets in first only costs the poster a fee.

**Before that, the secret is worth the stake.** Whoever has it can claim the challenge and play the winning move. So the contract refuses early reveals, and the site never sends the secret anywhere. This helps a second device of your own. It does not give you a safe "reveal for me while I sleep" service.

A refused early reveal still shows the secret to whoever sees the transaction. The site must never send one.

## 5. Getting the secret back from the wallet

The secret must be a long random number. With a weak one, the taker tries all three moves and sees which fits.

**How it works:** before the first post, the wallet signs one fixed message. Each challenge also gets a random public label, which the contract publishes. Secret = hash(signature, label). On another device, the same wallet signs the same message, the site reads the label from the chain and tries the three moves. The secret is also saved in the browser, so this is only the backup. The contract does not know or care how the secret was made.

It only works if the wallet gives the *same* signature every time. The Ethereum standard for such messages does not promise that: normal signatures contain a random number, and [RFC 6979](https://www.rfc-editor.org/rfc/rfc6979) describes how to avoid it.

| Where it fails | What happens | What the site does |
|---|---|---|
| Wallets that sign differently each time (passkey wallets, shared-key wallets) | Wrong secret, deadline missed | Asks for the signature twice on first use. If they differ: no wallet backup, the player saves a backup code instead |
| Smart accounts that change their keys | Old secret cannot be rebuilt | Treated the same: backup code |
| Wallet updated to sign in another way between post and reveal | Backup fails | Nothing. The copy in the browser still works |
| **A fake site asks for the same signature** | **It learns the secrets of all your open challenges and can claim them and win. Your wallet itself is safe** | The message says in plain words what it opens. A wallet cannot stop this |
| Lost or different wallet | No secret | Nothing can help |

No real wallet has been tested yet. The backup code is one code for everything posted from that browser.

## 6. What cheating costs

Every row with a test is marked ✔ and runs in `test/board.test.js`.

| Attack | Cost to the cheater | Result |
|---|---|---|
| ✔ Dodge a losing take by cancelling | Fee | **Gains nothing.** The claim is the same whatever the taker will play, and after it nothing can be undone |
| ✔ Dodge by claiming it with a second wallet | Fee | **Gains nothing**, for the same reason |
| ✔ Change the move, or use another secret | Fee | Impossible: the fingerprint does not fit |
| ✔ Copy someone's fingerprint | Stake + deposit | Useless: it contains the poster's address |
| ✔ Claim and never move | **The whole stake** | The poster waits 30 minutes and gains a stake |
| Lose and refuse to reveal | Deposit (10%) | The taker waits for the window, then gets everything |
| Wait until the last minute to reveal | **Nothing** | **Works.** The taker's stake is locked for up to the whole window |
| ✔ Play against yourself | 0.0000038 in fees | **Works.** Fake games and fake leaderboard wins. A second wallet is free |
| ✔ Fill the board with 1,000 challenges | 0.11 locked and refundable, 0.0023 in fees | **Works for a while:** newest-first buries the others. The site shows at most 3 per wallet. Many wallets get around it |
| Bots that claim everything | Fee | No edge against a random move. A small edge against people who favour one |

**How the dodging test works.** It plays all nine pairs of moves against the strongest possible cheater: one who sees every waiting transaction and always gets in first. In the one-transaction design we rejected, that cheater gains 3 stakes in 9 games, both ways. In the new design the gain is exactly 0. When the move itself is waiting, the cheater also tries cancel, claim, move, finish, exit and settle, all ahead of the taker. All fail.

### New attacks the two steps create

1. **Holding back the taker's move. This one profits.** If the move does not arrive within 30 minutes, the poster gains the whole stake. A wallet's network provider working with a poster could drop it on purpose. The site shows a countdown on every tab, checks the chain itself and not the wallet, passes the signed move on to a second provider when it can, and offers to send again.
   - Filling Base's blocks for 30 minutes instead would cost at least 5.4 ETH, and more because fees rise with every full block. Not worth it at the stakes the site offers.
2. **An honest taker can lose a whole stake by accident:** the second approval is missed, the wallet has no money left for the second fee, the phone loses its connection, or Base stops. Base stopped for 33 minutes in [August 2025](https://www.theblock.co/post/365732/base-network-sequencer-failure), and for about 116 and 20 minutes in [June 2026](https://cointelegraph.com/news/base-post-mortem-reveals-sequencer-bug-behind-back-to-back-outages).
3. **Sending claim and move together brings dodging back.** Some wallets can bundle transactions. The contract refuses a move in the block of the claim, so a bundle fails as a whole and the taker keeps the stake. But two separate transactions sent quickly one after the other are still both visible while they wait. The site must wait until the claim is in a block before asking for the move.
4. **Choosing your opponent.** A waiting claim shows the taker's address. If that address always plays rock, a poster who hid scissors can cancel in time. The test shows a gain of 1 stake in 3 games against such a player, and none against a random one. The site offers "choose for me".

**Why 30 minutes and not 5.** The taker learns nothing while waiting, so a longer time gives a cheater nothing. The poster waits longer only when the taker fails, and is paid a whole stake for it. It makes points 1 and 2 rarer, not impossible: of the three Base outages above, 30 minutes survives only the 20-minute one.

### The cheapest foul play left: hunting sleeping posters

Claim 4-hour challenges at night and hope the poster does not return. When the poster does, it was a fair game. When not, the taker gains 1.1 stakes. At a stake of 0.001 this pays if more than about 1 poster in 900 forgets. Challenges that close after 4 hours limit it, and 24 hours is the default on the site.

## 7. What an honest user pays

| | Poster | Taker |
|---|---|---|
| Fees, whole game | 0.0000028 | 0.0000012 |
| Locked | 1.1 stakes while open, plus up to 30 minutes and the window | 1 stake, up to 30 minutes and the window |
| Time | **Must come back within the window** | **Must stay for the second step**, and come back to collect |
| Approvals in the wallet | Post, reveal, collect | Claim, move, collect |

| Step | Gas |
|---|---|
| Post | 331,566 |
| Claim | 106,573 |
| Move | 63,342 |
| Reveal | 116,257 |
| Finish | 75,556 |
| Cancel | 49,990 |
| Collect | 29,892 |

There is no server, so nobody can send the poster a message that their challenge was claimed. The site can only alert them while it is open.

## 8. What can still go wrong

- **Safety exit:** 30 days after a challenge closes for claims, anyone can return both payments if the game was never finished. A player whose opponent missed a deadline must finish before then. Anyone can do it for them.
- **Offers to split** still exist for every trade. After the move the poster knows the result and the taker does not, so a poster who lost could offer "let's both take our money back". The site will not show such offers.
- **Foreign rulebooks:** anyone can write one that always favours the poster. It can only divide that pot, but the taker would still lose. The site shows only our own.
- **Windows and outages:** a 4-hour window survives every Base outage listed above. A longer one could still cost an honest poster the game.
- **Bugs:** nobody can pause or repair the contracts. That is the price of having no owner. They have not been audited.

## 9. The website

It reads the chain through its own connection, not the wallet's, and counts everything on the player's device. There is no server of ours.

**The taker's second step:**

- Before the claim: the balance must cover the stake plus ten times today's fee for both steps. If not, the wallet is not opened.
- The move is asked for only when the claim is in a block, plus one block.
- After that the countdown is on the page, on every other tab and in the browser tab's title. Closing the tab brings up the browser's own warning.
- After a reload or a closed tab the page opens on the move, even before the wallet is unlocked: the address is remembered and the chain does the rest.
- After 5 seconds without arrival the site asks the wallet's connection for the signed move and sends it through its own. After 15 seconds it says so and offers to send again. If both arrive, the contract refuses the second one, which costs a small fee.

**The reveal:** the page opens on it when a poster returns. The secret is sent only if every server on the site's list that works, and the wallet's connection, show the taker's move. MetaMask often uses the same server as the site, so one answer of ours would not be enough. One lying server cannot get the secret early. It can if the site's other server is down at that moment, or if both lie together.

**The wallet** (two wallets in one browser; the first version failed here):

- The page uses the wallet the player chose and listens to no other. Before every signature and every payment it asks that wallet which account is approved now. If it is another one, the page stops, says so, and pays nothing.
- Each question to a wallet has a time limit of two minutes, a way to cancel, and a sentence that says what to do. A locked MetaMask doesn't answer at all, so after ten seconds the page says where to click.
- Each wallet window follows a press on the page. Wallets may not open one otherwise.
- Nothing can be paid before the backup is done: two equal signatures, or a code that was copied or saved as a file. The code needs no signature. The check is in the paying function itself, not only in the buttons.
- MetaMask allows accounts per network. A network that is added after connecting gets none, while `eth_accounts` still names the account, and every signature and payment fails with code 4100. So the page reads `wallet_getPermissions` first. If the network was not covered, the player chooses the account once more: one extra window, once, free.
- MetaMask answers "latest" from a block up to 20 seconds old, so the reveal was refused right after the taker's move. The page now asks the wallet for the block by its number, and "latest" only if that fails. Every server and the wallet must still show the move.
- "Connect again" takes the old permission back (`wallet_revokePermissions`) and the wallet asks for the account afresh.
- "Copy diagnostics" is kept in memory only and leaves the page only when the player presses it. It shows public addresses, so it links the player to them. Whoever gets it can't play, sign or pay with it.
- If the player approves a payment after the page stopped waiting, it still counts, once. The contract refuses the same hidden move twice.

### The list of open challenges

- One line per challenge: stake, poster, the poster's finished games, time left to take it. The contract sets that time: 4 hours for a 4-hour challenge, 7 days for a 24-hour one.
- Order: newest, time left, stake, poster's games. Pressing the order in use turns it around. Filter: stake from and to, time left, poster.
- Both happen on the player's device, so they cover only the loaded challenges: the newest 5,000 at most. The line under the list says "all loaded", "still loading older ones" or "only the newest 5,000 searched".
- At most 3 places per wallet, counted after filter and order. Typing a wallet's address shows all of its challenges. A short address can be imitated, so compare the whole one if it matters.
- When the time is up, the line goes, and a claim that is open on the screen is refused before the wallet is asked.
- A stake can be any amount from 0.0001, the contract's own minimum, with at most 6 digits after the point. The contract has no maximum. Balance and fees are checked while typing, and read from the chain again before the wallet opens.

**Cheapest foul play:** many wallets. The limit counts wallets, not people, so it only makes the attacker use one more wallet for every 3 places. The stakes come back on cancelling, so the cost is the fees. "Poster's games" can be raised by playing against yourself. Neither takes money from anybody: it wastes a player's time. Filters help against the first, nothing helps against the second.

### What can be faked, and for how much

| Number | Cost to fake | What protects it |
|---|---|---|
| Open challenges | The stake is locked, and can be cancelled | At most 3 per wallet on the board. The stats count them all |
| Games, the poster's games in the list, staked ETH, wins, ranking | ✔ 0.0000038 in fees per fake win | Nothing. The page says so |
| "On the Play page" | Nothing | Nothing. The page says "approximate" |
| Biggest open stake, total staked | The stake is locked and can be cancelled: about 0.000002 in fees. Cancelled ones leave the total | Nothing |
| Latest result, moves played | ✔ 0.0000038 in fees per fake game | Nothing |
| Wallet votes | ✔ 0.0000004 in fees per vote | Nothing beyond one per wallet. The page says so |
| Free votes | ✔ Nothing | Nothing. The page says "unverified" |

**Limits:**

- Stats and ranking go back 5,000 challenges. Beyond that the page keeps saying "still counting".
- Nobody can be warned while the page is closed.
- The network server sees the player's IP address and can show wrong numbers or hide a challenge. It cannot take money.
- A player who loses both the browser's memory and the backup loses the game.
