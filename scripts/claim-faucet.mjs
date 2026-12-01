// Keeps trying FLOP's Testnet faucet politely until one claim is paid,
// following the CLI's own advice after every attempt.
//
//   npm run faucet:claim                       try for up to 120 minutes
//   npm run faucet:claim -- --minutes 300      try for longer (at most 720)
//   npm run faucet:claim -- --nonce <number>   start from the nonce FLOP's
//                                              CLI told you to retry with
//
// Stop it any time with Ctrl+C. It never claims twice: after an uncertain
// result it only re-checks that same claim, as FLOP's CLI instructs.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const launcher = fileURLToPath(new URL("./flop.mjs", import.meta.url));
const EVERY_SECONDS = 30; // shortest pause between attempts, before jitter
const MAX_UNCLEAR_IN_A_ROW = 5; // failures with no faucet answer before giving up

function option(name, fallback, min, max) {
  const at = process.argv.indexOf(name);
  if (at < 0) return fallback;
  const value = Number(process.argv[at + 1]);
  if (!Number.isFinite(value) || value < min || value > max) {
    console.error(`${name} must be a number from ${min} to ${max}.`);
    process.exit(1);
  }
  return value;
}

// A nonce is only ever digits; anything else is refused before it reaches the CLI.
function nonceOption() {
  const at = process.argv.indexOf("--nonce");
  if (at < 0) return undefined;
  const value = String(process.argv[at + 1] ?? "");
  if (!/^\d{1,20}$/.test(value)) {
    console.error("--nonce must be the number FLOP's CLI printed, digits only.");
    process.exit(1);
  }
  return value;
}

const minutes = option("--minutes", 120, 1, 720);
const deadline = Date.now() + minutes * 60_000;
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const stamp = () => new Date().toLocaleTimeString();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const when = (ms) =>
  new Date(ms).toLocaleString(undefined, { weekday: "short", hour: "2-digit", minute: "2-digit" });

function duration(seconds) {
  if (seconds < 90) return `${Math.round(seconds)} s`;
  const total = Math.ceil(seconds / 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} h ${m} min` : `${m} min`;
}

// The CLI prints one JSON object (with --json), possibly after warning lines.
function parseJson(text) {
  const lines = String(text ?? "").split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].trimStart().startsWith("{")) continue;
    try {
      return JSON.parse(lines.slice(i).join("\n"));
    } catch {
      // Not the start of the object; keep looking.
    }
  }
  return undefined;
}

function attempt(nonce) {
  const args = [launcher, "--wallet", "--network", "testnet", "faucet", "request", "--json"];
  if (nonce !== undefined) args.push("--nonce", nonce);
  const run = spawnSync(process.execPath, args, { encoding: "utf8" });
  const paid = run.status === 0;
  return {
    paid,
    result: paid ? parseJson(run.stdout) : parseJson(run.stderr),
    text: `${run.stdout ?? ""}\n${run.stderr ?? ""}`.trim(),
  };
}

function finish(code, lines) {
  for (const line of lines) console.log(line);
  process.exit(code);
}

// undefined: the CLI picks a fresh nonce and checks the faucet is open first
let nonce = nonceOption();
let lastSent = nonce;
let tries = 0;
let unclear = 0;

process.on("SIGINT", () => {
  const lines = [`\nStopped by you after ${tries} attempt(s).`];
  if (lastSent) {
    lines.push(`Last nonce sent: ${lastSent}. To check whether that attempt was paid, without claiming again:`);
    lines.push(`  ${npm} run flop -- --wallet --network testnet faucet request --nonce ${lastSent}`);
  }
  finish(130, lines);
});

console.log(
  `Trying FLOP's Testnet faucet for up to ${minutes} min${nonce ? `, starting with nonce ${nonce}` : ""}. Press Ctrl+C to stop.`,
);

