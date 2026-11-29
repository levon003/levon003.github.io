// "Surprise me", as on the blog's parameter explorer, plus a framing guard.
//
// Each knob flips a coin: heads, a value in the variants' range [vmin, vmax]; tails, anywhere in the slider range
// [min, max]. The draw is then rendered small and checked against what the painting's render reports:
//   visible:   share of each element inside the frame; each must be at least MIN_VISIBLE (≤ 75% out of frame).
//   uncovered: share of each element neither out of frame nor painted over (the sun under the dark mass, say);
//              each must be at least MIN_UNCOVERED, so partial cover is fine but the sun never disappears.
// Knob interactions (e.g. a mass pushed down *and* made shallow, or towers raised under a lowered sun) are why this
// checks the drawing rather than narrowing each knob's range on its own.
//
// Everything follows from the seed: the same seed gives the same knobs and the same painting.
import { createCanvas } from "@napi-rs/canvas";
import { mulberry32 } from "./lib/brush.js";

export const MIN_VISIBLE = 0.25; // i.e. at most 75% of any element out of frame
export const MIN_UNCOVERED = 0.1;
const MAX_ATTEMPTS = 50;
const makeCanvas = (w, h) => createCanvas(w, h);
const probe = createCanvas(150, 300); // reused: see the note on scratch canvases in lib/brush.js

export function drawKnobs(KNOBS, rand) {
  const knobs = {};
  for (const k of KNOBS) {
    knobs[k.key] = rand() < 0.5 ? k.vmin + rand() * (k.vmax - k.vmin) : k.min + rand() * (k.max - k.min);
  }
  return knobs;
}

export function framingProblems({ visible = {}, uncovered = {} }) {
  return [
    ...Object.entries(visible).filter(([, v]) => v < MIN_VISIBLE).map(([name, v]) => `${name} ${(v * 100).toFixed(0)}% in frame`),
    ...Object.entries(uncovered).filter(([, v]) => v < MIN_UNCOVERED).map(([name, v]) => `${name} ${(v * 100).toFixed(0)}% uncovered`),
  ];
}

// Returns { seed, knobs, visible, uncovered, attempts, rejected: [{ knobs, visible, problems }] }.
export function surprise(painting, seed) {
  const rand = mulberry32((seed ^ 0x5eed5eed) >>> 0); // knob stream, separate from the painting's own stream
  const rejected = [];
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const knobs = drawKnobs(painting.KNOBS, rand);
    const geom = painting.render(probe, seed, knobs, makeCanvas);
    const problems = framingProblems(geom);
    if (!problems.length) return { seed, knobs, visible: geom.visible, uncovered: geom.uncovered, attempts: attempt, rejected };
    rejected.push({ knobs, visible: geom.visible, uncovered: geom.uncovered, problems });
  }
  throw new Error(`surprise: no acceptable draw for ${painting.id} seed ${seed} in ${MAX_ATTEMPTS} attempts`);
}

// Full-size render of a surprise draw.
export function renderSurprise(painting, seed, width = 800) {
  const s = surprise(painting, seed);
  const canvas = createCanvas(width, width * 2);
  const geom = painting.render(canvas, seed, s.knobs, makeCanvas);
  return { ...s, canvas, visible: geom.visible };
}
