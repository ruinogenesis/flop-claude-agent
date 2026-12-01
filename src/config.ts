// Reads settings from .env and checks them before anything is spent.

import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

// The project's .env file comes first. The surrounding shell is only a
// fallback for names the file does not contain, because tools that launch
// this program (Claude Code, for one) set variables of their own, and those
// must not change which key, model or effort the agent uses.
function readEnvFile(): Record<string, string | undefined> {
  try {
    return parseEnv(readFileSync(".env", "utf8"));
  } catch {
    return {}; // No .env file: use the shell's variables.
  }
}

const fileSettings = readEnvFile();

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORT_LEVELS)[number];

/** Used when AGENT_MODEL is not set. The cheapest current Claude model. */
export const DEFAULT_MODEL = "claude-haiku-5-5";

export interface Config {
  anthropicApiKey: string;
  /** Which Claude model is the agent's brain, for example claude-haiku-5-5 or claude-opus-5-5. */
  model: string;
  effort: Effort;
  /** Undefined means "no FLOP key yet": free FLOP tools work, paid ones explain why they cannot. */
  flopApiKey: string | undefined;
  /** Undefined means "use the FLOP client's default gateway". */
  flopBaseURL: string | undefined;
  flopMaxCalls: number;
  /** Undefined means "send no per-call cost ceiling". */
  flopMaxCostPerCall: number | undefined;
}

function optional(name: string): string | undefined {
  // An empty line in .env, such as "FLOP_API_KEY=", means "not set". It does
  // not fall through to the shell.
  const value = (fileSettings[name] ?? process.env[name])?.trim();
  return value ? value : undefined;
}

function required(name: string): string {
  const value = optional(name);
  if (!value) {
    throw new Error(`${name} is not set. Copy .env.example to .env and fill it in.`);
  }
  return value;
}

function positiveNumber(name: string): number | undefined {
  const raw = optional(name);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`${name} must be a number above 0, but it is "${raw}".`);
  }
  return value;
}

/** The gateway address from .env, if one was given. Needs no keys. */
export function flopBaseURL(): string | undefined {
  return optional("FLOP_BASE_URL");
}

export function loadConfig(): Config {
  const effort = optional("AGENT_EFFORT") ?? "medium";
  if (!(EFFORT_LEVELS as readonly string[]).includes(effort)) {
    throw new Error(`AGENT_EFFORT must be one of ${EFFORT_LEVELS.join(", ")}, but it is "${effort}".`);
  }

  const maxCalls = positiveNumber("FLOP_MAX_CALLS") ?? 5;
  if (!Number.isInteger(maxCalls)) {
    throw new Error(`FLOP_MAX_CALLS must be a whole number, but it is "${maxCalls}".`);
  }

  return {
    anthropicApiKey: required("ANTHROPIC_API_KEY"),
    model: optional("AGENT_MODEL") ?? DEFAULT_MODEL,
    effort: effort as Effort,
    flopApiKey: optional("FLOP_API_KEY"),
    flopBaseURL: flopBaseURL(),
    flopMaxCalls: maxCalls,
    flopMaxCostPerCall: positiveNumber("FLOP_MAX_COST_PER_CALL"),
  };
}
