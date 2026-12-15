<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Contributing

Test money only. Nothing here is audited.

## Set up

You need [Node.js](https://nodejs.org) 22.13 or newer. The website tests also need Chrome and Firefox.

```bash
npm ci
npm run compile
```

## Run

| Command | Does |
|---|---|
| `npm run local` | The website with its own test chain, contracts, relay and test wallets, all on this computer |
| `npm run web` | The website on this computer, with the contracts on Base Sepolia |
| `npm run example:play` | One full game without the website |
| `npm run example:list` | Open challenges on Base Sepolia, read only |

How to play: [PLAY.md](PLAY.md).

## Test

| Command | Covers | Takes about |
|---|---|---|
| `npx hardhat test` | All contracts, with attacks and random games | 10 minutes |
| `npx hardhat test test/board.test.js` | One file | Under a minute |
| `npm run test:fuzz` | Longer random runs against a model | 3 minutes |
| `npm run test:examples` | The rulebook example and the integration client | 1 minute |
| `npm run test:web` | The website in real browsers, on a local chain and relay | 11 minutes |

Run what your change touches. Run everything before a release.

After changing a contract:

```bash
npm run docs     # copies the contracts into MVP.md
npm run export   # writes abi/ and deployments.json
```

A test fails if you forget the first. `node scripts/export.js --check` tells you about the second.

## Where things are

| Folder | Holds |
|---|---|
| `contracts/` | The contracts. `contracts/mocks/` is for tests only |
| `test/` | Contract tests. Names with **KNOWN GAP** record weaknesses that still exist |
| `web/`, `web-test/` | The website and its tests |
| `examples/` | A rulebook and an integration client to copy from |
| `abi/`, `deployments.json` | For other software. Generated, don't edit |
| `deployments/` | Records written when contracts are deployed |
| `docs/`, `design/` | Documentation, and why things are the way they are |

## Rules

1. **No owner and no admin key** in any contract.
2. **A rulebook can only split a pot among the people who paid in.**
3. **A failing test first,** then the fix.
4. **For every feature, write down** what cheating costs, what an honest person pays in money, time and locked funds, and the cheapest foul play left. Test that attack. If cheating still pays, say so.
5. **No tracking, no analytics, no server of ours.** The website contacts only the addresses in its lists.
6. **Never commit keys.** `.env`, `.secrets/` and `.player2/` stay out of git. Nobody here will ever ask for a private key or secret phrase.
7. Test networks only.

## Send a change

1. Fork the repository and make a branch.
2. Keep it small: one change, with its tests.
3. Open a pull request. Say what changed, what you ran, and what you didn't check.

Deployed contracts can't be changed. A contract change waits for the next version.

## Report a weakness

Nothing here holds real money, so you can open a public issue. Describe the steps, what the attacker pays and what they gain. A failing test is the best report. Known weaknesses: [docs/security.md](docs/security.md).

## Licence

MIT: [LICENSE](LICENSE). By sending a change you agree to publish it under the same licence.
