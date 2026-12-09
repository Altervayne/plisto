/*
 * The Orrery's bodies seen from straight above: each planet a stone ball lit by the sun, its highlight, terminator
 * and cast shadow all pointing along the line to the cover; its markings, rings and moons; the asteroid belt; and
 * the comet on its wire, its tail away from the sun.
 */

// -- Local Imports --
import { BODIES } from "./layout";
import { TAU, circle, clampTo, glint, mixRgb, rgba } from "./shapes";

// -- Type Imports --
import type { OrreryLayout } from "./layout";
import type { Ctx2D, Rgb } from "./shapes";

/** What the bodies are drawn with this frame: `k` is the loudness warmth, `moonA` the moons' turn. */
export interface Sky {
  ctx: Ctx2D;
  L: OrreryLayout;
  W: number;
  H: number;
  pal: Rgb;
  light: boolean;
  k: number;
  moonA: number;
}

type Cols = [string, string, string];

interface Moon {
  d: number;
  r: number;
  w: number;
  cols: Cols;
  ring?: boolean;
  arm?: boolean;
}

const GREY: Cols = ["#ffffff", "#c9c9c4", "#4a4a4c"];
const ROCKY: Cols = ["#e6dccf", "#9a8c7c", "#3a322a"];
const MOONS: Record<string, Moon[]> = {
  earth: [{ d: 1.85, r: 3.4, w: 1, cols: GREY, arm: true }],
  mars: [
    { d: 1.5, r: 1.5, w: 2.4, cols: ROCKY },
    { d: 1.8, r: 1.3, w: 1.3, cols: ROCKY },
  ],
  jupiter: [
    { d: 1.3, r: 2.6, w: 1.7, cols: ["#fff6b8", "#e8c44a", "#6e5210"], ring: true },
    { d: 1.55, r: 2.3, w: 1.1, cols: ["#ffffff", "#dfe6ee", "#5a6670"], ring: true },
    { d: 1.85, r: 3.4, w: 0.7, cols: ["#f2e6d2", "#a8947a", "#3e3426"], ring: true },
    { d: 2.2, r: 3.1, w: 0.42, cols: ["#c9c0b4", "#6e665c", "#221e1a"], ring: true },
  ],
  saturn: [{ d: 2.1, r: 3.2, w: 0.6, cols: ["#ffe2a8", "#e0943a", "#5e3408"] }],
  uranus: [
    { d: 1.85, r: 2, w: 0.9, cols: GREY },
    { d: 2.15, r: 1.8, w: 0.6, cols: GREY },
  ],
  neptune: [{ d: 1.6, r: 2.4, w: -0.8, cols: ["#ffe8e0", "#d9a79a", "#5a3a34"] }],
};

function blob(c: Ctx2D, x: number, y: number, rx: number, ry: number, rot: number, col: string) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, TAU);
  c.fillStyle = col;
  c.fill();
}

function band(c: Ctx2D, x: number, y: number, r: number, w: number, col: string) {
  c.lineWidth = w;
  c.strokeStyle = col;
  circle(c, x, y, r);
  c.stroke();
}

