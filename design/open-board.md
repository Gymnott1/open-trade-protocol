# Open board: contract design

Step 2. Design only, nothing here is built. Test network only.

**In one sentence:** a poster locks a stake, a small deposit and a hidden move; the first taker locks the same stake and a public move; the poster reveals, and the pot is split between those two people.

Fees below use the gas our own games on Base Sepolia really used and that day's price (0.006 gwei). Figures marked "estimate" are for code that does not exist yet.

## 1. How a challenge runs

| Step | Who | Transactions | What happens |
|---|---|---|---|
| Post | Poster | 1 | Pays stake + deposit, stores a fingerprint (hash) of the move. Chooses the reveal window |
| Cancel | Poster | 1 | Any time before someone takes it. Everything comes back |
| Take | Anyone | 1 | Pays the same stake and shows a move. First one wins the seat. The reveal clock starts |
| Reveal | Anyone holding the secret | 1 | The contract checks the fingerprint and divides the pot |
| Deadline missed | Anyone may call it | 1 | The taker gets the whole pot |
| Collect | Each player | 1 | Takes out their money. One call collects many games |

### Who gets what

Stake S = 0.001, deposit D = 0.0001. The pot is always 2S + D = 0.0021.

| Result | Poster gets | Taker gets |
|---|---|---|
| Poster wins | 0.0021 | 0 |
| Taker wins | 0.0001 | 0.0020 |
| Draw | 0.0011 | 0.0010 |
| Poster misses the deadline | 0 | 0.0021 |
| Cancelled before a take | 0.0011 | not involved |

Every row adds up to what was paid in, and only to people who paid in.

### Rules that settle the edge cases

- **Cancel against take:** whichever is included first counts, the other one fails. A taker who comes second keeps the stake and pays only the fee.
- **Late reveal:** accepted up to and including the deadline, never after. After it, only the "deadline missed" step works.
- **Invalid move** (for example "4") can be hidden but never revealed, so that poster loses by deadline.
- **Same fingerprint twice** is refused. A double click could otherwise post two challenges with one secret, and revealing the first would expose the second.
- **The taker names the exact challenge they saw.** If the chain reorders and that number now belongs to another challenge, the take fails.
- **Collecting is always separate from revealing.** If the reveal sent money directly, a taker could use an address that refuses money, block the reveal and win by deadline.

## 2. Changes to the contracts

Today every trade must name all its parties when it opens, so an open board is not possible.

**TradeCore gets one new idea: an open seat.** Two new actions, post and take. Players pay TradeCore directly, never the rulebook. TradeCore writes down who paid and then tells the rulebook. The core rule therefore stays true by construction: the only two parties are the two addresses the money came from, and even a bad rulebook cannot send the pot elsewhere.

I rejected the version that needs no change to TradeCore, where the rulebook collects the stakes and passes them on. Players would then have to trust each rulebook with their money.

**A new rulebook for the board** knows the moves, the deposit, the window and who won. The old 2 to 10 player game stays in the code but is not used by the site.

**Reading the board** needs no server and no event search. Challenges are numbered, so the site asks for the latest 100, then the 100 before that. This read is free.

### Other trades later

| | Game | Selling shoes |
|---|---|---|
| Poster locks | Stake + reveal deposit | Seller's good-faith deposit |
| Terms | Hidden move, window | Fingerprint of the description, delivery time |
| Taker locks | The same stake | The price |
| Rulebook decides | Who won | Delivered, refunded, or sent to the jury |

Limits: exactly one open seat, exact amounts, no bidding, ETH only. Delivery with a rider needs a second seat and is not covered.

**This needs new contracts.** The ones on Base Sepolia cannot be changed. Nothing is deployed before step 5.

## 3. The reveal deposit

**Proposal: 10% of the stake, with a smallest stake of 0.0001.**

Why it is needed: the taker's move is public, so the poster knows the result first. A poster who won or drew gains by revealing. A poster who lost has nothing left to gain, and without a deposit could make the taker wait the full window for free.

