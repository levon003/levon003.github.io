// Contact sheets for review: renders N*N cells of one painting and writes each cell as a JPEG plus a manifest.
//   node grid.js under_and_over [--mode surprise|variant] [--n 5] [--seed0 1] [--out out/grid] [--rejected]
// --mode variant: the seed's own (near-original) painting; surprise: the bot's guarded Surprise me.
// --rejected also renders the draws the framing guard threw away, so the threshold can be checked by eye.
import { mkdirSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { createCanvas } from "@napi-rs/canvas";
import { byId } from "./paintings/index.js";
import { surprise } from "./surprise.js";

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { mode: { type: "string", default: "surprise" }, n: { type: "string", default: "5" },
    seed0: { type: "string", default: "1" }, out: { type: "string" }, width: { type: "string", default: "300" },
    rejected: { type: "boolean", default: false } },
});
const painting = byId[positionals[0] || "under_and_over"];
if (!painting) throw new Error(`unknown painting ${positionals[0]}; have ${Object.keys(byId)}`);
const n = +values.n, seed0 = +values.seed0, W = +values.width;
const out = values.out || `out/${painting.id}-${values.mode}`;
mkdirSync(out, { recursive: true });
const mk = (w, h) => createCanvas(w, h);

let last;
function cell(name, seed, knobs) {
  const c = createCanvas(W, 2 * W);
  const g = painting.render(c, seed, knobs, mk);
  last = g;
  writeFileSync(`${out}/${name}.jpg`, c.toBuffer("image/jpeg", 88));
  return g.visible;
}

const manifest = { painting: painting.id, mode: values.mode, cells: [], rejected: [] };
const t0 = Date.now();
for (let i = 0; i < n * n; i++) {
  const seed = seed0 + i;
  if (values.mode === "variant") {
    manifest.cells.push({ file: `c${i}.jpg`, seed, visible: cell(`c${i}`, seed) });
    continue;
  }
  const s = surprise(painting, seed);
  manifest.cells.push({ file: `c${i}.jpg`, seed, knobs: s.knobs, attempts: s.attempts, visible: cell(`c${i}`, seed, s.knobs), uncovered: last.uncovered });
  if (values.rejected) s.rejected.forEach((r, j) => {
    const name = `r${i}_${j}`;
    cell(name, seed, r.knobs);
    manifest.rejected.push({ file: `${name}.jpg`, seed, knobs: r.knobs, problems: r.problems });
  });
}
writeFileSync(`${out}/manifest.json`, JSON.stringify(manifest, null, 1));
console.log(`${manifest.cells.length} cells, ${manifest.rejected.length} rejected draws, ${((Date.now() - t0) / 1000).toFixed(1)}s → ${out}`);
