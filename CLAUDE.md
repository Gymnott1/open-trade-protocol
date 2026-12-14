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

## Working speed

These override any earlier rule or instruction that conflicts.

1. Before starting, say what you'll change and roughly how long it'll take. If it'll take much longer, stop and tell me why.
2. Do only what I asked. Don't redo, recheck or restyle anything else. If you notice another problem, list it in one line and leave it.
3. Test only what the change touches:
   - Website text or style: build, plus screenshots of changed screens at one phone and one desktop size.
   - Website logic: the tests for that part.
   - Contracts, or anything touching money, wallets or hidden moves: the related tests, with a failing test first.
4. Full suites, random runs, planted bugs, all screen sizes and static analysis run only when I say "release check", or before a deploy or publish.
5. Don't recompile or rerun what hasn't changed.
6. Report in under 10 lines: what changed, what you ran, what you didn't check, anything I must do.
