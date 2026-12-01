// A free first test: prints what the FLOP gateway advertises.
// Needs no keys and spends nothing. Run with:  npm run models

import { FlopClient, FlopHTTPError } from "@flop-labs/client";
import { flopBaseURL } from "./config";
import { resolveBaseURL } from "./flop";

const baseURL = resolveBaseURL(flopBaseURL());
const client = new FlopClient({ baseURL });

try {
  const list = await client.listModels({ signal: AbortSignal.timeout(15_000) });

  console.log(`${list.total_count} model(s) advertised by ${baseURL}\n`);
  for (const model of list.data) {
    console.log(model.id);
    console.log(`  name:        ${model.name}`);
    console.log(`  context:     ${model.context_length} tokens`);
    console.log(`  max output:  ${model.top_provider.max_completion_tokens} tokens`);
    console.log(`  price (USD): ${model.pricing.prompt} per prompt token, ${model.pricing.completion} per completion token`);
    console.log(`  parameters:  ${model.supported_parameters.join(", ")}`);
    console.log();
  }
  console.log("A listed model is discovery data only. It does not prove that inference will be accepted.");
} catch (error) {
  if (error instanceof FlopHTTPError) {
    console.error(`The FLOP gateway at ${baseURL} answered HTTP ${error.status}.`);
  } else {
    const cause = error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : "";
    console.error(`Could not reach the FLOP gateway at ${baseURL}${cause}.`);
    console.error("Check your internet connection and the FLOP_BASE_URL setting in .env.");
  }
  process.exitCode = 1;
}