/** A planet's surface markings, drawn inside the ball's clip. Seen from above, a planet shows its pole in the middle. */
function markings(c: Ctx2D, id: string, x: number, y: number, R: number, spin: number) {
  if (id === "mercury") {
    for (const [a, d, z] of [
      [0.6, 0.45, 0.2],
      [2.5, 0.55, 0.15],
      [4.1, 0.3, 0.24],
      [5.3, 0.66, 0.13],
    ]) {
      blob(c, x + Math.cos(a) * R * d, y + Math.sin(a) * R * d, R * z, R * z, 0, "rgba(40, 36, 32, 0.4)");
      c.lineWidth = 0.6;
      c.strokeStyle = "rgba(255, 250, 240, 0.4)";
      c.beginPath();
      c.arc(x + Math.cos(a) * R * d, y + Math.sin(a) * R * d, R * z, 0.4, 2.6);
      c.stroke();
    }
  } else if (id === "venus") {
    c.lineCap = "round";
    for (let q = 0; q < 3; q++) {
      c.lineWidth = R * 0.16;
      c.strokeStyle = q % 2 ? "rgba(170, 120, 50, 0.3)" : "rgba(255, 255, 255, 0.42)";
      c.beginPath();
      c.arc(x, y, R * (0.3 + q * 0.24), spin + q * 1.3, spin + q * 1.3 + 3.6);
      c.stroke();
    }
  } else if (id === "earth") {
    for (const [a, d, rx, ry] of [
      [0.3, 0.5, 0.42, 0.26],
      [1.9, 0.56, 0.3, 0.36],
      [3.5, 0.45, 0.4, 0.2],
      [4.9, 0.62, 0.26, 0.3],
    ]) {
      const col = a > 3 ? "rgba(196, 164, 96, 0.9)" : "rgba(70, 150, 84, 0.92)";
      blob(c, x + Math.cos(a + spin) * R * d, y + Math.sin(a + spin) * R * d, R * rx, R * ry, a + spin + 0.7, col);
    }
    blob(c, x, y, R * 0.2, R * 0.2, 0, "rgba(255, 255, 255, 0.95)");
    c.lineCap = "round";
    c.lineWidth = R * 0.12;
    c.strokeStyle = "rgba(255, 255, 255, 0.6)";
    c.beginPath();
    c.arc(x, y, R * 0.72, spin * 1.6, spin * 1.6 + 1.5);
    c.stroke();
    c.beginPath();
    c.arc(x, y, R * 0.5, spin * 1.6 + 3, spin * 1.6 + 4.2);
    c.stroke();
  } else if (id === "mars") {
    blob(c, x + Math.cos(spin) * R * 0.5, y + Math.sin(spin) * R * 0.5, R * 0.46, R * 0.2, spin + 1.2, "rgba(96, 34, 16, 0.55)");
    blob(c, x + Math.cos(spin + 2.6) * R * 0.55, y + Math.sin(spin + 2.6) * R * 0.55, R * 0.3, R * 0.18, spin, "rgba(96, 34, 16, 0.45)");
    blob(c, x, y, R * 0.24, R * 0.24, 0, "rgba(255, 250, 244, 0.95)");
  } else if (id === "jupiter") {
    const cols = ["rgba(150, 84, 44, 0.55)", "rgba(255, 242, 220, 0.4)", "rgba(170, 100, 58, 0.5)", "rgba(255, 236, 205, 0.35)", "rgba(132, 74, 40, 0.5)", "rgba(236, 200, 160, 0.4)"];
    // The pole is tipped off the middle, so the belts cross the ball as curved stripes.
    const px = x - R * 0.5;
    const py = y - R * 0.62;
    for (let q = 0; q < 6; q++) band(c, px, py, R * (0.34 + q * 0.27), R * (q % 2 ? 0.1 : 0.15), cols[q]);
    const sa = 0.9 + 0.25 * Math.sin(spin * 0.6);
    blob(c, px + Math.cos(sa) * R * 1.15, py + Math.sin(sa) * R * 1.15, R * 0.2, R * 0.11, sa + Math.PI / 2, "rgba(196, 66, 36, 0.9)");
  } else if (id === "saturn") {
    band(c, x, y, R * 0.72, R * 0.1, "rgba(160, 120, 50, 0.3)");
    band(c, x, y, R * 0.5, R * 0.08, "rgba(255, 248, 220, 0.3)");
    // The hexagon at the pole.
    c.beginPath();
    for (let q = 0; q < 6; q++) c.lineTo(x + Math.cos((q * TAU) / 6 + 0.3) * R * 0.27, y + Math.sin((q * TAU) / 6 + 0.3) * R * 0.27);
    c.closePath();
    c.fillStyle = "rgba(150, 110, 44, 0.4)";
    c.fill();
    c.lineWidth = 0.7;
    c.strokeStyle = "rgba(110, 78, 26, 0.7)";
    c.stroke();
  } else if (id === "uranus") {
    blob(c, x + R * 0.1, y - R * 0.1, R * 0.5, R * 0.5, 0, "rgba(255, 255, 255, 0.16)");
  } else if (id === "neptune") {
    blob(c, x + Math.cos(spin * 0.5) * R * 0.5, y + Math.sin(spin * 0.5) * R * 0.5, R * 0.24, R * 0.15, spin * 0.5 + 1.5, "rgba(8, 14, 70, 0.7)");
    c.lineCap = "round";
    c.lineWidth = R * 0.09;
    c.strokeStyle = "rgba(255, 255, 255, 0.6)";
    c.beginPath();
    c.arc(x, y, R * 0.74, spin * 0.5 + 2.2, spin * 0.5 + 3.4);
    c.stroke();
  }
}

