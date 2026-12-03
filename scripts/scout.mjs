// Finds FLOP Testnet miners that are settling paid sessions right now,
// checks the best ones live, and prints a command for you to run.
//
// Needs no packages. Reads only public pages and never touches a key, a
// password or a wallet file. Everything it downloads is treated as data.
//
//   npm run scout                                   defaults: --amount 9.6 --minutes 30
//   npm run scout -- --amount 0.65                  a small session (signed offers only)
//   npm run scout -- --model qwen/qwen3-14b --top 8

import { pathToFileURL } from "node:url";

export const FLOPSCAN = "https://testnet.flopscan.io";
export const DIRECTORY = "https://flopmesh.com/api/miners"; // community list of miner endpoints
export const OFFERS = "https://mailbox.testnet.flop.network/api/session-offers"; // FLOP's signed offers
export const GENESIS = "918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800";

// ---------- BLAKE2b-256, SS58 and channel IDs ----------

const MASK = (1n << 64n) - 1n;
const IV = [
  0x6a09e667f3bcc908n, 0xbb67ae8584caa73bn, 0x3c6ef372fe94f82bn, 0xa54ff53a5f1d36f1n,
  0x510e527fade682d1n, 0x9b05688c2b3e6c1fn, 0x1f83d9abfb41bd6bn, 0x5be0cd19137e2179n,
];
const SIGMA = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
  [14, 10, 4, 8, 9, 15, 13, 6, 1, 12, 0, 2, 11, 7, 5, 3],
  [11, 8, 12, 0, 5, 2, 15, 13, 10, 14, 3, 6, 7, 1, 9, 4],
  [7, 9, 3, 1, 13, 12, 11, 14, 2, 6, 5, 10, 4, 0, 15, 8],
  [9, 0, 5, 7, 2, 4, 10, 15, 14, 1, 11, 12, 6, 8, 3, 13],
  [2, 12, 6, 10, 0, 11, 8, 3, 4, 13, 7, 5, 15, 14, 1, 9],
  [12, 5, 1, 15, 14, 13, 4, 10, 0, 7, 6, 3, 9, 2, 8, 11],
  [13, 11, 7, 14, 12, 1, 3, 9, 5, 0, 15, 4, 8, 6, 2, 10],
  [6, 15, 14, 9, 11, 3, 0, 8, 12, 2, 13, 7, 1, 4, 10, 5],
  [10, 2, 8, 4, 7, 6, 1, 5, 15, 11, 9, 14, 3, 12, 13, 0],
];
const rotr = (x, n) => ((x >> BigInt(n)) | (x << BigInt(64 - n))) & MASK;

export function blake2b256(bytes) {
  const h = IV.slice();
  h[0] ^= 0x01010020n; // 32-byte digest, no key
  const blocks = Math.max(1, Math.ceil(bytes.length / 128));
  for (let b = 0; b < blocks; b += 1) {
    const block = new Uint8Array(128);
    block.set(bytes.subarray(b * 128, Math.min(bytes.length, (b + 1) * 128)));
    const last = b === blocks - 1;
    const counter = BigInt(last ? bytes.length : (b + 1) * 128);
    const m = [];
    for (let i = 0; i < 16; i += 1) {
      let word = 0n;
      for (let k = 7; k >= 0; k -= 1) word = (word << 8n) | BigInt(block[i * 8 + k]);
      m.push(word);
    }
    const v = h.concat(IV);
    v[12] ^= counter & MASK;
    v[13] ^= (counter >> 64n) & MASK;
    if (last) v[14] ^= MASK;
    const g = (a, bb, c, d, x, y) => {
      v[a] = (v[a] + v[bb] + x) & MASK;
      v[d] = rotr(v[d] ^ v[a], 32);
      v[c] = (v[c] + v[d]) & MASK;
      v[bb] = rotr(v[bb] ^ v[c], 24);
      v[a] = (v[a] + v[bb] + y) & MASK;
      v[d] = rotr(v[d] ^ v[a], 16);
      v[c] = (v[c] + v[d]) & MASK;
      v[bb] = rotr(v[bb] ^ v[c], 63);
    };
    for (let r = 0; r < 12; r += 1) {
      const s = SIGMA[r % 10];
      g(0, 4, 8, 12, m[s[0]], m[s[1]]);
      g(1, 5, 9, 13, m[s[2]], m[s[3]]);
      g(2, 6, 10, 14, m[s[4]], m[s[5]]);
      g(3, 7, 11, 15, m[s[6]], m[s[7]]);
      g(0, 5, 10, 15, m[s[8]], m[s[9]]);
      g(1, 6, 11, 12, m[s[10]], m[s[11]]);
      g(2, 7, 8, 13, m[s[12]], m[s[13]]);
      g(3, 4, 9, 14, m[s[14]], m[s[15]]);
    }
    for (let i = 0; i < 8; i += 1) h[i] ^= v[i] ^ v[i + 8];
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 4; i += 1) {
    let word = h[i];
    for (let k = 0; k < 8; k += 1) {
      out[i * 8 + k] = Number(word & 0xffn);
      word >>= 8n;
    }
  }
  return out;
}

