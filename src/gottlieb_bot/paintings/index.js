// The paintings the bot can post, in rotation order. Each module exports `painting`:
// { id, title, KNOBS, render(canvas, seed, knobs, makeCanvas) → { visible, uncovered, ... }, alt }.
import { painting as underAndOver } from "./under_and_over.js";
import { painting as blastI } from "./blast_i.js";
import { painting as blues } from "./blues.js";

export const PAINTINGS = [underAndOver, blastI, blues];
export const byId = Object.fromEntries(PAINTINGS.map((p) => [p.id, p]));
