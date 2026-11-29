// Adolph Gottlieb, "Blast I" (1957): a crimson-magenta disc with a pink rim, over a black burst, on an off-white ground.
// Built on lib/brush.js. Proportions and colours were measured from images/gottlieb/blast_i.jpg (MoMA's scan).
import { makeBrush, rgba, mix, ellipseVisible } from "../lib/brush.js";

// Same shape as under_and_over's KNOBS: [min, max] is the Surprise-me range, [vmin, vmax] the near-original range.
export const KNOBS = [
  { key: "discY", group: "over", label: "Height of the disc", min: 0.12, max: 0.5, vmin: 0.302, vmax: 0.322, flip: true },
  { key: "discR", group: "over", label: "Disc size", min: 0.12, max: 0.5, vmin: 0.315, vmax: 0.34 },
  { key: "discDx", group: "over", label: "Disc off-center", min: -0.2, max: 0.2, vmin: 0.015, vmax: 0.04 },
  { key: "discAsp", group: "over", label: "Disc shape", min: 0.7, max: 1.25, vmin: 0.95, vmax: 1.02 },
  { key: "rim", group: "over", label: "Pink rim", min: 0, max: 2.5, vmin: 0.8, vmax: 1.2 },
  { key: "hue", group: "over", label: "Disc hue", min: -1, max: 1, vmin: -0.08, vmax: 0.08 },
  { key: "burstUp", group: "under", label: "Height of the burst", min: -0.1, max: 0.35, vmin: 0, vmax: 0 },
  { key: "burstW", group: "under", label: "Width", min: 0.4, max: 1.3, vmin: 1, vmax: 1 },
  { key: "burstH", group: "under", label: "Depth", min: 0.3, max: 1.6, vmin: 1, vmax: 1 },
  { key: "towers", group: "under", label: "Tower height", min: 0, max: 3, vmin: 0.9, vmax: 1.1 },
  { key: "rag", group: "under", label: "Raggedness", min: 0, max: 2.5, vmin: 0.9, vmax: 1.1 },
  { key: "smoke", group: "under", label: "Smoke", min: 0, max: 2.5, vmin: 0.8, vmax: 1.2 },
  { key: "groundV", group: "ground", label: "Lightness of the ground", min: 0.55, max: 1.04, vmin: 0.98, vmax: 1.01 },
];

const ownKnobs = (KNOBS) => Object.fromEntries(KNOBS.map((k) => [k.key, null]));