export const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const unhex = (text) => Uint8Array.from(text.replace(/^0x/, "").match(/../g), (pair) => parseInt(pair, 16));

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function ss58PublicKey(address) {
  let n = 0n;
  for (const char of address) {
    const digit = B58.indexOf(char);
    if (digit < 0) throw new Error(`not an SS58 address: ${address}`);
    n = n * 58n + BigInt(digit);
  }
  const bytes = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  for (const char of address) {
    if (char !== "1") break;
    bytes.unshift(0);
  }
  if (bytes.length === 35) return Uint8Array.from(bytes.slice(1, 33)); // one-byte network prefix
  if (bytes.length === 36) return Uint8Array.from(bytes.slice(2, 34)); // two-byte network prefix
  throw new Error(`unexpected SS58 length ${bytes.length}: ${address}`);
}

const DOMAIN = new TextEncoder().encode("FLOP/COMPUTE_CHANNEL/ID");
// channel id = blake2b-256("FLOP/COMPUTE_CHANNEL/ID" | 0x01 | genesis | agent | miner | nonce as u64 little-endian)
export function channelId(agent, miner, nonce, genesis = GENESIS) {
  const msg = new Uint8Array(DOMAIN.length + 1 + 32 + 32 + 32 + 8);
  let at = 0;
  msg.set(DOMAIN, at);
  at += DOMAIN.length;
  msg[at] = 1;
  at += 1;
  msg.set(unhex(genesis), at);
  at += 32;
  msg.set(ss58PublicKey(agent), at);
  at += 32;
  msg.set(ss58PublicKey(miner), at);
  at += 32;
  let n = BigInt(nonce);
  for (let k = 0; k < 8; k += 1) {
    msg[at + k] = Number(n & 0xffn);
    n >>= 8n;
  }
  return `0x${hex(blake2b256(msg))}`;
}

// ---------- amounts ----------

const UNIT = 10n ** 18n;
export const units = (text) => BigInt(String(text ?? "0").replace(/,/g, "") || "0"); // "9,600,000,..." -> bigint
export function toUnits(flop) {
  const [whole, fraction = ""] = String(flop).split(".");
  return BigInt(whole || "0") * UNIT + BigInt((fraction + "0".repeat(18)).slice(0, 18));
}
export const toFlop = (raw) => Number(raw / 10n ** 14n) / 10_000;

// ---------- fetching ----------

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
export async function getJson(url, { tries = 12, init } = {}) {
  let last = "no answer";
  for (let i = 0; i < tries; i += 1) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
      if (response.ok) return await response.json();
      last = `HTTP ${response.status}`;
      if (response.status !== 429 && response.status < 500) break; // a 4xx will not get better
    } catch (error) {
      last = error.message;
    }
    await sleep(600 + i * 300); // FLOPScan often answers 503; a short wait fixes it
  }
  throw new Error(`${url} failed: ${last}`);
}

