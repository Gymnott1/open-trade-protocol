<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Wallets

**"Tested" means a full game was really played with that wallet.** Everything else says "not tested", even if it should work. Last changed on 15 December 2026.

| Wallet | State | What was tried |
|---|---|---|
| MetaMask extension 13.61.0, desktop | **Tested** | Two full games in Chrome on a local test chain: one as poster, one as taker, with sign, pay, reveal and collect. Locking it was tried too. Not tried: step 9 below, a backup on a second device. The maintainer also reports a working game on Base Sepolia |
| MetaMask, newer or older versions | Not tested | |
| MetaMask app on a phone | Not tested | The site links to it. Nobody has recorded a game |
| Binance Wallet extension | Not tested | The site finds it and lists it beside MetaMask. No signature or payment was tried |
| Binance Wallet app | Not tested | |
| Enkrypt extension | Not tested | It was installed beside MetaMask. Nothing was tried |
| Trust Wallet | Not tested | |
| Coinbase Wallet / Base app | Not tested | |
| Rabby | Not tested | |
| OKX Wallet | Not tested | |
| Ledger or Trezor, through another wallet | Not tested | |
| Smart accounts and passkey wallets | Not tested | They must use a backup code, see below |
| Any wallet over WalletConnect | **Not built** | The site doesn't offer WalletConnect |

## What a wallet needs

| Needed for | Method | Without it |
|---|---|---|
| Being found | [EIP-6963](https://eips.ethereum.org/EIPS/eip-6963) announcement, or `window.ethereum` | The site can't see the wallet |
| Connecting | `eth_requestAccounts`, `eth_accounts`, `eth_chainId` | Doesn't work |
| The right network | `wallet_switchEthereumChain`, `wallet_addEthereumChain` | The player adds Base Sepolia (84532) by hand |
| Paying | `eth_sendTransaction` with `to`, `value`, `data`, `gas`, `chainId` | Doesn't work |
| Backing up a hidden move | `personal_sign`, with **the same signature every time** for the same text | The player must keep a backup code |
| Checking before a reveal | `eth_call` with a block number or `latest` | The site refuses to reveal |

**Useful, not required**

| Method | Used for |
|---|---|
| `wallet_getPermissions` | Noticing that an account isn't allowed on the test network |
| `wallet_requestPermissions`, `wallet_revokePermissions` | "Connect again" |
| `eth_getTransactionByHash` with the signature fields | Sending a stuck transaction a second way |
| `accountsChanged` event | Following a change of account |

**For wallet makers**

- **Don't send claim and move together.** The contract refuses a move in the block of the claim.
- **Send the taker's move quickly, or say clearly that it failed.** After 30 minutes without it, the player loses the whole stake.
- Show the amount and the contract address from [deployments.json](../deployments.json), so players can compare.

## Test a wallet

Use a new wallet that never held real money. You need about 0.0005 test ETH in it, and a second player in another browser.

1. Run `npm run web`, and open `http://127.0.0.1:8080/` in the browser with the wallet. Open it for the second player in another browser.
2. **Post as the wallet under test.** Choose **Test money**, **Post a move**, a move, and the stake **0.0001**. Connect.
3. Press **Back up with my wallet** and sign twice. Write down whether the page accepts it or asks for a code.
4. Pay 0.00011. Check the amount and the address in the wallet.
5. The second player takes the challenge and sends a move.
6. **Reveal**, then **Collect**. Write down the result.
7. **Swap roles:** the second player posts, the wallet under test claims and sends a move.
8. Say no once in the wallet, and lock it once. The page must explain both.
9. Delete the site's data in the browser and open the challenge again, before revealing. The backup must bring the move back.

Steps 1 to 7 passed, in both roles: "tested". Write what happened in steps 8 and 9 beside it. Anything less stays "not tested".

**Report it** with a pull request that changes the table. Give the wallet and its version, the browser and system, the network, the numbers of both games, and the text from **Copy diagnostics** if something failed. That text shows your public address, but no keys, signatures or moves.

The same steps with what you should see at each one: [PLAY.md](../PLAY.md).
