<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Integrate

For wallets, exchanges and apps that want to offer the open board: rock paper scissors for test ETH, between strangers.

> **Test network only. Not audited.** Don't offer this with real money: [before real money](README.md#before-real-money).

You need no permission, no account and no key from us. Copy [open-rps.js](../examples/integrate/open-rps.js), about 130 lines on top of ethers, or call the contracts yourself.

```bash
npm ci
npm run example:play   # list, post, claim, move, recover, reveal, collect on a test chain
npm run example:list   # open challenges on Base Sepolia, read only
```

## Addresses and versions

Load them from [deployments.json](../deployments.json). ABIs are plain arrays in [abi/](../abi).

| Contract, `testnet-v2` | Base Sepolia, chain id 84532 |
|---|---|
| TradeCore | `0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4` |
| OpenRps | `0xbCDE6f56bf3d99ef053FbDDaeCb45403586E5219` |
| Poll | `0xeDdb0ad308d32A1d66faaA94599184be7e0C82A9` |

- Use the version named in `current`. `testnet-v1` has no open board.
- Contracts never change. A new version has new addresses, and old trades finish on the old ones. Keep old addresses in your app until their trades are over.
- **Pin the addresses in your release.** Don't load them from a web address at run time, or whoever controls it can send your users' money elsewhere.

## One game, call by call

```mermaid
sequenceDiagram
  participant P as Poster's app
  participant C as TradeCore
  participant O as OpenRps
  participant T as Taker's app
  P->>P: save move and secret
  P->>C: post(OpenRps, stake, data) with 1.1 stakes
  T->>O: page(0, 100), free
  T->>C: take(id, OpenRps, fingerprint) with 1 stake
  T->>T: wait for the next block
  T->>O: play(id, move)
  P->>O: page(id + 1, 1) on every server, free
  P->>O: reveal(id, move, secret)
  P->>C: withdraw()
  T->>C: withdraw()
```

| Step | Who | Call | Pays | Gas measured | Gas our site sets |
|---|---|---|---|---|---|
| Post | Poster | `TradeCore.post(OpenRps, stake, data)`, `data = abi.encode(uint32 window, bytes32 fingerprint, bytes32 label)` | stake + stake / 10, exactly | 331,566 | 450,000 |
| Cancel | Poster, or anyone after `takeBy` | `TradeCore.cancel(id)` | 0 | 49,990 | 90,000 |
| Claim | Taker | `TradeCore.take(id, OpenRps, data)`, `data = abi.encode(bytes32 fingerprint)` | stake, exactly | 106,573 | 180,000 |
| Move | Taker | `OpenRps.play(id, move)` | 0 | 63,342 | 110,000 |
| Reveal | Anyone with the secret | `OpenRps.reveal(id, move, secret)` | 0 | 116,257 | 200,000 |
| Finish | Anyone, after a missed deadline | `OpenRps.finish(id)` | 0 | 75,556 | 150,000 |
| Collect | Each player | `TradeCore.withdraw()` | 0 | 29,892 | 100,000 |

Moves: 1 rock, 2 paper, 3 scissors. Windows: 14400 or 86400 seconds. Smallest stake: 0.0001 ETH. There is no largest one.

## The hidden move

```
message     = the text below, with the OpenRps address in lower case and the chain id
signature   = personal_sign(message), as lower case hex with 0x
key         = keccak256(utf8(signature))          the text of the hex, not its bytes
label       = 32 random bytes, new for every challenge, as lower case hex with 0x
secret      = keccak256(utf8(key + " " + label))  both as hex text with one space between
fingerprint = keccak256(abi.encode(address OpenRps, uint256 chainId, address poster, uint32 window, uint8 move, bytes32 secret))
```

The message, with an empty line between the parts:

```
Open Trade Protocol, test network

This opens my hidden moves.

Sign it only on the site where you play. Whoever has this signature can see your hidden moves and beat you. It cannot move money out of your wallet.

Board 0xbcde6f56bf3d99ef053fbddaecb45403586e5219 on chain 84532
```

- **The contract only checks the fingerprint.** How you make the secret is up to you, as long as it's long and random. Use the recipe above if players should be able to open their move in our site or other apps. A test compares the two.
- **Ask for the signature twice and compare.** If they differ, the wallet can't bring the move back. Use 32 random bytes as `key` and make the player keep them as a backup code. Do the same for accounts that are contracts (`eth_getCode` isn't `0x`).
- **To recover:** read the `label` from the `Challenge` event in block `postedIn`, make the secret, and try the three moves until the fingerprint fits.
- `OpenRps.fingerprint(...)` gives the same answer. **Never call it with a real secret on someone else's server.** Calculate it on the device.