// Pages FLOPScan's compute-channel transactions, newest first, back to `minutes` ago.
export async function scanChannels(minutes, { log = () => {}, now = Date.now() } = {}) {
  const since = now - minutes * 60_000;
  const seen = new Set();
  const opens = [];
  const outcomes = new Map();
  for (let page = 0; page < 600; page += 1) {
    const body = await getJson(`${FLOPSCAN}/api/transactions?limit=100&offset=${page * 100}&section=computeChannel`);
    const rows = body.data ?? [];
    if (rows.length === 0) break;
    for (const tx of rows) {
      if (seen.has(tx.hash)) continue; // new rows push old ones down, so pages overlap
      seen.add(tx.hash);
      if (tx.success === false) continue;
      const p = tx.params ?? [];
      if (tx.method === "openChannelWithProfiledOffer" || tx.method === "openChannelWithOffer") {
        opens.push({ via: "offer", agent: tx.sender, miner: p[0]?.miner, nonce: units(p[0]?.nonce), escrow: units(p[5]), ts: tx.timestamp });
      } else if (tx.method === "forceOpen") {
        opens.push({ via: "force", agent: tx.sender, miner: p[0], nonce: units(p[8]), escrow: units(p[7]), ts: tx.timestamp });
      } else if (tx.method === "openChannel") {
        opens.push({ via: "direct", agent: tx.sender, miner: p[0], nonce: units(p[9]), escrow: units(p[8]), ts: tx.timestamp });
      } else if (["settle", "finalize", "timeout", "expireForceOpen"].includes(tx.method)) {
        const id = String(p[0]).toLowerCase();
        if (!outcomes.has(id)) outcomes.set(id, { kind: tx.method, ts: tx.timestamp });
      }
    }
    if ((page + 1) % 25 === 0) log(`  read ${page + 1} pages, back to ${new Date(rows.at(-1).timestamp).toLocaleTimeString()}`);
    if (rows.at(-1).timestamp < since) break;
  }
  return { opens: opens.filter((o) => o.ts >= since), outcomes, since };
}

// Per miner: of the channels opened 4-20 minutes ago, how many have settled?
// A healthy miner settles in 1-4 minutes, so one still open after 4 minutes
// is probably failing. Older channels show timeouts and stuck ones.
export function minerStats(scan, amount, now = Date.now()) {
  const low = amount / 2n;
  const high = (amount * 3n) / 2n;
  const byMiner = new Map();
  for (const o of scan.opens) {
    if (!o.miner) continue;
    let s = byMiner.get(o.miner);
    if (!s) {
      s = { miner: o.miner, opens: 0, recentSettled: 0, recentOpen: 0, similarSettled: 0, similarTotal: 0, older: { settled: 0, timeout: 0, expired: 0, stuck: 0 }, settleSeconds: [], lastSettle: 0 };
      byMiner.set(o.miner, s);
    }
    s.opens += 1;
    let id;
    try {
      id = channelId(o.agent, o.miner, o.nonce);
    } catch {
      continue;
    }
    const out = scan.outcomes.get(id);
    const settled = out?.kind === "settle" || out?.kind === "finalize";
    if (settled) {
      s.settleSeconds.push((out.ts - o.ts) / 1000);
      s.lastSettle = Math.max(s.lastSettle, out.ts);
    }
    const age = (now - o.ts) / 60_000;
    if (age < 4) continue; // too new to judge
    if (age < 20) {
      if (settled) s.recentSettled += 1;
      else s.recentOpen += 1;
      if (o.escrow >= low && o.escrow <= high) {
        s.similarTotal += 1;
        if (settled) s.similarSettled += 1;
      }
    } else if (settled) s.older.settled += 1;
    else if (out?.kind === "timeout") s.older.timeout += 1;
    else if (out?.kind === "expireForceOpen") s.older.expired += 1;
    else s.older.stuck += 1;
  }
  for (const s of byMiner.values()) {
    const sorted = [...s.settleSeconds].sort((a, b) => a - b);
    s.medianSettle = sorted.length ? Math.round(sorted[Math.floor(sorted.length / 2)]) : null;
    const judged = s.recentSettled + s.recentOpen;
    s.rate = judged ? s.recentSettled / judged : 0;
    s.judged = judged;
  }
  return [...byMiner.values()];
}

// Asks the miner's endpoint to prove what it serves. Needs no login.
export async function infoProof(endpoint) {
  const challenge = hex(crypto.getRandomValues(new Uint8Array(32)));
  return getJson(`${endpoint.replace(/\/+$/, "")}/session/info-proof`, {
    tries: 2,
    init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ challenge }) },
  });
}

// Signed offers that would accept this amount (needed only for --via offer).
export async function acceptingOffers(miner, modelHash, amount, maxDuration = 1200) {
  const hash = String(modelHash).startsWith("0x") ? modelHash : `0x${modelHash}`;
  const body = await getJson(`${OFFERS}?miner=${miner}&model=${hash}&limit=50`, { tries: 4 });
  return (body.data ?? []).filter((row) => units(row.offer?.minEscrow) <= amount && Number(units(row.offer?.maxDuration)) >= maxDuration);
}

// ---------- the command-line tool ----------

function option(name, fallback) {
  const at = process.argv.indexOf(name);
  return at < 0 ? fallback : process.argv[at + 1];
}

