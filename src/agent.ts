// Entry point. Run with:  npm start            (chat in the terminal)
//                  or:  npm start -- "task"   (one request, then exit)

import { createInterface } from "node:readline/promises";
import type Anthropic from "@anthropic-ai/sdk";
import { loadConfig } from "./config";
import { FlopTools } from "./flop";
import { createClaudeClient, runTurn } from "./loop";

async function main(): Promise<void> {
  const config = loadConfig();
  const log = (line: string) => console.log(line);

  const anthropic = createClaudeClient(config.anthropicApiKey);
  const flop = new FlopTools({
    apiKey: config.flopApiKey,
    baseURL: config.flopBaseURL,
    maxCalls: config.flopMaxCalls,
    maxCostPerCall: config.flopMaxCostPerCall,
    log,
  });
  const deps = { anthropic, flop, model: config.model, effort: config.effort, log };
  const messages: Anthropic.MessageParam[] = [];

  const ask = async (request: string): Promise<void> => {
    messages.push({ role: "user", content: request });
    const answer = await runTurn(deps, messages);
    console.log(`\n${answer}\n`);
    console.log(`(Claude model: ${config.model}, effort: ${config.effort}. ${flop.summary()})\n`);
  };

  const oneShot = process.argv.slice(2).join(" ").trim();
  if (oneShot) {
    await ask(oneShot);
    return;
  }

  console.log(`Agent ready: ${config.model} with FLOP tools. Type a request, or "exit" to quit.`);
  if (!flop.hasKey) {
    console.log("FLOP_API_KEY is empty: the agent can list FLOP models, but cannot check an allowance or make paid calls.");
  }
  console.log();
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  try {
    while (true) {
      const request = (await terminal.question("> ")).trim();
      if (request === "exit" || request === "quit") break;
      if (request === "") continue;
      try {
        await ask(request);
      } catch (error) {
        // Drop the unanswered request so the conversation stays valid.
        while (messages.length > 0 && messages.at(-1)?.role !== "assistant") messages.pop();
        console.error(`Request failed: ${error instanceof Error ? error.message : String(error)}\n`);
      }
    }
  } finally {
    terminal.close();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
