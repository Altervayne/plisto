/*
 * Monument's static layout, cast once per layout and theme: the sky and hills, the bare ground, the blades of both
 * fans and the stepped base. Each fan starts beyond the words on its own side; where that leaves it too little room
 * to open, the fans keep their place and the words sit on an inscription stone in front of their feet.
 */

// -- Local Imports --
import { TAU, clamp, concrete, freeRect, grow, guards, mixRgb, offscreen, rgb, rng, tones } from "../shared/concrete";

// -- Type Imports --
import type { Ctx2D, Guards, Scratch, Tones } from "../shared/concrete";
import type { MockRgb, MockStage } from "../shared/mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** One blade cast upright on its own layer, the foot at (cx, ch - 8), plus the light its inner edge takes. */
export interface BladeImage {
  cv: OffscreenCanvas;
  rv: OffscreenCanvas;
  cx: number;
  cw: number;
  ch: number;
}

export interface Blade {
  // -1 on the left fan, 1 on the right.
  sd: number;
  far: boolean;
  x: number;
  // How far out in its fan, 0 at the heart to 1 at the rim.
  out: number;
  band: number;
  // The lean, eased, and the eased band level that lights the inner edge.
  a: number;
  lv: number;
  im: BladeImage;
}

export interface Site {
  G: Guards;
  light: boolean;
  T: Tones;
  back: OffscreenCanvas;
  base: OffscreenCanvas;
  blades: Blade[];
  ax: number;
  // Where each fan starts, and how far its base reaches, keyed by side.
  gaps: Record<number, number>;
  spans: Record<number, number>;
  gy: number;
  hMax: number;
  floor: number;
}

interface BladeSpec {
  h: number;
  w: number;
  // How far the tip stands out, signed.
  curve: number;
  sd: number;
  haze: number;
  seed: number;
}

function castBlade(o: BladeSpec, light: boolean, pal: MockRgb, T: Tones, dpr: number, scratch: Scratch): BladeImage {
  const { h, w, curve, sd, haze, seed } = o;
  const cw = w + Math.abs(curve) + 28;
  const cx = curve > 0 ? w * 0.3 + 14 : cw - w * 0.3 - 14;
  const spine = (s: number) => cx + curve * Math.pow(s, 1.9);
  const hw = (s: number) => (w / 2) * (0.5 + 0.5 * Math.pow(s, 0.8));
  const path = (c: Ctx2D) => {
    // The outer edge runs to the tip; the inner edge stops short, so the top is cut on a slant.
    const sl = sd < 0 ? 1 : 0.88;
    const sr = sd < 0 ? 0.88 : 1;
    c.beginPath();
    for (let i = 0; i <= 24; i++) {
      const s = (i / 24) * sl;
      c.lineTo(spine(s) - hw(s), h + 6 - s * h);
    }
    for (let i = 24; i >= 0; i--) {
      const s = (i / 24) * sr;
      c.lineTo(spine(s) + hw(s), h + 6 - s * h);
    }
    c.closePath();
  };
  const [cv, c] = offscreen(scratch, cw, h + 8, dpr);
  const base = mixRgb(light ? T.lit : T.face, T.sky, haze);
  c.save();
  path(c);
  c.clip();
  concrete(c, 0, 0, cw, h + 8, { base, seed, dir: "h", board: 19, light, k: 1 - haze * 0.6, stains: 1.2 * (1 - haze) });
  // Light from the upper left: the right of each blade turns away from it.
  const g = c.createLinearGradient(spine(0.5) - w / 2, 0, spine(0.5) + w / 2, 0);
  g.addColorStop(0, `rgba(255,255,255,${light ? 0.16 : 0.07})`);
  g.addColorStop(0.45, "rgba(0,0,0,0)");
  g.addColorStop(1, `rgba(0,0,0,${(light ? 0.34 : 0.5) * (1 - haze * 0.5)})`);
  c.fillStyle = g;
  c.fillRect(0, 0, cw, h + 8);
  // A cast groove up the spine.
  c.lineWidth = 2.4;
  c.strokeStyle = `rgba(0,0,0,${0.3 * (1 - haze)})`;
  c.beginPath();
  for (let i = 0; i <= 24; i++) {
    const s = (i / 24) * 0.84;
    c.lineTo(spine(s), h + 6 - s * h);
  }
  c.stroke();
  c.lineWidth = 1;
  c.strokeStyle = `rgba(255,255,255,${(light ? 0.4 : 0.1) * (1 - haze)})`;
  c.beginPath();
  for (let i = 0; i <= 24; i++) {
    const s = (i / 24) * 0.84;
    c.lineTo(spine(s) + 2, h + 6 - s * h);
  }
  c.stroke();
  c.restore();
  c.lineWidth = 1.2;
  c.strokeStyle = light ? `rgba(40,44,56,${0.5 * (1 - haze)})` : "rgba(0,0,0,0.6)";
  path(c);
  c.stroke();

  // The light the inner edge takes from the heart, on its own layer so it can be faded.
  const [rv, r] = offscreen(scratch, cw, h + 8, dpr);
  path(r);
  r.clip();
  const x0 = spine(0.5) - sd * (w / 2);
  const rg = r.createLinearGradient(x0 + sd * w * 0.1, 0, x0 + sd * w * 0.75, 0);
  const col = light ? [255, 244, 220] : mixRgb(pal, [255, 240, 220], 0.2);
  rg.addColorStop(0, rgb(col, light ? 0.75 : 0.85));
  rg.addColorStop(1, rgb(col, 0));
  r.fillStyle = rg;
  r.fillRect(0, 0, cw, h + 8);
  return { cv, rv, cx, cw, ch: h + 8 };
}