| Deposit | At the smallest stake | Verdict |
|---|---|---|
| 1% | 0.000001 | Too small: about the same as the reveal fee (0.0000011, estimate) |
| **10%** | **0.00001** | **About 9 times the reveal fee, so revealing is worth it** |
| 50% | 0.00005 | Punishes an honest mistake too hard |

If fees rise more than ninefold, a losing poster at the smallest stake no longer gains by revealing. The taker is still paid, only later. Nobody can adjust the number afterwards, because there is no owner.

**What it costs an honest poster**

- Money: nothing if they reveal. No extra transaction.
- Locked: 10% more than the stake, from posting until the reveal.
- **Risk: if they miss the deadline they lose 1.1 times the stake instead of 1 times, even if they had won.**

## 4. Letting anyone with the secret reveal

**Safe after someone has taken the challenge. Dangerous before.**

After the take both moves are fixed. Only the true move fits the fingerprint, so a helper cannot change the result. The money goes to the two players and the deposit to the poster, never to the helper. Someone who copies a reveal and gets in first only pays the poster's fee.

**Before the take, the secret is worth the stake.** Whoever has it knows the move, can take the challenge with the winning one, and cannot lose. So:

- The contract refuses any reveal before a take.
- The site never sends the secret anywhere and warns before showing it.
- This helps a second device of your own, or a friend after the take. **It does not give you a safe "reveal for me while I sleep" service**, because that helper needs the secret early and could rob you.

## 5. Getting the secret back from the wallet

The secret must be a long random number. With a weak one, the taker tries all three moves and sees which fits.

**Proposal:** the wallet signs one fixed message, once per device. Each challenge also gets a random public label. Secret = hash(signature, label). On another device, the same wallet signs the same message, the site reads the label from the chain and tries the three moves. The secret is also saved in the browser, so this is only the backup. The contract does not know or care how the secret was made.

