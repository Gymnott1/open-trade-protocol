# Build task: Open Trade Protocol MVP

`MVP.md` is in this folder. Read all of it first. It is the specification, and its appendix holds starting code.

## State of the starting code
- The four contracts compiled with Solidity 0.8.26 (viaIR, optimiser 200 runs, evmVersion paris).
- The tests have never completed a run. A Ganache version hit a two-minute limit and the cause is unknown.
- No security review. Assume there are bugs.

## Rules
- Test money only. Local chain first, then Base Sepolia. Never mainnet.
- Never ask me to paste a private key in chat. Use a `.env` file and add it to `.gitignore`.
- Keep the core rule: a rulebook can only split a pot among the people who paid into it.
- If you find a flaw in the design, show a failing test, explain it in plain words, then fix it. Ask me first if the fix changes how money or deposits move.
- Do not report something as working unless you ran it. Paste the real output.

## Phases (stop after each and report)

**1. Setup and tests**
- Create a Hardhat project (Foundry is fine if already installed). Copy the contracts from the appendix unchanged.
- Port the appendix tests to it and make them run.

**2. Attack the contracts**
Add tests for: reentrancy on both `withdraw` functions; copied and replayed commits; acting after deadlines; a juror who is secretly a party; draining or locking funds through `agree`, `expire`, `cancel` and disputes; randomised sequences checking that each contract's balance always covers what it owes. Run Slither if it can be installed.

**3. Command line game**
`scripts/deploy.js` and `scripts/play.js` with: `new`, `join`, `start`, `commit`, `reveal`, `resolve`, `status`, `withdraw`. Save each move secret to a local ignored file. Give me exact commands for two players in two terminals.

**4. Testnet**
Deploy to Base Sepolia. Tell me how to get test ETH. Record the contract addresses.

**5. Web app (only after I say so)**
A small mobile-friendly page to connect a wallet and play.

## Gaps to propose solutions for, without building yet
See section 7 of `MVP.md`, especially randomness, jury buying, appeals and no-pickup blame.

## Report format after each phase
I will paste your report to another assistant, so make it self-contained:

1. Phase and what you built (files)
2. Commands run and their real output, including failures
3. Bugs or design flaws found, and what you changed
4. Not done or not verified
5. Questions for me
6. Next step
