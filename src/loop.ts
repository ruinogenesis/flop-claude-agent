// The agent loop: ask Claude, run the tools it requests, hand the results
// back, and repeat until Claude gives a final answer.

import Anthropic from "@anthropic-ai/sdk";
import type { Effort } from "./config";
import { type FlopTools, flopToolDefinitions } from "./flop";

/** Stops a confused run from looping forever. One step is one reply from Claude. */
const MAX_STEPS = 12;

const SYSTEM_PROMPT = `You are an agent that can buy inference from the FLOP network on the user's behalf.

How to work:
- You do your own reasoning. Use the FLOP tools when the user asks for something from the FLOP network, or when handing a simple, self-contained subtask to a FLOP model is useful.
- Before the first paid call, list the models and check the allowance. Pick the cheapest model that can do the job and keep max_tokens small.
- Paid calls spend the user's FLOP allowance and a small call budget. Never repeat a paid call that failed or timed out: report the request id instead.
- FLOP models are small open models. Read their answers critically and say so when an answer looks wrong.
- Finish by telling the user what you did, which FLOP model you used and what it cost, if anything.`;

/**
 * Builds the Claude client. The key, token and address are all stated on
 * purpose: left out, the SDK would take ANTHROPIC_AUTH_TOKEN and
 * ANTHROPIC_BASE_URL from the shell, and a tool that launched this program
 * (Claude Code, for one) could have set them.
 */
export function createClaudeClient(apiKey: string, fetch?: typeof globalThis.fetch): Anthropic {
  return new Anthropic({
    apiKey,
    authToken: null,
    baseURL: "https://api.anthropic.com",
    ...(fetch === undefined ? {} : { fetch }),
  });
}

export interface AgentDeps {
  anthropic: Anthropic;
  flop: FlopTools;
  /** Claude model id, set by AGENT_MODEL in .env. */
  model: string;
  effort: Effort;
  log?: (line: string) => void;
}

/**
 * Handles one user request. `messages` is the conversation so far, ending
 * with the user's new message; it is extended in place so the next request
 * continues the same conversation. Returns Claude's final text.
 */
export async function runTurn(deps: AgentDeps, messages: Anthropic.MessageParam[]): Promise<string> {
  const log = deps.log ?? (() => {});
  deps.flop.startTask();

  for (let step = 0; step < MAX_STEPS; step += 1) {
    // Kept to what every current Claude model accepts. Claude Opus 5.5 rejects
    // temperature/top_p/top_k, forced tool_choice and a "thinking" setting
    // other than adaptive, so none of them is sent. Thinking depth is set
    // with effort alone.
    const response = await deps.anthropic.messages.create({
      model: deps.model,
      max_tokens: 16_000, // covers Claude's thinking plus its visible answer
      system: SYSTEM_PROMPT,
      tools: flopToolDefinitions,
      messages,
      output_config: { effort: deps.effort },
    });

    // Keep the whole reply exactly as received. It can contain thinking
    // blocks, and the API rejects the next request if they are edited or dropped.
    messages.push({ role: "assistant", content: response.content });

    // Find text by block type, never by position: thinking blocks come first.
    const text = response.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n")
      .trim();

    if (response.stop_reason === "tool_use") {
      const results: Anthropic.ToolResultBlockParam[] = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;
        log(`  [claude] wants ${block.name}`);
        const outcome = await deps.flop.run(block.name, block.input);
        results.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: outcome.content,
          is_error: outcome.isError,
        });
      }
      messages.push({ role: "user", content: results });
      continue;
    }

    if (response.stop_reason === "refusal") {
      return "Claude declined this request.";
    }
    if (response.stop_reason === "max_tokens") {
      return `${text}\n\n(The answer was cut off at the max_tokens limit.)`.trim();
    }
    return text || "(Claude returned no text.)";
  }

  return `Stopped after ${MAX_STEPS} steps without a final answer.`;
}
