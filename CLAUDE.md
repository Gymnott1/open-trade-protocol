# Open Trade Protocol

A trade protocol that nobody owns: expensive to cheat, cheap for honest users, hard to play foul. No loans. No database or backend of our own.

## Standing rules

- Test money only. Never mainnet. Never ask the user to paste a private key.
- No owner or admin keys in contracts.
- Core rule: a rulebook can only split a pot among the people who paid in.
- For every feature, state what cheating costs, what an honest user pays (money, time, locked funds) and the cheapest foul play left. Test that attack. If cheating still profits, say so plainly.
- Write failing tests before fixes. Report only what you ran, with real output.
- Commit locally. Don't push, publish or redeploy until the user says so.
- Work in parts. Stop and report after each part, and wait for the go-ahead.

## Facts

- `testnet-v2` is the code deployed on Base Sepolia (`deployments/84532.json`). The website plays on it through `web/js/deployment.js`. `testnet-v1` is older (`deployments/84532-testnet-v1.json`).
- `MVP.md` contains a copy of the contracts. Run `npm run docs` after changing one; a test checks it.
