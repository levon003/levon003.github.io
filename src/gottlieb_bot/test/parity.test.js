// The port must draw exactly what the blog's generator draws for the same seed and knobs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCanvas } from "@napi-rs/canvas";
import { render } from "../paintings/under_and_over.js";

const ORIGINAL = new URL("../../../files/gottlieb/gottlieb.js", import.meta.url);

function loadOriginal() {
  globalThis.document = { createElement: () => createCanvas(1, 1) };
  new Function(readFileSync(ORIGINAL, "utf8"))();
  return globalThis.renderGottlieb;
}

test("port matches the blog generator pixel for pixel", () => {
  const original = loadOriginal();
  const mk = (w, h) => createCanvas(w, h);
  for (const [seed, knobs] of [[1, undefined], [424242, undefined], [7, { sunR: 0.45, blobUp: 0.3, towers: 2.5, groundV: 1.8 }]]) {
    const a = createCanvas(300, 600), b = createCanvas(300, 600);
    const ga = original(a, seed, knobs), gb = render(b, seed, knobs, mk);
    assert.deepEqual(gb.red, ga.red);
    assert.ok(Buffer.from(a.getContext("2d").getImageData(0, 0, 300, 600).data).equals(Buffer.from(b.getContext("2d").getImageData(0, 0, 300, 600).data)), `seed ${seed}`);
  }
});
