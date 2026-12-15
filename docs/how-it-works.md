<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# How it works

Amounts use a stake **S**. The poster pays S plus a deposit of 10%, so a pot is 2.1 S.

## A game on the open board

```mermaid
sequenceDiagram
  participant A as Poster
  participant C as TradeCore
  participant O as OpenRps
  participant B as Taker
  Note over A: picks a move and a secret, saves both
  A->>C: post, pays S + 10%
  C->>O: onPost, stores the fingerprint
  B->>C: take, pays S, shows no move
  C->>O: onTake, 30 minutes start
  Note over A,B: nobody can cancel from here
  B->>O: play, in a later block
  Note over O: the reveal window of 4 or 24 hours starts
  A->>O: reveal move and secret
  O->>O: checks the fingerprint
  O->>C: settle, splits the pot
  A->>C: withdraw
  B->>C: withdraw
```

**Why claim and move are two steps.** If the claim showed the move, a poster about to lose could cancel first. The contract also refuses a move in the same block as the claim.

| Result | Poster gets | Taker gets |
|---|---|---|
| Poster wins | 2.1 S | 0 |
| Taker wins | 0.1 S | 2 S |
| Draw | 1.1 S | S |

## Post

The contract stores a fingerprint: a hash of the move, a long random secret, the poster's address, the window, the board and the chain. Nobody can read the move from it. The poster can't change the move later.

A 4-hour challenge can be taken for 4 hours. A 24-hour challenge can be taken for 7 days.

## Cancel

```mermaid
flowchart TD
  P[Posted] --> Q{Has someone claimed it?}
  Q -->|No| R[Poster cancels at any time, gets 1.1 S back]
  Q -->|No, and the time to take it is over| T[Anyone can cancel, the money goes to the poster]
  Q -->|Yes| N[Refused. The game must finish]
  P --> X[Cancel and claim in the same block]
  X --> Y[Whichever the chain puts first counts. The other fails and that person pays only the fee]
```

## Missed deadlines

Whoever is late loses everything they put in. Anyone may press the button, so the winner doesn't have to be there.

```mermaid
flowchart TD
  C[Claimed] --> M{Taker moves within 30 minutes?}
  M -->|No| PA[finish: poster gets 2.1 S without revealing]
  M -->|Yes| V{Poster reveals within 4 or 24 hours?}
  V -->|Yes| W[The pot is split by the result]
  V -->|No| TA[finish: taker gets 2.1 S, even if the poster had won]
  C --> Z[Nobody calls finish for 30 days after the last day to take it]
  Z --> E[expire: both get back what they paid]
```

Deadlines include their last second. `finish` works from the next second on.

## Getting a hidden move back

```mermaid
flowchart LR
  G[Wallet signs one fixed text] --> K[key = hash of the signature]
  K --> H[secret = hash of key and label]
  L[Random public label, published when posting] --> H
  H --> F[fingerprint = hash of board, chain, poster, window, move, secret]
  F --> I[Try the three moves and see which fits]
```

The same wallet can rebuild the secret on another device. Wallets that sign differently each time can't, so they get a backup code. Details: [integrate.md](integrate.md#the-hidden-move).

## Free games

No chain, no wallet, no money. Messages go over public Nostr relays.

```mermaid
sequenceDiagram
  participant A as Player 1
  participant N as Nostr relays
  participant B as Player 2
  A->>N: I'm looking for a game
  B->>N: let's play
  Note over A,B: both pick within 30 seconds
  A->>N: fingerprint of my move
  B->>N: fingerprint of my move
  Note over A,B: each device waits until it has the other's fingerprint
  A->>N: my move and secret
  B->>N: my move and secret
  Note over A,B: each device checks the other's fingerprint and works out the result
```

There is no referee. Someone about to lose can leave, and then the round doesn't count. Nothing is at stake and nothing is recorded.

## Disputes

Only the `Delivery` rulebook has disputes. The open board doesn't need any, because a contract can check a move but not a parcel.

> **Not usable between strangers yet.** The jury can be bought cheaply, its randomness is weak, and no juror has registered on Base Sepolia. [security.md](security.md)

```mermaid
sequenceDiagram
  participant B as Buyer
  participant D as Delivery
  participant C as TradeCore
  participant J as Jury
  participant S as Seller
  B->>D: dispute, pays a deposit of 2%
  D->>C: hold, expire is blocked
  D->>J: open a case
  S->>J: respond within 24 hours, pays the same deposit
  Note over J: waits in line, largest deposit first, at most 7 days
  J->>J: draw, 3 of at least 6 free jurors
  Note over J: jurors commit hidden votes, then reveal, 1 hour each
  J->>J: tally, the majority decides
  D->>J: read the ruling
  D->>C: settle, splits the pot
```

```mermaid
stateDiagram-v2
  [*] --> AwaitingResponse: dispute opened
  AwaitingResponse --> Done: no answer, the claim stands
  AwaitingResponse --> AwaitingDraw: the other side pays
  AwaitingDraw --> Voting: 3 jurors drawn
  AwaitingDraw --> Done: both drop it, or 7 days pass, void
  Voting --> Done: 2 of 3 agree
  Voting --> AwaitingDraw: no majority, at most 3 juries
  Voting --> Done: 3 juries failed, void
```

| A juror who | Result |
|---|---|
| Votes with the majority | Keeps the stake, and gets a share of the fees |
| Votes against it | Loses half the stake, and the place |
| Stays silent | Loses the whole stake, and the place |

The times are those of `testnet-v2`. They were set at deployment and can't change.
