// Everything that touches the FLOP gateway lives here.
//
// Claude never talks to FLOP directly. It asks for one of the three tools
// below, this file runs it, and the result goes back to Claude as text.
// That keeps every FLOP spend behind the limits set in .env.

import { randomUUID } from "node:crypto";
import type Anthropic from "@anthropic-ai/sdk";
import {
  DEFAULT_BASE_URL,
  FlopClient,
  FlopHTTPError,
  type FlopTask,
  type NonStreamingChatCompletionRequest,
} from "@flop-labs/client";

/** What Claude is told about each tool. The descriptions are its only manual. */
export const flopToolDefinitions: Anthropic.Tool[] = [
  {
    name: "flop_list_models",
    description:
      "List the models the FLOP gateway currently advertises, with context size, output limit, " +
      "price per token and supported parameters. Free. A listed model is not guaranteed to accept work.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "flop_check_allowance",
    description:
      "Read the FLOP gateway allowance for this agent: remaining quota in FLOP and when it expires. " +
      "Free. Call it before paid work and whenever a paid call is refused.",
    input_schema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "flop_ask_model",
    description:
      "Send one prompt to a model on the FLOP network and return its answer. PAID: every call spends " +
      "the user's FLOP allowance and counts against a small per-run call budget, including calls that fail. " +
      "Use a model id from flop_list_models. Never repeat a call that failed or timed out.",
    input_schema: {
      type: "object",
      properties: {
        model: { type: "string", description: "Model id exactly as flop_list_models returned it." },
        prompt: { type: "string", description: "The complete, self-contained prompt for the FLOP model." },
        system: { type: "string", description: "Optional system instruction for the FLOP model." },
        max_tokens: {
          type: "integer",
          description: "Upper limit on the answer's length in tokens. Defaults to 512. Keep it small.",
        },
      },
      required: ["model", "prompt"],
    },
  },
];

export interface ToolOutcome {
  content: string;
  isError: boolean;
}

export interface FlopToolsOptions {
  /** Leave undefined until you have a FLOP gateway key. Listing models needs none. */
  apiKey?: string | undefined;
  baseURL?: string | undefined;
  maxCalls: number;
  maxCostPerCall?: number | undefined;
  /** Replaceable for tests. Defaults to the built-in fetch. */
  fetch?: typeof globalThis.fetch;
  log?: (line: string) => void;
}

const ok = (value: unknown): ToolOutcome => ({ content: JSON.stringify(value, null, 2), isError: false });
const fail = (message: string): ToolOutcome => ({ content: message, isError: true });

const NO_KEY =
  "No FLOP gateway key is configured (FLOP_API_KEY is empty in .env), so this tool cannot run. " +
  "Do not try again. Tell the user that listing models still works without a key.";