export function render(canvas, seed, knobs, makeCanvas) {
  const K = knobs || {};
  const b = makeBrush(canvas, seed, makeCanvas);
  const { W, H, S, rand, noise, R, J, L, fbm, scratchCanvas, softFill, wobblyEllipse, walk, dryStroke, ribbon, brushStroke } = b;
  let ctx = b.ctx;
  // each knob's own (seeded) value is always drawn, so pinning one leaves the rest of the painting where it was
  const own = ownKnobs(KNOBS);
  const knob = (key) => { const k = KNOBS.find((q) => q.key === key); own[key] = R(k.vmin, k.vmax); return K[key] != null ? K[key] : own[key]; };

  // ---- parameters ------------------------------------------------------------
  const gv = knob("groundV");
  let ground = J([238, 236, 216], 2).map((v) => Math.min(255, v * gv));
  if (K.groundRGB) ground = K.groundRGB.slice(); // outside the knobs: an exact ground colour (the profile banner's gradient)
  const discY = knob("discY"), discR = knob("discR"), discDx = knob("discDx"), discAsp = knob("discAsp");
  const rimK = knob("rim"), hue = knob("hue");
  const burstUp = knob("burstUp"), burstW = knob("burstW"), burstH = knob("burstH");
  const towersK = knob("towers"), rag = knob("rag"), smokeK = knob("smoke");
  // hue: -1 violet, 0 the painting's crimson-magenta, +1 vermilion
  const hueMix = (c, vio, ver) => (hue < 0 ? mix(c, vio, -hue) : mix(c, ver, hue));
  const CRIM = hueMix(J([113, 44, 66], 4), [78, 40, 92], [150, 44, 30]);
  const PINK = hueMix(J([214, 78, 118], 6), [170, 96, 170], [232, 104, 70]);
  const CHAR = L([40, 40, 37], 0.06); // the burst: charcoal, not pure black
  const DEEP = [24, 24, 23], MATTE = [74, 74, 72];
  const SMOKE = J([184, 189, 194], 4); // the pale blue-grey haze around the burst

  // ---- ground ------------------------------------------------------------------
  ctx.fillStyle = rgba(ground, 1); ctx.fillRect(0, 0, W, H);
  let gr = ctx.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, rgba(ground, 0)); gr.addColorStop(0.6, rgba(ground, 0)); gr.addColorStop(1, rgba(ground.map((v) => v * 0.97), 1));
  ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 160; i++) { // faint brushing in the ground, in every direction
    const x = R(-0.05, 1.05) * W, y = R(-0.05, 1.05) * H, warm = rand() < 0.5;
    dryStroke(walk(x, y, R(0, Math.PI * 2), R(0.08, 0.3) * W, 0.1), {
      width: R(10, 40) * S, color: warm ? ground.map((v, k) => v - [6, 8, 14][k]) : ground.map((v) => Math.min(255, v + 6)),
      alpha: R(0.05, 0.12), jit: 3, cover: 0.7, dry: 0.5, grain: 0.2,
    });
  }

  // ---- the disc ------------------------------------------------------------------
  // A rounded, slightly squarish disc: flatter at the upper left, fuller at the lower right. A translucent pink band
  // shows around it, wider at the lower right (the body was painted a little up and left of it), and a faint ghost
  // outline lies beyond that.
  const cx = W * (0.5 + discDx), cy = H * discY, rx = W * discR, ry = W * discR * discAsp;
  const dph = R(0, 50), sq = R(0.04, 0.07), lean = R(0.03, 0.06);
  const discK = (th) => 1 + 0.035 * (fbm(dph + Math.cos(th) * 1.1, dph + Math.sin(th) * 1.1) - 0.5) * 2
    + sq * (1 - Math.cos(4 * th)) / 4 + lean * Math.max(0, Math.cos(th - Math.PI / 4)) ** 2
    - 0.03 * Math.max(0, Math.cos(th + 3 * Math.PI / 4)) ** 2;
  const discPath = (f, ox = 0, oy = 0) => () => {
    for (let i = 0; i <= 120; i++) {
      const th = (i / 120) * Math.PI * 2, k = discK(th) * f;
      const x = cx + ox + Math.cos(th) * rx * k, y = cy + oy + Math.sin(th) * ry * k;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.closePath();
  };
  const rimOff = [R(0.006, 0.012) * W, R(0.007, 0.013) * W];
  softFill(discPath(1.06, rimOff[0] * 1.3, rimOff[1] * 1.3), rgba(mix(PINK, ground, 0.6), Math.min(1, 0.25 * rimK)), 3); // ghost
  softFill(discPath(1.012), rgba(PINK, Math.min(1, 0.45 * rimK)), 3); // pink all the way round (thin)...
  softFill(discPath(1.035, rimOff[0], rimOff[1]), rgba(mix(PINK, CRIM, 0.15), Math.min(1, 0.5 * rimK)), 3 + 2 * rimK); // ...wider low right
  // the rim's outer edge broken by short pink strokes along the circumference
  for (let i = 0; i < 45; i++) {
    const th = R(0, Math.PI * 2), span = R(0.08, 0.25), f = R(0.99, 1.025), pts = [];
    for (let j = 0; j <= 10; j++) { const t = th + span * (j / 10 - 0.5), k = discK(t) * f; pts.push([cx + rimOff[0] * 0.5 + Math.cos(t) * rx * k, cy + rimOff[1] * 0.5 + Math.sin(t) * ry * k]); }
    dryStroke(pts, { width: R(3, 8) * S, color: J(PINK, 10), alpha: R(0.15, 0.35) * Math.min(1.5, rimK), jit: 6, cover: 0.75, dry: 0.5, grain: 0.5 });
  }
  softFill(discPath(1.0), rgba(CRIM, 1), 3);
  // body texture: mottling, broad scumbled passages, then fine strokes in mixed directions
  ctx.save();
  ctx.beginPath(); discPath(0.99)(); ctx.clip();
  gr = ctx.createRadialGradient(cx + rx * 0.15, cy + ry * 0.2, 0, cx, cy, rx * 1.05);
  gr.addColorStop(0, rgba(mix(CRIM, PINK, 0.12), 0.5)); gr.addColorStop(0.7, rgba(CRIM, 0));
  gr.addColorStop(1, rgba(CRIM.map((v) => v * 0.72), 0.5));
  ctx.fillStyle = gr; ctx.fillRect(cx - rx * 1.3, cy - ry * 1.3, rx * 2.6, ry * 2.6);
  for (let i = 0; i < 40; i++) {
    const th = R(0, Math.PI * 2), rr = Math.sqrt(rand()) * 0.9, tone = R(-1, 1);
    softFill(wobblyEllipse(cx + Math.cos(th) * rx * rr, cy + Math.sin(th) * ry * rr, R(15, 45) * S, R(10, 30) * S, 0.35, 2, R(0, 50), R(0, 3)),
      rgba(tone < 0 ? CRIM.map((v) => v * (1 + tone * 0.35)) : mix(CRIM, PINK, tone * 0.35), R(0.12, 0.25)), 14);
  }
  for (let i = 0; i < 26; i++) { // broad brush passages, lighter and darker
    const th = R(0, Math.PI * 2), rr = Math.sqrt(rand()) * 0.85, light = rand() < 0.5;
    ribbon(walk(cx + Math.cos(th) * rx * rr, cy + Math.sin(th) * ry * rr, R(0, Math.PI * 2), R(0.08, 0.2) * W, 0.4),
      R(14, 30) * S, rgba(light ? mix(CRIM, PINK, 0.3) : CRIM.map((v) => v * 0.7), R(0.08, 0.16)), 6);
  }
  for (let i = 0; i < 900; i++) {
    const th = R(0, Math.PI * 2), rr = Math.sqrt(rand()) * 0.98, tone = R(-1, 1);
    const x = cx + Math.cos(th) * rx * rr, y = cy + Math.sin(th) * ry * rr;
    const c = tone > 0 ? mix(CRIM, PINK, tone * 0.5) : CRIM.map((v) => v * (1 + tone * 0.45));
    dryStroke(walk(x, y, R(0, Math.PI * 2), R(15, 55) * S, 0.3), {
      width: R(2, 6) * S, color: c, alpha: R(0.06, 0.15) * (tone > 0 ? 1.2 : 1), cover: 0.8, dry: 0.5, grain: 0.6,
    });
  }
  for (let i = 0; i < 100; i++) { // longer, near-black scumbles (visible in the scan)
    const th = R(0, Math.PI * 2), rr = Math.sqrt(rand()) * 0.95;
    dryStroke(walk(cx + Math.cos(th) * rx * rr, cy + Math.sin(th) * ry * rr, R(0, Math.PI * 2), R(40, 110) * S, 0.25), {
      width: R(12, 25) * S, color: hueMix([70, 20, 40], [45, 22, 60], [90, 22, 14]), alpha: R(0.04, 0.08), cover: 0.75, dry: 0.6, grain: 0.4,
    });
  }
  ctx.restore();
  // a few short dark ticks along the lower edge (seen in the scan)
  for (let i = 0, n = 2 + Math.floor(rand() * 3); i < n; i++) {
    const th = R(0.35, 0.65) * Math.PI, k = discK(th) * R(0.97, 1.0);
    softFill(() => ctx.arc(cx + Math.cos(th) * rx * k, cy + Math.sin(th) * ry * k, R(1, 2) * S, 0, Math.PI * 2), rgba([40, 12, 22], 0.8), 1);
  }

  // ---- the burst ------------------------------------------------------------------
  // Painted on its own layer (to measure how much of the disc it covers), under a transform that scales it about its
  // foot and lifts it. Built from broad strokes, as painted: rows of horizontal strokes (whose ragged ends comb out
  // of both sides as fingers), towers rising from the top, an arc with drips in a pale pocket between the first two
  // towers, a hook on the right, and a grey haze that the black sits in.
  const layer = scratchCanvas("burst", W, H);
  ctx = b.target(layer);
  const foot = 0.95 * H;
  const burstT = () => { ctx.translate(W / 2, foot - burstUp * H); ctx.scale(burstW, burstH); ctx.translate(-W / 2, -foot); };
  ctx.save(); burstT();

  const top = R(0.625, 0.645) * H, bot = R(0.915, 0.935) * H, left = R(0.06, 0.1) * W, right = R(0.82, 0.86) * W;
  const midX = (left + right) / 2 - 0.02 * W;
  const horiz = () => R(-0.15, 0.15) + (rand() < 0.5 ? Math.PI : 0);
  // a stroke: loaded brush with a short, bristly dry end
  const stroke = (pts, w, c, o = {}) => {
    brushStroke(pts, w, c, { blur: 1.5, streaks: 0.25, fadeIn: 0.08, fadeOut: 0.05, taper: R(0.45, 0.75), ...o });
    const tail = pts.slice(Math.floor(pts.length * R(0.6, 0.8)));
    if (tail.length > 2) dryStroke(tail, { width: w * 0.9, color: c, alpha: (o.alpha || 1) * R(0.35, 0.6), jit: 1.5, cover: 0.7, dry: 0.6, grain: 0.35, taperIn: 0, taperOut: 0.3 });
  };

  // haze: blue-grey smoke, mostly rising above the burst and to its upper left and right, dragged out at the sides
  const nearBurst = () => { // a point hugging the burst: mostly just above it, else just off a side
    const r = rand();
    if (r < 0.65) return [R(left, right), R(top - 0.07 * H, top + 0.015 * H)];
    return [r < 0.83 ? left + R(-0.06, 0.03) * W : right + R(-0.03, 0.06) * W, R(top, bot)];
  };
  for (let i = 0; i < 14; i++) {
    const [x, y] = nearBurst();
    softFill(wobblyEllipse(x, y, R(0.05, 0.11) * W, R(0.02, 0.045) * H, 0.45, 1.5, R(0, 50), R(-0.3, 0.3)), rgba(SMOKE, Math.min(0.7, R(0.2, 0.35) * smokeK)), 22);
  }
  for (let i = 0; i < 14; i++) {
    const [x, y] = nearBurst();
    dryStroke(walk(x, y, horiz(), R(0.05, 0.12) * W, 0.3), {
      width: R(20, 40) * S, color: J(SMOKE, 6), alpha: Math.min(0.6, R(0.1, 0.2) * smokeK), jit: 4, cover: 0.95, dry: 0.5, grain: 0.2,
    });
  }

  // a small irregular core (the strokes make the edge, not the core)
  {
    const ph2 = R(0, 50), hw = (right - left) / 2 * 0.78, hh = (bot - top) / 2 * 0.8, my = (top + bot) / 2 - 0.02 * H;
    softFill(() => {
      for (let i = 0; i <= 120; i++) {
        const th = (i / 120) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th);
        const k = Math.pow(Math.pow(Math.abs(c), 2.3) + Math.pow(Math.abs(sn), 2.3), -1 / 2.3) * (1 + 0.2 * (fbm(ph2 + c * 2, ph2 + sn * 2) - 0.5) * 2);
        const x = midX + c * hw * k, y = my + sn * hh * k;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
    }, rgba(CHAR, 0.97), 3);
  }
  // rows of strokes dragged out to each side, varied in length, thickness and angle, overlapping: some stop short of
  // the edge, some comb out past it as fingers, some were dragged in from outside (so they thin toward the middle)
  for (const side of [-1, 1]) {
    const rows = 4 + Math.floor(rand() * 3);
    for (let i = 0; i < rows; i++) {
      const y = Math.min(bot - 0.03 * H, top + 0.02 * H + (bot - top - 0.05 * H) * Math.max(0, i + R(-0.5, 0.5)) / (rows - 1));
      const w = R(0.03, 0.09) * H, edge = side < 0 ? left : right;
      const out = rand() < 0.55 ? R(0.0, 0.07) * W * rag : R(-0.08, 0) * W;
      const x0 = midX + side * R(0.0, 0.14) * W, x1 = edge + side * out;
      const tilt = rand() < 0.3 ? R(-0.5, 0.5) : R(-0.2, 0.2);
      let pts = walk(x0, y, (side < 0 ? Math.PI : 0) + tilt, Math.abs(x1 - x0) / Math.cos(tilt), 0.15);
      if (rand() < 0.35) pts = pts.reverse();
      stroke(pts, w, CHAR, { alpha: R(0.9, 1) });
    }
  }
  // strokes across the body at a slant, so it isn't only rows
  for (let i = 0; i < 7; i++) {
    const x = R(left + 0.1 * W, right - 0.1 * W), y = R(top + 0.01 * H, bot - 0.04 * H);
    stroke(walk(x, y, R(-0.6, 0.6) + (rand() < 0.5 ? Math.PI : 0), R(0.1, 0.25) * W, 0.2), R(0.035, 0.07) * H, CHAR, { alpha: R(0.85, 0.97) });
  }
  // towers: the left one leans and curls out to the left; the middle one flares at its ragged top; the third is a
  // low shoulder, when it's there at all
  const towers = [
    { x: left + R(0.04, 0.1) * W, w: R(0.07, 0.09) * W, top: R(0.55, 0.575) * H, ang: -Math.PI / 2 - R(0.12, 0.3), curl: 0.2, taper: R(0.3, 0.5) },
    { x: R(0.47, 0.57) * W, w: R(0.06, 0.08) * W, top: R(0.555, 0.585) * H, ang: -Math.PI / 2 + R(-0.15, 0.15), curl: 0.15, taper: R(0.0, 0.3) },
  ];
  if (rand() < 0.6) towers.push({ x: R(0.64, 0.75) * W, w: R(0.08, 0.12) * W, top: top - R(0.01, 0.035) * H, ang: -Math.PI / 2 + R(-0.3, 0.3), curl: 0.2, taper: R(0.2, 0.4) });
  for (const t of towers) {
    const t0 = top + 0.12 * H, t1 = top - (top - t.top) * towersK;
    if (t0 - t1 < 0.13 * H) continue;
    const pts = walk(t.x, t0, t.ang, (t0 - t1) / Math.abs(Math.sin(t.ang)), t.curl);
    stroke(pts, t.w, CHAR, { alpha: 0.97, fadeIn: 0, fadeOut: 0.04, taper: t.taper, streaks: 0.2 });
  }
  // the right-hand hook: out of the upper right of the body and curling down
  if (rand() < 0.85) {
    let ang = R(-0.5, -0.2); const pts = [[right - R(0.1, 0.14) * W, top + R(0.02, 0.06) * H]];
    const steps = 30, len = R(0.16, 0.24) * W * Math.max(0.4, rag);
    for (let i = 0; i < steps; i++) { ang += R(0.05, 0.1); const p = pts[pts.length - 1]; pts.push([p[0] + Math.cos(ang) * len / steps, p[1] + Math.sin(ang) * len / steps]); }
    stroke(pts, R(0.03, 0.045) * W, CHAR, { alpha: 0.9, taper: 0.5, fadeOut: 0.15 });
  }
  // inside: deep passages, and matte dry-brush along the stroke direction, so the black has a range
  for (let i = 0; i < 40; i++) {
    const x = R(left + 0.12 * W, right - 0.12 * W), y = R(top + 0.03 * H, bot - 0.05 * H), r = rand();
    const pts = walk(x, y, r < 0.85 ? horiz() : R(-1, 1) + (rand() < 0.5 ? Math.PI : 0), R(0.05, 0.13) * W, 0.25);
    if (r < 0.6) brushStroke(pts, R(14, 34) * S, DEEP, { alpha: R(0.2, 0.4), streaks: 0.3, fadeIn: 0.3, fadeOut: 0.4, blur: 3 });
    else dryStroke(pts, { width: R(12, 30) * S, color: J(MATTE, 5), alpha: R(0.08, 0.15), jit: 3, cover: 0.85, dry: 0.5, grain: 0.4 });
  }
  // the foot: black dragged thin into broken horizontals, starting inside the body so they stay attached
  for (let i = 0; i < 8; i++) {
    const x = R(0.2, 0.75) * W, y = R(bot - 0.09 * H, bot - 0.03 * H);
    brushStroke(walk(x, y, horiz(), R(0.12, 0.25) * W, 0.15), R(18, 36) * S, mix(CHAR, SMOKE, R(0.0, 0.35)),
      { alpha: R(0.45, 0.7), streaks: 0.5, fadeIn: 0.15, fadeOut: 0.3, blur: 2, taper: 0.6 });
  }
  // the arc: a thin grey line from the left tower, over a pale pocket, down onto the body, where a blob sits on the
  // black with drips running out of it
  {
    const ax0 = towers[0].x + R(0.02, 0.04) * W, ax1 = ax0 + R(0.16, 0.22) * W, ay = top + R(0.01, 0.02) * H, ary = R(0.035, 0.05) * H;
    const ax = (ax0 + ax1) / 2, arx = (ax1 - ax0) / 2, pts = [];
    for (let i = 0; i <= 40; i++) { const th = Math.PI * (1.0 + i / 40); pts.push([ax + Math.cos(th) * arx, ay + Math.sin(th) * ary]); }
    dryStroke(pts, { width: R(2, 3) * S, color: mix(CHAR, SMOKE, 0.35), alpha: 0.75, jit: 3, cover: 1.0, dry: 0.4, grain: 0.3, taperIn: 0.1, taperOut: 0.15 });
    const bx = ax1 - R(0.0, 0.015) * W, by = ay - R(0.0, 0.008) * H, bw = R(0.025, 0.04) * W;
    softFill(wobblyEllipse(bx, by, bw, R(0.007, 0.011) * H, 0.3, 1.5, R(0, 50), R(-0.2, 0.1)), rgba(DEEP, 0.95), 2);
    for (let i = 0, n = 3 + Math.floor(rand() * 3); i < n; i++) {
      const x = bx + R(-0.8, 0.8) * bw, len = R(0.01, 0.05) * H, w = R(1.5, 4.5) * S;
      ribbon(walk(x, by, Math.PI / 2 + R(-0.05, 0.05), len, 0.05, 8), w, rgba(DEEP, R(0.75, 0.95)), 1, R(0.3, 0.7), 0.3);
    }
  }
  // the ground scrubbed back over the edges and the foot, so they smoke rather than stop
  for (let i = 0; i < 26; i++) {
    const r = rand(), x = r < 0.3 ? left + R(-0.06, 0.02) * W : r < 0.6 ? right + R(-0.02, 0.06) * W : R(left, right);
    const y = r < 0.6 ? R(top, bot + 0.03 * H) : R(bot + 0.005 * H, bot + 0.05 * H);
    { // only scrub where the layer isn't already solid black (the edges), never into the body
      const T = ctx.getTransform(), dx = T.a * x + T.c * y + T.e, dy = T.b * x + T.d * y + T.f;
      if (dx >= 0 && dy >= 0 && dx < W && dy < H && ctx.getImageData(dx | 0, dy | 0, 1, 1).data[3] > 200) continue;
    }
    brushStroke(walk(x, y, horiz(), R(0.05, 0.14) * W, 0.2), R(14, 32) * S, mix(ground, SMOKE, R(0, 0.35)),
      { alpha: R(0.18, 0.35), streaks: 0.5, fadeIn: 0.3, fadeOut: 0.5, blur: 8, taper: 0.5 });
  }
  ctx.restore();

  // composite the burst and measure what it covers of the disc
  const lw = Math.max(1, Math.round(W / 4)), lh = Math.max(1, Math.round(H / 4));
  const probe = scratchCanvas("probe", lw, lh);
  probe.getContext("2d").drawImage(layer, 0, 0, lw, lh);
  const lp = probe.getContext("2d").getImageData(0, 0, lw, lh).data;
  const covered = (fx, fy) => { const i = Math.min(lw - 1, Math.max(0, Math.floor(fx * lw))), j = Math.min(lh - 1, Math.max(0, Math.floor(fy * lh))); return lp[(j * lw + i) * 4 + 3] > 150; };
  ctx = b.target();
  ctx.drawImage(layer, 0, 0);

  // spatter, mostly around the burst
  for (let i = 0; i < 25; i++) {
    const near = rand() < 0.9, x = near ? R(0.03, 0.97) * W : R(0, 1) * W, y = near ? R(0.52, 1.0) * H : R(0, 1) * H;
    const r = R(0.6, 2.2) * S, e = rand() < 0.35 ? R(1.5, 3) : 1;
    softFill(wobblyEllipse(x, y, r * e, r, 0.2, 1, R(0, 50), R(0, Math.PI)), rgba(DEEP, R(0.35, 0.85)), 1);
  }

  // ---- canvas grain + a faint vignette --------------------------------------------
  gr = ctx.createRadialGradient(W / 2, H * 0.45, H * 0.35, W / 2, H * 0.5, H * 0.8);
  gr.addColorStop(0, "rgba(60,50,30,0)"); gr.addColorStop(1, "rgba(60,50,30,0.08)");
  ctx.fillStyle = gr; ctx.fillRect(0, 0, W, H);
  b.grain(7, 1.5);

  // the burst's nominal extent (core plus towers) after its transform, as canvas fractions, for the framing guard
  const tx = (x) => (W / 2 + (x - W / 2) * burstW) / W, ty = (y) => (foot - burstUp * H + (y - foot) * burstH) / H;
  const bx0 = tx(left), bx1 = tx(right), by0 = ty(top), by1 = ty(bot);
  return {
    disc: { x: cx / W, y: cy / H, rx: rx / W, ry: ry / H },
    knobs: own,
    visible: {
      disc: ellipseVisible(cx / W, cy / H, rx / W, ry / H),
      burst: ellipseVisible((bx0 + bx1) / 2, (by0 + by1) / 2, (bx1 - bx0) / 2, (by1 - by0) / 2),
    },
    uncovered: { disc: ellipseVisible(cx / W, cy / H, rx / W, ry / H, covered) },
  };
}

export const painting = { id: "blast_i", title: "Blast", KNOBS, render,
  alt: "A generated variant of Adolph Gottlieb's Blast I (1957): a crimson disc above an explosive black burst on a pale ground." };
