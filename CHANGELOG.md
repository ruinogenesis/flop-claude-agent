# Changelog

## 0.2.1 (3 Dec 2026)

**Changed**

- The CLI launcher's credential filter now matches only generic secret names. It no longer names any vendor, and it also catches names containing `ACCESS_KEY` or `CREDENTIAL`, such as `AWS_ACCESS_KEY_ID` and `GOOGLE_APPLICATION_CREDENTIALS`.

## 0.2.0 (3 Dec 2026): wallet toolkit, agent removed

The AI agent is gone. FLOP's wallet route through its official CLI needs no AI agent and no API keys, so the repo now holds only the wallet tools.

**Removed**

- The Claude-powered agent: `src/` (agent loop, the three FLOP gateway tools and their spending limits, settings, the model catalog check) and `tsconfig.json`.
- The dependencies `@anthropic-ai/sdk`, `@flop-labs/client`, `tsx`, `typescript` and `@types/node`.
- The npm scripts `start`, `models` and `typecheck`.
- The settings `ANTHROPIC_API_KEY`, `FLOP_API_KEY`, `FLOP_BASE_URL`, `AGENT_MODEL`, `AGENT_EFFORT`, `FLOP_MAX_CALLS` and `FLOP_MAX_COST_PER_CALL`.

**Added**

- `npm run balance`: the wallet's balance and FLOPScan link, read from the public address without the password.
- `npm run scout`: a read-only live miner check that ranks miners by recently settled sessions, proves their endpoints and prints a ready command.

**Changed**

- The repo was renamed from `flop-claude-agent` to `flop-testnet-toolkit`. GitHub redirects the old links.
- `.env.example` holds only the wallet settings, with the rule for quoting the password.
- The README describes the toolkit.

## 0.1.0 (2 Dec 2026): first version

- A Claude-powered agent that used the FLOP gateway as a paid inference tool, with a per-run spending cap.
- The locked-down CLI launcher, the offline wallet check and the faucet helper, which carry over to 0.2.0.
