/*
 * The Tourbillon's fixed movement, drawn once per layout and theme into two layers at a capped resolution: the main
 * plate with its perlage, and above the wheels the bridges in Geneva stripes with their bevels, jewels and screws,
 * and the aperture with its minute track and sunray floor. Only the current theme is built.
 */

// -- Local Imports --
import { GOLD, PLATE_THEMES, TAU, clampTo, distToRect, jewel, metal, screw } from "./shapes";

// -- Type Imports --
import type { TourbillonLayout } from "./layout";
import type { Ctx2D } from "./shapes";

/** A jewel or screw head the light band and the high hits catch. */
export interface GlintPoint {
  x: number;
  y: number;
  jewel: boolean;
}

export interface PlateLayers {
  // The plate under the wheels, and the bridges and aperture over them.
  under: OffscreenCanvas;
  over: OffscreenCanvas;
  pts: GlintPoint[];
}

type Scratch = (w: number, h: number) => OffscreenCanvas;

// The layers hold at most this many pixels.
const LAYER_PIXELS = 3.5e6;

function ctxOf(c: OffscreenCanvas): Ctx2D {
  const x = c.getContext("2d");
  if (!x) throw new Error("2d context unavailable");
  return x;
}

/** Builds both layers for a W x H stage at pixel ratio dpr, in the light or dark theme. */
export function buildPlate(scratch: Scratch, L: TourbillonLayout, light: boolean, W: number, H: number, dpr: number): PlateLayers {
  const th = PLATE_THEMES[light ? 1 : 0];
  const ls = Math.min(dpr, Math.sqrt(LAYER_PIXELS / (W * H)));
  const PW = Math.ceil(W * ls);
  const PH = Math.ceil(H * ls);
  const { C, R, B, Rb, P1, P2, r1, r2, u } = L;
  const pts: GlintPoint[] = [];

  // The main plate, perlage stamped in overlapping rows.
  const under = scratch(PW, PH);
  const a = ctxOf(under);
  a.scale(ls, ls);
  a.fillStyle = th.plate[1];
  a.fillRect(0, 0, W, H);
  const p = clampTo(R * 0.16, 18, 30);
  const sp = Math.ceil(2 * p * ls) + 2;
  const stamp = scratch(sp, sp);
  const sc = ctxOf(stamp);
  sc.scale(sp / (2 * p), sp / (2 * p));
  sc.beginPath();
  sc.arc(p, p, p, 0, TAU);
  sc.clip();
  sc.fillStyle = metal(sc, p, p, -0.9, th.plate);
  sc.fillRect(0, 0, 2 * p, 2 * p);
  const eg = sc.createRadialGradient(p, p, p * 0.5, p, p, p);
  eg.addColorStop(0, "rgba(0,0,0,0)");
  eg.addColorStop(1, light ? "rgba(70,76,88,0.28)" : "rgba(0,0,0,0.6)");
  sc.fillStyle = eg;
  sc.fillRect(0, 0, 2 * p, 2 * p);
  // Laid by hand: every disc a little off its row and turned, so no two swirls catch the light alike.
  let seed = 17 + (light ? 1 : 0);
  const jit = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  let row = 0;
  for (let y = -p; y < H + p; y += p * 0.82, row++) {
    for (let x = -p + (row % 2) * p * 0.45; x < W + p; x += p * 0.9) {
      a.save();
      a.translate(x + (jit() - 0.5) * p * 0.18, y + (jit() - 0.5) * p * 0.14);
      a.rotate((jit() - 0.5) * 0.3);
      const q = p * (0.94 + jit() * 0.12);
      a.drawImage(stamp, -q, -q, 2 * q, 2 * q);
      a.restore();
    }
  }
  const sh = a.createLinearGradient(0, 0, W, H);
  sh.addColorStop(0, "rgba(255,255,255,0.10)");
  sh.addColorStop(0.5, "rgba(0,0,0,0)");
  sh.addColorStop(1, "rgba(0,0,0,0.32)");
  a.fillStyle = sh;
  a.fillRect(0, 0, W, H);

  // Geneva stripes, used as the fill of every bridge.
  const stripes = scratch(PW, PH);
  const s = ctxOf(stripes);
  const D = Math.hypot(W, H);
  const sw = clampTo(R * 0.17, 20, 34);
  s.scale(ls, ls);
  s.translate(W / 2, H / 2);
  s.rotate(-0.62);
  for (let x = -D / 2; x < D / 2; x += sw) {
    const g = s.createLinearGradient(x, 0, x + sw, 0);
    g.addColorStop(0, th.stripe[0]);
    g.addColorStop(0.1, th.stripe[2]);
    g.addColorStop(0.42, th.stripe[1]);
    g.addColorStop(1, th.stripe[0]);
    s.fillStyle = g;
    s.fillRect(x, -D / 2, sw + 0.5, D);
    s.save();
    s.beginPath();
    s.rect(x, -D / 2, sw, D);
    s.clip();
    for (let pass = 0; pass < 2; pass++) {
      s.beginPath();
      for (let y = -D / 2 - sw + pass * 2; y < D / 2 + sw; y += 4) {
        s.moveTo(x, y);
        s.arc(x + sw / 2, y + sw * 0.9, sw * 1.03, Math.PI + 1.06, TAU - 1.06);
      }
      s.lineWidth = 0.7;
      s.strokeStyle = pass ? "rgba(0,0,0,0.10)" : "rgba(255,255,255,0.09)";
      s.stroke();
    }
    s.restore();
  }

  // The bridges with a polished bevel round the striped recess, their jewels and screws.
  const over = scratch(PW, PH);
  const b = ctxOf(over);
  const tmp = scratch(PW, PH);
  const tc = ctxOf(tmp);
  b.scale(ls, ls);
  const bridge = (path: Path2D, wd: number) => {
    tc.globalCompositeOperation = "source-over";
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.clearRect(0, 0, PW, PH);
    tc.setTransform(ls, 0, 0, ls, 0, 0);
    tc.lineCap = "round";
    tc.lineJoin = "round";
    tc.lineWidth = wd - 6;
    tc.strokeStyle = "#000";
    tc.stroke(path);
    tc.globalCompositeOperation = "source-in";
    tc.setTransform(1, 0, 0, 1, 0, 0);
    tc.drawImage(stripes, 0, 0);
    b.save();
    b.lineCap = "round";
    b.lineJoin = "round";
    b.shadowColor = `rgba(0,0,0,${th.edge})`;
    b.shadowBlur = 16 * ls;
    b.shadowOffsetX = 3 * ls;
    b.shadowOffsetY = 6 * ls;
    const g = b.createLinearGradient(0, 0, W * 0.6, H);
    g.addColorStop(0, th.bevel[2]);
    g.addColorStop(0.3, th.bevel[1]);
    g.addColorStop(0.55, th.bevel[0]);
    g.addColorStop(0.8, th.bevel[2]);
    g.addColorStop(1, th.bevel[1]);
    b.lineWidth = wd;
    b.strokeStyle = g;
    b.stroke(path);
    b.restore();
    b.drawImage(tmp, 0, 0, W, H);
  };
  const jr = clampTo(R * 0.05, 5, 10);
  const sr = clampTo(R * 0.045, 4.5, 9);
  const addJewel = (x: number, y: number, r: number) => {
    jewel(b, x, y, r, false);
    pts.push({ x, y, jewel: true });
  };
  const addScrew = (x: number, y: number, r: number, i: number) => {
    screw(b, x, y, r, i * 2.4 + 0.5);
    pts.push({ x, y, jewel: false });
  };

  // Top bridge: a long curved edge across the upper stage.
  const top = new Path2D();
  const ty = [-H * 0.1, H * 0.12, -H * 0.16];
  const tw = H * 0.3;
  top.moveTo(-60, ty[0]);
  top.quadraticCurveTo(W * 0.45, ty[1], W + 60, ty[2]);
  bridge(top, tw);
  [0.1, 0.24, 0.38, 0.62, 0.76, 0.9].forEach((t, i) => {
    const x = (1 - t) * (1 - t) * -60 + 2 * t * (1 - t) * W * 0.45 + t * t * (W + 60);
    const y = (1 - t) * (1 - t) * ty[0] + 2 * t * (1 - t) * ty[1] + t * t * ty[2] + tw / 2 - sr * 4.5;
    if (y < sr * 2) return;
    if (i % 2) addJewel(x, y, jr * 0.9);
    else addScrew(x, y, sr, i);
  });

  // The train bridge over the two wheels, the barrel bridge across the barrel.
  const n = [-u[1], u[0]];
  const tb = new Path2D();
  const bw = clampTo(Math.min(r1, r2) * 0.75, 26, 64);
  const f1 = [P1[0] + n[0] * r1 * 1.05, P1[1] + n[1] * r1 * 1.05];
  const f2 = [P2[0] - n[0] * r2 * 1.3, P2[1] - n[1] * r2 * 1.3];
  tb.moveTo(f1[0], f1[1]);
  tb.lineTo(P1[0], P1[1]);
  tb.lineTo(P2[0], P2[1]);
  tb.lineTo(f2[0], f2[1]);
  bridge(tb, bw);
  const bp = new Path2D();
  const e1 = [B[0] - n[0] * Rb * 1.35, B[1] - n[1] * Rb * 1.35];
  const e2 = [B[0] + n[0] * Rb * 1.35, B[1] + n[1] * Rb * 1.35];
  bp.moveTo(e1[0], e1[1]);
  bp.lineTo(e2[0], e2[1]);
  bridge(bp, clampTo(Rb * 0.42, 24, 70));
  addJewel(P1[0], P1[1], jr);
  addJewel(P2[0], P2[1], jr * 0.85);
  addJewel(B[0], B[1], jr * 1.25);
  addScrew(f1[0], f1[1], sr, 1);
  addScrew(f2[0], f2[1], sr, 2);
  addScrew(e1[0], e1[1], sr * 1.1, 3);
  addScrew(e2[0], e2[1], sr * 1.1, 4);

  // The aperture: polished bevel, minute track, sunray floor, fixed toothed ring.
  const [cx, cy] = C;
  b.save();
  b.shadowColor = "rgba(0,0,0,0.55)";
  b.shadowBlur = 18 * ls;
  b.shadowOffsetY = 4 * ls;
  b.fillStyle = metal(b, cx, cy, -0.9, th.bevel);
  b.beginPath();
  b.arc(cx, cy, R * 1.26, 0, TAU);
  b.fill();
  b.restore();
  b.fillStyle = metal(b, cx, cy, 0.4, light ? ["#9aa0a9", "#c9cdd3", "#f2f3f5"] : ["#101216", "#1d2025", "#33373f"]);
  b.beginPath();
  b.arc(cx, cy, R * 1.235, 0, TAU);
  b.fill();
  for (let i = 0; i < 60; i++) {
    const an = (i * TAU) / 60;
    const big = i % 5 === 0;
    const ra = R * (big ? 1.155 : 1.18);
    const rb = R * 1.215;
    b.strokeStyle = big ? GOLD[2] : GOLD[1];
    b.lineWidth = big ? Math.max(1.4, R * 0.012) : Math.max(0.8, R * 0.006);
    b.beginPath();
    b.moveTo(cx + Math.cos(an) * ra, cy + Math.sin(an) * ra);
    b.lineTo(cx + Math.cos(an) * rb, cy + Math.sin(an) * rb);
    b.stroke();
  }
  b.fillStyle = metal(b, cx, cy, -0.9, th.bevel);
  b.beginPath();
  b.arc(cx, cy, R * 1.135, 0, TAU);
  b.fill();
  b.fillStyle = metal(b, cx, cy, 0.7, th.floor);
  b.beginPath();
  b.arc(cx, cy, R * 1.1, 0, TAU);
  b.fill();
  const fg = b.createRadialGradient(cx + R * 0.15, cy + R * 0.25, R * 0.3, cx, cy, R * 1.1);
  fg.addColorStop(0, "rgba(0,0,0,0)");
  fg.addColorStop(0.75, "rgba(0,0,0,0.25)");
  fg.addColorStop(1, "rgba(0,0,0,0.8)");
  b.fillStyle = fg;
  b.beginPath();
  b.arc(cx, cy, R * 1.1, 0, TAU);
  b.fill();
  b.setLineDash([Math.max(1.6, R * 0.014), Math.max(1.6, R * 0.014)]);
  b.strokeStyle = GOLD[1];
  b.lineWidth = R * 0.04;
  b.globalAlpha = 0.85;
  b.beginPath();
  b.arc(cx, cy, R * 1.05, 0, TAU);
  b.stroke();
  b.setLineDash([]);
  b.globalAlpha = 1;
  b.strokeStyle = GOLD[0];
  b.lineWidth = Math.max(1, R * 0.012);
  b.beginPath();
  b.arc(cx, cy, R * 1.075, 0, TAU);
  b.stroke();

  // Glint targets: on stage, outside the aperture and the cover.
  const shown = pts.filter((q) => Math.hypot(q.x - cx, q.y - cy) > R * 1.28 && distToRect(q.x, q.y, L.cv) > 6 && q.x > 0 && q.x < W && q.y > 0 && q.y < H);
  return { under, over, pts: shown };
}