## Deadlines

All times are seconds on the chain's clock. Read it from the newest block, because a device's clock may be wrong.

| Deadline | Length | Field in `page` | When it's missed |
|---|---|---|---|
| Claim a challenge | 4 hours for a 4-hour window, 7 days for a 24-hour one | `takeBy` | Anyone can `cancel`. The poster is refunded |
| Taker's move | 30 minutes after the claim | `due`, while `move` is 0 | `finish`: the poster gets everything |
| Poster's reveal | 4 or 24 hours after the move | `due`, once `move` is set | `finish`: the taker gets everything |
| Safety exit | 30 days after `takeBy` | `TradeCore.info(id).expiry` | Anyone can `expire`. Both get their own money back |

A deadline includes its last second.

## Reading

`OpenRps.page(before, count)` returns challenges with an id below `before`, newest first. Use 0 to start at the top. 100 rows are about 77 KB. Many servers refuse more than about 1,000 rows.

| `state` | `taker` | `move` | `shown` | Means |
|---|---|---|---|---|
| 4 | none | 0 | 0 | Open, if `takeBy` hasn't passed |
| 2 | set | 0 | 0 | Claimed, waiting for the taker's move |
| 2 | set | 1 to 3 | 0 | Moved, waiting for the reveal |
| 3 | none | 0 | 0 | Cancelled |
| 3 | set | 1 to 3 | 1 to 3 | Played. `(shown + 3 - move) % 3`: 0 draw, 1 poster won, 2 taker won |
| 3 | set | 0 | 4 | The taker missed the deadline |
| 3 | set | 1 to 3 | 4 | The poster missed the deadline |
| 3 | set | any | 0 | Closed by agreement or by the safety exit |

`TradeCore.balances(address)` is what someone can collect, from all their trades together.

## Events

| Contract | Event | Topic 0 |
|---|---|---|
| OpenRps | `Challenge(uint256 indexed id, address indexed poster, uint256 stake, uint32 window, bytes32 fingerprint, bytes32 label)` | `0x10c0cf9ce9ecb266b3cb77efafb72296bf934776624f17b83898a050dc7478bf` |
| OpenRps | `Claimed(uint256 indexed id, address indexed taker, uint64 moveBy)` | `0x256f29960f4ca4c9edefa6e4ec17ff08de430f3b54bd616546275e01721f674e` |
| OpenRps | `Moved(uint256 indexed id, uint8 move, uint64 revealBy)` | `0xbfea84810456c2d540cdf1d6fbf8baca7a8ea4a888997b2ff41f71ca0ca3ca85` |
| OpenRps | `Revealed(uint256 indexed id, uint8 move)` | `0x4105048da870d53e5d1897a04b28ff7adcb26454cb905eddf8756d2677d3a7b2` |
| OpenRps | `Missed(uint256 indexed id, address who)` | `0x42a4f0374a7e6920b1dba3047e948fa3feaddd37a4dbb6ab98684a5eb115d51e` |
| TradeCore | `Posted(uint256 indexed id, address indexed module, address indexed poster, uint256 paid, uint256 wanted, uint64 takeBy)` | `0x50cc4f4204990c11543b8a050fd29939e5b9ae36082a18bd002bb6e552dd6369` |
| TradeCore | `Taken(uint256 indexed id, address indexed taker)` | `0x6d206e54d59c77bb1608b59558016b3cacf2015bbc4d132d65a75c5067ad26c8` |
| TradeCore | `Closed(uint256 indexed id, uint256[] shares)` | `0x309665b8d7dbfc1c27f625c073b6cab64238c8901228ab78fa576f8359e1db94` |
| TradeCore | `Cancelled(uint256 indexed id, address by)` | `0x26deca31ff8139a06c52453ce8985d34f7648a6d9af1d283c4063d052c355a0f` |
| TradeCore | `Withdrawn(address indexed who, uint256 amount)` | `0x7084f5476618d8e60b11ef0d7d3f06914655adb8793e28ff7f018d4c76d505d5` |
| TradeCore | `Opened(uint256 indexed id, address indexed module, address[] parties, uint256[] amounts)` | `0xf21a9599cfa00ec2ff84102aa6d6166b511ed2d57b0b6e4adfbd710acc2db3c1` |
| TradeCore | `Funded(uint256 indexed id, address indexed party)` | `0x4d43fc3b3939ffa6d3af7a7099a731dae887cf31e7c94a6ef374e677e9a30d25` |
| TradeCore | `Offered(uint256 indexed id, address indexed party, uint256[] shares, uint64 validUntil)` | `0x5804c1f74e3a83da89e149e3502a0ee8f3967ba54f37c52c18775ede7fffe2f3` |
| TradeCore | `Held(uint256 indexed id)` | `0x6faaa770dd9dbd334ac7a36f6f58ee129341bdd47ff7edef27d5ca7fc8581193` |
| Poll | `Voted(address indexed voter, bool likes)` | `0x8eb81cb806dbb3d8a2f94981614331a55dfd90e06a42fdc362ca3ca96981d92f` |

