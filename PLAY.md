# Play rock paper scissors on Base Sepolia

Base Sepolia is a public test network. Its ETH is free and has no value. Never use a wallet that holds real money.

You need [Node.js](https://nodejs.org) 22.13 or newer.

The contracts everyone plays on, also recorded in `deployments/84532.json`:

| Contract | Address on Base Sepolia |
|---|---|
| TradeCore | [`0x0acDeBA486Df7aEF6fFb72eC11c9542d3359Dc10`](https://base-sepolia.blockscout.com/address/0x0acDeBA486Df7aEF6fFb72eC11c9542d3359Dc10) |
| RockPaperScissors | [`0x56B909901e9F3a8593E1a89A49814A97De96b705`](https://base-sepolia.blockscout.com/address/0x56B909901e9F3a8593E1a89A49814A97De96b705) |
| Jury | [`0xE363b574002AD9f9EeD9f925F14Ef27040842495`](https://base-sepolia.blockscout.com/address/0xE363b574002AD9f9EeD9f925F14Ef27040842495) |
| Delivery | [`0xf681b91eD5B26180Bdc1b8056Ac47865F6439069`](https://base-sepolia.blockscout.com/address/0xf681b91eD5B26180Bdc1b8056Ac47865F6439069) |

## 1. Set up (each player, on their own computer)

In the project folder:

```bash
npm ci
npm run compile
npm run wallet
```

`npm run wallet` makes a new test wallet and prints its **address**. Its private key goes into a file called `.env`. Share the address; never share `.env`. Running the command again shows the same address.

## 2. Get free test ETH (each player)

0.001 ETH is plenty for several games. Paste your address into one of these and choose **Base Sepolia**:

| Faucet | Notes |
|---|---|
| [Chainstack](https://faucet.chainstack.com/) | Sign in first. Once every 24 hours |
| [Coinbase](https://portal.cdp.coinbase.com/onchain-tools/faucet) | 0.0001 ETH per claim, so claim about 10 times |
| [ethfaucet.com](https://ethfaucet.com/networks/base) | |
| [Alchemy](https://www.alchemy.com/faucets/base-sepolia), [QuickNode](https://faucet.quicknode.com/base/sepolia) | Only work for wallets with some ETH on the real network. Do not move real money for this; use another faucet |

Check that it arrived:

```bash
unset PLAYER
node scripts/play.js status
```

On Windows PowerShell, use `Remove-Item Env:PLAYER` instead of `unset PLAYER`. You only need it if you set PLAYER for a local game.

## 3. Play

Player 2 sends their address to player 1. Then:

| Step | Player 1 | Player 2 |
|---|---|---|
| Create | `node scripts/play.js new 0xPLAYER2 --stake 0.0001` | |
| Pay | `node scripts/play.js join 5` | `node scripts/play.js join 5` |
| Begin | `node scripts/play.js start 5` | |
| Choose | `node scripts/play.js commit 5 rock` | `node scripts/play.js commit 5 paper` |
| Show | `node scripts/play.js reveal 5` | `node scripts/play.js reveal 5` |
| Decide | `node scripts/play.js resolve 5` | |
| Collect | the winner runs `node scripts/play.js withdraw` | |

Use the game number that `new` prints instead of 5. `node scripts/play.js status 5` shows whose turn it is and the next command.

- **If your friend never pays:** run `node scripts/play.js cancel 5`, then `withdraw`. On the contracts that are on Base Sepolia now (`testnet-v1`) this works only after the 24 hours to pay are over. The next version lets a player who paid cancel at once. Once everyone has paid, nobody can cancel.
- Each phase lasts 10 minutes. If you do not commit and reveal in time, you lose your stake. Only run `start` when both of you are ready.
- If you see "No chain answers", your connection dropped and nothing was sent. Run the same command again.
- Reveal from the same computer you committed from: the secret for your move is saved there, in `.secrets/`.
- Do not tell the other player your move before both of you have committed.
- Use 2 players. With 3 or more, friends can gang up on one player.

## For the person who deploys

```bash
npm run deploy:testnet    # deploys the contracts and writes deployments/84532.json
npm run verify:testnet    # publishes the source code on Blockscout and Sourcify
npm run game:testnet      # plays one full game against a second test wallet
```

To invite a friend, commit `deployments/84532.json` and make a zip. It holds only files in git, so `.env` and `.secrets/` stay out:

```bash
git add deployments/84532.json
git commit -m "Record Base Sepolia deployment"
git archive --format=zip --prefix=open-trade-protocol/ -o ../open-trade-protocol.zip HEAD
```

Send them `open-trade-protocol.zip`. They unzip it, open a terminal in the folder and start at step 1.

## On your own computer, in the browser

One command starts the website, a test chain, the contracts and a relay. Everything stays on your computer, needs no wallet and no test ETH, and is forgotten when you stop it.

```bash
npm run local
```

Wait for `Open http://127.0.0.1:8088/`. Open that address in **two different browsers**, for example Chrome and Firefox. Two windows of the same browser would be the same player.

| | Browser 1: the poster | Browser 2: the taker |
|---|---|---|
| 1 | Press **Test money**, then **Post a move** | Press **Test money** |
| 2 | Choose a move, then **Post paper** (or your move) | |
| 3 | A light window opens: the test wallet. Choose **Player 1** | |
| 4 | **Back up with my wallet**, then **Sign** twice | |
| 5 | **Approve**. The page says "Posted" | The challenge appears. Press **Take** |
| 6 | | Read the two steps, press **Claim for 0.001**, choose **Player 2**, then **Approve** |
| 7 | | Wait for "Send your move" and the countdown. Choose a move, **Send rock**, **Approve** |
| 8 | The page changes to "Reveal now". Press **Reveal paper**, then **Approve** | Wait |
| 9 | See the result. **Collect** if you won or drew | See the result. **Collect** if you won or drew |

Things worth trying:

- **Close the taker's tab after step 6** and open the address again. It opens on "Send your move" with the countdown still running.
- **Lose the move on the way:** in step 7 choose "Approve, but lose it on the way". After 15 seconds the page says the move has not arrived and offers to send it again.
- **Close the poster's tab after step 5**, let the taker move, then open it again. It opens on "Reveal now".
- **Let time pass:** press the orange button at the top (P1, P2 or Tools). "25 minutes later" turns the taker's countdown red. Once more and the time is up.
- **Say no** in the wallet window at any step.

The light window and the orange button are only for testing. They are not part of the website.

`Ctrl+C` stops everything. If a port is in use, stop the other `npm run local` or `npm run chain` first. `npm run web` may keep running.

## The website with public relays (free play)

Runs on your computer only. Nothing is published.

1. `npm run web`, then open http://127.0.0.1:8080/ in two different browsers.
2. Press **Find an opponent** in both, or **Invite a friend** in one and open the link in the other.

The messages go over five public Nostr relays, listed in `web/js/config.js`. Test money, stats, leaders and vote stay closed there until the new contracts are on the test network. `npm run test:web` runs the website's tests with a chain and relays on this computer. They need Chrome and Firefox. `node web-test/shots.js some-folder` saves a picture of every screen, with made-up data.
