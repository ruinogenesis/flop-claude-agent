# FLOP Testnet Toolkit

Security-first command-line scripts for using a wallet on the **FLOP Labs Testnet**, a decentralized network where independent miners sell verified LLM inference. They claim Testnet FLOP from the faucet, find a miner that is serving right now, and run a paid inference session that settles on-chain. Everything goes through FLOP's official CLI and your own wallet file: no AI agent, no API keys, no other services.

Node.js 22 · FLOP CLI 0.11.0 · no other accounts needed

> **Formerly `flop-claude-agent` (retired).** Until 3 Dec 2026 this repo was called `flop-claude-agent` and held a Claude-powered agent that paid for FLOP inference through a gateway key. FLOP's wallet route needs no AI agent and no API keys, so the agent, its Anthropic and gateway dependencies and their keys were removed, and the repo was renamed `flop-testnet-toolkit`. The agent code stays in the git history (commit `1e5f912` and earlier). See [CHANGELOG.md](CHANGELOG.md).

## Highlights

- **Secrets stay out of child processes.** The CLI launcher builds a clean environment. It passes on only an allowlist from `.env` and drops every variable that looks like a credential, including any set by a parent tool. It also refuses commands that export, import or print keys.
- **An offline wallet check.** It confirms that the wallet file and password match, then prints only the public address and key type. It sends nothing over the network.
- **A balance check without the password.** It reads only the public address from the wallet file.
- **A faucet helper that never double-claims.** It retries a congested faucet politely and follows the faucet's own retry advice. When an outcome is uncertain, it re-checks the same signed claim (same nonce) rather than making a new one. On a cooldown, it reports the exact time the wallet can claim again.
- **A live miner scout.** It reads the last 30 minutes of channel activity on FLOPScan and derives each channel's ID (BLAKE2b-256) to match opens with settlements and refunds. It prefers miners settling signed offers of your size and holding a live offer you can use. For force-opens, it judges miners only on force-opens: whether they accepted, settled or refused. It also reads the network's fee level, proves the best endpoints live, then prints a ready command and a backup. It is read-only, needs no packages, and never touches the wallet.

## How a paid session works

```mermaid
flowchart LR
    U([You]) --> S["scripts/scout.mjs<br/>read-only miner check"]
    S -->|public data| P[("FLOPScan, offer feed, FLOP's node,<br/>miner directory, miner endpoints")]
    S -->|ready command| U
    U --> L["scripts/flop.mjs<br/>locked-down launcher"]
    L -->|wallet file + password only| CLI["FLOP CLI 0.11.0"]
    CLI -->|escrow, settle, faucet claim| N[("FLOP Testnet chain")]
    CLI -->|prompt, verified reply| M[("Miner endpoint")]
```

The CLI locks the escrow in an on-chain channel with one miner, sends one prompt, verifies the proof that comes back with the reply, and the miner settles the channel. There are two ways to open the channel:

| Path | How it opens | Use it for |
|---|---|---|
| `--via offer` | Uses a miner's signed offer and opens straight away. The miner set the price itself, so it won't turn the session down over the amount | Any size, whenever a fitting offer exists. Small sessions need it, because most miners ignore small force-opens |
| `--via force` | The miner has to accept first. If it doesn't, the CLI reclaims the escrow after about 11 minutes | Larger sessions when no fitting offer exists |

When the network is busy, fees rise, and some miners refuse a session after accepting a force-open if the escrow doesn't cover their own fees. The escrow then stays locked until the channel times out, about 20 minutes. Signed offers avoid this, so the scout tries them first and warns when a force-open looks risky at the current fee level.

If anything fails after the channel opens, the CLI reclaims the escrow itself once the channel's lifetime (`--max-duration`, 1,200 seconds by default) has passed, as long as it keeps running.

## Tested live on FLOP Testnet

In December 2026:

| Step | Result |
|---|---|
| Faucet claim | The faucet stayed congested for about 2 hours. The claim was paid on attempt 220, with no duplicate claim. |
| Paid session, signed offer | 0.9 FLOP was escrowed with a Testnet miner. One turn of 256 tokens was verified and the channel settled cooperatively on-chain. |
| Paid session, force-open | 9.6 FLOP was escrowed with a miner checked live minutes earlier. It settled cooperatively about 2 minutes after opening, at a time when roughly two in three large channels across the network were not settling. |
| Busy network, fee level near 5x | A 9.7 FLOP force-open was accepted and then refused, because the miner wanted about 16 FLOP to cover its fees at that level. The escrow came back after the channel timed out, at a cost of about 0.16 FLOP in fees. Minutes later, 9.6 FLOP through another miner's signed offer settled cooperatively. |

