/*
 * The Orrery's fixed ground, baked once per size and theme: enamel, stamped stars, the stacked discs, the ecliptic
 * ring, the comet's wire and the sunray guilloche under the bezel; and the fine graining of the plate fields as a
 * repeating tile. Nothing here moves or follows the signal.
 */

// -- Local Imports --
import { TAU, circle, mixRgb, rgba, seeded } from "./shapes";

// -- Type Imports --
import type { OrreryLayout } from "./layout";
import type { Ctx2D } from "./shapes";

/** Paints the ground into `cv`, a canvas of the backing size, for a stage of W x H CSS px at `dpr`. */
export function paintGround(cv: OffscreenCanvas, L: OrreryLayout, W: number, H: number, dpr: number, light: boolean) {
  const c = cv.getContext("2d");
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  const { cx, cy, s } = L;
  // Deep lapis in the dark theme, frosted silver in the light one, deeper toward the edges.
  const g = c.createRadialGradient(cx, cy, L.rb, cx, cy, Math.hypot(W, H));
  if (light) {
    g.addColorStop(0, "#eef0f3");
    g.addColorStop(0.5, "#d9dde3");
    g.addColorStop(1, "#b8bec8");
  } else {
    g.addColorStop(0, "#1a2550");
    g.addColorStop(0.45, "#101a3c");
    g.addColorStop(1, "#060a1a");
  }
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // Enamel is not flat: faint clouding laid by hand.
  const rand = seeded(5150);
  for (let i = 0; i < 40; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const r = (60 + rand() * 180) * s;
    const cg = c.createRadialGradient(x, y, 0, x, y, r);
    cg.addColorStop(0, light ? "rgba(255,255,255,0.18)" : "rgba(70,96,180,0.12)");
    cg.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = cg;
    c.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  paintStars(c, L, W, H, light, rand);
  paintDiscs(c, L, light);
  // Ecliptic ring of degrees beyond the last disc.
  const last = L.edges[L.edges.length - 1];
  const rz = last + 8 * s;
  c.strokeStyle = light ? "rgba(30, 50, 110, 0.5)" : "rgba(222, 182, 100, 0.5)";
  for (let i = 0; i < 360; i++) {
    const a = (i / 360) * TAU;
    const l = i % 30 === 0 ? 20 : i % 10 === 0 ? 12 : i % 5 === 0 ? 8 : 4;
    c.lineWidth = i % 30 === 0 ? 1.6 : 0.8;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * rz, cy + Math.sin(a) * rz);
    c.lineTo(cx + Math.cos(a) * (rz + l * s), cy + Math.sin(a) * (rz + l * s));
    c.stroke();
  }
  c.lineWidth = 1.2;
  circle(c, cx, cy, rz);
  c.stroke();
  circle(c, cx, cy, rz + 24 * s);
  c.stroke();
  // The comet's wire, polished steel, faint.
  const C = L.comet;
  c.save();
  c.translate(cx, cy);
  c.rotate(C.tilt);
  c.beginPath();
  c.ellipse(-C.a * C.e, 0, C.a, C.a * Math.sqrt(1 - C.e * C.e), 0, 0, TAU);
  c.lineWidth = 1.4 * s;
  c.strokeStyle = light ? "rgba(60, 66, 80, 0.45)" : "rgba(200, 210, 225, 0.32)";
  c.stroke();
  c.restore();
  // The sun's own disc inside the bezel: a sunray guilloche, cut fine so the words above it stay calm.
  c.save();
  circle(c, cx, cy, L.rb);
  c.clip();
  const dg = c.createRadialGradient(cx, cy, 0, cx, cy, L.rb);
  if (light) {
    dg.addColorStop(0, "#fbf7ea");
    dg.addColorStop(1, "#e9e2cc");
  } else {
    dg.addColorStop(0, "#141c44");
    dg.addColorStop(1, "#0b1230");
  }
  c.fillStyle = dg;
  c.fillRect(cx - L.rb, cy - L.rb, 2 * L.rb, 2 * L.rb);
  c.lineWidth = 0.8;
  for (let i = 0; i < 144; i++) {
    const a = (i / 144) * TAU + (rand() - 0.5) * 0.004;
    c.strokeStyle = i % 2 ? (light ? "rgba(150, 118, 50, 0.2)" : "rgba(255, 214, 140, 0.07)") : light ? "rgba(255,255,255,0.5)" : "rgba(0, 0, 10, 0.2)";
    c.beginPath();
    c.moveTo(cx, cy);
    c.lineTo(cx + Math.cos(a) * L.rb, cy + Math.sin(a) * L.rb);
    c.stroke();
  }
  c.restore();
}