It only works if the wallet gives the *same* signature every time. The Ethereum standard for such messages does not promise that: normal signatures contain a random number, and [RFC 6979](https://www.rfc-editor.org/rfc/rfc6979) describes how to avoid it.

| Where it fails | What happens | What the site does |
|---|---|---|
| Wallets that sign differently each time (passkey wallets, shared-key wallets) | Wrong secret, deadline missed | Asks for the signature twice on first use. If they differ: no wallet backup, the player saves a backup code instead |
| Smart accounts that change their keys | Old secret cannot be rebuilt | Treated the same: backup code |
| Wallet updated to sign in another way between post and reveal | Backup fails | Nothing. The copy in the browser still works |
| **A fake site asks for the same signature** | **It learns the secrets of all your open challenges and takes them with the winning move. Your wallet itself is safe** | The message says in plain words what it opens. A wallet cannot stop this |
| Lost or different wallet | No secret | Nothing can help |

I have not tested any real wallet yet. That belongs to step 4.

## 6. What cheating costs

| Attack | Cost to the cheater | Result |
|---|---|---|
| Change the move after the take | Fee | Impossible: the fingerprint does not fit |
| Guess the move from the fingerprint | Nothing | Impossible with a 256-bit secret |
| Copy someone's fingerprint | Stake + deposit | Useless: it contains the poster's address, so the copier cannot reveal |
| Lose and refuse to reveal | Deposit (10%) | Taker waits for the window, then gets the pot and the deposit |
| Wait until the last minute to reveal | **Nothing** | **Works.** The taker's stake is locked for up to the whole window |
| Play against yourself | About 0.000005 in fees (estimate), nothing lost | **Works.** Fake games and fake leaderboard wins. Blocking the same address is pointless, a second wallet is free |
| Fill the board with 1,000 challenges | 0.11 locked and refundable, about 0.003 in fees (estimate) | **Works for a while:** newest-first buries the others. The site shows at most 3 per wallet, and stake filters help. Many wallets get around it |
| Bots that take everything | Fee | No edge against a random move. A small edge against people who favour one. The site offers "choose for me" |
| Post, then take when the poster is asleep | Fee | **Works if the poster forgets.** See below |
| Dodge a losing take | Fee | **Works if the cheater can see waiting transactions.** See below |

### Cheating that still profits: dodging a losing take

A take shows its move before it is in a block. A poster who sees it waiting, and sees that it wins, can quickly cancel. So they collect the games they win and dodge the ones they lose.

- **Profit: one third of the stake per take they can see**, on average. At 0.01 that is 0.0033, for a fee below 0.00001.
- **The taker never loses money on a dodged take except the fee**, but their wins disappear while their losses stay.
- **A delay on cancelling does not fix it.** The poster can take their own challenge from a second wallet instead.
- **How likely on Base:** there is no public waiting list, which removes the easy version. But [Base's documentation](https://docs.base.org/specifications/transactions/transaction-ordering.md) says the wallet or provider you send through sees the transaction first, that some share or sell it, and that a higher fee goes first. Waiting time is normally about 200 ms, so it takes a bot.

The only real fix I found is hiding the taker's move too. Then the taker must also come back to reveal, which is the cost you chose to avoid. **I suggest keeping your rule on the test network and deciding again before real money is ever discussed.** On a chain with a public waiting list this design should not be used.

### The cheapest foul play: hunting sleeping posters

Take short-window challenges at night and hope the poster does not return. When the poster does, it was a fair game. When not, the taker wins 1.1 stakes. At a stake of 0.001 this pays if more than about 1 poster in 1,000 forgets. The deposit makes it slightly more attractive.

**Two changes I recommend:**

1. **A challenge closes by itself.** After that nobody can take it and anyone can trigger the refund. Short-window challenges close after one window, 24-hour ones after 7 days.
2. **4 hours instead of 1 hour as the short window.** Base stopped for [about 116 minutes on 25 June 2026](https://cointelegraph.com/news/base-post-mortem-reveals-sequencer-bug-behind-back-to-back-outages). With a 1-hour window an honest poster could lose everything during such a stop without any chance to act. 24 hours stays the default.

## 7. What an honest user pays

| | Poster | Taker |
|---|---|---|
| Fees, whole game (estimate) | 0.0000037 | 0.0000011 |
| Locked | 1.1 stakes while open, plus up to the window | 1 stake, up to the window |
| Time | **Must come back within the window** | One visit, one more to collect |
| Approvals in the wallet | Post, reveal, collect, plus one signature per device (two the first time) | Take, collect |

There is no server, so nobody can send the poster a message that their challenge was taken. The site can only alert them while it is open. This is the largest honest cost of the design.

## 8. What can still go wrong

- **Safety exit:** if a taken game is never finished, after 30 days anyone can return both payments. A taker whose opponent missed the deadline must therefore finish within 30 days. Anyone can do it for them.
- **Foreign rulebooks:** anyone can write a rulebook that always favours the poster. It can only divide that pot, but the taker would still lose. The site shows only our own rulebook.
- **Bugs:** nobody can pause or repair the contracts. That is the price of having no owner.

## 9. Tests for step 3, written to fail first

1. **Money:** every row of the payout table; pot always equals payouts; thousands of random sequences with several challenges at once; never more paid out than paid in.
2. **Cancel against take:** both orders, in the same block; cancel by a stranger; cancel after a take.
3. **Reveal:** one second before, exactly at and one second after the deadline; wrong move, wrong secret, invalid move; before a take; twice; by a stranger; copied by someone faster.
4. **Deposit:** one unit too little or too much; smallest stake; deposit always to the right person.
5. **Front-running:** the dodge by cancel and by second wallet, with the profit measured.
6. **Self-play and bots:** exact cost of one fake win; 1,000 posted challenges still readable.
7. **Hostile contracts:** a taker that refuses money; a rulebook that calls back in the middle of a post or take; a rulebook that tries to pay an outsider.
8. **Closing time, 30-day exit, repeated fingerprint, changed challenge number.**
9. **Planted bugs,** to check the tests catch them, and all existing tests.

## 10. Decisions needed

1. Deposit of 10% with a smallest stake of 0.0001?
2. 4 hours instead of 1 hour for the short window?
3. Challenges that close by themselves?
4. Accept the dodging gap on the test network, as described in part 6?