/** A stone ball lit by the sun, with `detail` drawn inside its clip. */
function ball(sky: Sky, x: number, y: number, R: number, cols: Cols, detail: ((x: number, y: number, R: number) => void) | null) {
  const { ctx, L, light, k, pal } = sky;
  const dx = L.cx - x;
  const dy = L.cy - y;
  const d = Math.hypot(dx, dy) || 1;
  const ux = dx / d;
  const uy = dy / d;
  const g = ctx.createRadialGradient(x + ux * R * 0.45, y + uy * R * 0.45, R * 0.05, x, y, R);
  g.addColorStop(0, cols[0]);
  g.addColorStop(0.5, cols[1]);
  g.addColorStop(1, cols[2]);
  circle(ctx, x, y, R);
  ctx.fillStyle = g;
  ctx.fill();
  if (detail) {
    ctx.save();
    circle(ctx, x, y, R);
    ctx.clip();
    detail(x, y, R);
    ctx.restore();
  }
  const dark = (a: number) => `rgba(4, 6, 18, ${a * (light ? 0.62 : 1)})`;
  const t = ctx.createLinearGradient(x + ux * R, y + uy * R, x - ux * R, y - uy * R);
  t.addColorStop(0, dark(0));
  t.addColorStop(0.42, dark(0));
  t.addColorStop(0.66, dark(0.5 + 0.3 * k));
  t.addColorStop(1, dark(0.66 + 0.26 * k));
  circle(ctx, x, y, R + 0.3);
  ctx.fillStyle = t;
  ctx.fill();
  const hx = x + ux * R * 0.56;
  const hy = y + uy * R * 0.56;
  const hg = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 0.62);
  hg.addColorStop(0, rgba(mixRgb(pal, [255, 244, 214], 0.65), 0.1 + 0.3 * k));
  hg.addColorStop(1, rgba(pal, 0));
  ctx.save();
  circle(ctx, x, y, R);
  ctx.clip();
  ctx.globalCompositeOperation = "lighter";
  ctx.fillStyle = hg;
  ctx.fillRect(x - R, y - R, 2 * R, 2 * R);
  ctx.restore();
  ctx.lineWidth = 0.7;
  ctx.strokeStyle = "rgba(8, 8, 16, 0.55)";
  circle(ctx, x, y, R);
  ctx.stroke();
}

