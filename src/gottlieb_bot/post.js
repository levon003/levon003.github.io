// Post the next variant to Bluesky.
//   node post.js [--dry-run] [--painting <id>] [--seed <n>]
// Paintings take turns in the order of paintings/index.js. Each post is "<Title> <roman numeral>", numbered per
// painting from X (index 0), with the image's alt text from the painting module. The seed and knobs go in the log only.
//
// Credentials: BSKY_IDENTIFIER (a DID or handle; falls back to BSKY_USERNAME) and BSKY_APP_PASSWORD, from the
// environment (systemd's EnvironmentFile) or from $GOTTLIEB_BOT_ENV / ~/.config/gottlieb-bot/env.
// State: $GOTTLIEB_BOT_STATE or ~/.local/state/gottlieb-bot/ — state.json (counters, last painting), posts.jsonl (one
// line per post) and images/ (a copy of every posted image). State only advances after a post succeeds.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, appendFileSync } from "node:fs";
import { randomInt } from "node:crypto";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { PAINTINGS, byId } from "./paintings/index.js";
import { renderSurprise } from "./surprise.js";

const WIDTH = 800; // posted at 800x1600
const MAX_BYTES = 950_000; // Bluesky's image limit is ~976 KB
const FIRST_NUMBER = 10; // index 0 is "X"

export function roman(n) {
  if (!Number.isInteger(n) || n < 1) throw new Error(`no roman numeral for ${n}`);
  const table = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [v, s] of table) while (n >= v) { out += s; n -= v; }
  return out;
}

export const postTitle = (painting, index) => `${painting.title} ${roman(index + FIRST_NUMBER)}`;

export function nextPainting(state) {
  const i = PAINTINGS.findIndex((p) => p.id === state.last);
  return PAINTINGS[(i + 1) % PAINTINGS.length]; // i = -1 (fresh state) gives the first
}

function stateDir() {
  return process.env.GOTTLIEB_BOT_STATE || join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "gottlieb-bot");
}

function loadState(dir) {
  const f = join(dir, "state.json");
  return existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { counts: {}, last: null };
}

function saveState(dir, state) {
  const f = join(dir, "state.json");
  writeFileSync(f + ".tmp", JSON.stringify(state, null, 2) + "\n");
  renameSync(f + ".tmp", f);
}

export function loadCredentials() {
  const envFile = process.env.GOTTLIEB_BOT_ENV || join(homedir(), ".config", "gottlieb-bot", "env");
  if (!process.env.BSKY_APP_PASSWORD && existsSync(envFile)) process.loadEnvFile(envFile);
  const identifier = process.env.BSKY_IDENTIFIER || process.env.BSKY_USERNAME, password = process.env.BSKY_APP_PASSWORD;
  if (!identifier || !password) throw new Error(`missing BSKY_IDENTIFIER/BSKY_USERNAME or BSKY_APP_PASSWORD (looked in the environment and ${envFile})`);
  return { identifier, password };
}

// JPEG, stepping quality down until it fits under Bluesky's limit.
function encode(canvas) {
  for (const q of [92, 88, 84, 80, 75, 70]) {
    const buf = canvas.toBuffer("image/jpeg", q);
    if (buf.length <= MAX_BYTES) return { buf, quality: q };
  }
  throw new Error("image too large even at quality 70");
}

async function main() {
  const { values } = parseArgs({ options: {
    "dry-run": { type: "boolean", default: false }, painting: { type: "string" }, seed: { type: "string" } } });
  const dir = stateDir();
  const state = loadState(dir);
  const painting = values.painting ? byId[values.painting] : nextPainting(state);
  if (!painting) throw new Error(`unknown painting ${values.painting}; have ${Object.keys(byId).join(", ")}`);
  const index = state.counts[painting.id] || 0;
  const seed = values.seed != null ? Number(values.seed) >>> 0 : randomInt(1, 2 ** 31);
  const text = postTitle(painting, index);

  const t0 = Date.now();
  const r = renderSurprise(painting, seed, WIDTH);
  const { buf, quality } = encode(r.canvas);
  const record = { time: new Date().toISOString(), painting: painting.id, index, text, seed, knobs: r.knobs,
    attempts: r.attempts, visible: r.visible, uncovered: r.uncovered, bytes: buf.length, quality, renderMs: Date.now() - t0 };

  if (values["dry-run"]) {
    mkdirSync("out/dry-run", { recursive: true });
    const f = `out/dry-run/${painting.id}-${seed}.jpg`;
    writeFileSync(f, buf);
    console.log(JSON.stringify({ dryRun: true, file: f, alt: painting.alt, ...record }, null, 1));
    return;
  }

  const { AtpAgent } = await import("@atproto/api");
  const { identifier, password } = loadCredentials();
  const agent = new AtpAgent({ service: "https://bsky.social" });
  await agent.login({ identifier, password });
  const { data: blob } = await agent.uploadBlob(buf, { encoding: "image/jpeg" });
  const res = await agent.post({
    text,
    langs: ["en"],
    createdAt: new Date().toISOString(),
    embed: { $type: "app.bsky.embed.images", images: [{ image: blob.blob, alt: painting.alt, aspectRatio: { width: WIDTH, height: 2 * WIDTH } }] },
  });

  // posted: now advance the state, and keep the record and the image
  mkdirSync(join(dir, "images"), { recursive: true });
  writeFileSync(join(dir, "images", `${painting.id}-${index + FIRST_NUMBER}-${seed}.jpg`), buf);
  appendFileSync(join(dir, "posts.jsonl"), JSON.stringify({ ...record, uri: res.uri, cid: res.cid }) + "\n");
  state.counts[painting.id] = index + 1;
  state.last = painting.id;
  saveState(dir, state);
  console.log(`posted "${text}" (seed ${seed}, ${(buf.length / 1024).toFixed(0)} KB, q${quality}) → ${res.uri}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
