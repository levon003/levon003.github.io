// Adolph Gottlieb, "Blues" (1962): a grey-blue disc in a wide, squarish navy halo with an ultramarine fringe, over a
// black burst sitting in a grey cloud, on a slate blue-grey linen ground.
// Built on lib/brush.js. Colours and proportions were measured from a photo of the painting (see the measured spec);
// the 1.355:1 original is recomposed at 1:2 by keeping every element's size in W units and adding the extra height as
// ground (the halo group moves down 0.193 W, the burst group 0.512 W).
//
// The flat fields (ground, halo, disc, cloud) are painted per pixel in one pass, from angle tables and anisotropic
// noise, so the halo's bands and the fringe are exact and cheap; the canvas grain is the shared one, added last. The
// burst's solid parts (slab, leg, head with its two holes, the right mass, the dry fan) are rasterized per pixel on
// their own layer from named noisy profiles, so holes and joins are exact; the calligraphic lines, arc, drips and splatter are drawn on top as strokes.
import { makeBrush, rgba, mix, ellipseVisible } from "../lib/brush.js";

// Same shape as the other paintings' KNOBS: [min, max] is the Surprise-me range, [vmin, vmax] the near-original range.
export const KNOBS = [
  { key: "haloY", group: "over", label: "Height of the halo", min: 0.14, max: 0.42, vmin: 0.252, vmax: 0.268, flip: true }, // centre, H frac
  { key: "haloR", group: "over", label: "Halo size", min: 0.25, max: 0.56, vmin: 0.45, vmax: 0.47 }, // rx, W frac
  { key: "haloAsp", group: "over", label: "Halo shape", min: 0.45, max: 1.0, vmin: 0.66, vmax: 0.7 }, // ry/rx
  { key: "haloSq", group: "over", label: "Squareness", min: 2.0, max: 4.5, vmin: 2.7, vmax: 3.0 }, // superellipse n
  { key: "haloDx", group: "over", label: "Halo off-center", min: -0.15, max: 0.15, vmin: 0.03, vmax: 0.042 }, // centre x - 0.5, W
  { key: "discR", group: "over", label: "Disc size", min: 0.06, max: 0.22, vmin: 0.142, vmax: 0.15 }, // W frac
  { key: "discDx", group: "over", label: "Disc off-center", min: -0.15, max: 0.15, vmin: -0.008, vmax: 0.008 }, // vs halo centre, W
  { key: "discDy", group: "over", label: "Disc drop", min: -0.1, max: 0.12, vmin: 0.008, vmax: 0.02 }, // vs halo centre, W
  { key: "fringe", group: "over", label: "Ultramarine", min: 0.35, max: 1.8, vmin: 0.85, vmax: 1.15 },
  { key: "hue", group: "over", label: "Blue hue", min: -0.6, max: 0.35, vmin: -0.05, vmax: 0.05 }, // -1 violet ... +1 teal
  { key: "burstUp", group: "under", label: "Height of the burst", min: -0.08, max: 0.22, vmin: 0, vmax: 0 }, // H frac, lifts burst + cloud
  { key: "burstW", group: "under", label: "Width", min: 0.65, max: 1.4, vmin: 1, vmax: 1 },
  { key: "burstH", group: "under", label: "Depth", min: 0.65, max: 1.5, vmin: 1, vmax: 1 },
  { key: "burstRot", group: "under", label: "Tilt", min: -25, max: 25, vmin: -3, vmax: 3 }, // degrees about the centroid
  { key: "dry", group: "under", label: "Dry brush", min: 0, max: 2.5, vmin: 0.85, vmax: 1.15 }, // fan, arc, bristle
  { key: "smudge", group: "under", label: "Grey cloud", min: 0.35, max: 1.3, vmin: 0.85, vmax: 1.15 },
  { key: "groundV", group: "ground", label: "Lightness of the ground", min: 0.82, max: 1.35, vmin: 0.99, vmax: 1.04 },
];

const ownKnobs = (KNOBS) => Object.fromEntries(KNOBS.map((k) => [k.key, null]));
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const sm = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
const TAU = Math.PI * 2;

