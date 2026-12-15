<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Open Trade Protocol: documentation

Two people who don't trust each other lock money in a contract. A rulebook decides who gets it. Nobody owns the contracts, and nobody can change them.

The first trade that works is rock paper scissors. The same core can hold other trades, each with its own rulebook.

> **Test network only.** Everything runs on Base Sepolia (chain id 84532), where ETH is free and has no value. **Nothing has been audited. Never use real money.**

## One rule above all

A rulebook can only split a pot **among the people who paid into it**. `TradeCore` enforces this, not the rulebook. A bad rulebook can still split a pot unfairly, so choose which ones you offer.

## What works, and what doesn't

| Part | State |
|---|---|
| Open board: post a hidden move, anyone can take it | Works on Base Sepolia |
| Website, with free games and games for test ETH | Works. Public at [gymnott1.github.io/open-trade-protocol](https://gymnott1.github.io/open-trade-protocol/) |
| Private games for 2 to 10 players | On Base Sepolia, from the command line only. [PLAY.md](../PLAY.md) |
| One vote per wallet (`Poll`) | Works on Base Sepolia |
| Delivery with buyer, seller and rider | Contract deployed and tested on a local chain. **No app uses it** |
| Jury for disputes | Contract deployed and tested on a local chain. On 15 December 2026 **no juror had registered** on Base Sepolia, so no dispute can be decided there. It can also be bought: [security.md](security.md) |
| Job escrow | Example in this repository. **Not deployed** |
| Tokens and stablecoins | Not built. ETH only |
| WalletConnect | Not built |
| On-chain index for very long lists | Not built. Planned for the next contract version: [scale-and-bots.md](../design/scale-and-bots.md) |
| Safe randomness for juries, appeals | Not built |

## Where to read next

| You want to | Read |
|---|---|
| See how the parts fit together and who holds money | [architecture.md](architecture.md) |
| Follow a game or a dispute step by step | [how-it-works.md](how-it-works.md) |
| Add a new kind of trade | [build-a-rulebook.md](build-a-rulebook.md) |
| Offer this in your wallet, exchange or app | [integrate.md](integrate.md) |
| Know which wallets were tried, or test yours | [wallets.md](wallets.md) |
| Know what can go wrong, and what cheating costs | [security.md](security.md) |
| Run, test or change the code | [CONTRIBUTING.md](../CONTRIBUTING.md) |
| Load addresses and ABIs in your program | [deployments.json](../deployments.json) and [abi/](../abi) |

## Try it in two minutes

You need [Node.js](https://nodejs.org) 22.13 or newer.

```bash
npm ci
npm run example:play   # one full game on a test chain inside the program
npm run example:list   # open challenges on Base Sepolia, read only
```

Neither needs a wallet or a key.

## Before real money

None of this is done. All of it must be, before anyone uses real money:

1. **Audit.** An outside firm checks every contract. The contracts can't be paused or repaired, so a bug stays.
2. **Legal review.** Games for stakes, escrow and holding money for others are regulated in many countries. So is offering them in an app.
3. **Randomness.** Juries are drawn with `blockhash`, which block producers can influence. Use a verifiable random source.
4. **Jury buying.** Anyone can register many wallets as jurors, and this is the cheapest attack in the project. Until it is solved, disputes don't protect strangers.

The open board uses neither the jury nor on-chain randomness, so points 3 and 4 concern trades with disputes. Points 1 and 2 concern everything.