The scout was tested end to end against mocked copies of the public APIs, its channel-ID derivation matches real settled channels on-chain, and its fee-level reader was checked against FLOP's public node.

## Quick start

You need Node.js 22 or later.

```bash
npm install --ignore-scripts   # FLOP's CLI, pinned, plus two wallet libraries
cp .env.example .env           # then set your wallet file path and password
npm run wallet:check           # offline: do the file and password match?
npm run balance                # your balance and FLOPScan link
npm run faucet:claim           # once every 24 hours
npm run scout -- --amount 9.6  # find a miner settling right now
```

Then run the command the scout prints. On Windows PowerShell, use `copy` instead of `cp`, and `npm.cmd` instead of `npm`.

## Commands

| Command | What it does | Needs |
|---|---|---|
| `npm run wallet:check` | Offline wallet file and password check | Wallet settings |
| `npm run balance` | Balance and FLOPScan link, without the password | `FLOP_KEYSTORE` |
| `npm run faucet:claim` | Claims Testnet FLOP; options `--minutes N` (max 720) and `--nonce N` | Wallet settings |
| `npm run scout` | Ranks miners by recent settled sessions of your size, offers first, checks the best live and prints a command plus a backup; options `--amount`, `--minutes`, `--model`, `--top` | Nothing |
| `npm run flop -- …` | FLOP's official CLI, with a clean environment | Nothing |
| `npm run flop -- --wallet …` | The same, with the wallet attached | Wallet settings |

A paid session, with the values the scout prints:

```bash
npm run flop -- --wallet --network testnet session run --via offer \
  --miner <miner-address> --endpoint <miner-endpoint> --model <exact-model-name> \
  --max-flop 9.6 --max-tokens 256 --max-duration 1200 \
  --prompt "Say hello in one short sentence." --json
```

Success prints `"cooperative": true` and `"verified_turns": 1`. The reply text itself doesn't matter; it may ramble until the token limit.

Run the scout's backup command only if the first one failed without printing a channel ID. If a result prints a channel ID, that channel holds your escrow, so check it on FLOPScan before running anything else.

## Configuration

Everything lives in `.env`. Copy `.env.example` to start.

| Setting | Purpose |
|---|---|
| `FLOP_KEYSTORE` | Full path to the wallet's JSON export, kept outside the project |
| `FLOP_KEY_PASSWORD` | Its password, in single quotes. Without them, everything after a `#` is dropped |
| `FLOP_INDEXER_URL` | Where `--via offer` looks up miners' signed offers (FLOP's official feed by default) |
| `FLOP_RPC_TIMEOUT_MS` | How long the CLI waits to connect to FLOP's node |

## Session tips

- **Check the miner within about 10 minutes of running.** Miners go from healthy to overloaded quickly, and a directory can show a miner as ready while it isn't serving.
- **Don't trust a directory's minimum escrow.** It can lag far behind what a miner accepts right now. A signed offer's minimum is the miner's current price.
- **Copy the model name exactly** as the miner's endpoint reports it. The CLI compares it character for character, and only after the escrow is locked.
- **Keep about 0.35 FLOP spare** for the opening fee and a possible refund transaction. Fees rise when the network is busy.
- **Don't press Ctrl+C once a session starts.** The CLI reclaims a failed session's escrow itself, but only while it keeps running.

## Project structure

| File | Job |
|---|---|
| `scripts/flop.mjs` | Locked-down launcher for FLOP's CLI |
| `scripts/check-wallet.mjs` | Offline wallet check |
| `scripts/balance.mjs` | Balance check from the public address |
| `scripts/claim-faucet.mjs` | Faucet helper |
| `scripts/scout.mjs` | Read-only live miner scout |

## Security notes

- Git ignores `.env`, wallet files and local tool settings. Keep the wallet export in a folder outside the project.
- Nothing here needs a seed phrase or an API key, and the launcher won't print or export keys.
- Installs use `--ignore-scripts`, so downloaded packages can't run setup code, and FLOP's CLI is pinned to a tested version.
- The scout and the balance check never read the password. Everything they download is treated as data. The scout's only request to FLOP's node is a read of the fee level; it signs nothing.

## Status

- **Testnet only.** FLOP's Testnet tokens are for testing.
- **Pinned to FLOP CLI 0.11.0**, the version these steps were tested with. Update it when FLOP announces a required change. If a command stops with `RUNTIME_INCOMPATIBLE`, FLOP has upgraded the network and the CLI needs a newer release; nothing was signed or sent.
- The earlier AI agent was removed in 0.2.0; see the note at the top and [CHANGELOG.md](CHANGELOG.md).