**`TradeCore` events cover every rulebook, also ones written by strangers.** Check that `module` is the `OpenRps` address, or use the events of `OpenRps`.

## Every function

### TradeCore

| Function | Selector | Who, and what for |
|---|---|---|
| `post(address,uint256,bytes)` payable | `0xe82c42b6` | Anyone. Opens a trade with one free seat |
| `take(uint256,address,bytes)` payable | `0x80b4186a` | Anyone but the poster. Pays for the free seat |
| `cancel(uint256)` | `0x40e58ee5` | Someone who paid, or anyone after the deadline, while the trade isn't active yet |
| `withdraw()` | `0x3ccfd60b` | Anyone. Collects everything they are owed |
| `agree(uint256,uint256[],uint64,uint256)` | `0x8fc0d167` | A party. Offers or accepts a split: id, shares, valid until, `offerEpoch` |
| `expire(uint256)` | `0xbf81bf43` | Anyone, after `expiry`. Refunds both |
| `open(address[],uint256[],uint64,uint64)` | `0xb962463a` | A rulebook. Opens a trade between known people |
| `fund(uint256)` payable | `0xca1d209d` | A party of such a trade. Pays their part |
| `settle(uint256,uint256[])` | `0x71384969` | The rulebook only |
| `clearOffers(uint256)` | `0x04e47ba6` | The rulebook only |
| `hold(uint256)` | `0x49c910c0` | The rulebook only |
| `info(uint256)` view | `0x2e340599` | The whole trade |
| `isActive(uint256)` view | `0x82afd23b` | |
| `balances(address)` view | `0x27e235e3` | What someone can collect |
| `funded(uint256,address)` view | `0xd923058f` | |
| `offerEpoch(uint256)` view | `0x9d84a5f5` | Needed for `agree` |
| `nextId()` view | `0x61b8ce8c` | The id the next trade will get |

### OpenRps

| Function | Selector | Who, and what for |
|---|---|---|
| `play(uint256,uint8)` | `0x5cd7692e` | The taker, once, within 30 minutes |
| `reveal(uint256,uint8,bytes32)` | `0x9a42f3aa` | Anyone with the secret |
| `finish(uint256)` | `0xd353a1cb` | Anyone, after a missed deadline |
| `page(uint256,uint256)` view | `0xebb9e69c` | The list |
| `game(uint256)` view | `0xcddbe729` | One game, with `claimedIn` |
| `fingerprint(address,uint32,uint8,bytes32)` view | `0xdc5826b5` | For checking your own calculation |
| `used(address,bytes32)` view | `0x41a1c110` | Whether a poster used a fingerprint before |
| `MIN_STAKE()` view, `MOVE_TIME()` view | `0xcb1c2b5c`, `0x36da114d` | 0.0001 ETH, 1800 seconds |
| `core()` view | `0xf2f4eb26` | |
| `onPost(uint256,address,uint256,uint256,bytes)`, `onTake(uint256,address,bytes)` | `0x0fae8e60`, `0x2edc3c86` | TradeCore only |

### Poll

| Function | Selector | Who, and what for |
|---|---|---|
| `vote(bool)` | `0x4b9f5c98` | Any wallet, once |
| `yes()` view, `no()` view, `voted(address)` view, `QUESTION()` view | `0x4c6c9b78`, `0xb6c52ae8`, `0xaec2ccae`, `0x442c676e` | The result. It counts wallets, not people |

`RockPaperScissors`, `Delivery` and `Jury` aren't needed for the open board. Their functions are in [abi/](../abi), and in plain words in [MVP.md](../MVP.md).

## Errors

