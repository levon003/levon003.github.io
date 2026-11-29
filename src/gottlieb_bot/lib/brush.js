// Shared painting vocabulary for the Burst paintings: a seeded RNG, value noise, and brush primitives.
// Forked from files/gottlieb/gottlieb.js (the blog post's generator). The primitives consume random draws in the
// same order as the original, so a painting ported onto them still matches the blog for the same seed.

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeNoise(rand) {
  const N = 256, g = new Float32Array(N * N);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  const s = (t) => t * t * (3 - 2 * t);
  return function (x, y) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const u = s(x - xi), v = s(y - yi);
    const at = (i, j) => g[(i & 255) * N + (j & 255)];
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

export const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Scratch canvases are shared across renders (renders never overlap): making fresh ones on every render piles up
// native canvas memory that is only given back on garbage collection. Setting the size clears and resets one.
const scratch = {};

// Everything a painting needs, bound to one canvas and one seed.
// makeCanvas(w, h) supplies scratch canvases (the browser's document.createElement("canvas"), or @napi-rs/canvas).
export function makeBrush(canvas, seed, makeCanvas) {
  let ctx = canvas.getContext("2d");
  // Point the primitives at another canvas of the same size (e.g. a layer), or back at the main one with no argument.
  const target = (c) => (ctx = (c || canvas).getContext("2d"));
  const W = canvas.width, H = canvas.height;
  const S = W / 600; // all hand-tuned sizes assume W = 600
  const rand = mulberry32(seed >>> 0);
  const noise = makeNoise(rand);
  const R = (a, b) => a + (b - a) * rand();
  const J = (c, j) => c.map((v) => v + (rand() - 0.5) * 2 * j);
  const L = (c, j) => { const k = 1 + (rand() - 0.5) * 2 * j; return c.map((v) => v * k); }; // luminance-only jitter
  const fbm = (x, y) => 0.55 * noise(x, y) + 0.3 * noise(x * 2.1 + 17, y * 2.1) + 0.15 * noise(x * 4.3, y * 4.3 + 9);

  function scratchCanvas(name, w, h) {
    const c = scratch[name] || (scratch[name] = makeCanvas(w, h));
    c.width = w; c.height = h;
    return c;
  }

  // Shadows are offset in device pixels, so match the current transform's scale.
  function shadowShift(off) { const t = ctx.getTransform(); ctx.shadowOffsetX = off * t.a; ctx.shadowOffsetY = off * t.b; }

  // Fill a path with a blurred edge, via the off-canvas shadow trick.
  function softFill(pathFn, color, blur) {
    const off = 4 * W;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * S;
    shadowShift(off);
    ctx.translate(-off, 0);
    ctx.fillStyle = "#000";
    ctx.beginPath(); pathFn(); ctx.fill();
    ctx.restore();
  }

  // Closed wobbly ellipse.
  function wobblyEllipse(cx, cy, rx, ry, amp, freq, phase, rot) {
    const cr = Math.cos(rot || 0), sr = Math.sin(rot || 0);
    return function () {
      const n = 90;
      for (let i = 0; i <= n; i++) {
        const th = (i / n) * Math.PI * 2;
        const k = 1 + amp * (noise(phase + Math.cos(th) * freq, phase + Math.sin(th) * freq) - 0.5) * 2;
        const ex = Math.cos(th) * rx * k, ey = Math.sin(th) * ry * k;
        const x = cx + ex * cr - ey * sr, y = cy + ex * sr + ey * cr;
        i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
    };
  }

  // Random-walk path.
  function walk(x, y, ang, len, curl, steps) {
    steps = steps || Math.max(6, Math.round(len / (4 * S)));
    const pts = [[x, y]], step = len / steps;
    for (let i = 0; i < steps; i++) {
      ang += (rand() - 0.5) * curl;
      x += Math.cos(ang) * step; y += Math.sin(ang) * step;
      pts.push([x, y]);
    }
    return pts;
  }

  // Dry-brush stroke: many bristles, each dropping out where paint runs thin.
  function dryStroke(pts, o) {
    const width = o.width, K = Math.max(3, Math.min(60, Math.round(width / (1.2 * S))));
    const n = pts.length;
    const norms = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      return [-dy / l, dx / l];
    });
    const taperIn = o.taperIn == null ? 0.15 : o.taperIn;
    const taperOut = o.taperOut == null ? 0.3 : o.taperOut;
    ctx.lineCap = "round";
    for (let k = 0; k < K; k++) {
      const off = (K === 1 ? 0 : k / (K - 1) - 0.5) + (rand() - 0.5) * 0.6 / K;
      const edge = Math.abs(off) * 2;
      const ph = rand() * 200;
      ctx.strokeStyle = rgba(J(o.color, o.jit || 6), o.alpha * R(0.55, 1.1));
      ctx.lineWidth = Math.max(0.6 * S, (width / K) * R(1.3, 1.9));
      ctx.beginPath();
      let pen = false;
      for (let i = 0; i < n; i++) {
        const t = i / (n - 1);
        let prof = 1;
        if (t < taperIn) prof = Math.sqrt(t / taperIn);
        if (t > 1 - taperOut) prof = Math.min(prof, Math.sqrt((1 - t) / taperOut));
        if (edge > prof + 0.02) { pen = false; continue; }
        const load = 1 - (o.dry || 0) * t;
        const thresh = (o.cover == null ? 0.9 : o.cover) * load - 0.35 * edge * edge;
        const on = noise(ph + i * (o.grain || 0.4), k * 1.7) < thresh;
        const x = pts[i][0] + norms[i][0] * off * width, y = pts[i][1] + norms[i][1] * off * width;
        if (on) { pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; }
        else pen = false;
      }
      ctx.stroke();
    }
  }

  // Ribbon: a solid soft-edged band along a path whose width wobbles and frays toward the end.
  // taper: how far the last 30% narrows (0.6 = to 40% of the width; 0 = a blunt end). freq: how fast the edges wobble
  // per path point (lower is smoother).
  function ribbon(pts, width, color, blur, taper = 0.6, freq = 0.5) {
    const n = pts.length, ph = rand() * 99, Lp = [], Rp = [];
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
      const t = i / (n - 1), end = t > 0.7 ? 1 - (t - 0.7) / 0.3 * taper : 1;
      const wl = width / 2 * end * (0.75 + 0.5 * noise(ph + i * freq, 1)), wr = width / 2 * end * (0.75 + 0.5 * noise(ph + i * freq, 7));
      Lp.push([pts[i][0] + nx * wl, pts[i][1] + ny * wl]); Rp.push([pts[i][0] - nx * wr, pts[i][1] - ny * wr]);
    }
    softFill(() => {
      Lp.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
      for (let i = n - 1; i >= 0; i--) ctx.lineTo(Rp[i][0], Rp[i][1]);
      ctx.closePath();
    }, color, blur);
  }

  // A loaded brush dragged until it runs dry: a solid band (ribbon) with streaks scraped out of it, the streaks
  // multiplying and the paint fading toward the end. Drawn on a scratch layer under the current transform, then
  // composited, so the streaks cut only this stroke. o: { blur, taper, freq, streaks (0-1), fadeIn, fadeOut, alpha }.
  function brushStroke(pts, width, color, o = {}) {
    const main = ctx, T = main.getTransform(), n = pts.length;
    // work only inside the stroke's bounding box, in device pixels
    const dev = (p) => [T.a * p[0] + T.c * p[1] + T.e, T.b * p[0] + T.d * p[1] + T.f];
    const scale = Math.hypot(T.a, T.b) + Math.hypot(T.c, T.d), blur = o.blur == null ? 3 : o.blur;
    const pad = width * scale + 3 * blur * S + 4;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { const [x, y] = dev(p); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad));
    x1 = Math.min(W, Math.ceil(x1 + pad)); y1 = Math.min(H, Math.ceil(y1 + pad));
    if (x1 <= x0 || y1 <= y0) return;
    const layer = scratch.stroke && scratch.stroke.width === W && scratch.stroke.height === H ? scratch.stroke : scratchCanvas("stroke", W, H);
    ctx = layer.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = "source-over"; ctx.globalAlpha = 1;
    ctx.clearRect(x0, y0, x1 - x0, y1 - y0);
    ctx.setTransform(T);
    ribbon(pts, width, rgba(color, 1), blur, o.taper == null ? 0.3 : o.taper, o.freq == null ? 0.09 : o.freq);
    const streaks = o.streaks == null ? 0.5 : o.streaks;
    if (streaks > 0 && n > 2) {
      ctx.globalCompositeOperation = "destination-out";
      ctx.lineCap = "round";
      const nb = Math.max(3, Math.min(30, Math.round(width / (6 * S))));
      for (let k = 0; k < nb; k++) {
        const off = (k / (nb - 1) - 0.5) * 0.95, ph = rand() * 200, a = rand() * streaks * 0.25;
        ctx.strokeStyle = `rgba(0,0,0,${a})`;
        ctx.lineWidth = Math.max(0.8 * S, (width / nb) * R(0.4, 0.9));
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < n; i++) {
          const p = pts[i], q = pts[Math.min(n - 1, i + 1)], r0 = pts[Math.max(0, i - 1)];
          const dx = q[0] - r0[0], dy = q[1] - r0[1], l = Math.hypot(dx, dy) || 1;
          const gap = noise(ph + i * 0.2, k * 3.1) < 0.2 + 0.65 * Math.pow(i / (n - 1), 1.5); // drier toward the end
          const x = p[0] - (dy / l) * off * width, y = p[1] + (dx / l) * off * width;
          if (gap) { pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } else pen = false;
        }
        ctx.stroke();
      }
    }
    const fadeIn = o.fadeIn == null ? 0.05 : o.fadeIn, fadeOut = o.fadeOut == null ? 0.25 : o.fadeOut;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (fadeIn > 0 || fadeOut > 0) {
      const p0 = dev(pts[0]), p1 = dev(pts[n - 1]);
      const g = ctx.createLinearGradient(p0[0], p0[1], p1[0], p1[1]);
      g.addColorStop(0, `rgba(0,0,0,${fadeIn > 0 ? 0.3 : 1})`); g.addColorStop(Math.min(0.5, fadeIn), "rgba(0,0,0,1)");
      g.addColorStop(Math.max(0.5, 1 - fadeOut), "rgba(0,0,0,1)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalCompositeOperation = "destination-in";
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
    ctx.globalCompositeOperation = "source-over";
    ctx = main;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
    ctx.drawImage(layer, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
    ctx.restore();
  }

  // Canvas grain: per-pixel noise plus a faint weave. Consumes one draw per pixel, so it should come last.
  function grain(amount = 10, weaveAmt = 2) {
    const img = ctx.getImageData(0, 0, W, H), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const p = i >> 2, x = p % W, y = (p / W) | 0;
      const weave = ((x & 1) ^ (y & 1)) ? weaveAmt : -weaveAmt;
      const n = (rand() - 0.5) * amount + weave;
      d[i] += n; d[i + 1] += n * 0.9; d[i + 2] += n * 0.8;
    }
    ctx.putImageData(img, 0, 0);
  }

  return { ctx, target, W, H, S, rand, noise, R, J, L, fbm, scratchCanvas, shadowShift, softFill, wobblyEllipse, walk, dryStroke, ribbon, brushStroke, grain };
}

// Fraction of an axis-aligned ellipse that is visible (all values as canvas fractions), by sampling: inside the unit
// frame and, if given, not covered according to covered(x, y).
export function ellipseVisible(cx, cy, rx, ry, covered, n = 40) {
  let inside = 0, total = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const u = (i + 0.5) / n * 2 - 1, v = (j + 0.5) / n * 2 - 1;
      if (u * u + v * v > 1) continue;
      total++;
      const x = cx + u * rx, y = cy + v * ry;
      if (x >= 0 && x <= 1 && y >= 0 && y <= 1 && !(covered && covered(x, y))) inside++;
    }
  }
  return total ? inside / total : 1;
}
