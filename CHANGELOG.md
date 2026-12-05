# Changelog

## 0.2.3 (5 Dec 2026)

**Changed**

- FLOP CLI 0.11.0, which uses SDK 0.15.0. FLOP upgraded Testnet to runtime 1014047, and CLI 0.10.5 refused every command with `RUNTIME_INCOMPATIBLE`. Nothing was signed or sent. The `session run` options these steps use are unchanged.

## 0.2.2 (4 Dec 2026)

**Changed**

- The scout tries signed offers first, for any amount. A miner qualifies when it settled signed offers of about your size and holds a live offer that accepts your amount and doesn't expire within about 2 minutes. The miner prices its own offer, so it can't turn the session down over the amount after the escrow is locked.
- Force-open miners are judged on force-opens alone. A force-open counts against a miner when the miner never accepted it, or accepted it and then let it time out. Previously a miner that settled only signed offers could be recommended for a force-open it would never accept. Offer-only miners are no longer suggested for force-opens.
- Miners are judged only on sessions between half and one and a half times your amount. Settling large escrows doesn't show that a miner will accept a smaller one.
- The scout prints a backup command for a second miner, with a reminder to run it only if the first fails before a channel opens.
- On Windows, the printed commands start with `npm.cmd`.

**Added**

- The scout reads the network's fee level from FLOP's public node. It warns when a force-open of your amount risks being refused after the miner accepts it, which happens when fees are high.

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