while (true) {
  tries += 1;
  const { paid, result, text } = attempt(nonce);

  if (paid && result) {
    finish(0, [
      `[${stamp()}] Attempt ${tries}: claim paid, ${result.amount} FLOP. Transfer: ${result.transfer}${result.finalized ? " (final)" : ""}.`,
      `  tx_hash: ${result.tx_hash}`,
      `  nonce:   ${result.nonce}`,
      ...(result.next ? [`  next:    ${result.next}`] : []),
    ]);
  }
  if (!result) {
    finish(1, [`[${stamp()}] Attempt ${tries}: unexpected output, stopping. The output was:`, text]);
  }

  if (result.nonce) lastSent = String(result.nonce);
  const next = String(result.next ?? "");
  const message = String(result.message ?? "");
  const label = [result.code, result.reason].filter(Boolean).join(" / ") || "no code";

  // Stop for anything a retry cannot fix or that needs your attention.
  if (/genesis|not the signer|does not offer/i.test(message)) {
    finish(1, [`[${stamp()}] Attempt ${tries}: ${label}. Stopping, because this needs checking:`, message]);
  }
  if (result.next_eligible_at) {
    finish(1, [`[${stamp()}] Attempt ${tries}: your wallet's own 24-hour limit. It can claim again at ${result.next_eligible_at}.`]);
  }

  // Work out the next nonce exactly as the CLI advises.
  let why;
  if (/do not sign a new one/.test(next)) {
    nonce = String(result.nonce); // uncertain: only ever re-check this same claim
    why = "outcome uncertain, re-checking the same claim";
    unclear = 0;
  } else if (/without --nonce/.test(next)) {
    nonce = undefined; // nothing was paid; the CLI says to claim fresh
    why = "nothing paid, claiming fresh";
    unclear = 0;
  } else if (/--nonce (\d+)/.test(next)) {
    nonce = next.match(/--nonce (\d+)/)[1];
    why = "nothing paid";
    unclear = 0;
  } else if (result.retryable === true) {
    why = "faucet not open yet, nothing sent"; // keep the current nonce choice
    unclear = 0;
  } else if (result.status === undefined) {
    unclear += 1; // the faucet was not reached, so nothing was sent
    why = `faucet not reached (${unclear}/${MAX_UNCLEAR_IN_A_ROW})`;
    if (unclear >= MAX_UNCLEAR_IN_A_ROW) {
      finish(1, [`[${stamp()}] Attempt ${tries}: the faucet could not be reached ${unclear} times in a row. Stopping:`, message]);
    }
  } else {
    finish(1, [`[${stamp()}] Attempt ${tries}: ${label}. The faucet refused the request, stopping:`, message]);
  }

  // FLOP's own wait comes first. A long wait (such as the 24-hour cooldown)
  // is kept as given, plus a few seconds, so the next try is not too early.
  const advisedRaw = Number(result.retry_after_seconds ?? 0);
  const advised = Number.isFinite(advisedRaw) && advisedRaw > 0 ? advisedRaw : 0;
  const waitMs =
    advised > EVERY_SECONDS
      ? Math.round(advised * 1000 + 5_000 + Math.random() * 55_000)
      : Math.round(EVERY_SECONDS * 1000 * (0.8 + Math.random() * 0.4));
  const left = deadline - Date.now();

  if (advised * 1000 > left) {
    const cooldown = /cooldown/i.test(String(result.reason ?? ""));
    const rerun = [npm, "run", "faucet:claim", "--", ...(nonce ? ["--nonce", nonce] : []), "--minutes", "720"].join(" ");
    finish(1, [
      `[${stamp()}] Attempt ${tries}: ${label}, ${why}.`,
      cooldown
        ? `  This wallet is in its 24-hour cooldown. It can claim again in ${duration(advised)}, at about ${when(Date.now() + advised * 1000)}.`
        : `  FLOP asks to wait ${duration(advised)} (until about ${when(Date.now() + advised * 1000)}), longer than this run has left.`,
      `  After that time, run:`,
      `    ${rerun}`,
    ]);
  }
  if (waitMs > left) {
    finish(1, [
      `[${stamp()}] Attempt ${tries}: ${label}, ${why}. Time is up after ${minutes} min.`,
      ...(next ? [`  FLOP's advice: ${next}`] : []),
      ...(nonce ? [`  To carry on from here: ${npm} run faucet:claim -- --nonce ${nonce} --minutes 720`] : []),
    ]);
  }
  console.log(`[${stamp()}] Attempt ${tries}: ${label}, ${why}. Next try in ${duration(waitMs / 1000)}.`);
  await sleep(waitMs);
}
