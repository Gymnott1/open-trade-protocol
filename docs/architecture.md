<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Architecture

There is no server of ours. The website is a set of files. Money and rules live in contracts on a public chain.

## The parts

```mermaid
flowchart TD
  subgraph Device[Your device]
    S[Website or your app]
    W[Wallet]
  end
  subgraph Public[Public servers run by others]
    R[Network servers for Base Sepolia]
    N[Nostr relays]
  end
  subgraph Chain[Contracts on Base Sepolia]
    C[TradeCore: holds the money]
    O[OpenRps: open board]
    G[RockPaperScissors: private games]
    D[Delivery: buyer, seller, rider]
    J[Jury: disputes, holds deposits and stakes]
    P[Poll: one vote per wallet]
  end
  S -->|asks for signatures and payments| W
  S -->|reads| R
  S -->|free games and free votes| N
  W -->|sends transactions| R
  R --> C
  R --> P
  C <-->|post, take, settle| O
  G -->|open, settle| C
  D -->|open, settle, hold| C
  D -->|open a case, read the ruling| J
```

People pay `TradeCore` directly. Rulebooks never receive money.

## Who holds money

| Contract | Holds | Who can take it out |
|---|---|---|
| `TradeCore` | Every pot, and what players haven't collected yet | Only the people who paid into that trade, each their own share, with `withdraw()` |
| `Jury` | Juror stakes and dispute deposits | Jurors and the two sides of a case, with its own `withdraw()` |
| `OpenRps`, `RockPaperScissors`, `Delivery` | Nothing. `Delivery` passes a dispute deposit straight on to the `Jury` | |
| `Poll` | Nothing | |
| Website, relays, network servers | Nothing | |

No contract has an owner, an admin key, a pause or an upgrade.

## What each part is trusted for

| Part | Trusted to | If it is bad or down |
|---|---|---|
| `TradeCore` | Keep pots safe and split them completely | A bug can't be repaired. Not audited |
| Rulebook | Split fairly | It can favour one side. It can't pay an outsider, or take more than its own pot |
| `Jury` | Judge fairly | It can be bought: [security.md](security.md) |
| Base (the chain) | Keep running and include transactions | If it stops, deadlines go on. An honest player can lose |
| Network server | Show the true state | It can hide or invent challenges, and it sees IP addresses. It can't take money |
| Wallet | Keep the key, sign only what was asked, send it | It can lose the player's money. No contract can prevent that |
| Nostr relay | Pass on messages of free games | Free games stop. No money is involved |
| Website host | Serve the real files | **A changed site could steal hidden moves or ask for wrong payments.** Compare what the wallet shows with the addresses in [deployments.json](../deployments.json) |

## Inside TradeCore

A trade is always in one state.

```mermaid
stateDiagram-v2
  [*] --> Funding: open, people known in advance
  [*] --> Posted: post, one free seat
  Funding --> Active: the last person pays
  Funding --> Closed: cancel, all refunded
  Posted --> Active: take
  Posted --> Closed: cancel, poster refunded
  Active --> Closed: settle by the rulebook
  Active --> Closed: agree by everyone
  Active --> Closed: expire, all refunded
```

- **Two ways in.** `open` is for people who know each other's addresses. `post` and `take` are for strangers: one seat stays free and the first to pay gets it.
- **Three ways out of an active trade.** The rulebook settles, everyone agrees on a split, or the safety exit returns what each person paid after `expiry`.
- **Closing only writes down who is owed what.** People collect with `withdraw()`. Someone whose wallet refuses money only blocks themselves.
- **A dispute can hold a trade.** Then `expire` is blocked until the rulebook settles. `agree` still works.

## Reading without a server

`OpenRps.page(before, count)` returns challenges, newest first, with stake, deadlines and results. It is a free call, so a list, statistics or a ranking need no indexer up to some thousands of challenges. Limits and plans: [scale-and-bots.md](../design/scale-and-bots.md).

## Versions

| Version | State | Difference |
|---|---|---|
| `testnet-v2` | Current. Its source is published on [Blockscout](https://base-sepolia.blockscout.com/address/0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4) | Open board, `Poll`, open seats in `TradeCore` |
| `testnet-v1` | Superseded, still on the chain | No open board |

Contracts can't be upgraded. A new version means new addresses, and running trades finish on the old ones.
