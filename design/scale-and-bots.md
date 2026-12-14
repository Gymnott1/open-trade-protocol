# Scale and bots

Design only: nothing here is built or load tested. Numbers are **calculated** from gas measured earlier ([open-board.md](open-board.md)) at 0.006 gwei, without Base's small data charge. Amounts are in ETH, the only coin.

## Recommendation

1. **Change no contract now.** The list works up to about 700 new challenges a day.
2. **Add an on-chain index of open challenges to the next contract version:** one bit per challenge, grouped by stake range. It adds about 2% to a post and 5% to a claim, and one free call can then search a million challenges. No server needed.
3. **Leave full history and ranking to an open indexer** anyone can run. We publish the program and run none. Money never depends on it.
4. **Against bots, two free site changes:** "Choose for me" as the first choice, and a calendar reminder after posting.

## 1. Millions of challenges

**Today,** the site reads 100 rows per call: 77 KB and about 3.5 million gas, free.

| Ever posted | To read all | Today's site |
|---|---|---|
| 5,000 | 50 calls, 4 MB, 20 s | Works. This is its limit |
| 100,000 | 1,000 calls, 77 MB, 6 min | Newest 5,000 only, and says so |
| 1 million | 10,000 calls, 770 MB, 1 h | Same |

- **Breaks first at about 700 posts a day:** a challenge stays open up to 7 days, and 5,000 newer posts push it out of the searched part.
- **Breaks next at about 12 posts a second:** more than 100 arrive between two readings, so the page starts over.
- **Public servers:** I found no published request limit for our two, so this is the biggest unknown. Each open tab sends a request about every 3 seconds; 1,000 tabs send 325 a second. With 100 or more challenges, a tab downloads about 35 MB an hour before compression. Refreshing 25 rows instead of 100 cuts that to 9 MB.
- **One call** returns about 1,000 rows at most, because servers usually [cap free reads at 50 million gas](https://geth.ethereum.org/docs/rpc/ns-eth).

| | Today | **Bit index on-chain** | Sorted list on-chain | Open indexer |
|---|---|---|---|---|
| Extra gas, post (331,566 now) | 0 | **5,000; 22,000 for the first of each 256** | 60,000–100,000 | 0 |
| Extra gas, claim (106,573 now) | 0 | **5,000** | 60,000–100,000 | 0 |
| Reading a page of 22 | 77 KB | **17 KB** | 17 KB | 4 KB, plus 17 KB to check it |
| Searches 1 million | No | **Yes, 9 million gas, free** | Yes | Yes |
| Order by stake | Loaded ones | **By range, then exact in the browser** | Exact | Exact |
| Full history, ranking | No | No | No | Yes |
| Who else can hide things | – | – | – | The indexer |
| Who pays | – | Player, 0.00000003 a step | Player, 0.0000005 a step | Whoever runs it |

**Bit index.** Posting sets a bit in its stake range; claiming or cancelling clears it. One storage read covers 256 challenges, so closed ones are skipped almost for free. "Time left" needs no index: among 4-hour challenges, and among 7-day ones, older numbers end first. It must sit in `TradeCore`, where cancelling happens, so it means new contracts. Running games finish on the old ones.

**Indexer.** The site checks every row against the chain, so false challenges are caught. Hidden ones show only by comparing with the bit index, and a false ranking can't be caught cheaply. Our site connects only to listed addresses, so whoever runs an indexer should also host a copy of the site.

## 2. Bots that use the contract directly

Base puts [higher fees first, in rounds of 200 ms](https://docs.base.org/base-chain/network-information/block-building), and its nodes [don't share waiting transactions](https://docs.base.org/base-chain/network-information/transaction-ordering). So a bot can't see your claim coming unless your wallet's provider shares it, but it sees every new challenge at once and is faster than a person.

| Bot | What it costs | Does it profit? | What a person sees |
|---|---|---|---|
| **Claim racing** | 0.0000012 in fees per game, stake locked | **Not alone.** Against random moves it wins as often as it loses | "Someone was faster", and a small fee lost |
| **Sniping forgetful posters** | Same | **Yes:** 1.1 stakes per sleeper. At stake 0.001 it pays if 1 in 900 forgets, at 0.0001 if 1 in 90. Past misses are public, so it can pick targets | "You missed it" |
| **Guessing from history** | Same | **Yes, against habits.** Play rock 40% of the time and it gains 10% of the stake per game. Against random moves: 0 | Just more losses |
| **Spam that fills a page** | 0.00005 for 22 rows from 8 wallets, 0.0024 locked | **No direct gain** | Rows nobody stands behind |
| **Spam that hides everything** | **0.011 for 5,000 posts, each cancelled at once** | **No direct gain, but the cheapest real damage today:** cancelled posts use up the searched 5,000 | "Only the newest 5,000 searched", real challenges missing |

**What helps**

- **Guessing:** random moves remove the whole edge, for free.
- **Sleepers:** a calendar file with check times, no server needed. The penalty can't be softened: the contract can't tell a sleeper from a loser who stays silent.
- **Hiding everything:** the bit index ignores cancelled posts. The spammer must then keep posts open: 5,000 of them lock 0.55.
- **Filling pages:** sorting by stake makes spam lock more. A fee nobody gets back would also work, but honest players would pay it too. I advise against it.
- **Racing:** nothing I'd recommend. A lottery among claimers only rewards whoever has the most wallets.

**Still profits after all of this:** sniping sleepers, guessing from people with habits, and holding back a taker's move (known from the earlier design).

## 3. Your decisions

1. Bit index in the next contract version? I recommend yes, once something else needs new contracts or posts reach 500 a day.
2. The two site changes now? Yes.
3. Wait with the indexer until ranking needs more than 5,000 challenges? Yes.

**Before building:** measure the servers' real limits, the index's gas on a test chain, and a load test with simulated challenges.
