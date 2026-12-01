# flop-claude-agent

A starter agent in TypeScript. **Claude is the brain; the FLOP gateway is a paid tool it can use.**

## Why it is built this way

FLOP does not serve Claude. On 1 December 2026 its public catalog listed two models, `qwen/qwen2.5-0.5b-instruct` and `qwen/qwen3-14b`. So the agent reasons with a Claude model through Anthropic's API and buys inference from FLOP only when a task calls for it.

```
you ──> agent.ts ──> Claude               (Anthropic API, ANTHROPIC_API_KEY)
                          │ asks for a tool
                          ▼
                      flop.ts ──> FLOP gateway ──> miners   (FLOP_API_KEY)
```

| Key | Needed | Pays for | Where it comes from |
|---|---|---|---|
| `ANTHROPIC_API_KEY` | Yes | The Claude model | The Claude Console. Real money, or the monthly API credit of a Max, Ultra or Team plan. |
| `FLOP_API_KEY` | Not to start | FLOP inference | A FLOP gateway operator. Test FLOP only. |

## Setup

You need Node.js 22 or later.

1. Install the packages: `npm install`
2. Run the free check, which needs no keys: `npm run models`
3. Copy `.env.example` to `.env` and fill in `ANTHROPIC_API_KEY`. `FLOP_API_KEY` can stay empty.
4. Start the agent: `npm start`

Things to type once it is running:

- `List the FLOP models and tell me which is cheapest.` (works without a FLOP key)
- `Check my FLOP allowance.` (needs a FLOP key)
- `Ask the cheapest FLOP model for a one-line joke, then tell me what it cost.` (needs a FLOP key, paid)

For a single request without the chat: `npm start -- "List the FLOP models."`

## Choosing the Claude model

`AGENT_MODEL` in `.env` picks the model. The default is Claude Haiku 5.5: this agent only chooses between three tools and reads short results, which the cheapest model handles.

| `AGENT_MODEL` | Input, per million tokens | Output, per million tokens | Use it when |
|---|---|---|---|
| `claude-haiku-5-5` | from $0.10 | from $0.50 | The default. Simple tool calls like this agent's. |
| `claude-sonnet-5-5` | $2 | $10 | Haiku skips steps or misreads results. |
| `claude-opus-5-5` | $4 | $20 | The agent grows into long, hard tasks. |

Prices are Anthropic's list prices on 1 December 2026, from the [models overview](https://platform.claude.com/docs/en/models/overview). `AGENT_EFFORT` sets how much the model thinks; `medium` is Anthropic's suggested start for Haiku 5.5.

Settings in `.env` win over variables already set in your shell, and the agent always talks to `api.anthropic.com` with the key from `.env`. So starting it from inside another tool, such as Claude Code, cannot change its key, model or effort.

## Getting a FLOP key

As of 1 December 2026:

- Self-serve key enrollment has ended. FLOP CLI 0.10.5 (30 November 2026) answers `flop agent credential` with "Trial enrollment has ended" on both Devnet and Testnet.
- Gateway keys are now issued by gateway operators. A key works only on the gateway that issued it, so set `FLOP_BASE_URL` to match.
- FLOP's other route is paying a miner directly from a funded wallet. This starter does not do that yet.

Older guides, including parts of FLOP's own docs, still describe the retired enrollment.

## What each file does

| File | Job |
|---|---|
| `src/agent.ts` | Entry point: reads settings, runs the terminal chat. |
| `src/loop.ts` | The agent loop and Claude's instructions (`SYSTEM_PROMPT`). Start here to change behavior. |
| `src/flop.ts` | The three FLOP tools and the spending limits. Add your own tools here. |
| `src/config.ts` | Reads and checks `.env`. |
| `src/list-models.ts` | The free catalog check behind `npm run models`. |

## Spending limits

- `FLOP_MAX_CALLS` caps paid FLOP calls per run (default 5). Failed calls count, because a failed call may still have been paid for.
- `FLOP_MAX_COST_PER_CALL`, when set, is sent to the gateway as `max_cost_flop` on every paid call.
- Paid calls are never retried automatically. Each one prints a request id, which the FLOP client's `getCredentialReceipt` can look up later.

These limits live in this program, not on the chain: a bug here could get past them. Before letting an agent run unattended, also set on-chain spend limits (FLOP docs, "Agent accounts and spend control").

## Request rules already handled in `loop.ts`

The request is kept to what the current Claude models accept. The strictest is Claude Opus 5.5:

- No `temperature`, `top_p`, `top_k` or forced `tool_choice`: Opus 5.5 rejects them.
- No `thinking` setting. Thinking depth is set with `AGENT_EFFORT`, and `max_tokens` covers thinking plus the answer.
- Each reply is sent back unmodified on the next step, including thinking blocks.

Sources: the [Claude Opus 5.5 migration guide](https://platform.claude.com/docs/en/models/opus-5-5/migration-guide), the [Claude Haiku 5.5 migration guide](https://platform.claude.com/docs/en/models/haiku-5-5/migration-guide) and the [effort guide](https://platform.claude.com/docs/en/build-with-claude/effort).

## What has and has not been tested

- Type-checked against `@anthropic-ai/sdk` 1.15.0 and `@flop-labs/client` 0.2.2.
- The whole loop ran end to end against simulated Anthropic and FLOP servers, with and without a FLOP key.
- **Not** run against the live services, because that needs your keys. Expect small surprises on the first live run. The likeliest is `GET /keys/me`: only `remaining_quota` and `expires_at` are documented, so the tool reports those two and just the names of any other fields.

## If something goes wrong

| What you see | Likely cause |
|---|---|
| `ANTHROPIC_API_KEY is not set` | `.env` is missing or the key is empty. |
| `No FLOP gateway key is configured` | Expected until you have a FLOP key. Listing models still works. |
| FLOP `HTTP 401` | The key is wrong, expired or revoked, or `FLOP_BASE_URL` points at a different gateway than the one that issued it. |
| A quota or allowance error from FLOP | The allowance is used up or expired. Faucet funds do not refill it. |
| Anthropic `401` | The Anthropic key is wrong. |
| Anthropic `404` | `AGENT_MODEL` is not a model id Anthropic knows. |
| Anthropic `400` | A request setting the model rejects was added. See the rules above. |

## Keep your keys safe

`.env` is in `.gitignore`. Never commit it, paste it into a chat, or include it in a bug report. The same goes for your FLOP wallet seed, which this project never needs.

## Versions

Versions are pinned to the ones the FLOP docs reference. `@flop-labs/client` 0.2.3 was also on npm on 1 December 2026; this project stays on 0.2.2 until the docs move.
