// The account's avatar and banner, made with the bots' own painting code.
//   node profile_art.js avatar <painting> <seed> [--out file]   1000x1000 crop centred on the sun/disc
//   node profile_art.js banner <seed,seed,...> [--surprise] [--gradient] [--out file]
//        3000x1000: six 1:2 panels side by side, paintings taking turns as in the bot's rotation. Each seed draws the
//        near-original painting, or its Surprise me draw if prefixed "s" (or with --surprise).
//   node profile_art.js upload <avatar.jpg> <banner.jpg>   set them on the account (other profile fields kept)
// The account's current art: avatar under_and_over 3; banner 11,s102,s103,s104,s105,16 --gradient.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createCanvas } from "@napi-rs/canvas";
import { PAINTINGS, byId } from "./paintings/index.js";
import { surprise } from "./surprise.js";
import { loadCredentials } from "./post.js";

const mk = (w, h) => createCanvas(w, h);
const SS = 1.5; // supersampling for the avatar crop

// Avatar: the sun (Under and Over, with its halo) or the disc (Blast), filling a square that Bluesky shows as a circle.
export function avatar(painting, seed, { size = 1000, pad } = {}) {
  // how much of the painting around the sun to keep, as a multiple of the sun's radius
  pad ??= painting.id === "under_and_over" ? 1.5 : 1.3;
  const probe = painting.render(createCanvas(100, 200), seed, undefined, mk);
  const sun = probe.red || probe.disc;
  const half = Math.max(sun.rx, sun.ry * 2) * pad; // as a fraction of W (ry is a fraction of H = 2W)
  const W = Math.round((size * SS) / (2 * half));
  const big = createCanvas(W, 2 * W);
  const g = painting.render(big, seed, undefined, mk);
  const s = g.red || g.disc;
  const out = createCanvas(size, size), ctx = out.getContext("2d");
  const cx = s.x * W, cy = s.y * 2 * W, h = half * W;
  ctx.drawImage(big, cx - h, cy - h, 2 * h, 2 * h, 0, 0, size, size);
  return out;
}

// The two paintings' own grounds: Under and Over's brown and Blast I's off-white.
const BROWN = [80, 56, 41], PALE = [238, 236, 216];

// gradient: each panel's ground steps from brown (left) to off-white (right) whichever painting it is, instead of each
// painting keeping its own ground.
// seeds: numbers, or { seed, surprise } for a Surprise me draw.
export function banner(seeds, { surprised = false, gradient = false, panelW = 500 } = {}) {
  const out = createCanvas(panelW * seeds.length, 2 * panelW), ctx = out.getContext("2d");
  seeds.forEach((spec, i) => {
    const { seed, surprise: own = false } = typeof spec === "number" ? { seed: spec } : spec;
    const painting = PAINTINGS[i % PAINTINGS.length];
    const c = createCanvas(panelW, 2 * panelW);
    const knobs = { ...(surprised || own ? surprise(painting, seed).knobs : {}) };
    if (gradient) { const t = i / (seeds.length - 1); knobs.groundRGB = BROWN.map((v, k) => v + (PALE[k] - v) * t); }
    painting.render(c, seed, knobs, mk);
    ctx.drawImage(c, i * panelW, 0);
  });
  return out;
}

export async function upload(avatarJpg, bannerJpg) {
  const { AtpAgent } = await import("@atproto/api");
  const agent = new AtpAgent({ service: "https://bsky.social" });
  await agent.login(loadCredentials());
  const av = (await agent.uploadBlob(avatarJpg, { encoding: "image/jpeg" })).data.blob;
  const bn = (await agent.uploadBlob(bannerJpg, { encoding: "image/jpeg" })).data.blob;
  await agent.upsertProfile((p) => ({ ...p, avatar: av, banner: bn }));
  console.log("profile avatar and banner updated");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({ allowPositionals: true,
    options: { out: { type: "string" }, surprise: { type: "boolean", default: false }, gradient: { type: "boolean", default: false } } });
  const [what, a, b] = positionals;
  let canvas, name;
  if (what === "avatar") {
    if (!byId[a]) throw new Error(`unknown painting ${a}`);
    canvas = avatar(byId[a], +b); name = `avatar-${a}-${b}.jpg`;
  } else if (what === "banner") {
    const seeds = a.split(",").map((x) => (x.startsWith("s") ? { seed: +x.slice(1), surprise: true } : +x));
    canvas = banner(seeds, { surprised: values.surprise, gradient: values.gradient });
    name = `banner-${values.surprise ? "surprise" : "variant"}${values.gradient ? "-gradient" : ""}-${a}.jpg`;
  } else if (what === "upload") {
    await upload(readFileSync(a), readFileSync(b));
    process.exit(0);
  } else throw new Error("usage: profile_art.js avatar <painting> <seed> | banner <seeds> [--surprise] [--gradient] | upload <avatar> <banner>");
  const file = values.out || `out/${name}`;
  writeFileSync(file, canvas.toBuffer("image/jpeg", 92));
  console.log(file);
}