The contracts answer with these texts. Try each call with `eth_call` first: it's free and shows the text.

| Text | From | Means | Tell the player |
|---|---|---|---|
| `not open` | take | Someone was faster, it was cancelled, or the time is over | Choose another. Nothing was paid |
| `not this challenge` | take | This id now has other terms | Load the list again |
| `other rulebook` | take | The id belongs to another kind of trade | Don't offer it |
| `own offer` | take | It's the player's own challenge | |
| `wrong amount` | take, fund | The payment isn't exactly the stake | Your bug |
| `claim first` | play | Sent in the block of the claim | Wait one block |
| `too late to move` | play | The 30 minutes are over | The stake is lost |
| `not your move` | play | Not the taker, or the move is already in | |
| `nothing to reveal` | reveal | No move from the taker yet, or the game is over | **You sent a secret too early: see rule 4** |
| `too late to reveal` | reveal | The window is over | The taker wins |
| `does not fit` | reveal | Wrong move or secret | Try the backup |
| `not yet` | finish | The deadline hasn't passed | Wait |
| `cannot cancel` | cancel | Already claimed or closed, or not the player's to cancel | The game goes on |
| `fingerprint used` | post | The same hidden move was posted before | Make a new label |
| `stake too small` | post | Below 0.0001 ETH | |
| `stake plus 10% deposit` | post | The payment isn't exactly 1.1 stakes | Your bug |
| `4 or 24 hours` | post | Another window | Your bug |
| `bad move` | play, reveal | Not 1, 2 or 3 | Your bug |
| `not active` | play, finish, agree | The trade is over | |
| `nothing` | withdraw | Nothing to collect | |
| `send failed` | withdraw | The account refuses ETH | |
| `trade moved on`, `offer expired` | agree | The offer no longer counts | Make a new one |
| `not expired`, `dispute open` | expire | The safety exit isn't open | |
| `already voted` | vote | One vote per wallet | |

Rulebook authors can also meet `only core`, `not module`, `must split whole pot`, `length`, `deadlines`, `zero amount`, `duplicate`, `2-10 parties`, `not funding`, `already funded` and `not a party`.

## Safety rules you must not skip

Each one prevents a way to lose the whole stake.

1. **Save the move and the secret before you ask for the payment,** and make sure a backup exists. Without them the poster loses by deadline. If saving fails, don't post.
2. **Send the fingerprint the player saw with the claim.** It stops them from paying for something else under the same number.
3. **Never send claim and move together, and never ask for the move before the claim is in a block.** Until then the poster can see it and cancel.
4. **Never let the secret leave the device before the taker's move is on the chain.** Whoever has it can claim the challenge and win. A refused transaction shows it too. Ask more than one server whether the move is there, and wait if any of them says no.
5. **Show the 30 minutes loudly, and make sure the move arrives.** Read the chain yourself instead of trusting "sent". If it isn't in a block after some seconds, offer to send it again. The contract refuses a second move, so that's safe.
6. **Remind the poster to come back.** Nobody can warn them while your app is closed. Offer a calendar entry or a notification.
7. **Offer "choose for me", with secure randomness.** `Math.random` can be guessed. Bots read old games and win against habits.
8. **Use only the `OpenRps` address from the record.** Anyone can write a rulebook that always favours the poster.
9. **Don't show or sign split offers (`agree`) without a clear warning.** After the move, a poster who has lost can offer a "refund" to a taker who doesn't know the result yet.
10. **Say "test network, no real money" where people pay,** and refuse every other chain id.
11. **Never ask for a private key or a secret phrase.** Treat the backup signature like a password: whoever has it can read all of that player's hidden moves.

## What it costs an honest player

| | Poster | Taker |
|---|---|---|
| Locked | 1.1 stakes, until someone takes it and the game ends | 1 stake, up to 30 minutes plus the window |
| Network fees per game, at 0.006 gwei | About 0.000003 ETH | About 0.000001 ETH |
| Must come back | Within 4 or 24 hours after the move | Must stay for the second step |

There is no fee for us or for integrators. The contracts can't pay anyone but the two players.

## What you take on

- **Your servers see your users' IP addresses and wallets.** So do the network servers you use.
- **A list can contain spam, and wins can be faked** by playing against oneself. Limit how many rows one wallet gets, and don't give prizes for rankings.
- **Law.** Games for stakes are regulated in many countries. Ask a lawyer before you offer anything with value.

More: [security.md](security.md). Wallet makers: [wallets.md](wallets.md).