export function buildSite(st: MockStage, scratch: Scratch): Site {
  const { w: W, h: H, dpr } = st;
  const G = guards(st);
  const light = st.light === 1;
  const T = tones(light);
  const r = rng(17);
  const floor = Math.min(H, G.floor);
  const gy = floor - 34;
  const queueX = G.queue ? G.queue[0] : W;
  let ax: number;
  let gap: number;
  let extL: number;
  let extR: number;
  let top: number;
  // Per side: where the fan starts, and the words it could not clear, which are set on an inscription stone.
  const gaps: Record<number, number> = { [-1]: 0, 1: 0 };
  const stone: VisRect[] = [];
  if (G.center) {
    ax = G.art[0] + G.art[2] / 2;
    gap = G.art[2] / 2 + 20;
    extL = ax - 4;
    extR = queueX - ax - 4;
    top = 12;
    // The heart is the cover and its words: a fan starts beyond both where that leaves it room to open.
    for (const sd of [-1, 1]) {
      let g0 = gap;
      for (const q of G.text) if (q[1] < gy && q[1] + q[3] > G.art[1]) g0 = Math.max(g0, (sd < 0 ? ax - q[0] : q[0] + q[2] - ax) + 20);
      if (g0 > gap && (sd < 0 ? extL : extR) - g0 < 150) {
        g0 = gap;
        for (const q of G.text) if (q[1] < gy && q[1] + q[3] > G.art[1] && !stone.includes(q)) stone.push(q);
      }
      gaps[sd] = g0;
    }
  } else {
    const hold = G.text.concat([G.art]).map((q) => grow(q, 18));
    const free = freeRect([8, 8, queueX - 16, gy - 8], hold, (w, h) => (h > (gy - 8) * 0.85 ? w * h : w * h * 0.2), 16) || [W * 0.3, 8, W * 0.6, gy - 8];
    ax = free[0] + free[2] / 2;
    gap = Math.min(24, free[2] * 0.08);
    extL = extR = free[2] / 2;
    top = free[1] + 6;
    gaps[-1] = gaps[1] = gap;
  }
  const hMax = gy - top;

  // Sky, the far hills, the bare ground, and the slab the controls stand on.
  const [back, b] = offscreen(scratch, W, H, dpr);
  const sg = b.createLinearGradient(0, 0, 0, gy);
  if (light) {
    sg.addColorStop(0, "#b9c3cd");
    sg.addColorStop(0.7, "#dfe0dc");
    sg.addColorStop(1, "#ece6d8");
  } else {
    sg.addColorStop(0, "#07090e");
    sg.addColorStop(0.7, "#141722");
    sg.addColorStop(1, "#232632");
  }
  b.fillStyle = sg;
  b.fillRect(0, 0, W, gy + 2);
  if (!light) {
    for (let i = 0; i < 90; i++) {
      b.fillStyle = `rgba(220,226,240,${0.1 + r() * 0.4})`;
      b.fillRect(r() * W, r() * gy * 0.7, 1, 1);
    }
  }
  for (let k = 0; k < 2; k++) {
    b.fillStyle = rgb(mixRgb(T.sky, T.shade, 0.25 + k * 0.3));
    b.beginPath();
    b.moveTo(0, gy);
    for (let x = 0; x <= W; x += 16) b.lineTo(x, gy - 16 - (1 - k) * 26 - Math.sin(x * 0.004 + k * 2.2) * 14 - Math.sin(x * 0.011 + k) * 7);
    b.lineTo(W, gy);
    b.closePath();
    b.fill();
  }
  const gg = b.createLinearGradient(0, gy, 0, floor);
  gg.addColorStop(0, rgb(mixRgb(T.shade, T.sky, light ? 0.35 : 0.2)));
  gg.addColorStop(1, rgb(T.shade));
  b.fillStyle = gg;
  b.fillRect(0, gy, W, floor - gy);
  concrete(b, 0, floor, W, H - floor, { base: light ? T.lit : T.shade, seed: 4, dir: "h", board: 22, light, stains: 0 });
  b.fillStyle = light ? "rgba(40,44,56,0.6)" : "rgba(0,0,0,0.8)";
  b.fillRect(0, floor, W, 1.5);

  // Blades: three near and two far on each side, the inner ones tallest. The left fan stands a little higher.
  const blades: Blade[] = [];
  for (const sd of [-1, 1]) {
    // A narrow side gets thinner blades, so the outermost one still stands inside it.
    const start = gaps[sd];
    const ext = Math.min((sd < 0 ? extL : extR) - start, 430);
    const w = Math.max(20, Math.min(clamp(ext * 0.17, 48, 74), ext * 0.36));
    const tall = hMax * (sd < 0 ? 1 : 0.88);
    const near = [[0, 0.98, 0.1], [1, 0.78, 0.2], [2, 0.56, 0.3]];
    const far = [[0.5, 0.86, 0.16], [1.5, 0.64, 0.26]];
    far.concat(near).forEach(([j, hk, ck], i) => {
      const isFar = i < 2;
      const h = tall * hk;
      const n = blades.length;
      const spec = { h, w: isFar ? w * 0.8 : w, curve: sd * ext * ck, sd, haze: isFar ? 0.5 : 0, seed: 30 + n * 7 };
      blades.push({
        sd,
        far: isFar,
        x: ax + sd * (start + w * 0.3 + j * ext * 0.2),
        out: j / 2,
        band: sd < 0 ? Math.round(j * 4.5) : 12 + Math.round(j * 4.5),
        a: 0,
        lv: 0,
        im: castBlade(spec, light, st.palette[n % 3], T, dpr, scratch),
      });
    });
  }
  blades.sort((p, q) => Number(q.far) - Number(p.far) || q.out - p.out);

  // The stepped base, drawn over the blades' feet. A figure for scale.
  const [base, p] = offscreen(scratch, W, H, dpr);
  const reach = (sd: number) => gaps[sd] + Math.min((sd < 0 ? extL : extR) - gaps[sd], 430) * 0.72;
  const spans: Record<number, number> = { [-1]: reach(-1), 1: reach(1) };
  const span = spans[-1];
  [[1, gy + 14, floor], [0.9, gy + 3, gy + 14], [0.8, gy - 8, gy + 3]].forEach(([k, y0, y1], i) => {
    const x0 = ax - spans[-1] * k;
    const sw = (spans[-1] + spans[1]) * k;
    p.fillStyle = light ? "rgba(40,44,56,0.3)" : "rgba(0,0,0,0.5)";
    p.fillRect(x0 + 6, y0 + 3, sw, y1 - y0);
    concrete(p, x0, y0, sw, y1 - y0, { base: mixRgb(light ? T.lit : T.face, T.shade, 0.15 * (2 - i)), seed: 60 + i, dir: "h", board: 9, light, stains: 0.3 });
    p.fillStyle = light ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.16)";
    p.fillRect(x0, y0, sw, 1.2);
  });
  const fx = ax - span * 0.62;
  p.fillStyle = light ? "#22242c" : "#040506";
  p.fillRect(fx, gy - 18, 3.2, 10);
  p.beginPath();
  p.arc(fx + 1.6, gy - 20, 2, 0, TAU);
  p.fill();
  p.fillRect(fx + 9, gy - 17, 3, 9);
  p.beginPath();
  p.arc(fx + 10.5, gy - 19, 1.9, 0, TAU);
  p.fill();
  for (const q of stone) {
    const s0 = [q[0] - 20, q[1] - 12, q[2] + 40, gy - 8 - q[1] + 12];
    p.fillStyle = light ? "rgba(40,44,56,0.3)" : "rgba(0,0,0,0.5)";
    p.fillRect(s0[0] + 6, s0[1] + 4, s0[2], s0[3]);
    concrete(p, s0[0], s0[1], s0[2], s0[3], { base: mixRgb(light ? T.lit : T.face, T.shade, light ? 0.1 : 0.45), seed: 71, dir: "h", board: 34, light, k: 0.35, stains: 0 });
    p.fillStyle = light ? "rgba(255,255,255,0.7)" : "rgba(255,255,255,0.16)";
    p.fillRect(s0[0], s0[1], s0[2], 1.2);
  }
  return { G, light, T, back, base, blades, ax, gaps, spans, gy, hMax, floor };
}