/** Same rule the FLOP client applies: a bare origin gets "/v1" appended. */
export function resolveBaseURL(baseURL: string | undefined): string {
  const url = new URL(baseURL ?? DEFAULT_BASE_URL);
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.origin}${path === "" ? "/v1" : path}`;
}

function shorten(value: unknown, limit = 300): string {
  const text = typeof value === "string" ? value : (JSON.stringify(value) ?? "");
  return text.length > limit ? `${text.slice(0, limit)}...` : text;
}

export class FlopTools {
  private readonly client: FlopClient;
  private readonly apiKey: string | undefined;
  private readonly baseURL: string;
  private readonly fetcher: typeof globalThis.fetch;
  private readonly maxCalls: number;
  private readonly maxCostPerCall: number | undefined;
  private readonly log: (line: string) => void;

  private task: FlopTask;
  private callsMade = 0;
  private flopSpent = 0;

  constructor(options: FlopToolsOptions) {
    this.apiKey = options.apiKey;
    this.baseURL = resolveBaseURL(options.baseURL);
    this.fetcher = options.fetch ?? globalThis.fetch;
    this.maxCalls = options.maxCalls;
    this.maxCostPerCall = options.maxCostPerCall;
    this.log = options.log ?? (() => {});
    this.client = new FlopClient({
      baseURL: this.baseURL,
      fetch: this.fetcher,
      ...(this.apiKey === undefined ? {} : { apiKey: this.apiKey }),
    });
    this.task = this.client.task();
  }

  /** True once a FLOP gateway key is set. Without one, only listing models works. */
  get hasKey(): boolean {
    return this.apiKey !== undefined;
  }

  /**
   * Call once per user request. The gateway groups paid calls by task, so
   * each new piece of work gets its own id instead of sharing one forever.
   */
  startTask(): void {
    this.task = this.client.task();
  }

  /** One line for the user after each turn. */
  summary(): string {
    return `FLOP paid calls this run: ${this.callsMade}/${this.maxCalls}, reported cost: ${this.flopSpent} FLOP`;
  }

  /** Runs the tool Claude asked for. Never throws: problems go back to Claude as an error result. */
  async run(name: string, input: unknown): Promise<ToolOutcome> {
    try {
      switch (name) {
        case "flop_list_models":
          return await this.listModels();
        case "flop_check_allowance":
          return await this.checkAllowance();
        case "flop_ask_model":
          return await this.askModel(input);
        default:
          return fail(`Unknown tool "${name}".`);
      }
    } catch (error) {
      if (error instanceof FlopHTTPError) {
        return fail(`The FLOP gateway answered HTTP ${error.status}: ${shorten(error.body)}`);
      }
      return fail(`The FLOP call did not complete: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async listModels(): Promise<ToolOutcome> {
    const list = await this.client.listModels({ signal: AbortSignal.timeout(15_000) });
    return ok(
      list.data.map((model) => ({
        id: model.id,
        name: model.name,
        context_length: model.context_length,
        max_completion_tokens: model.top_provider.max_completion_tokens,
        usd_per_prompt_token: model.pricing.prompt,
        usd_per_completion_token: model.pricing.completion,
        supported_parameters: model.supported_parameters,
      })),
    );
  }

  // The FLOP client has no method for this endpoint, so it is a plain request.
  private async checkAllowance(): Promise<ToolOutcome> {
    if (this.apiKey === undefined) return fail(NO_KEY);
    const response = await this.fetcher(`${this.baseURL}/keys/me`, {
      headers: { Authorization: `Bearer ${this.apiKey}`, Accept: "application/json" },
      redirect: "manual", // never forward the credential to another address
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      return fail(`The FLOP gateway answered HTTP ${response.status}: ${shorten(await response.text())}`);
    }

    const body: unknown = await response.json();
    const fields = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
    const expiresAt = fields["expires_at"];
    return ok({
      remaining_quota_flop: fields["remaining_quota"] ?? null,
      expires_at_ms: expiresAt ?? null,
      expires_at: typeof expiresAt === "number" ? new Date(expiresAt).toISOString() : null,
      // Only the names of the remaining fields, so nothing unexpected is passed on.
      other_fields: Object.keys(fields).filter((key) => key !== "remaining_quota" && key !== "expires_at"),
    });
  }

  private async askModel(input: unknown): Promise<ToolOutcome> {
    if (this.apiKey === undefined) return fail(NO_KEY);
    const args = typeof input === "object" && input !== null ? (input as Record<string, unknown>) : {};
    const model = args["model"];
    const prompt = args["prompt"];
    const system = args["system"];
    const maxTokens = args["max_tokens"] ?? 512;

    if (typeof model !== "string" || model.trim() === "") return fail('"model" must be a model id.');
    if (typeof prompt !== "string" || prompt.trim() === "") return fail('"prompt" must be non-empty text.');
    if (system !== undefined && typeof system !== "string") return fail('"system" must be text.');
    if (typeof maxTokens !== "number" || !Number.isInteger(maxTokens) || maxTokens < 1) {
      return fail('"max_tokens" must be a whole number above 0.');
    }

    if (this.callsMade >= this.maxCalls) {
      return fail(
        `The budget of ${this.maxCalls} paid FLOP calls for this run is used up. ` +
          "Do not call this tool again. Answer with what you already have and tell the user.",
      );
    }
    // Counted before sending: a call that fails or times out may still have been paid for.
    this.callsMade += 1;

    // Our own id for this request. If the answer is lost, the same id finds
    // the gateway's receipt later, so nobody has to guess whether it was paid.
    const requestId = randomUUID();
    this.log(`  [flop] paid call ${this.callsMade}/${this.maxCalls} to ${model}, request id ${requestId}`);

    const messages: NonStreamingChatCompletionRequest["messages"] =
      system === undefined
        ? [{ role: "user", content: prompt }]
        : [
            { role: "system", content: system },
            { role: "user", content: prompt },
          ];

    const request: NonStreamingChatCompletionRequest = {
      model,
      messages,
      max_tokens: maxTokens,
      stream: false,
    };
    if (this.maxCostPerCall !== undefined) request.max_cost_flop = this.maxCostPerCall;

    try {
      const completion = await this.task.createChatCompletion(request, {
        idempotencyKey: requestId,
        signal: AbortSignal.timeout(120_000),
      });
      const cost = completion.usage.cost_flop;
      if (typeof cost === "number") this.flopSpent += cost;

      const choice = completion.choices[0];
      return ok({
        answer: choice?.message.content ?? null,
        finish_reason: choice?.finish_reason ?? null,
        prompt_tokens: completion.usage.prompt_tokens,
        completion_tokens: completion.usage.completion_tokens,
        cost_flop: cost ?? null,
        request_id: requestId,
      });
    } catch (error) {
      if (error instanceof FlopHTTPError) {
        const retry = error.retryAfter ? ` Retry-After: ${error.retryAfter}.` : "";
        return fail(
          `The FLOP gateway refused request ${requestId} with HTTP ${error.status}: ${shorten(error.body)}.${retry} ` +
            "Do not repeat the call. Check the allowance and tell the user.",
        );
      }
      // Timeout or network failure: the gateway may have done the work anyway.
      return fail(
        `Request ${requestId} did not return an answer (${error instanceof Error ? error.message : String(error)}). ` +
          "It may still have been paid for. Do not repeat it. Tell the user the request id.",
      );
    }
  }
}