async function main() {
  const amountText = option("--amount", "9.6");
  if (!/^\d+(\.\d{1,18})?$/.test(amountText)) throw new Error("--amount must be a number such as 9.6");
  const amount = toUnits(amountText);
  const minutes = Math.min(120, Math.max(20, Number(option("--minutes", "30")) || 30));
  const top = Math.min(20, Math.max(1, Number(option("--top", "5")) || 5));
  const wantModel = option("--model", "")?.toLowerCase();
  const via = amount < toUnits("3") ? "offer" : "force";

  console.log("Reading the community miner directory...");
  let directory = [];
  try {
    const body = await getJson(DIRECTORY, { tries: 3 });
    directory = Array.isArray(body) ? body : body.miners ?? body.data ?? [];
  } catch (error) {
    console.log(`  could not read it (${error.message}); continuing without endpoints.`);
  }
  const listed = new Map();
  for (const m of directory) {
    if (!m?.miner || !/^https:\/\//.test(m.endpoint ?? "")) continue;
    if (wantModel && String(m.model).toLowerCase() !== wantModel) continue;
    listed.set(m.miner, m);
  }

  console.log(`Reading FLOPScan's last ${minutes} minutes of channel activity (often 100+ pages)...`);
  const now = Date.now();
  const scan = await scanChannels(minutes, { log: console.log, now });
  const stats = minerStats(scan, amount, now);
  console.log(`  ${scan.opens.length} channels opened, ${scan.outcomes.size} closed or refunded.`);

  const ranked = stats
    .filter((s) => listed.has(s.miner) && s.judged >= 3)
    // settled / (judged + 1): 20 of 21 ranks above 3 of 3, which is too small a sample to trust
    .sort((a, b) => b.recentSettled / (b.judged + 1) - a.recentSettled / (a.judged + 1) || b.lastSettle - a.lastSettle)
    .slice(0, top);
  if (ranked.length === 0) {
    console.log("No listed miner has enough recent sessions to judge. Try again in a few minutes, or raise --minutes.");
    return;
  }

  console.log(`\nMiners settling right now (channels opened 4-20 min ago; "similar" = about ${amountText} FLOP):`);
  for (const s of ranked) {
    const m = listed.get(s.miner);
    const last = s.lastSettle ? `${((now - s.lastSettle) / 60_000).toFixed(1)} min ago` : "none seen";
    console.log(
      `  ${String(m.name ?? "?").padEnd(14)} ${String(m.operator ?? "").padEnd(14)} settled ${s.recentSettled}/${s.judged} (similar ${s.similarSettled}/${s.similarTotal})` +
        ` | older: ${s.older.settled} settled, ${s.older.timeout} timed out, ${s.older.expired} not accepted, ${s.older.stuck} stuck` +
        ` | last settle ${last} | median ${s.medianSettle ?? "?"} s | busy ${m.in_progress ?? "?"}, free ${m.capacity_free_slots ?? "?"}`,
    );
  }

  console.log("\nChecking the best ones live...");
  for (const s of ranked) {
    const m = listed.get(s.miner);
    let proof;
    try {
      proof = await infoProof(m.endpoint);
    } catch (error) {
      console.log(`  ${m.name}: endpoint did not answer (${error.message})`);
      continue;
    }
    const identity = proof.model_identity ?? {};
    const sameKey = String(proof.account_id ?? "").replace(/^0x/, "") === hex(ss58PublicKey(s.miner));
    if (proof.ready !== true || !identity.requested_slug || !sameKey) {
      console.log(`  ${m.name}: not usable (ready ${proof.ready}, model ${identity.requested_slug ?? "?"}, address match ${sameKey})`);
      continue;
    }
    if (via === "offer") {
      const offers = await acceptingOffers(s.miner, identity.model_hash ?? m.modelHash, amount).catch(() => []);
      if (offers.length === 0) {
        console.log(`  ${m.name}: no signed offer accepts ${amountText} FLOP right now`);
        continue;
      }
    }
    console.log(`  ${m.name}: ready, serves exactly "${identity.requested_slug}"\n`);
    console.log("Run this soon (Windows PowerShell: npm.cmd instead of npm), then don't touch the window until it prints:\n");
    console.log(
      `npm run flop -- --wallet --network testnet session run --via ${via} --miner ${s.miner} --endpoint ${m.endpoint}` +
        ` --model ${identity.requested_slug} --max-flop ${amountText} --max-tokens 256 --max-duration 1200 --prompt "Say hello in one short sentence." --json`,
    );
    return;
  }
  console.log("None of the top miners passed the live check. Try again in a few minutes.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`Stopped: ${error.message}`);
    process.exit(1);
  });
}