/** Stamped stars beyond the discs: six points, gilt on lapis, blued on silver; a few large, many small. */
function paintStars(c: Ctx2D, L: OrreryLayout, W: number, H: number, light: boolean, rand: () => number) {
  const { cx, cy, s } = L;
  const last = L.edges[L.edges.length - 1];
  const star = (x: number, y: number, r: number, rot: number) => {
    c.beginPath();
    for (let k = 0; k < 12; k++) {
      const q = rot + (k * Math.PI) / 6;
      const rr = k % 2 ? r * 0.38 : r;
      c.lineTo(x + Math.cos(q) * rr, y + Math.sin(q) * rr);
    }
    c.closePath();
  };
  for (let i = 0; i < 170; i++) {
    const x = rand() * W;
    const y = rand() * H;
    const big = rand() < 0.12;
    const r = (big ? 4.5 + rand() * 3 : 1.4 + rand() * 1.6) * s;
    const rot = rand();
    if (Math.hypot(x - cx, y - cy) < last + 40 * s) continue;
    star(x + 0.6, y + 0.9, r, rot);
    c.fillStyle = light ? "rgba(0,0,0,0.18)" : "rgba(0,0,0,0.5)";
    c.fill();
    star(x, y, r, rot);
    const sg = c.createLinearGradient(x - r, y - r, x + r, y + r);
    if (light) {
      sg.addColorStop(0, "#6f95ea");
      sg.addColorStop(1, "#12245a");
    } else {
      sg.addColorStop(0, "#fff0b8");
      sg.addColorStop(1, "#a87a2c");
    }
    c.fillStyle = sg;
    c.fill();
  }
}

/** The discs are stacked, the smallest on top: each tier a shade lighter, its edge a lit step with a shadow below. */
function paintDiscs(c: Ctx2D, L: OrreryLayout, light: boolean) {
  const { cx, cy, s } = L;
  for (let i = L.n - 1; i >= 0; i--) {
    const t = L.n > 1 ? 1 - i / (L.n - 1) : 1;
    circle(c, cx + 2.2 * s, cy + 3.2 * s, L.edges[i + 1] + 2);
    c.lineWidth = 6 * s;
    c.strokeStyle = `rgba(0, 0, 10, ${light ? 0.07 : 0.3})`;
    c.stroke();
    circle(c, cx, cy, L.edges[i + 1]);
    c.fillStyle = light ? rgba(mixRgb([214, 219, 226], [243, 244, 247], t)) : rgba(mixRgb([10, 17, 42], [30, 44, 96], t));
    c.fill();
    const eg = c.createConicGradient(-2.2, cx, cy);
    eg.addColorStop(0, light ? "rgba(255, 255, 255, 1)" : "rgba(255, 226, 160, 0.8)");
    eg.addColorStop(0.25, light ? "rgba(170, 150, 110, 0.5)" : "rgba(120, 90, 40, 0.35)");
    eg.addColorStop(0.5, light ? "rgba(128, 108, 70, 0.6)" : "rgba(40, 30, 14, 0.6)");
    eg.addColorStop(0.75, light ? "rgba(170, 150, 110, 0.5)" : "rgba(120, 90, 40, 0.35)");
    eg.addColorStop(1, light ? "rgba(255, 255, 255, 1)" : "rgba(255, 226, 160, 0.8)");
    c.strokeStyle = eg;
    c.lineWidth = 1.5 * s;
    c.stroke();
  }
}

/** Fine straight graining for the plate fields, as a repeating tile on `ctx`. */
export function grainPattern(ctx: Ctx2D, cv: OffscreenCanvas, light: boolean): CanvasPattern | null {
  const c = cv.getContext("2d");
  if (!c) return null;
  const rand = seeded(77);
  for (let y = 0; y < 96; y++) {
    const a = rand() * (light ? 0.035 : 0.04);
    c.fillStyle = rand() < 0.5 ? `rgba(255, 246, 220, ${a})` : `rgba(0, 0, 0, ${a})`;
    c.fillRect(0, y, 96, 1);
  }
  return ctx.createPattern(cv, "repeat");
}