/** The shadow a body throws on its disc, away from the sun. */
function castShadow(sky: Sky, x: number, y: number, R: number) {
  const { ctx, L, light, k } = sky;
  const dx = x - L.cx;
  const dy = y - L.cy;
  const d = Math.hypot(dx, dy) || 1;
  const sx = x + (dx / d) * R * 0.75 + R * 0.12;
  const sy = y + (dy / d) * R * 0.75 + R * 0.2;
  const g = ctx.createRadialGradient(sx, sy, R * 0.4, sx, sy, R * 1.45);
  g.addColorStop(0, `rgba(0, 0, 8, ${(light ? 0.24 : 0.5) * (0.7 + 0.3 * k)})`);
  g.addColorStop(1, "rgba(0, 0, 8, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(sx - R * 1.5, sy - R * 1.5, R * 3, R * 3);
}

function drawBelt(sky: Sky, j: number, a: number) {
  const { ctx, L, W, H, light } = sky;
  for (const p of L.rocks) {
    const q = p.a + a;
    const r = L.radii[j] + p.d;
    const x = L.cx + Math.cos(q) * r;
    const y = L.cy + Math.sin(q) * r;
    if (x < -6 || y < -6 || x > W + 6 || y > H + 6) continue;
    ctx.fillStyle = `rgba(0, 0, 8, ${light ? 0.25 : 0.5})`;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(q) * p.z * 0.7 + 0.4, y + Math.sin(q) * p.z * 0.7 + 0.6, p.z, p.z * 0.75, p.t, 0, TAU);
    ctx.fill();
    const sunward = p.c > 0.5 ? ["#e8dcc6", "#8a7c68"] : ["#cfd2d6", "#6a6e74"];
    const g = ctx.createLinearGradient(x - Math.cos(q) * p.z, y - Math.sin(q) * p.z, x + Math.cos(q) * p.z, y + Math.sin(q) * p.z);
    g.addColorStop(0, sunward[0]);
    g.addColorStop(1, light ? sunward[1] : "#1e1c1a");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, p.z, p.z * 0.72, p.t, 0, TAU);
    ctx.fill();
  }
}

/** Saturn's rings from above: two bands with the Cassini division, and the planet's shadow across them. */
function saturnRings(sky: Sky, x: number, y: number, R: number) {
  const { ctx, L, light } = sky;
  const away = Math.atan2(y - L.cy, x - L.cx);
  ctx.save();
  ctx.translate(x, y);
  for (const [r0, r1, al] of [
    [1.24, 1.5, 0.9],
    [1.55, 1.74, 0.7],
  ]) {
    ctx.beginPath();
    ctx.arc(0, 0, R * r1, 0, TAU);
    ctx.arc(0, 0, R * r0, 0, TAU, true);
    const rg = ctx.createRadialGradient(0, 0, R * r0, 0, 0, R * r1);
    rg.addColorStop(0, `rgba(244, 226, 178,${al})`);
    rg.addColorStop(0.5, `rgba(204, 174, 112,${al})`);
    rg.addColorStop(1, `rgba(250, 238, 204,${al * 0.85})`);
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.lineWidth = 0.6;
    ctx.strokeStyle = "rgba(60, 44, 14, 0.5)";
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.74, 0, TAU);
  ctx.arc(0, 0, R * 1.24, 0, TAU, true);
  ctx.clip();
  ctx.rotate(away);
  ctx.fillStyle = `rgba(4, 6, 18, ${light ? 0.5 : 0.72})`;
  ctx.fillRect(0, -R * 0.96, R * 2, R * 1.92);
  ctx.restore();
}

/** Uranus lies on its side, so from above its ring is a narrow ellipse; the near half crosses the ball. */
function uranusRing(sky: Sky, x: number, y: number, R: number, front: boolean) {
  const { ctx, L, light } = sky;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.5);
  ctx.lineWidth = 1.5 * L.ps;
  ctx.strokeStyle = light ? "rgba(40, 70, 90, 0.75)" : "rgba(214, 236, 240, 0.8)";
  ctx.beginPath();
  ctx.ellipse(0, 0, R * 1.5, R * 0.36, 0, front ? 0 : Math.PI, front ? Math.PI : TAU);
  ctx.stroke();
  ctx.restore();
}