export function render(canvas, seed, knobs, makeCanvas) {
  const K = knobs || {};
  const b = makeBrush(canvas, seed, makeCanvas);
  const { W, H, S, rand, noise, R, J, L, fbm, scratchCanvas, softFill } = b;
  let ctx = b.ctx;
  // each knob's own (seeded) value is always drawn, so pinning one leaves the rest of the painting where it was
  const own = ownKnobs(KNOBS);
  const knob = (key) => { const k = KNOBS.find((q) => q.key === key); own[key] = R(k.vmin, k.vmax); return K[key] != null ? K[key] : own[key]; };

  // ---- parameters ------------------------------------------------------------
  const haloY = knob("haloY"), haloR = knob("haloR"), haloAsp = knob("haloAsp"), haloSq = knob("haloSq"), haloDx = knob("haloDx");
  const discR = knob("discR"), discDx = knob("discDx"), discDy = knob("discDy"), fringeRaw = knob("fringe"), hue = knob("hue");
  // the fringe's saturated band is very sensitive near 1, so the near-original range barely moves it; Surprise still does
  const fringeK = (() => { const d = fringeRaw - 1, m = Math.max(0, Math.abs(d) - 0.1) / 0.93; return 1 + Math.sign(d) * m; })();
  const burstUp = knob("burstUp"), burstW = knob("burstW"), burstH = knob("burstH"), burstRot = knob("burstRot");
  const dryK = knob("dry"), smudgeK = knob("smudge"), gv = knob("groundV");

  // hue: -1 pushes the blues toward violet, +1 toward teal
  const shiftHue = (c, h = hue) => {
    if (h < 0) return mix(c, [c[0] + 0.55 * (c[2] - c[0]), c[1] * 0.82, c[2] * 1.02], -h);
    return mix(c, [c[0] * 0.75, c[1] + 0.5 * (c[2] - c[1]), c[2] * 0.9], h);
  };
  const lit = (c, k) => c.map((v) => Math.min(255, v * k));
  // ground: slate blue-grey (R ~ G), measured in the gap between the zones; darker at the top, lightest lower right
  let GROUND = L([79.5, 83, 104], 0.01).map((v) => v * gv);
  if (K.groundRGB) GROUND = K.groundRGB.slice(); // outside the knobs: an exact ground colour
  const gK = [GROUND[0] / 80, GROUND[1] / 84, GROUND[2] / 105];
  const G_TOP = [72 * gK[0], 75 * gK[1], 91 * gK[2]], G_BOT = [80 * gK[0], 82 * gK[1], 97 * gK[2]], G_LIGHT = [87 * gK[0], 89 * gK[1], 107 * gK[2]];
  // the halo's concentric bands, from the disc's edge (t = 0) out (t = 1): collar, lighter ring, dark band, ramp
  const BAND_T = [0, 0.08, 0.22, 0.36, 0.52, 0.7, 1];
  const BAND_C = [[33, 37, 50], [31, 36, 50], [35, 42, 58], [33, 40, 56], [29, 36, 51], [29, 37, 57], [31, 41, 66]].map((c) => shiftHue(J(c, 1)));
  const FR_WEAK = shiftHue([32, 45, 74]), FR_STRONG = shiftHue([35, 52, 100]), FR_HOT = shiftHue([42, 72, 150]);
  // the disc reads ground-coloured only against the navy: it follows the ground (about 0.72 of its lightness), with a
  // luminance-only jitter and a little play in G - R (+6..+10)
  const DISC = (() => { const dl = R(-1.5, 1.5), dg = R(-2, 2), db = R(-1, 1); return shiftHue([50 + dl, 58 + dl + dg, 81 + dl + db].map((v, i) => v * Math.pow(gK[i], 0.7)), hue * 0.5); })();
  const FLECK = [31, 27, 27];
  const CLOUD = J([46, 49, 64], 1.5).map((v, i) => v * (0.6 + 0.4 * gK[i]));
  const BLACK = [15, 19, 20];

  // ---- geometry (W units; y runs 0..2) ------------------------------------------
  const hxW = 0.5 + haloDx, hyW = haloY * 2, rxW = haloR, ryW = haloR * haloAsp, nSq = haloSq;
  // the disc always sits inside its halo: when the knobs ask for more, it shrinks and moves in
  const rdW = Math.min(discR, 0.68 * Math.min(rxW, ryW));
  const mxD = Math.max(0, rxW - rdW) * 0.85, myD = Math.max(0, ryW - rdW) * 0.85;
  const dxW = hxW + Math.max(-mxD, Math.min(mxD, discDx)), dyW = hyW + Math.max(-myD, Math.min(myD, discDy));
  // halo angle tables: radius (superellipse, fuller at the lower left), raggedness, feather, fringe strength
  const NB = 1024, hR = new Float32Array(NB), hRag = new Float32Array(NB), hFeather = new Float32Array(NB), hFs = new Float32Array(NB), hFw = new Float32Array(NB);
  const ragAt = [[0, 0.007], [45, 0.006], [90, 0.004], [105, 0.003], [135, 0.008], [165, 0.007], [195, 0.013], [225, 0.008], [255, 0.006], [285, 0.005], [315, 0.011], [345, 0.012], [360, 0.007]];
  const featherAt = [[0, 0.045], [45, 0.028], [90, 0.014], [135, 0.024], [180, 0.038], [225, 0.04], [270, 0.03], [315, 0.045], [360, 0.045]];
  const interpDeg = (tab, deg) => { for (let i = 1; i < tab.length; i++) if (deg <= tab[i][0]) { const a = tab[i - 1], c = tab[i], u = (deg - a[0]) / (c[0] - a[0]); return a[1] + (c[1] - a[1]) * u; } return tab[tab.length - 1][1]; };
  const hph = R(0, 50), hph2 = R(0, 50), llBump = R(0.035, 0.06), fringeAng = R(30, 50) * Math.PI / 180;
  const hSc = Math.min(1, haloR / 0.46);
  const fwK = Math.max(0.4, Math.min(1, (ryW - rdW) / 0.15)); // a big disc in a small halo: a narrower fringe, so the disc never sits in it
  // brush-drag lobes: short, broad tongues (and a few bites) along the contour, placed where the photo's edge is ragged
  const lobes = [];
  for (let i = 0, n = 26; i < n; i++) {
    const at = R(0, 360), rag = interpDeg(ragAt, at);
    if (rand() > rag / 0.013) continue; // mostly left and upper right, rarely along the bottom
    lobes.push([at * Math.PI / 180, R(0.08, 0.22), (rand() < 0.75 ? 1 : -0.45) * R(0.6, 1.4) * rag * 0.9]);
  }
  const lobeAt = (th) => {
    let s = 0;
    for (const [a, w, amp] of lobes) {
      let d = Math.abs(th - a); d = Math.min(d, TAU - d);
      if (d < w) { const q = d / w, k = 1 - q * q; s += amp * k * k * (1 + 0.6 * q * q); } // flat-topped tongue
    }
    return s;
  };
  for (let i = 0; i < NB; i++) {
    const th = (i / NB) * TAU, c = Math.cos(th), s = Math.sin(th), deg = th * 180 / Math.PI;
    // squarer at the bottom than the top: the photo's upper corners are rounder
    const nE = nSq * (1 - 0.3 * Math.max(0, -s) * Math.min(1, (nSq - 1.6) / 1.2));
    let r = 1 / Math.pow(Math.pow(Math.abs(c) / rxW, nE) + Math.pow(Math.abs(s) / ryW, nE), 1 / nE);
    r *= 1 + llBump * Math.exp(-Math.pow((th - 2.36) / 0.45, 2)); // the fuller lower-left shoulder
    r *= 1 - 0.045 * Math.pow(Math.max(0, -c), 4) - 0.06 * Math.exp(-Math.pow((th - 5.85) / 0.4, 2)); // thinner left end, lower upper-right shoulder
    hR[i] = r;
    const rag = interpDeg(ragAt, deg);
    hRag[i] = hSc * (rag * 3.4 * ((noise(hph + c * 1.6, hph + s * 1.6) - 0.5) * 1.6 + (noise(hph2 + c * 6, hph2 + s * 6) - 0.5) * 1.2)
      + rag * 0.5 * (noise(hph2 + 30 + c * 22, s * 22) - 0.5) + lobeAt(th));
    hFeather[i] = hSc * interpDeg(featherAt, deg);
    hFs[i] = 0.5 + 0.38 * Math.cos(th - fringeAng); // strongest lower right, weakest upper left
    hFw[i] = (0.034 + 0.01 * Math.max(0, Math.cos(th - fringeAng)) + (s < 0 ? 0.01 * s * s : 0)) * fwK; // the fringe starts earlier at the top
  }
  // disc radius table: broad k = 2, 3 wobble, about 8 shallow scallops (irregularly spaced, rounded lobes meeting in
  // soft cusps), fine serration where dry paint catches the weave, and a nub on top
  const dR = new Float32Array(NB), dph = R(0, 50);
  const harm = [[2, 0.004, R(0, TAU)], [3, 0.003, R(0, TAU)], [5, 0.001, R(0, TAU)]];
  const nubAng = -Math.PI / 2 + R(-0.15, 0.15), scN = 7 + Math.floor(rand() * 3), scPh = R(0, 1);
  const dK = rdW / 0.146;
  for (let i = 0; i < NB; i++) {
    const th = (i / NB) * TAU, c = Math.cos(th), s = Math.sin(th);
    let r = rdW * (1 + 0.04 * Math.max(0, Math.cos(th - 2.75)) ** 2 - 0.02 * Math.max(0, Math.sin(2 * th)) ** 4); // fuller left
    for (const [k, a, p] of harm) r += a * dK * Math.cos(k * th + p);
    // scallops: a warped phase so the lobes vary in width, and per-lobe depth
    const ph = scN * th / TAU + scPh + 0.35 * (noise(dph + 50 + c * 1.5, s * 1.5) - 0.5) * 2;
    const f = ph - Math.floor(ph), q = 2 * f - 1;
    const depth = 0.01 * (0.5 + noise(dph + 60 + Math.floor(ph) * 3.7, 1));
    r += depth * dK * (0.6 - q * q); // rounded lobes meeting in cusps
    r += 0.0022 * (noise(dph + c * 9, dph + s * 9) - 0.5) * 2 + 0.0022 * (noise(dph + 7 + c * 26, s * 26) - 0.5) * 2 + 0.002 * (noise(dph + 17 + c * 75, s * 75) - 0.5) * 2; // serration
    let da = Math.abs(th - (nubAng + TAU) % TAU); da = Math.min(da, TAU - da);
    r += 0.007 * Math.exp(-Math.pow(da / 0.11, 2));
    dR[i] = r;
  }
  const fleckP = (th) => { // mostly the left, a weaker clump at the upper right
    let d = Math.abs(th - 3.53); d = Math.min(d, TAU - d);
    let d2 = Math.abs(th - 5.2); d2 = Math.min(d2, TAU - d2);
    return 0.05 + 0.13 * Math.exp(-Math.pow(d / 0.6, 2)) + 0.1 * Math.exp(-Math.pow(d2 / 0.5, 2));
  };

  // burst + cloud transform: burst space (W units, original layout) -> canvas (W units); about the centroid
  const PX = 0.469, PY = 1.545, rot = burstRot * Math.PI / 180, cr = Math.cos(rot), sr = Math.sin(rot);
  // the cloud scales only half as much as the burst, so it never becomes a column or a strip
  const cW = 1 + 0.5 * (burstW - 1), cH = 1 + 0.5 * (burstH - 1);
  // the burst group never rises into the halo: the cloud's top stays 0.06 W below the halo's lowest point, the burst's
  // (about 1.31 in burst space, higher when tilted) 0.05 W below
  let haloBot = 0;
  for (let i = 0; i < NB; i++) haloBot = Math.max(haloBot, (hR[i] + hRag[i] + 0.5 * hFeather[i]) * Math.sin((i / NB) * TAU));
  haloBot += hyW;
  // (when a big, low halo would push the burst far down, it stops at 0.15 W and the cloud's faint top may overlap)
  const upW = Math.min(burstUp * 2, Math.max(-0.15, Math.min(PY + (1.205 - PY) * cH - haloBot - 0.06, PY + (1.31 - PY) * burstH - 0.3 * burstW * Math.abs(sr) - haloBot - 0.05)));
  const fwd = (x, y) => { const u = (x - PX) * burstW, v = (y - PY) * burstH; return [PX + u * cr - v * sr, PY - upW + u * sr + v * cr]; };
  const cfwd = (x, y) => [PX + (x - PX) * burstW, PY - upW + (y - PY) * burstH]; // the burst's scale without its tilt
  const cloudFwd = (x, y) => [PX + (x - PX) * cW, PY - upW + (y - PY) * cH]; // the cloud: its own scale, no tilt
  const SY = (yh) => yh * 1.3554 + 0.512; // source y (fraction of the original's height) -> burst space

  // cloud: the top edge (two humps and a notch, shoulders falling away), sides and fade-out
  const ctop = [[0.0, 0.76], [0.05, 0.707], [0.1, 0.669], [0.15, 0.581], [0.2, 0.539], [0.25, 0.531], [0.3, 0.522], [0.35, 0.542], [0.39, 0.567], [0.45, 0.542], [0.5, 0.539], [0.56, 0.526], [0.65, 0.543], [0.75, 0.559], [0.8, 0.562], [0.85, 0.621], [0.9, 0.686], [0.925, 0.707], [0.96, 0.75], [1.0, 0.8]]
    .map(([x, y], i) => [x + (i > 0 && i < 19 ? R(-0.004, 0.004) : 0), SY(y) + R(-0.008, 0.008)]);
  // a Catmull-Rom curve through them (no flat steps or peaks at the points), with a slow wander
  const CT_N = 256, cTop = new Float32Array(CT_N + 1), cph = R(0, 50);
  for (let i = 0; i <= CT_N; i++) {
    const x = i / CT_N;
    let j = 1; while (j < ctop.length - 1 && ctop[j][0] < x) j++;
    const p0 = ctop[Math.max(0, j - 2)], a = ctop[j - 1], c = ctop[j], p3 = ctop[Math.min(ctop.length - 1, j + 1)];
    const u = clamp01((x - a[0]) / (c[0] - a[0])), h = c[0] - a[0];
    const m0 = (c[1] - p0[1]) / (c[0] - p0[0] || 1) * h, m1 = (p3[1] - a[1]) / (p3[0] - a[0] || 1) * h;
    const u2 = u * u, u3 = u2 * u;
    cTop[i] = (2 * u3 - 3 * u2 + 1) * a[1] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * c[1] + (u3 - u2) * m1 + 0.01 * (noise(cph + x * 14, 1) - 0.5) * 2;
  }
  const cLobeY = SY(0.7) + R(-0.02, 0.02), cLeft = R(0.085, 0.105), cRight = R(0.91, 0.94), cBot0 = R(1.84, 1.86), cBot1 = R(1.89, 1.91);

  // ---- one pass: ground, cloud, halo, flecks, disc ----------------------------------
  const img = ctx.createImageData(W, H), d = img.data;
  const rowS = new Float32Array(H), colS = new Float32Array(W);
  for (let y = 0; y < H; y++) rowS[y] = rand() < 0.12 ? R(-1, 1) : R(-0.3, 0.3);
  for (let x = 0; x < W; x++) colS[x] = rand() < 0.12 ? R(-1, 1) : R(-0.3, 0.3);
  const seedH = (seed * 2654435761) | 0;
  const hash = (x, y) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + seedH) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
  const gph = R(0, 50), mph = R(0, 50), sph = R(0, 50), fph = R(0, 50), clph = R(0, 50);
  const rmean = (rxW + ryW) / 2;
  // halo bbox (canvas px, generous for feather and pokes)
  const hx0 = Math.max(0, Math.floor((hxW - rxW * 1.12 - 0.06) * W)), hx1 = Math.min(W, Math.ceil((hxW + rxW * 1.12 + 0.06) * W));
  const hy0 = Math.max(0, Math.floor((hyW - ryW * 1.15 - 0.08) * W)), hy1 = Math.min(H, Math.ceil((hyW + ryW * 1.15 + 0.05) * W));
  const dx0 = Math.max(0, Math.floor((dxW - rdW * 1.25 - 0.01) * W)), dx1 = Math.min(W, Math.ceil((dxW + rdW * 1.25 + 0.01) * W));
  const dy0 = Math.max(0, Math.floor((dyW - rdW * 1.25 - 0.01) * W)), dy1 = Math.min(H, Math.ceil((dyW + rdW * 1.25 + 0.01) * W));
  // cloud bbox from its transformed corners
  const cc = [cloudFwd(0, SY(0.5) - 0.06), cloudFwd(1, SY(0.5) - 0.06), cloudFwd(0, cBot1 + 0.06), cloudFwd(1, cBot1 + 0.06)];
  const cy0 = Math.max(0, Math.floor(Math.min(...cc.map((p) => p[1])) * W)), cy1 = Math.min(H, Math.ceil(Math.max(...cc.map((p) => p[1])) * W));
  const cxa = Math.max(0, Math.floor(Math.min(...cc.map((p) => p[0])) * W)), cxb = Math.min(W, Math.ceil(Math.max(...cc.map((p) => p[0])) * W));
  const smudge = Math.min(1.25, smudgeK);
  const iW = 1 / W;
  const gq = Math.ceil(W / 16) + 1, gRow = new Float32Array(gq + 1);

  for (let y = 0; y < H; y++) {
    const yw = y * iW, yN = yw / 2;
    // ground: darker toward the top (about 9%), a little darker at the foot
    const topT = sm(0.38, 0, yw), botT = sm(1.75, 2, yw);
    const g0 = GROUND[0] + (G_TOP[0] - GROUND[0]) * topT + (G_BOT[0] - GROUND[0]) * botT;
    const g1 = GROUND[1] + (G_TOP[1] - GROUND[1]) * topT + (G_BOT[1] - GROUND[1]) * botT;
    const g2 = GROUND[2] + (G_TOP[2] - GROUND[2]) * topT + (G_BOT[2] - GROUND[2]) * botT;
    const lightY = sm(0.85, 1.15, yw) * sm(1.75, 1.45, yw);
    const inHaloRow = y >= hy0 && y < hy1, inDiscRow = y >= dy0 && y < dy1, inCloudRow = y >= cy0 && y < cy1;
    for (let k = 0; k <= gq; k++) gRow[k] = (noise(gph + k * 16 * iW * 3, yw * 3) - 0.5) * 0.04; // the ground's slow drift, sampled every 16 px
    for (let x = 0; x < W; x++) {
      const xw = x * iW;
      // ground
      const lx = lightY * sm(0.45, 0.85, xw) * 0.5;
      const gk = x >> 4, gf = (x & 15) / 16, gn = gRow[gk] + (gRow[gk + 1] - gRow[gk]) * gf;
      let c0 = (g0 + (G_LIGHT[0] - g0) * lx) * (1 + gn), c1 = (g1 + (G_LIGHT[1] - g1) * lx) * (1 + gn), c2 = (g2 + (G_LIGHT[2] - g2) * lx) * (1 + gn);
      // cloud: a translucent, mottled grey wash
      if (inCloudRow && x >= cxa && x < cxb && smudge > 0) {
        const u = PX + (xw - PX) / cW, v = PY + (yw - PY + upW) / cH; // into cloud space
        if (u > -0.05 && u < 1.05) {
          // domain warp: every edge wanders, so the wash never reads as a box
          const wu = u + 0.06 * (noise(clph + 70 + u * 5, v * 5) - 0.5), wv = v + 0.06 * (noise(clph + 90 + u * 5, v * 5 + 9) - 0.5);
          // the top follows its own curve at the unwarped u, wandering only vertically, so its shoulders stay soft
          const ti = Math.min(CT_N, Math.max(0, Math.round(u * CT_N)));
          const top = cTop[ti] + 0.012 * (noise(clph + 90 + u * 5, 9) - 0.5);
          if (v > top - 0.06) {
            const dTop = v - top + (noise(clph + u * 30, v * 4) - 0.5) * 0.015;
            const lobe = 0.075 * Math.exp(-Math.pow((wv - cLobeY) / 0.05, 2));
            const dSide = Math.min(wu - (cLeft - lobe) + (noise(clph + 9, v * 5) - 0.5) * 0.12, cRight - wu + (noise(clph + 19, v * 5) - 0.5) * 0.1);
            const dBot = cBot1 - 0.02 - wv + (noise(clph + u * 9, 33) - 0.5) * 0.08;
            // the body: a soft minimum of the edge distances, ramping in over a broad band at the sides and foot
            // broad diagonal brush strokes of the scumble, rising to the right
            const sa = u * 0.9 - v * 0.42, sb = u * 0.42 + v * 0.9;
            const streak = noise(sph + 50 + sa * 7, sb * 32) * 0.65 + noise(sph + 80 + sa * 22, sb * 90) * 0.35;
            const body = sm(-0.015, 0.04, dTop) * sm(-0.012, 0.05, dSide + 0.0125 * (streak - 0.5)) * sm(-0.04, 0.11, dBot + 0.015 * (streak - 0.5));
            if (body > 0) {
              const m = fbm(mph + u * 3.5, v * 3.5);
              const st = noise(sph + u * 6 + v * 3, v * 16 - u * 4);
              // broken lighter passages, mostly on the left
              const lp = sm(0.55, 0.75, noise(mph + 9 + u * 4.5 + v * 1.5, v * 4.5 - u * 2)) * (0.45 + 0.75 * sm(0.5, 0.15, u));
              // patches with brushy (not blurred) borders
              const brush = noise(sph + 200 + sa * 30, sb * 55) * 0.7 + noise(sph + 240 + sa * 70, sb * 120) * 0.3; // bristle-scale strokes
              const patch = 0.5 + 0.55 * sm(0.42, 0.52, m + 0.06 * (streak - 0.5) + 0.1 * (st - 0.5) + 0.2 * (brush - 0.5));
              let D = body * patch * (1 - 0.5 * lp) * (0.95 + 0.075 * (streak - 0.5));
              D *= 0.8 + 0.28 * Math.exp(-Math.pow((u - 0.5) / 0.3, 2) - Math.pow((v - 1.6) / 0.25, 2));
              // the thin parts break up over the weave instead of fading smoothly
              const tex = noise(clph + 40 + u * 24 + v * 8, v * 30) * 0.45 + (hash(x + 5, y + 11) - 0.5) * 0.3 + 0.1 * (rowS[y] + colS[x]) + hash(x, y) * 0.25;
              let dens = clamp01(D * 1.1 + 0.9 * (tex - 0.45) * clamp01(1.5 - D));
              // dry brush along the top: horizontal bristle tracks catching the weave
              if (dTop < 0.03) {
                const bri = noise(sph + 30 + u * 7, v * 150) * 0.6 + hash(y, x) * 0.4;
                dens *= sm(0.15, 0.45, bri + dTop / 0.03 * 0.55);
              }
              // the dry-brush patch on the right shoulder catches the weave
              if (u > 0.82 && u < 0.9 && v > 1.24 && v < 1.37) dens *= 0.7 + 0.6 * hash(x, y);
              dens = clamp01(dens * smudge);
              c0 += (CLOUD[0] - c0) * dens; c1 += (CLOUD[1] - c1) * dens; c2 += (CLOUD[2] - c2) * dens;
            }
          }
        }
      }
      // halo
      if (inHaloRow && x >= hx0 && x < hx1) {
        const ddx = xw - hxW, ddy = yw - hyW, r = Math.sqrt(ddx * ddx + ddy * ddy);
        const th = Math.atan2(ddy, ddx), thp = th < 0 ? th + TAU : th;
        const bi = (thp * NB / TAU) | 0;
        const cth = ddx / (r || 1);
        let edge = hR[bi] + hRag[bi];
        const dh = edge - r; // distance inside the edge (W units)
        const fe = hFeather[bi];
        if (dh > -fe - 0.03) {
          // tangential bristle noise, blended across two seams so there is no visible cut
          const w2 = Math.sin(thp / 2) ** 2;
          const sA = thp * rmean, sB = th * rmean;
          const br = 0.7 * (w2 * noise(fph + sA * 30, dh * 110) + (1 - w2) * noise(fph + 40 + sB * 30, dh * 110 + 50)) + 0.3 * hash(x, y);
          // broad drag marks vary the edge along the contour, barely across it (so no echo rings)
          const brod = w2 * noise(fph + 80 + sA * 9, dh * 5) + (1 - w2) * noise(fph + 120 + sB * 9, dh * 5 + 50);
          // scumble: the paint thins out over the weave rather than blurring
          let cov = clamp01((dh / fe + 0.45 + 0.7 * (brod - 0.5)) * 1.3 + 0.75 * (br - 0.5));
          if (cov > 0 && cov < 1) { // where it is thin, thread tops catch the paint and the hollows miss it
            const cw = (hash(x + 9, y + 3) - 0.5) * 0.6 + 0.25 * (rowS[y] + colS[x]) + 0.5 * (hash(y, x) - 0.5);
            cov = clamp01(cov + 1.6 * cw * cov * (1 - cov));
          }
          if (dh < 0 && Math.sin(th) < 0) cov = Math.max(cov, 0.22 * Math.exp(dh / 0.035) * Math.sin(th) ** 2 * br); // faint scumble past the top
          if (cov > 0) {
            // banding by position between the disc's edge and the halo's
            const ex = xw - dxW, ey = yw - dyW, rd = Math.sqrt(ex * ex + ey * ey);
            let dt = Math.atan2(ey, ex); if (dt < 0) dt += TAU;
            const outD = Math.max(0, rd - dR[(dt * NB / TAU) | 0]);
            let t = outD / (outD + Math.max(0.001, dh));
            t += 0.09 * (fbm(mph + 3 + xw * 4, yw * 4) - 0.5) + 0.03 * (brod - 0.5);
            t = clamp01(t);
            let k = 1; while (k < BAND_T.length - 1 && BAND_T[k] < t) k++;
            const a = BAND_C[k - 1], bc = BAND_C[k], u0 = (t - BAND_T[k - 1]) / (BAND_T[k] - BAND_T[k - 1]), u = u0 * u0 * (3 - 2 * u0);
            const mot = 1 + 0.24 * (fbm(mph + 20 + xw * 7, yw * 7) - 0.5) + 0.09 * (br - 0.5);
            let h0 = (a[0] + (bc[0] - a[0]) * u) * mot, h1 = (a[1] + (bc[1] - a[1]) * u) * mot, h2 = (a[2] + (bc[2] - a[2]) * u) * mot;
            // the ultramarine fringe: a separate, saturated colour just inside the edge
            const fw = hFw[bi];
            let wf = clamp01((fw - dh) / (fw - 0.01)) * (0.8 + 0.2 * (brod - 0.5) * 2);
            wf = 1 - (1 - wf) * (1 - wf); // a broad band that rises quickly from the inside
            if (wf > 0) {
              const fs = clamp01(hFs[bi] * (0.85 + 0.35 * br) * Math.min(fringeK, 1));
              const hot = Math.max(0, fringeK - 1) / 1.5 * hFs[bi];
              let f0 = FR_WEAK[0] + (FR_STRONG[0] - FR_WEAK[0]) * fs, f1 = FR_WEAK[1] + (FR_STRONG[1] - FR_WEAK[1]) * fs, f2 = FR_WEAK[2] + (FR_STRONG[2] - FR_WEAK[2]) * fs;
              f0 += (FR_HOT[0] - f0) * hot; f1 += (FR_HOT[1] - f1) * hot; f2 += (FR_HOT[2] - f2) * hot;
              const wfk = wf * Math.min(1, 0.25 + fringeK);
              h0 += (f0 - h0) * wfk; h1 += (f1 - h1) * wfk; h2 += (f2 - h2) * wfk;
            }
            c0 += (h0 - c0) * cov; c1 += (h1 - c1) * cov; c2 += (h2 - c2) * cov;
          }
        }
      }
      // disc (and the dark flecks around its rim)
      if (inDiscRow && x >= dx0 && x < dx1) {
        const ex = xw - dxW, ey = yw - dyW, rd = Math.sqrt(ex * ex + ey * ey);
        let dt = Math.atan2(ey, ex); if (dt < 0) dt += TAU;
        const rr = dR[(dt * NB / TAU) | 0], e = rr - rd;
        if (e > -0.025 * (rdW / 0.146 + 0.3)) {
          // brown-black flecks: clumps of dry warm paint catching the weave in a thin ring just outside the disc,
          // mostly on the left
          if (e < 0.004 && e > -0.026) {
            const D = fleckP(dt) * sm(-0.03, -0.014, e) * sm(0.004, 0, e) * 2.8;
            if (D > 0.01) {
              const tex = noise(fph + 200 + xw * 110, yw * 110) * 0.45 + noise(fph + 230 + xw * 380, yw * 380) * 0.15 + ((x ^ y) & 1 ? 0.12 : -0.12) + 0.08 + hash(x, y) * 0.36; // specks, not a band
              const fa = sm(1.04 - D, 1.16 - D, tex) * 0.92;
              c0 += (FLECK[0] - c0) * fa; c1 += (FLECK[1] - c1) * fa; c2 += (FLECK[2] - c2) * fa;
            }
          }
          // opaque paint with a dry edge: within a few threads of the contour it breaks up where the weave catches it
          let cov = clamp01(e * W + 0.5);
          if (e < 0.009 && cov > 0) {
            const tooth = noise(dph + 300 + xw * 160, yw * 160) * 0.45 + noise(dph + 400 + dt * 120, rd * 300) * 0.2 + hash(x, y) * 0.35;
            cov *= sm(0.3, 0.5, tooth + Math.sqrt(e / 0.009) * 0.6);
          }
          // dry drag: pale paint caught on the weave just past the edge, in patches along the contour, as short
          // tangential strokes
          if (e < 0 && e > -0.018) {
            const dp = sm(0.3, 0.55, noise(dph + 700 + Math.cos(dt) * 3, Math.sin(dt) * 3));
            if (dp > 0) {
              const tooth = noise(dph + 500 + dt * 22, rd * 420) * 0.55 + noise(dph + 600 + xw * 200, yw * 200) * 0.15 + hash(y + 7, x) * 0.3;
              cov = Math.max(cov, 0.85 * dp * sm(0.4, 0.54, tooth + e / 0.018 * 0.35));
            }
          }
          if (cov > 0) {
            // scumbled, not airbrushed: a slow drift, short brush strokes, and a few darker drag marks
            // (two stroke directions, mostly horizontal and a rising diagonal, chosen patch by patch)
            const sw = sm(0.35, 0.65, noise(mph + 110 + xw * 7, yw * 7)), qa = xw + yw * 0.6, qb = yw - xw * 0.6;
            const stH = noise(mph + 70 + xw * 18, yw * 90), stD = noise(mph + 150 + qa * 18, qb * 90);
            const mkH = noise(mph + 130 + xw * 30, yw * 160), mkD = noise(mph + 170 + qa * 30, qb * 160);
            const lum = 1 + 0.12 * (fbm(mph + 50 + xw * 9, yw * 5) - 0.5) + 0.1 * (stH + (stD - stH) * sw - 0.5)
              - 0.05 * sm(0.7, 0.82, mkH + (mkD - mkH) * sw + 0.25 * (noise(mph + 190 + xw * 11, yw * 11) - 0.5)) + 0.025 * (hash(x + 3, y) - 0.5);
            const blu = (ex + ey) / rdW * 0.7;
            const p0 = DISC[0] * lum, p1 = (DISC[1] + blu * 0.5) * lum, p2 = (DISC[2] + blu * 1.5) * lum + 12 * (noise(mph + 90 + xw * 14, yw * 14) - 0.5);
            c0 += (p0 - c0) * cov; c1 += (p1 - c1) * cov; c2 += (p2 - c2) * cov;
          }
        }
      }
      const i4 = (y * W + x) * 4;
      d[i4] = c0; d[i4 + 1] = c1; d[i4 + 2] = c2; d[i4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // ---- small marks around the halo and disc ------------------------------------------
  // a pale, disc-coloured drip from the disc's lower left, and a small blue tear under the halo
  {
    const th = R(1.95, 2.15), rr = dR[((th / TAU) * NB) | 0];
    const x0 = (dxW + Math.cos(th) * rr * 0.97) * W, y0 = (dyW + Math.sin(th) * rr * 0.97) * W, len = R(0.02, 0.032) * W, w = R(0.005, 0.0075) * W;
    softFill(() => { ctx.moveTo(x0 - w / 2, y0); ctx.lineTo(x0 + w / 2, y0); ctx.lineTo(x0 + w * 0.3, y0 + len * 0.85); ctx.arc(x0, y0 + len * 0.85, w * 0.32, 0, Math.PI); ctx.closePath(); }, rgba(lit(DISC, 1.03), 0.95), 0.6);
    const tx = (hxW - R(0.1, 0.13)) * W, ty = (hyW + hR[(NB / 4) | 0] + R(0.022, 0.034)) * W, tw = R(0.006, 0.008) * W;
    softFill(() => { ctx.ellipse(tx, ty, tw / 2, tw * 1.1, 0, 0, TAU); ctx.moveTo(tx - tw * 0.35, ty); ctx.lineTo(tx, ty - tw * 1.6); ctx.lineTo(tx + tw * 0.35, ty); }, rgba(shiftHue([35, 48, 80]), 0.9), 0.8);
  }
  // hair-thin dark scratches rising over the cloud's top
  if (smudgeK > 0.15) {
    ctx.save();
    ctx.lineCap = "round";
    for (let i = 0, n = 8 + Math.floor(rand() * 8); i < n; i++) {
      const cu = R(0.17, 0.55), [x, y] = cloudFwd(cu, cTop[Math.round(cu * CT_N)] + R(0.005, 0.035)), a = -R(0.5, 0.7), len = R(0.015, 0.06) * W;
      ctx.strokeStyle = rgba([48, 52, 70].map((v, k) => v * (0.6 + 0.4 * gK[k])), R(0.18, 0.35)); ctx.lineWidth = R(0.5, 1) * S;
      ctx.beginPath(); ctx.moveTo(x * W, y * W); ctx.lineTo(x * W + Math.cos(a) * len, y * W + Math.sin(a) * len); ctx.stroke();
    }
    ctx.restore();
  }

  // ---- the burst ------------------------------------------------------------------
  // One gesture, re-done per seed. The loaded parts (the flat-cut slab, the leg, the knot and right mass, the head's
  // loop) are signed-distance shapes rasterized per pixel, so their edges are crisp and they fuse into one mass; the
  // head is a thick looping stroke around its first hole (thin at the neck, heavy on the right), and the holes are cut
  // last, through everything. The dry parts (the crossing stroke, the fan, the ragged fringe, the arc) are dry-brush
  // ribbons with bristle tracks scraped out of them; lines, drips and splatter are calligraphic polygons.
  const layer = scratchCanvas("blues_burst", W, H);
  // dry: the bristle ends and the arc (1 at the original, easing to 1.6 at the Surprise max of 2.5); fdry: the fan's
  // scumble, 1.6 at the original (where the photo is), never below 0.35 so dry 0 still drags a little out of the mass
  const dry = dryK <= 1 ? dryK : 1 + 0.4 * (dryK - 1), deg = Math.PI / 180;
  const fdry = dryK <= 1 ? 0.35 + 1.25 * dryK : 1.6 + 0.67 * (dryK - 1);
  const ph = Array.from({ length: 12 }, () => R(0, 99));
  const pick = (p) => rand() < p;

  // ---- per-seed anatomy (burst space, W units: x as on the canvas, y the canvas y at the default transform) ----
  // the slab: (ex, ey) is the middle of its flat-cut upper-left end; it runs down-right at angle a
  const slab = { ex: 0.2525 + R(-0.02, 0.02), ey: SY(0.6475) + R(-0.02, 0.02), a: (32 + R(-8, 8)) * deg, len: R(0.25, 0.33), h: 0.057 * R(0.86, 1.12), tilt: R(-0.25, 0.2), flare: R(0.12, 0.4) };
  slab.ux = Math.cos(slab.a); slab.uy = Math.sin(slab.a);
  slab.ix = slab.ex + slab.ux * slab.len; slab.iy = slab.ey + slab.uy * slab.len; // its inner end, in the knot
  // the leg: from the knot down to the foot, leaning right as it drops
  const leg = { tx: slab.ix - R(0.11, 0.14), ty: slab.iy - R(0.05, 0.08), lean: (72 + R(-8, 7)) * deg, h: 0.046 * R(0.85, 1.12), flare: R(0.04, 0.22) };
  leg.ux = Math.cos(leg.lean); leg.uy = Math.sin(leg.lean); leg.len = (SY(0.95) + R(-0.035, 0.012) - leg.ty) / leg.uy;
  // the head's first hole: a tilted egg, its long axis rising to the right; the loop is a stroke around it
  const hd = { x: 0.585 + R(-0.02, 0.015), y: SY(0.676) + R(-0.012, 0.012), a: -(60 + R(-10, 10)) * deg, rx: 0.044 * R(0.9, 1.15), ry: 0.023 * R(0.9, 1.15), egg: R(0.0, 0.25), tp: R(0.5, 0.8), k: R(0.85, 1.2), peak: R(-25, 15), neck: R(0.008, 0.016) };
  const oval = (h) => { h.ca = Math.cos(h.a); h.sa = Math.sin(h.a); return h; };
  oval(hd);
  // the second hole sits beside the first, down-right across its short axis; sometimes a third, sometimes neither
  const holes = [hd];
  if (pick(0.88)) {
    const r2 = R(0.011, 0.017), off = hd.ry + R(0.005, 0.011) + r2, al = R(-0.7, -0.15) * hd.rx;
    holes.push(oval({ x: hd.x - hd.sa * off + hd.ca * al, y: hd.y + hd.ca * off + hd.sa * al, rx: r2 * R(1, 1.35), ry: r2 * R(0.75, 1), a: hd.a + R(-0.5, 0.4), egg: R(0, 0.3) }));
    if (pick(0.22)) { const r3 = R(0.005, 0.009), o3 = off + r2 + R(0.008, 0.014) + r3; holes.push(oval({ x: hd.x - hd.sa * o3 + hd.ca * (al - R(0, 0.02)), y: hd.y + hd.ca * o3 + hd.sa * (al - R(0, 0.02)), rx: r3 * 1.2, ry: r3, a: R(0, 3), egg: 0.1 })); }
  }
  // loop thickness around hole 1, by screen angle from its centre (0 = right, 90 = down): thin neck at the upper
  // left, a raised arch over the upper right, heavy on the right and below where it runs into the mass
  const ringTab = [[-180, 0.012], [-140, hd.neck * 0.8], [-105, hd.neck], [-70, 0.014], [-35, 0.018], [15, 0.036], [70, 0.09], [120, 0.08], [160, 0.035], [180, 0.012]];
  const ringT = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    let dg = -180 + i / 256 * 360 - hd.peak; dg = dg < -180 ? dg + 360 : dg > 180 ? dg - 360 : dg;
    const th = dg * deg, neckish = dg < -95;
    ringT[i] = interpDeg(ringTab, dg) * (neckish ? 1 : hd.k) * (1 + 0.1 * (noise(ph[1] + Math.cos(th) * 1.2, ph[1] + Math.sin(th) * 1.2) - 0.5) * 2);
  }
  // the knot where slab and leg meet, and the right mass under the head (its bottom runs out dry)
  const core = { x: (slab.ix + leg.tx) / 2 + R(0.04, 0.06), y: (slab.iy + leg.ty) / 2 + R(0.0, 0.02), rx: 0.07 * R(0.9, 1.1), ry: 0.07 * R(0.9, 1.1) };
  const mass = { x: hd.x - R(0.015, 0.04), y: SY(0.775) + R(-0.015, 0.012), rx: 0.088 * R(0.88, 1.1), ry: 0.12 * R(0.88, 1.08), n: R(2.2, 3.2) };
  const sh = { x: hd.x - R(0.075, 0.095), y: hd.y + R(0.05, 0.07), rx: R(0.055, 0.07), ry: R(0.035, 0.045) };
  const belF = R(0.35, 0.5), bel = { x0: leg.tx + leg.ux * leg.len * belF, y0: leg.ty + leg.uy * leg.len * belF, r: R(0.05, 0.065) };
  bel.dx = mass.x - mass.rx * 0.3 - bel.x0; bel.dy = mass.y + mass.ry * R(0.2, 0.45) - bel.y0; bel.l2 = bel.dx * bel.dx + bel.dy * bel.dy;
  // the right flank: from just outside the loop's upper-right tip, straight down (leaning a little right) to the beak
  const flank = { x0: hd.x + hd.ca * hd.rx + R(0.006, 0.012), y0: hd.y + hd.sa * hd.rx + R(0.0, 0.008), r0: R(0.011, 0.015), r1: R(0.014, 0.02) };
  flank.dx = hd.x + R(0.055, 0.068) - flank.x0; flank.dy = hd.y + R(0.045, 0.06) - flank.y0; flank.l2 = flank.dx * flank.dx + flank.dy * flank.dy;
  const massRad = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const th = i / 256 * TAU; massRad[i] = 1 + 0.08 * (noise(ph[0] + Math.cos(th) * 1.5, ph[0] + Math.sin(th) * 1.5) - 0.5) * 2 + 0.025 * (noise(ph[0] + 9 + Math.cos(th) * 5, Math.sin(th) * 5) - 0.5) * 2; }
  const ovalD = (h, x, y) => { // signed distance to an egg (positive inside), W units: a capsule whose radius swells toward its lower-left end
    const dx = x - h.x, dy = y - h.y, u = dx * h.ca + dy * h.sa, v = -dx * h.sa + dy * h.ca;
    const tp = h.tp || 0, hl = Math.max(0, h.rx - h.ry * (1 - 0.5 * tp)), t = Math.max(-hl, Math.min(hl, u)), f = hl ? t / hl : 0;
    return h.ry * (1 - h.egg * f) * Math.sqrt(1 - tp * f * f) - Math.sqrt((u - t) * (u - t) + v * v);
  };

  // loaded coverage at a burst-space point: a distance, positive inside (px = one canvas pixel in burst units)
  const solidAt = (x, y, px, xi, yi) => {
    let best = -1;
    const micro = 0.0012 * (noise(ph[3] + x * 500, y * 500) - 0.5);
    { // slab: a flat-ended bar, thickening into the knot; the cut end catches a few bristle tracks
      const rx = x - slab.ex, ry = y - slab.ey, s = rx * slab.ux + ry * slab.uy, n = -rx * slab.uy + ry * slab.ux;
      if (s > -0.08 && s < slab.len + 0.03 && Math.abs(n) < slab.h * 1.8) {
        const nTop = -slab.h * (1 + 0.06 * (noise(ph[4] + s * 14, 1) - 0.5) * 2);
        const nBot = slab.h * (1 + 0.08 * (noise(ph[4] + s * 12, 5) - 0.5) * 2 + slab.flare * sm(slab.len * 0.5, slab.len, s));
        const teeth = noise(ph[5] + n * 260, 2), sEnd = slab.tilt * n + 0.006 * (noise(ph[5] + n * 30, 9) - 0.5) + 0.01 * Math.max(0, teeth - 0.65) * dry;
        let dd = Math.min(s - sEnd, n - nTop, nBot - n, (slab.len + 0.06 - s) * 0.5) + micro;
        if (dd > 0 && s - sEnd < 0.03) {
          const st = noise(ph[5] + n * 300, s * 25) * 0.7 + hash(xi, yi) * 0.3;
          if (st < 0.2 * (1 - (s - sEnd) / 0.03) * dry) dd = Math.min(dd, -px);
        }
        best = Math.max(best, dd);
      }
    }
    { // leg: widening a little toward a dry, ragged foot
      const rx = x - leg.tx, ry = y - leg.ty, s = rx * leg.ux + ry * leg.uy, n = -rx * leg.uy + ry * leg.ux;
      if (s > -0.05 && s < leg.len + 0.04 && Math.abs(n) < leg.h * 1.8) {
        const hw = leg.h * (0.94 + leg.flare * s / leg.len);
        const nL = -hw * (1 + 0.05 * (noise(ph[6] + s * 12, 1) - 0.5) * 2), nR = hw * (1 + 0.07 * (noise(ph[6] + s * 12, 4) - 0.5) * 2);
        const teeth = noise(ph[7] + n * 220, 3);
        const sEnd = leg.len - 0.03 * Math.max(0, teeth - 0.35) * (0.6 + 0.4 * dry) - 0.012 * (noise(ph[7] + n * 25, 8) - 0.5);
        let dd = Math.min(s + 0.05, n - nL, nR - n, sEnd - s) + micro;
        if (dd > 0 && sEnd - s < 0.035) {
          const st = noise(ph[7] + n * 320, s * 20) * 0.7 + hash(xi, yi) * 0.3;
          if (st < 0.35 * (1 - (sEnd - s) / 0.035) * (0.5 + 0.5 * dry)) dd = Math.min(dd, -px);
        }
        best = Math.max(best, dd);
      }
    }
    { // the knot
      const u = (x - core.x) / core.rx, v = (y - core.y) / core.ry, q = Math.sqrt(u * u + v * v);
      if (q < 1.3) best = Math.max(best, (1 - q) * core.ry + micro);
    }
    { // the right mass: a squarish block
      const u = (x - mass.x) / mass.rx, v = (y - mass.y) / mass.ry;
      if (Math.abs(u) < 1.4 && Math.abs(v) < 1.4) {
        let th = Math.atan2(v, u); if (th < 0) th += TAU;
        const q = Math.pow(Math.pow(Math.abs(u), mass.n) + Math.pow(Math.abs(v), mass.n), 1 / mass.n);
        best = Math.max(best, (massRad[(th * 256 / TAU) | 0] - q) * Math.min(mass.rx, mass.ry) + micro);
      }
    }
    { // the belly joining the leg's right side to the mass's lower left
      const dx = x - bel.x0, dy = y - bel.y0, t = Math.max(0, Math.min(1, (dx * bel.dx + dy * bel.dy) / bel.l2));
      const ex = dx - bel.dx * t, ey = dy - bel.dy * t;
      best = Math.max(best, bel.r * (1 - 0.3 * t) - Math.sqrt(ex * ex + ey * ey) + micro);
    }
    { // the shoulder filling the corner between the slab's top edge and the head
      const u = (x - sh.x) / sh.rx, v = (y - sh.y) / sh.ry, q = Math.sqrt(u * u + v * v);
      if (q < 1.3) best = Math.max(best, (1 - q) * sh.ry + micro);
    }
    { // the head: a loop of loaded paint around the first hole
      const dx = x - hd.x, dy = y - hd.y;
      if (dx > -0.16 && dx < 0.16 && dy > -0.12 && dy < 0.14) {
        const dOut = -ovalD(hd, x, y);
        if (dOut < 0.11) best = Math.max(best, ringT[((Math.atan2(dy, dx) + Math.PI) / TAU * 256) & 255] - dOut + micro);
        // a collar of paint round the smaller holes, so they always stay enclosed
        for (let k = 1; k < holes.length; k++) best = Math.max(best, ovalD(holes[k], x, y) + 0.008 + micro);
        { // the right flank: a near-vertical edge from the loop's peak down to the beak
          const fx = x - flank.x0, fy = y - flank.y0, t = Math.max(0, Math.min(1, (fx * flank.dx + fy * flank.dy) / flank.l2));
          best = Math.max(best, flank.r0 + (flank.r1 - flank.r0) * t - Math.hypot(fx - flank.dx * t, fy - flank.dy * t) + micro);
        }
      }
    }
    return best;
  };
  const holeAt = (x, y) => { let m = -1; for (const h of holes) if (Math.abs(x - h.x) < 0.08 && Math.abs(y - h.y) < 0.08) m = Math.max(m, ovalD(h, x, y)); return m + 0.0015 * (noise(ph[2] + x * 300, y * 300) - 0.5); };

  // ---- the strokes, drawn first on the layer under the burst's transform ----
  ctx = b.target(layer);
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.translate(PX * W, (PY - upW) * W); ctx.rotate(rot); ctx.scale(burstW, burstH); ctx.translate(-PX * W, -PY * W);
  const P = (x, y) => [x * W, y * W];
  const black = (a = 1) => rgba(BLACK, a);
  // a crisp calligraphic line: a polygon with a width profile, wf(t) in W units
  const calli = (pts, wf, a = 1) => {
    const n = pts.length, Lp = [], Rp = [], q = R(0, 99);
    for (let i = 0; i < n; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[Math.min(n - 1, i + 1)], dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy) || 1;
      const w = wf(i / (n - 1)) * W / 2 * (0.85 + 0.3 * noise(q + i * 0.3, 3));
      Lp.push([pts[i][0] - dy / l * w, pts[i][1] + dx / l * w]); Rp.push([pts[i][0] + dy / l * w, pts[i][1] - dx / l * w]);
    }
    ctx.fillStyle = black(a);
    ctx.beginPath();
    Lp.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(Rp[i][0], Rp[i][1]);
    ctx.closePath(); ctx.fill();
  };
  const bez = (p0, p1, p2, p3, n = 30) => { const out = []; for (let i = 0; i <= n; i++) { const t = i / n, u = 1 - t; out.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]); } return out; };
  const bezW = (p0, p1, p2, p3, n) => bez(P(...p0), P(...p1), P(...p2), P(...p3), n); // control points in W units
  const blob = (x, y, rx, ry, a = 0, al = 1) => { ctx.fillStyle = black(al); ctx.beginPath(); ctx.ellipse(x * W, y * W, rx * W, ry * W, a, 0, TAU); ctx.fill(); };
  // a teardrop of paint: a point at (x, y), swelling toward its round end in direction a
  const tear = (x, y, a, len, w) => {
    const pts = []; for (let i = 0; i <= 12; i++) pts.push(P(x + Math.cos(a) * len * i / 12, y + Math.sin(a) * len * i / 12));
    calli(pts, (t) => w * (t < 0.6 ? 0.15 + 0.85 * Math.pow(t / 0.6, 0.8) : Math.sqrt(Math.max(0.02, 1 - ((t - 0.6) / 0.4) ** 2))));
  };
  const jp = (p, j) => [p[0] + R(-j, j), p[1] + R(-j, j)];

  // the dry brush: a soft ribbon with fine bristle tracks scraped out of it (more toward the end), the paint catching
  // only on the weave's high threads, fading out; painted on a scratch layer under the current transform
  const dryLayer = scratchCanvas("blues_dry", W, H);
  const weavePat = (() => {
    const n = 61, t = scratchCanvas("blues_weave", n, n), tc = t.getContext("2d"), im = tc.createImageData(n, n);
    const rw = Array.from({ length: n }, () => rand()), cl = Array.from({ length: n }, () => rand());
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = 0.45 * (rw[y] + cl[x]) + 0.16 * (hash(x + 21, y + 4) - 0.5) + 0.7 * (hash(x + 7, y + 13) - 0.5);
      im.data[(y * n + x) * 4 + 3] = 255 * clamp01((v - 0.35) * 2.2);
    }
    tc.putImageData(im, 0, 0);
    return dryLayer.getContext("2d").createPattern(t, "repeat");
  })();
  const drag = (ptsW, width, o = {}) => {
    const pts = ptsW, main = ctx, T = main.getTransform(), n = pts.length;
    if (n < 3 || width <= 0) return;
    const dev = (p) => [T.a * p[0] + T.c * p[1] + T.e, T.b * p[0] + T.d * p[1] + T.f];
    const pad = width * Math.hypot(T.a, T.b) * 1.5 + 6 * S + 4;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { const [x, y] = dev(p); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad)); x1 = Math.min(W, Math.ceil(x1 + pad)); y1 = Math.min(H, Math.ceil(y1 + pad));
    if (x1 <= x0 || y1 <= y0) return;
    const g = dryLayer.getContext("2d");
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    g.clearRect(x0, y0, x1 - x0, y1 - y0);
    g.setTransform(T);
    b.target(dryLayer);
    b.ribbon(pts, width, black(1), o.blur == null ? 0.8 : o.blur, o.taper == null ? 0.3 : o.taper, o.freq == null ? 0.12 : o.freq);
    b.target(layer);
    g.globalCompositeOperation = "destination-out"; g.lineCap = "round";
    const fat = o.fat || 0, nb = Math.max(4, Math.min(40, Math.round(width / ((2.2 + 2.5 * fat) * S)))), st = o.streak == null ? 0.85 : o.streak;
    const g0 = o.gap0 == null ? 0.15 : o.gap0, g1 = o.gap1 == null ? 0.75 : o.gap1, edgeK = o.edge == null ? 0.25 : o.edge;
    const norms = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], c = pts[Math.min(n - 1, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; });
    for (let k = 0; k < nb; k++) {
      const off = (k + rand()) / nb - 0.5, edge = Math.abs(off) * 2, side = o.side ? Math.max(0, off * o.side) * 2 : 0, pp = rand() * 200, fq = R(0.12, 0.3);
      g.strokeStyle = `rgba(0,0,0,${Math.min(1, R(0.45, 1) * st)})`;
      g.lineWidth = R(0.7, 2.0 + 2 * fat) * S;
      g.beginPath();
      let pen = false;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1), pg = g0 + (g1 - g0) * Math.pow(t, 1.3) + edgeK * edge * edge + 0.35 * side;
        const x = pts[i][0] + norms[i][0] * off * width, y = pts[i][1] + norms[i][1] * off * width;
        if (noise(pp + i * fq, k * 2.3) < pg) { pen ? g.lineTo(x, y) : g.moveTo(x, y); pen = true; } else pen = false;
      }
      g.stroke();
    }
    g.setTransform(1, 0, 0, 1, 0, 0);
    const speck = o.speck == null ? 0.45 : o.speck;
    if (speck > 0) { g.globalAlpha = Math.min(1, speck); g.fillStyle = weavePat; g.fillRect(x0, y0, x1 - x0, y1 - y0); g.globalAlpha = 1; }
    const fadeIn = o.fadeIn == null ? 0.05 : o.fadeIn, fadeOut = o.fadeOut == null ? 0.35 : o.fadeOut;
    const p0 = dev(pts[0]), p1 = dev(pts[n - 1]);
    if (Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) > 1) {
      const gr = g.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
      gr.addColorStop(0, `rgba(0,0,0,${fadeIn > 0 ? 0.3 : 1})`); gr.addColorStop(Math.min(0.5, fadeIn), "rgba(0,0,0,1)");
      gr.addColorStop(Math.max(0.5, 1 - fadeOut), "rgba(0,0,0,1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
      g.globalCompositeOperation = "destination-in"; g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    g.globalCompositeOperation = "source-over";
    main.save(); main.setTransform(1, 0, 0, 1, 0, 0); main.globalAlpha = o.alpha == null ? 1 : o.alpha;
    main.drawImage(dryLayer, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    main.restore();
  };
  const dragW = (cs, wW, o) => drag(bezW(cs[0], cs[1], cs[2], cs[3], o && o.n || 16), wW * W, o);
  const massR = mass.x + mass.rx * 0.95; // the right mass's right edge

  // Dry bands, scumbled per pixel at rasterization: a broad stroke whose paint load falls off along its length (and
  // toward one edge, if side is set); where the load is lower than a bristle-and-weave texture, the ground shows.
  const bands = [];
  const band = (x, y, a, len, hw, o = {}) => {
    const B = { x, y, ca: Math.cos(a), sa: Math.sin(a), len, hw, bend: o.bend || 0, l0: o.l0 == null ? 1.2 : o.l0, l1: o.l1 == null ? 0.3 : o.l1, side: o.side || 0, taper: o.taper == null ? 0.5 : o.taper, alpha: o.alpha == null ? 1 : o.alpha, fq: o.fq || 1, k: o.soft ? 4 : 7, fin: o.fin || 0, fout: o.fout || 0, ph: R(0, 99) };
    const ex = x + B.ca * len, ey = y + B.sa * len, m = hw * 1.3 + Math.abs(B.bend);
    B.x0 = Math.min(x, ex) - m; B.x1 = Math.max(x, ex) + m; B.y0 = Math.min(y, ey) - m; B.y1 = Math.max(y, ey) + m;
    bands.push(B);
  };
  const bandAt = (x, y, xi, yi) => {
    let cov = 0;
    for (const B of bands) {
      if (x < B.x0 || x > B.x1 || y < B.y0 || y > B.y1) continue;
      const dx = x - B.x, dy = y - B.y, s = dx * B.ca + dy * B.sa;
      if (s < 0 || s > B.len) continue;
      const t = s / B.len, n = -dx * B.sa + dy * B.ca - B.bend * 4 * t * (1 - t);
      const w = B.hw * (1 + 0.22 * (noise(B.ph + s * 22, 1.5 + n * 8) - 0.5) * 2) * (t > 0.6 ? 1 - (t - 0.6) / 0.4 * B.taper : 1) * Math.min(1, 0.4 + t * 12);
      const e = 1 - Math.abs(n) / w;
      if (e <= 0) continue;
      const load = B.l0 + (B.l1 - B.l0) * Math.pow(t, 1.2) + B.side * (B.fout ? 1 - t * t : 1) * (n / w) * 0.45 - 0.5 * (1 - e) * (1 - e) * (1 - e) - (B.fin && t < B.fin ? 0.9 * (1 - t / B.fin) : 0) - (B.fout && t > 1 - B.fout ? 1.3 * (t - 1 + B.fout) / B.fout : 0);
      const tex = 0.36 * noise(B.ph + 7 + s * 9 * B.fq, n * 95) + 0.24 * noise(B.ph + 20 + s * 45, n * 70) + 0.22 * noise(ph[9] + x * 300, y * 300) + 0.18 * hash(xi, yi);
      const c = clamp01((load - tex) * B.k + 0.5) * B.alpha;
      if (c > cov) { cov = c; if (cov >= 1) break; }
    }
    return cov;
  };

  // the dry crossing stroke over the head's upper left, rising to the right: loaded below, its upper edge scraped dry
  {
    const a = -(38 + R(-10, 10)) * deg, len = R(0.1, 0.15), hw = R(0.02, 0.03) * (0.85 + 0.15 * Math.min(1.3, dry));
    const x0 = hd.x - R(0.11, 0.135), y0 = hd.y + R(0.02, 0.045);
    band(x0, y0, a, len, hw, { bend: R(-0.012, 0.01), l0: 1.25, l1: 0.45 - 0.1 * dry, side: 1, taper: 0.5, fq: 0.8, fout: R(0.25, 0.4) });
    if (pick(0.5)) band(x0 + R(0.01, 0.03), y0 - R(0.0, 0.02), a - R(0.05, 0.2), len * R(0.7, 1), hw * 0.6, { l0: 0.9, l1: 0.4, side: 0.5 });
  }
  // the fan: broad dry strokes dragged out of the right mass, rightward to down-right, scumbling out
  {
    const reach = R(0.77, 0.87) + 0.03 * (fdry - 1.6), n = Math.max(2, Math.round(R(6, 11) * Math.min(1.4, 0.15 + 0.75 * fdry))), y0 = mass.y - mass.ry * 0.5, y1 = mass.y + mass.ry * 0.85;
    for (let i = 0; i < n; i++) {
      const f = (i + R(0.1, 0.9)) / n, y = y0 + (y1 - y0) * f, x = mass.x + R(-0.02, 0.03) - 0.03 * f;
      const a = (-8 + 34 * f + R(-8, 8)) * deg, len = Math.max(0.08, (reach - x) / Math.cos(a) * R(0.7, 1.05));
      band(x, y, a, len, R(0.03, 0.055) * Math.min(1, 0.55 + 0.3 * fdry), { bend: R(-0.02, 0.02), l0: R(0.8, 0.95) + 0.12 * (fdry - 1.6), l1: R(-0.05, 0.15) + 0.12 * (fdry - 1.6), side: R(-0.5, 0.5), taper: R(0, 0.3), fq: R(0.7, 1.4), soft: true });
    }
  }
  // the ragged bottom of the right mass, and a dry scumble down the leg's right side: short strokes dragged down
  {
    const nb = 3 + Math.floor(rand() * 3);
    for (let i = 0; i < nb; i++) {
      const x = mass.x + mass.rx * R(-0.75, 0.75), yA = mass.y + mass.ry * R(0.35, 0.6), yB = mass.y + mass.ry * R(0.95, 1.2) + 0.01 * dry;
      band(x, yA, (90 - R(-5, 25)) * deg, yB - yA, R(0.02, 0.035), { l0: 1.4, l1: 0.3 - 0.1 * (dry - 1), taper: 0.3, side: R(-0.4, 0.4) });
    }
    if (pick(1)) { // always; starts up inside the mass, so it scumbles the notch between leg and mass instead of stepping
      const s = R(0.25, 0.38), off = leg.h * (1 + leg.flare * 0.4) + R(0.012, 0.02); // just outside the leg's right edge, overlapping it
      band(leg.tx + leg.ux * leg.len * s + leg.uy * off, leg.ty + leg.uy * leg.len * s - leg.ux * off, leg.lean, leg.len * R(0.55, 0.68), R(0.022, 0.03), { l0: 1.05, l1: 0.3, taper: 0.3, fin: 0.1, side: 0.5, soft: true });
    }
    // the leg's foot runs dry
    band(leg.tx + leg.ux * leg.len * 0.72, leg.ty + leg.uy * leg.len * 0.72, leg.lean, leg.len * (0.3 + 0.03 * dry), leg.h * (1 + leg.flare) * 1.02, { l0: 1.6, l1: 0.45 - 0.1 * (dry - 1), taper: 0.1, fq: 0.6 });
  }
  // the arc ")": a thin broken dry line out of the head's right side, bowing out and back down
  if (dry > 0.08) {
    const a0 = jp([massR + R(0.0, 0.025), hd.y + R(0.02, 0.05)], 0.006), out = R(0.8, 0.87) + 0.02 * (dry - 1), a3 = [out - R(0.01, 0.06), a0[1] + R(0.13, 0.2)];
    const cs = [a0, [out - R(0.04, 0.07), a0[1] - R(0, 0.02)], [out + R(0.02, 0.05), a3[1] - R(0.07, 0.1)], a3];
    dragW(cs, R(0.008, 0.013) * Math.min(1.3, 0.6 + 0.4 * dry), { streak: 1, gap0: 0.2, gap1: 0.6, fadeIn: 0.05, fadeOut: 0.3, taper: 0.5, speck: 0.5, blur: 0.4, n: 40 });
    if (pick(0.35)) dragW([a0, [cs[1][0], cs[1][1] + 0.01], [cs[2][0] - 0.03, cs[2][1]], [a3[0] - 0.05, a3[1] - 0.06]], 0.008, { streak: 1, gap0: 0.3, gap1: 0.7, fadeOut: 0.5, alpha: 0.8, n: 30 });
  }
  // thin tendrils flicked out of the mass, ending in blobs; one may curl back
  {
    const n = 1 + Math.floor(rand() * 3.2);
    for (let i = 0; i < n; i++) {
      const y = mass.y + mass.ry * R(-0.6, 0.5), x0 = massR - 0.03, a = R(-0.15, 0.45), len = R(0.06, 0.15);
      const x1 = x0 + Math.cos(a) * len, y1 = y + Math.sin(a) * len, curl = pick(0.2) ? R(0.012, 0.022) : 0;
      const pts = curl ? bezW([x0, y], [x1 + curl, y1 - curl * 0.5], [x1 + curl, y1 + curl * 1.5], [x1 - curl * 0.8, y1 + curl], 24) : bezW([x0, y], [x0 + (x1 - x0) * 0.4, y + R(-0.02, 0.02)], [x0 + (x1 - x0) * 0.75, y1 + R(-0.02, 0.02)], [x1, y1], 20);
      calli(pts, curl ? (t) => 0.0035 + 0.0045 * (1 - t) : (t) => 0.003 + 0.004 * t);
      if (!curl && pick(0.7)) { const e = pts[pts.length - 1]; blob(e[0] / W, e[1] / W, R(0.005, 0.009), R(0.004, 0.006), a + R(-0.3, 0.3)); }
    }
  }
  // the beak: a short, tapering spur out of the head's lower right, under its flank
  if (pick(0.85)) {
    const x0 = flank.x0 + flank.dx - 0.012, y0 = flank.y0 + flank.dy + R(-0.004, 0.008), len = R(0.055, 0.095), a = R(-0.05, 0.2), w = R(0.012, 0.018);
    const x1 = x0 + Math.cos(a) * len, y1 = y0 + Math.sin(a) * len;
    calli(bezW([x0, y0], [x0 + len * 0.35, y0 + R(-0.012, 0.004)], [x0 + len * 0.7, y1 + R(-0.01, 0.01)], [x1, y1], 18), (t) => w * (1 - 0.8 * Math.pow(t, 0.8)) + 0.002);
  }
  // the slingshot: a thin line from the slab's underside down-left to a teardrop, then a heavier arm swinging back
  // down-right into the leg, enclosing a hole of ground; often a short hooked arm beside it
  {
    const sf = R(0.32, 0.5), s0 = [slab.ex + slab.ux * slab.len * sf - slab.uy * slab.h * 0.9, slab.ey + slab.uy * slab.len * sf + slab.ux * slab.h * 0.9];
    const tip = [R(0.19, 0.235), SY(0.818) + R(-0.03, 0.025)];
    const jf = R(0.68, 0.8), join = [leg.tx + leg.ux * leg.len * jf - leg.uy * leg.h * 0.5, leg.ty + leg.uy * leg.len * jf + leg.ux * leg.h * 0.5];
    const sag1 = R(-0.03, 0.02), sag2 = R(-0.03, 0.0), w1 = R(0.007, 0.011), w2 = R(0.012, 0.018);
    calli(bezW(s0, [s0[0] - 0.03, s0[1] + 0.02 + sag1], [tip[0] + 0.05, tip[1] - 0.035 + sag1], [tip[0] + 0.008, tip[1] - 0.002]), (t) => w1 * (1 + 0.5 * t) + 0.004 * Math.exp(-Math.pow((t - R(0.3, 0.6)) / 0.1, 2)));
    calli(bezW([tip[0] + 0.01, tip[1] + 0.004], [tip[0] + 0.035, tip[1] + 0.03 + sag2], [join[0] - 0.07, join[1] + 0.02 + sag2 * 0.6], [join[0] + 0.015, join[1] - 0.002]), (t) => w2 * (0.5 + 0.6 * Math.sin(Math.PI * t)));
    const ta = Math.PI + R(-0.5, 0.25);
    tear(tip[0] + 0.012, tip[1], ta, R(0.03, 0.045), R(0.02, 0.03));
    if (pick(0.75)) {
      const h0 = [s0[0] + R(0.005, 0.03), s0[1] - 0.004], hl = R(0.03, 0.05), hs = pick(0.7) ? 1 : -0.6;
      calli(bezW(h0, [h0[0] - 0.01 * hs, h0[1] + hl * 0.8], [h0[0] - hl * hs, h0[1] + hl * 0.9], [h0[0] - hl * 1.1 * hs, h0[1] + hl * R(0.3, 0.6)], 16), (t) => R(0.009, 0.014) * (1 - 0.65 * t));
    }
  }
  // the hanging loop drip under the right mass: a thin stem, a loop (open or closed), maybe a bead
  {
    const mir = pick(0.3) ? -1 : 1, sx = mass.x + mass.rx * R(0.4, 0.95), sy = mass.y + mass.ry * R(0.7, 0.9);
    const lh = R(0.05, 0.085), lw = R(0.016, 0.03) * mir, open = pick(0.35);
    const pts = bezW([sx, sy], [sx, sy + lh * 0.5], [sx + lw * 0.2 - lw * 1.1, sy + lh + 0.01], [sx + lw * 0.3, sy + lh], 22)
      .concat(bezW([sx + lw * 0.3, sy + lh], [sx + lw * 1.4, sy + lh - 0.005], [sx + lw * 0.9, sy + lh * (open ? 0.6 : 0.35)], [sx + lw * (open ? 0.9 : 0.15), sy + lh * (open ? 0.45 : 0.35)], 22).slice(1));
    const bw = R(0.003, 0.005);
    calli(pts, (t) => bw + R(0.002, 0.005) * Math.exp(-Math.pow((t - 0.45) / 0.08, 2)));
    if (pick(0.6)) blob(sx + lw * 0.25, sy + lh + 0.002, R(0.005, 0.009), R(0.004, 0.006));
  }
  // the "?" squiggle up right of the head: a hooked flick, its size, turn and angle vary
  {
    const qx = R(0.72, 0.78), qy = hd.y + R(-0.035, 0.0), s = R(0.7, 1.3) * 0.012, rr = R(-0.6, 0.6), turn = pick(0.75) ? 1 : -1;
    const rp = (u, v) => [qx + (u * Math.cos(rr) - v * turn * Math.sin(rr)) * s, qy + (u * Math.sin(rr) + v * turn * Math.cos(rr)) * s];
    calli(bezW(rp(-0.4, 1), rp(1, 0.6), rp(1, -1), rp(-0.4, -0.7), 14), (t) => 0.0032 + 0.0025 * t);
    if (pick(0.7)) blob(...rp(-0.5, 1), 0.0045, 0.0035);
    if (pick(0.4)) calli(bezW(rp(-0.4, -0.7), rp(-1, -0.6), rp(-1.5, -0.2), rp(-1.8, 0.4), 8), (t) => 0.003 * (1 - t) + 0.001);
  }
  // splatter: the bottom-left splash (blobs under a thin swirl), the left flick and dots, the bottom-right pair, specks
  {
    const bl = jp([0.19, SY(0.95)], 0.022), sw = pick(0.5) ? 1 : -1, nb = 3 + Math.floor(rand() * 2.99);
    ctx.save(); ctx.translate(bl[0] * W, bl[1] * W); ctx.rotate(R(-0.6, 0.6)); ctx.scale(R(0.85, 1.15), R(0.85, 1.15)); ctx.translate(-bl[0] * W, -bl[1] * W);
    // a clump of overlapping drops of mixed size, walking from the splash's foot up and over, plus specks
    let cx = bl[0] - 0.012 * sw, cy = bl[1] + 0.008, e0 = null;
    for (let i = 0; i < nb; i++) {
      const r = R(0.004, 0.012) * (i ? 1 : 1.25), rx = r * R(0.85, 1.15), ry = rx * R(1, 1.5);
      blob(cx, cy, rx, ry, R(-0.5, 0.5));
      if (!e0) e0 = [cx + 0.6 * rx * sw, cy - 0.7 * ry];
      const ang = -Math.PI / 2 + sw * R(-0.3, 1.2), st = r * R(0.5, 1);
      cx += Math.cos(ang) * st; cy += Math.sin(ang) * st;
    }
    for (let i = 0, n = 2 + Math.floor(rand() * 3); i < n; i++) { const a = R(0, TAU), r = R(0.02, 0.04); blob(bl[0] + Math.cos(a) * r, bl[1] + Math.sin(a) * r * 0.8, R(0.0015, 0.003), R(0.0015, 0.003), 0); }
    // the swirl springs from the first drop's edge
    calli(bezW(e0, [e0[0] - R(0.01, 0.03) * sw, e0[1] - R(0.03, 0.055)], [bl[0] + 0.03 * sw, bl[1] - R(0.045, 0.07)], [bl[0] + R(0.02, 0.045) * sw, bl[1] - R(0.02, 0.04)], 24), (t) => 0.003 + 0.006 * Math.sin(Math.PI * Math.min(1, t * 1.3)) * (1 - 0.5 * t));
    if (pick(0.6)) calli(bezW([bl[0] - 0.005, bl[1] + 0.02], [bl[0], bl[1] - 0.01], [bl[0] + 0.01 * sw, bl[1] - 0.03], [bl[0] + 0.03 * sw, bl[1] - 0.05], 16), (t) => 0.004 * (1 - t) + 0.001);
    ctx.restore();
    const fl = jp([0.152, SY(0.83)], 0.018), fa = R(0.4, 0.9), flen = R(0.025, 0.045);
    calli([P(...fl), P(fl[0] + Math.cos(fa) * flen * 0.5, fl[1] + Math.sin(fa) * flen * 0.5), P(fl[0] + Math.cos(fa) * flen, fl[1] + Math.sin(fa) * flen)], (t) => 0.002 + 0.0025 * t);
    if (pick(0.6)) blob(fl[0] + Math.cos(fa) * flen, fl[1] + Math.sin(fa) * flen, 0.003, 0.003);
    blob(0.158 + R(-0.018, 0.018), SY(0.868) + R(-0.012, 0.012), R(0.006, 0.009), R(0.006, 0.009), R(0, 3));
    if (pick(0.7)) blob(0.218 + R(-0.012, 0.012), SY(0.849) + R(-0.008, 0.008), 0.004, 0.006, 0.3);
    const br = jp([0.89, SY(0.931)], 0.028);
    blob(br[0] - 0.008, br[1], R(0.007, 0.012), R(0.005, 0.008), R(-0.4, 0.4));
    if (pick(0.8)) blob(br[0] + R(0.006, 0.014), br[1] - R(0, 0.006), R(0.005, 0.009), R(0.004, 0.006), R(-0.3, 0.3));
    if (pick(0.6)) calli([P(br[0] + 0.012, br[1] - 0.003), P(br[0] + 0.02, br[1] - 0.006 + R(-0.004, 0.004)), P(br[0] + R(0.024, 0.032), br[1] - 0.004)], () => 0.003);
    for (const [x, y] of [[0.786, 0.895], [0.71, 0.862], [0.749, 0.7], [0.476, 0.899]]) if (pick(0.7)) blob(x + R(-0.025, 0.025), SY(y) + R(-0.018, 0.018), R(0.002, 0.004), R(0.002, 0.004));
    for (let i = 0, n = 3 + Math.floor(rand() * 6); i < n; i++) { const a = R(0, TAU), r = R(0.22, 0.38); blob(0.47 + Math.cos(a) * r, 1.58 + Math.sin(a) * r * 0.7, R(0.0015, 0.004), R(0.0015, 0.004), R(0, 3), R(0.7, 1)); }
  }
  ctx.restore();

  // ---- the loaded mass, merged into the strokes per pixel; then the head's holes cut through everything ----
  {
    const corners = [fwd(0.16, 1.29), fwd(0.88, 1.29), fwd(0.16, 1.86), fwd(0.88, 1.86)];
    const bx0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[0])) * W)), bx1 = Math.min(W, Math.ceil(Math.max(...corners.map((p) => p[0])) * W));
    const by0 = Math.max(0, Math.floor(Math.min(...corners.map((p) => p[1])) * W)), by1 = Math.min(H, Math.ceil(Math.max(...corners.map((p) => p[1])) * W));
    if (bx1 > bx0 && by1 > by0) {
      const lctx = layer.getContext("2d"), bw = bx1 - bx0, bh = by1 - by0, li = lctx.getImageData(bx0, by0, bw, bh), ld = li.data;
      const px = 1 / (W * Math.sqrt(burstW * burstH));
      for (let j = 0; j < bh; j++) {
        for (let i = 0; i < bw; i++) {
          const cu = (bx0 + i + 0.5) * iW - PX, cv = (by0 + j + 0.5) * iW - PY + upW; // inverse of fwd, inline
          const x = PX + (cu * cr + cv * sr) / burstW, y = PY + (-cu * sr + cv * cr) / burstH;
          if (x < 0.15 || x > 0.9 || y < 1.28 || y > 1.88) continue;
          const k = (j * bw + i) * 4;
          let a = ld[k + 3] / 255;
          if (x < 0.8) a = Math.max(a, clamp01(solidAt(x, y, px, bx0 + i, by0 + j) / px + 0.5));
          if (a < 1 && bands.length) a = Math.max(a, bandAt(x, y, bx0 + i, by0 + j));
          if (a > 0 && x > 0.45 && x < 0.75 && y < 1.56) a *= 1 - clamp01(holeAt(x, y) / px + 0.5);
          if (a > 0) { ld[k] = BLACK[0]; ld[k + 1] = BLACK[1]; ld[k + 2] = BLACK[2]; }
          ld[k + 3] = a * 255;
        }
      }
      lctx.putImageData(li, bx0, by0);
    }
  }

  // composite the burst and measure what it covers of the disc
  const lw = Math.max(1, Math.round(W / 4)), lh = Math.max(1, Math.round(H / 4));
  const probe = scratchCanvas("blues_probe", lw, lh);
  probe.getContext("2d").drawImage(layer, 0, 0, lw, lh);
  const lp = probe.getContext("2d").getImageData(0, 0, lw, lh).data;
  const covered = (fx, fy) => { const i = Math.min(lw - 1, Math.max(0, Math.floor(fx * lw))), j = Math.min(lh - 1, Math.max(0, Math.floor(fy * lh))); return lp[(j * lw + i) * 4 + 3] > 150; };
  ctx = b.target();
  ctx.drawImage(layer, 0, 0);
  b.grain(); // the same canvas grain as the other paintings (last: it draws once per pixel)

  // the burst's nominal extent (the main mass) after its transform, as canvas fractions
  const bc = fwd(0.491, 1.578), brx = 0.287 * burstW, bry = 0.235 * burstH;
  const halo = [hxW, hyW / 2, rxW, ryW / 2], disc = [dxW, dyW / 2, rdW, rdW / 2];
  return {
    disc: { x: disc[0], y: disc[1], rx: disc[2], ry: disc[3] },
    knobs: own,
    visible: {
      halo: ellipseVisible(...halo),
      disc: ellipseVisible(...disc),
      burst: ellipseVisible(bc[0], bc[1] / 2, brx, bry / 2),
    },
    uncovered: { disc: ellipseVisible(...disc, covered) },
  };
}

export const painting = { id: "blues", title: "Blues", KNOBS, render,
  alt: "A generated variant of Adolph Gottlieb's Blues (1962): a grey-blue disc in a wide navy halo with an ultramarine edge, above a black burst in a grey haze on a slate-blue ground." };
