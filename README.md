<!-- Copyright (c) 2026 Open Trade Protocol contributors. MIT License, see LICENSE. -->
# Open Trade Protocol

Two people who don't trust each other lock money in a contract, and fixed rules decide who gets it. Nobody owns the contracts, and nobody can change them. A pot can only be split among the people who paid into it.

The first trade that works is rock paper scissors against a stranger, with hidden moves.

> **Test network. No real money. Not audited.** Games for stakes use test ETH on Base Sepolia, which is free and has no value. Never use a wallet that holds real money.

**[Play it](https://gymnott1.github.io/open-trade-protocol/)**: free games need no wallet and no account.

## Documentation

| You want to | Read |
|---|---|
| Know what works and what doesn't | [Overview](docs/README.md) |
| See how the parts fit together | [Architecture](docs/architecture.md) |
| Follow a game or a dispute step by step | [How it works](docs/how-it-works.md) |
| Add a new kind of trade | [Build a rulebook](docs/build-a-rulebook.md) |
| Offer this in a wallet or app | [Integrate](docs/integrate.md) |
| See which wallets were tested | [Wallets](docs/wallets.md) |
| Know the weaknesses and what cheating costs | [Security](docs/security.md) |
| Run, test or change the code | [Contributing](CONTRIBUTING.md) |

## Official site and addresses

Check a copy against these. They are listed here and nowhere else.

| | |
|---|---|
| Site | <https://gymnott1.github.io/open-trade-protocol/> |
| Repository | <https://github.com/Gymnott1/open-trade-protocol> |
| Network | Base Sepolia, chain id 84532. A test network |
| TradeCore | [`0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4`](https://base-sepolia.blockscout.com/address/0x0eebAeeCB1D4C850aF3270fcAbF4329bD9a066B4) |
| OpenRps, the open board | [`0xbCDE6f56bf3d99ef053FbDDaeCb45403586E5219`](https://base-sepolia.blockscout.com/address/0xbCDE6f56bf3d99ef053FbDDaeCb45403586E5219) |
| Poll | [`0xeDdb0ad308d32A1d66faaA94599184be7e0C82A9`](https://base-sepolia.blockscout.com/address/0xeDdb0ad308d32A1d66faaA94599184be7e0C82A9) |
| RockPaperScissors | [`0x72c216E0ffE3e1132945790b58fD3A34a72F35e6`](https://base-sepolia.blockscout.com/address/0x72c216E0ffE3e1132945790b58fD3A34a72F35e6) |
| Jury | [`0x5351839280dc36A2cA3126d5930006CC4012ea3c`](https://base-sepolia.blockscout.com/address/0x5351839280dc36A2cA3126d5930006CC4012ea3c) |
| Delivery | [`0x3191369ef2607efcccb88a8Ce68fc32bb880C16e`](https://base-sepolia.blockscout.com/address/0x3191369ef2607efcccb88a8Ce68fc32bb880C16e) |

The same addresses, for programs: [deployments.json](deployments.json).

## Please don't impersonate

You may run your own copy. If you do, don't present it as the official site, and use your own name, domain and contract addresses. A copy that looks like this site can mislead people about where their money goes.

## Built on Open Trade Protocol

If you build on it, we'd be glad of a credit link. It's a request, not a condition. You can paste this into your README or site:

```markdown
Built on [Open Trade Protocol](https://github.com/Gymnott1/open-trade-protocol).
```

## License and attribution

[MIT](LICENSE). Copyright (c) 2026 Open Trade Protocol contributors.

Anyone may use, copy, change and share the code, also in paid products. Copies and substantial parts must keep the copyright and licence notice. The bundled libraries keep their own licences: [web/vendor/LICENSES.txt](web/vendor/LICENSES.txt).

If you use this in research or a product, please cite it:

```text
Open Trade Protocol contributors (2026). Open Trade Protocol. https://github.com/Gymnott1/open-trade-protocol
```

The same in a form citation tools read: [CITATION.cff](CITATION.cff).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a weakness: [CONTRIBUTING.md](CONTRIBUTING.md#report-a-weakness).

**Disclaimer:** this runs on a test network, with no real money, and it has not been audited. It is provided as is, without warranty of any kind.
