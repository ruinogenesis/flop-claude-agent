# FLOP Claude Agent

An AI agent for the **FLOP Labs Testnet**, a decentralized network where independent miners sell LLM inference. **A Claude model does the reasoning, and FLOP's network is a paid tool the agent can call.** Alongside the agent sit small, security-first scripts for running a FLOP wallet from the command line: a locked-down CLI launcher, an offline wallet check and a faucet helper that never claims twice.

TypeScript · Node.js 22 · Anthropic SDK · FLOP client and CLI

## Highlights

- **Two-model design.** Claude plans, chooses tools and checks results. FLOP's small open models take delegated subtasks that are paid for per call.
- **Hard spending limits.** The agent has a per-run cap on paid calls and an optional per-call cost ceiling, which is sent to the gateway. A paid call is never retried automatically.
- **Secrets stay out of child processes.** The CLI launcher builds a clean environment. It passes on only an allowlist from `.env` and drops every variable that looks like a credential, including any set by a parent tool. It also refuses commands that export, import or print keys.
- **A client that can't be redirected.** The Claude client fixes its API key and endpoint, so a tool that launches the agent can't point it somewhere else.
- **A faucet helper that never double-claims.** It retries a congested faucet politely and follows the faucet's own retry advice. When an outcome is uncertain, it re-checks the same signed claim (same nonce) rather than making a new one. On a cooldown, it reports the exact time the wallet can claim again.
- **An offline wallet check.** It confirms that the wallet file and password match, then prints only the public address and key type. It sends nothing over the network.
- **Requests built for current Claude models.** They work with Claude Opus, Sonnet and Haiku 5.5: no sampling parameters, thinking depth set by an effort level, and every reply passed back unmodified.

## Architecture

```mermaid
flowchart LR
    U([You]) --> A["agent.ts + loop.ts<br/>agent loop"]
    A <-->|reasoning| C["Claude<br/>Anthropic API"]
    A -->|tool calls| T["flop.ts<br/>3 tools + spend limits"]
    T -->|gateway key| G["FLOP gateway"] --> M[("FLOP miners")]

    U --> L["scripts/flop.mjs<br/>locked-down launcher"]
    L -->|wallet file + password only| CLI["FLOP CLI 0.10.5"]
    CLI -->|signed sessions and faucet claims| N[("FLOP Testnet<br/>chain + miners")]
```

There are two ways to pay for inference:

| Route | How it pays | Used by |
|---|---|---|
| Gateway | A FLOP gateway key and its allowance | The agent's `flop_ask_model` tool |
| Wallet | The wallet escrows FLOP on-chain and pays a miner directly | `npm run flop -- --wallet session run …` |

## Tested live on FLOP Testnet

In December 2026, using this repo's scripts:

| Step | Result |
|---|---|
| Faucet claim | The faucet stayed congested for about 2 hours. The claim was paid on attempt 220, with no duplicate claim. |
| Paid inference session | 0.9 FLOP was escrowed with a Testnet miner through a signed session offer. The miner generated 256 tokens and 1 turn was verified. The session settled cooperatively on-chain. |

The Claude agent loop is type-checked, and it has been tested end to end against simulated Anthropic and FLOP gateway servers.

## Quick start

You need Node.js 22 or later.

```bash
npm ci                    # install the pinned versions
npm run models            # free check: what the FLOP gateway offers (no keys needed)
cp .env.example .env      # then fill in ANTHROPIC_API_KEY
npm start                 # chat with the agent
```

On Windows PowerShell, use `copy` instead of `cp`. If PowerShell blocks `npm`, use `npm.cmd`.

Things to try once it's running:

- `List the FLOP models and tell me which is cheapest.`
- `Ask the cheapest FLOP model for a one-line joke, then tell me what it cost.` (needs a FLOP gateway key)

## Commands

| Command | What it does | Needs |
|---|---|---|
| `npm run models` | Lists FLOP's models, free | Nothing |
| `npm start` | Interactive agent chat | `ANTHROPIC_API_KEY` |
| `npm start -- "…"` | One request, no chat | `ANTHROPIC_API_KEY` |
| `npm run wallet:check` | Offline wallet file and password check | `FLOP_KEYSTORE`, `FLOP_KEY_PASSWORD` |
| `npm run faucet:claim` | Claims Testnet FLOP; options `--minutes N` (max 720) and `--nonce N` | Wallet settings |
| `npm run flop -- …` | FLOP's official CLI, with a clean environment | Nothing |
| `npm run flop -- --wallet …` | The same, with the wallet attached | Wallet settings |
| `npm run typecheck` | TypeScript check | Nothing |

An example of a paid wallet session. Choose a miner that FLOPScan shows with recent paid sessions:

```bash
npm run flop -- --wallet --network testnet session run \
  --miner <miner-address> --model <model-id> \
  --prompt "Hello" --max-flop 0.9 --via offer --json
```

## Configuration

Everything lives in `.env`. Copy `.env.example` to start.

| Setting | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | The Claude model that runs the agent (required for `npm start`) |
| `FLOP_API_KEY`, `FLOP_BASE_URL` | Gateway key and the gateway that issued it (optional) |
| `FLOP_KEYSTORE`, `FLOP_KEY_PASSWORD` | Path to the wallet's JSON export, kept outside the project, and its password |
| `AGENT_MODEL`, `AGENT_EFFORT` | Which Claude model to use (Haiku 5.5 by default) and how hard it thinks |
| `FLOP_MAX_CALLS`, `FLOP_MAX_COST_PER_CALL` | Spending limits for the agent's paid calls |
| `FLOP_INDEXER_URL`, `FLOP_RPC_TIMEOUT_MS` | Optional settings passed through to FLOP's CLI, such as where `--via offer` looks up miners' session offers |

## Project structure

| File | Job |
|---|---|
| `src/agent.ts` | Entry point: reads the settings and runs the terminal chat |
| `src/loop.ts` | The agent loop and Claude's instructions |
| `src/flop.ts` | The three FLOP tools (`flop_list_models`, `flop_check_allowance`, `flop_ask_model`) and the spending limits |
| `src/config.ts` | Reads and validates `.env` |
| `src/list-models.ts` | The free catalog check |
| `scripts/flop.mjs` | Locked-down launcher for FLOP's CLI |
| `scripts/check-wallet.mjs` | Offline wallet check |
| `scripts/claim-faucet.mjs` | Faucet helper |

## Security notes

- Git ignores `.env`, wallet files and local tool settings. Keep the wallet export in a folder outside the project.
- Nothing here needs a seed phrase, and the launcher won't print or export keys.
- The spending limits are enforced by this program, not by the chain. Before letting an agent run unattended, also set FLOP's on-chain spend limits.

## Status

- **Testnet only.** FLOP's Testnet tokens are for testing.
- **Gateway keys:** FLOP's self-serve key enrollment ended in late November 2026, and keys now come from gateway operators. Until you have one, the wallet route works without a key.
- **Next:** give the agent a tool for wallet sessions, so Claude can pay a miner directly within the same limits.