/** Draws the body at stack position j, whose disc has turned to `a`. */
export function drawPlanet(sky: Sky, j: number, a: number) {
  const { ctx, L, W, H, light, moonA } = sky;
  const b = BODIES[L.ids[j]];
  if (!b.cols) {
    drawBelt(sky, j, a);
    return;
  }
  const x = L.cx + Math.cos(a) * L.radii[j];
  const y = L.cy + Math.sin(a) * L.radii[j];
  const R = b.R * L.ps;
  const spin = moonA * 0.12 + j;
  if (x < -R * 4 || y < -R * 4 || x > W + R * 4 || y > H + R * 4) return;
  castShadow(sky, x, y, R);
  if (b.id === "saturn") saturnRings(sky, x, y, R);
  if (b.id === "uranus") uranusRing(sky, x, y, R, false);
  ball(sky, x, y, R, b.cols, (px, py, pr) => markings(ctx, b.id, px, py, pr, spin));
  if (b.id === "uranus") uranusRing(sky, x, y, R, true);
  (MOONS[b.id] ?? []).forEach((m, i) => {
    const mr = R * m.d;
    const ma = moonA * m.w + i * 1.7 + j;
    const mx = x + Math.cos(ma) * mr;
    const my = y + Math.sin(ma) * mr;
    if (m.ring) {
      ctx.lineWidth = 0.6;
      ctx.strokeStyle = light ? "rgba(30, 50, 110, 0.3)" : "rgba(232, 192, 112, 0.28)";
      circle(ctx, x, y, mr);
      ctx.stroke();
    }
    if (m.arm) {
      ctx.strokeStyle = light ? "rgba(150, 112, 40, 0.9)" : "rgba(214, 176, 100, 0.85)";
      ctx.lineWidth = 1.2 * L.s;
      ctx.beginPath();
      ctx.moveTo(x + Math.cos(ma) * R, y + Math.sin(ma) * R);
      ctx.lineTo(mx, my);
      ctx.stroke();
    }
    const r = m.r * L.ps;
    castShadow(sky, mx, my, r);
    ball(sky, mx, my, Math.max(1.3, r), m.cols, null);
  });
}

/** The comet at mean anomaly `m` and presence `on`, its tail away from the sun. */
export function drawComet(sky: Sky, m: number, on: number) {
  if (on < 0.01) return;
  const { ctx, L, light } = sky;
  const C = L.comet;
  const s = L.s;
  // Kepler: solve the eccentric anomaly from the mean one.
  let E = m;
  for (let i = 0; i < 6; i++) E -= (E - C.e * Math.sin(E) - m) / (1 - C.e * Math.cos(E));
  const b = C.a * Math.sqrt(1 - C.e * C.e);
  const px = C.a * (Math.cos(E) - C.e);
  const py = b * Math.sin(E);
  const co = Math.cos(C.tilt);
  const si = Math.sin(C.tilt);
  const x = L.cx + px * co - py * si;
  const y = L.cy + px * si + py * co;
  const d = Math.hypot(x - L.cx, y - L.cy);
  const ux = (x - L.cx) / d;
  const uy = (y - L.cy) / d;
  const tl = clampTo(44000 / d, 90, 380) * s * on;
  ctx.globalCompositeOperation = light ? "source-over" : "lighter";
  ctx.lineCap = "round";
  for (let k = -2; k <= 2; k++) {
    const spread = k * 0.085;
    const len = tl * (1 - Math.abs(k) * 0.16);
    const tx = x + (ux * Math.cos(spread) - uy * Math.sin(spread)) * len;
    const ty = y + (uy * Math.cos(spread) + ux * Math.sin(spread)) * len;
    const g = ctx.createLinearGradient(x, y, tx, ty);
    g.addColorStop(0, light ? "rgba(40, 70, 150, 0.6)" : "rgba(224, 238, 255, 0.8)");
    g.addColorStop(1, light ? "rgba(40, 70, 150, 0)" : "rgba(150, 190, 255, 0)");
    ctx.strokeStyle = g;
    ctx.lineWidth = (k === 0 ? 7 : 3.2) * s;
    ctx.globalAlpha = on * (k === 0 ? 1 : 0.7);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo((x + tx) / 2 + uy * len * 0.07 * k, (y + ty) / 2 - ux * len * 0.07 * k, tx, ty);
    ctx.stroke();
  }
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = on;
  const g = ctx.createRadialGradient(x - 1.5 * s, y - 1.5 * s, 0, x, y, 5.5 * s);
  g.addColorStop(0, "#ffffff");
  g.addColorStop(0.5, "#cfd8e6");
  g.addColorStop(1, "#4a5466");
  circle(ctx, x, y, 5.5 * s);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.globalAlpha = 1;
  glint(ctx, x, y, on * 0.9, 13 * s);
}
