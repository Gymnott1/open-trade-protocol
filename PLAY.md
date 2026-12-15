<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Play rock paper scissors on Base Sepolia

Base Sepolia is a public test network. Its ETH is free and has no value. Never use a wallet that holds real money.

You need [Node.js](https://nodejs.org) 22.13 or newer.

The contracts everyone plays on (git tag `testnet-v2`), also recorded in `deployments/84532.json`. The website uses TradeCore, OpenRps and Poll. The older version is in `deployments/84532-testnet-v1.json`.

| Contract | Address on Base Sepolia |
|---|---|
| TradeCore | [`0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4`](https://base-sepolia.blockscout.com/address/0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4) |
| RockPaperScissors | [`0x72c216E0ffE3e1132945790b58fD3A34a72F35e6`](https://base-sepolia.blockscout.com/address/0x72c216E0ffE3e1132945790b58fD3A34a72F35e6) |
| Jury | [`0x5351839280dc36A2cA3126d5930006CC4012ea3c`](https://base-sepolia.blockscout.com/address/0x5351839280dc36A2cA3126d5930006CC4012ea3c) |
| Delivery | [`0x3191369ef2607efcccb88a8Ce68fc32bb880C16e`](https://base-sepolia.blockscout.com/address/0x3191369ef2607efcccb88a8Ce68fc32bb880C16e) |
| OpenRps | [`0xbCDE6f56bf3d99ef053FbDDaeCb45403586E5219`](https://base-sepolia.blockscout.com/address/0xbCDE6f56bf3d99ef053FbDDaeCb45403586E5219) |
| Poll | [`0xeDdb0ad308d32A1d66faaA94599184be7e0C82A9`](https://base-sepolia.blockscout.com/address/0xeDdb0ad308d32A1d66faaA94599184be7e0C82A9) |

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

- **If your friend never pays:** run `node scripts/play.js cancel 5`, then `withdraw`. A player who paid can do this at once. Once everyone has paid, nobody can cancel.
- Each phase lasts 10 minutes. If you do not commit and reveal in time, you lose your stake. Only run `start` when both of you are ready.
- If you see "No chain answers", your connection dropped and nothing was sent. Run the same command again.
- Reveal from the same computer you committed from: the secret for your move is saved there, in `.secrets/`.
- Do not tell the other player your move before both of you have committed.
- Use 2 players. With 3 or more, friends can gang up on one player.

## For the person who deploys

```bash
npm run deploy:testnet    # deploys the contracts and writes deployments/84532.json. Copy the new addresses to web/js/deployment.js
npm run verify:testnet    # publishes the source code on Blockscout and Sourcify
npm run game:testnet      # plays one full game against a second test wallet
npm run board:testnet     # plays one full game of the open board, with the website's own code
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
| 4 | **Back up with my wallet**, **Sign**, then **Sign again**, **Sign**. The page says "Backed up" | |
| 5 | **Post paper for 0.001**, then **Approve**. The page says "Posted" | The challenge appears. Press **Take** |
| 6 | | Read the two steps, press **Claim for 0.001** and choose **Player 2**. Press **Claim for 0.001** again, then **Approve** |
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

The messages go over five public Nostr relays, listed in `web/js/config.js`. Test money, stats, leaderboard and the vote use the contracts on Base Sepolia; see the next part. `npm run test:web` runs the website's tests with a chain and relays on this computer. They need Chrome and Firefox. `node web-test/shots.js some-folder` saves a picture of every screen, with made-up data.

## The website with MetaMask, on the test network

The site runs on your computer. The contracts are on Base Sepolia, so **everything you send there is public and stays**. Test ETH only.

**Before you start**

1. Use two browsers that don't share anything: Chrome and Firefox, or two Chrome profiles. Two tabs of one browser would be one player.
2. Install [MetaMask](https://metamask.io/download) in both. In each, **make a new wallet just for this test**. Never use a wallet that ever held real money. MetaMask's recovery phrase stays in MetaMask: no page, file or person needs it, and this site never asks for it.
3. Get test ETH for both addresses from a faucet in part 2 above. 0.0003 each is enough for the smallest stake.
4. **Unlock MetaMask** (click its icon, enter its password). A locked MetaMask doesn't answer websites and doesn't say so.
5. Run `npm run web` and open http://127.0.0.1:8080/ in both browsers. Stop it at the end with `Ctrl+C`.

**Play one game**

| | Browser 1: the poster | Browser 2: the taker | What you should see |
|---|---|---|---|
| 1 | **Test money**, then **Post a move** | **Test money** | "Test network" stays at the top |
| 2 | Choose paper and stake **0.0001**, then **Post paper** | | |
| 3 | With more than one wallet installed, "Which wallet?" opens: choose **MetaMask**. Connect. If it asks to add or change to Base Sepolia, say yes. If Base Sepolia was new there, MetaMask asks for the account once more: choose the same one | | The site refuses every other network. Under "My challenges": MetaMask and your address |
| 4 | **Back up with my wallet**, sign. Then **Sign again**, sign the same text once more. Or **Use a code instead**: **Save as file**, **I saved it** | | Signing is free. The text starts with "Open Trade Protocol, test network". Then "Backed up. Nothing has been paid yet" |
| 5 | **Post paper for 0.0001**. MetaMask shows 0.00011 test ETH. Confirm | | "Posted". The challenge appears for the taker within half a minute |
| 6 | | **Take**, read the two steps, **Claim for 0.0001**, connect. **Claim for 0.0001** again, confirm | MetaMask shows 0.0001 |
| 7 | | Wait for "Send your move" and the 30 minute countdown. **Reload the page once** | The same countdown comes back |
| 8 | | Choose rock, **Send rock**, confirm | "Your move is in" |
| 9 | "Reveal now" shows up by itself. **Reveal paper**, confirm | Wait | "You win" here, "You lose" there |
| 10 | **Collect 0.00021**, confirm | | The money is in MetaMask a few seconds later |

Then look at **Stats** and **Leaderboard**: one more finished game, and both wallets in the list.

**The list and your own stake**

- Press an order (**Newest**, **Time left**, **Stake**, **Games**) to sort, and press it again to turn it around. The button beside them opens the filter. The line under the list says whether all challenges are loaded.
- **Other**, beside the stakes, takes any amount from 0.0001. The page says what you pay, what to keep for fees, and what you have.

**Choose for me, and reminders**

- **Choose for me** picks your move at random. Bots read old games from the chain and win against habits, but not against chance.
- After posting, **Add reminders** saves a calendar file. Open it to add the times at which to check your challenge: 9 and 21 o'clock for 24 hours to reveal, every 2 hours for 4 hours. It works without a server, so it can't know whether someone played. Delete the entries once the game is over.

**Another wallet or account**

- **Change**, beside your address under "My challenges", lets you choose another wallet.
- Change the account inside MetaMask. The page follows. A backup belongs to one account, so a new account makes its own.
- If MetaMask opens no window: click its icon. It is locked, or a question is waiting there. Each wait ends by itself after two minutes, and **Cancel** or **Stop waiting** ends it at once.

**Vote with a wallet**

1. Open **Vote** and choose **With wallet** first.
2. Press **Yes** or **No**, then confirm. MetaMask shows 0 test ETH and a small fee.
3. The result shows your vote. Reload: the same wallet cannot vote again.

One wallet has one vote and it can't be changed. The **Free** vote goes to public relays, and nobody can take it back.

**If a wallet screen shows an error,** stay on it and press **Copy diagnostics**. The text holds the wallets found, your public address, the network, and the last wallet calls with their error codes. No keys, signatures, moves or codes. Paste it where you want help.

**"Your wallet refused this account":** press **Connect again** and choose the account. MetaMask allows accounts per network, and this gives it the test network too. Nothing was paid.

**If something looks wrong,** write down the step, the words on the page and what MetaMask says. If the taker's countdown is running, send a move first: without one, the stake is lost.
