import { test } from "node:test";
import assert from "node:assert/strict";
import { roman, postTitle, nextPainting } from "../post.js";
import { byId } from "../paintings/index.js";
import { surprise } from "../surprise.js";

test("roman numerals", () => {
  assert.deepEqual([1, 4, 9, 10, 14, 40, 49, 90, 99, 400, 1994].map(roman), ["I", "IV", "IX", "X", "XIV", "XL", "XLIX", "XC", "XCIX", "CD", "MCMXCIV"]);
});

test("titles start at X", () => {
  assert.equal(postTitle(byId.under_and_over, 0), "Under and Over X");
  assert.equal(postTitle(byId.blast_i, 0), "Blast X");
  assert.equal(postTitle(byId.blast_i, 13), "Blast XXIII");
  assert.equal(postTitle(byId.blues, 0), "Blues X");
});

test("paintings take turns, starting with Under and Over", () => {
  assert.equal(nextPainting({ last: null }).id, "under_and_over");
  assert.equal(nextPainting({ last: "under_and_over" }).id, "blast_i");
  assert.equal(nextPainting({ last: "blast_i" }).id, "blues");
  assert.equal(nextPainting({ last: "blues" }).id, "under_and_over");
});

test("surprise is deterministic per seed and respects the guard", () => {
  for (const p of Object.values(byId)) {
    const a = surprise(p, 2056), b = surprise(p, 2056);
    assert.deepEqual(a.knobs, b.knobs);
    for (const v of Object.values(a.visible)) assert.ok(v >= 0.25);
    for (const v of Object.values(a.uncovered)) assert.ok(v >= 0.1);
  }
});
