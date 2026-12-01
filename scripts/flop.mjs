// Runs FLOP's official CLI, pinned in package.json, with as little of .env
// as possible.
//
//   npm run flop -- <arguments>            no wallet access
//   npm run flop -- --wallet <arguments>   adds your wallet file and password
//
// With --wallet, the CLI gets --keystore <FLOP_KEYSTORE> and
// --password-env FLOP_KEY_PASSWORD. It never receives ANTHROPIC_API_KEY or
// any other secret from .env, and the password is never printed.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

const projectFile = (relative) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const cli = projectFile("node_modules/@flop-labs/cli/dist/cli.js");

// .env settings the CLI may use. Nothing else from .env is passed on.
const PASS_THROUGH = ["FLOP_INDEXER_URL", "FLOP_RPC_TIMEOUT_MS"];

function stop(message) {
  console.error(message);
  process.exit(1);
}

if (!existsSync(cli)) stop("FLOP's CLI is not installed in this project. Run: npm ci --ignore-scripts");

let settings = {};
try {
  settings = parseEnv(readFileSync(projectFile(".env"), "utf8"));
} catch {
  // No .env file: only commands without --wallet can run.
}

let args = process.argv.slice(2);
const useWallet = args.includes("--wallet");
args = args.filter((arg) => arg !== "--wallet");

// This launcher is the only way the CLI can get your password, so commands
// that would copy or print a key are refused here.
if (/\bkeys\s+(export|import)\b/.test(args.join(" ")) || args.includes("--print-key") || args.includes("--show-secret")) {
  stop("Refused: this launcher does not export, import or print keys.");
}

// Start from the current environment, minus every name in .env and anything
// that looks like a credential, including variables a launching tool set.
const credential = /^(ANTHROPIC|CLAUDE)|TOKEN|SECRET|PASSWORD|PASSPHRASE|API_?KEY|PRIVATE|MNEMONIC|SEED/i;
const env = {};
for (const [name, value] of Object.entries(process.env)) {
  if (value === undefined || name in settings || credential.test(name)) continue;
  env[name] = value;
}
for (const name of PASS_THROUGH) {
  if (settings[name]) env[name] = settings[name];
}

if (useWallet) {
  const keystore = settings.FLOP_KEYSTORE?.trim();
  const password = settings.FLOP_KEY_PASSWORD;
  if (!keystore || !password) stop("--wallet needs FLOP_KEYSTORE and FLOP_KEY_PASSWORD in .env.");
  if (!existsSync(keystore)) stop(`--wallet: there is no file at FLOP_KEYSTORE (${keystore}).`);
  env.FLOP_KEY_PASSWORD = password;
  args = ["--keystore", keystore, "--password-env", "FLOP_KEY_PASSWORD", ...args];
}

const result = spawnSync(process.execPath, [cli, ...args], { stdio: "inherit", env });
if (result.error) stop(`Could not start FLOP's CLI: ${result.error.message}`);
process.exitCode = result.status ?? 1;
