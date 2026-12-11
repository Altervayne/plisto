/*
 * Surfaces: one material filling the frame, with the mark its use left on it.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

/** Smooth 2D noise in 0..1. */
function field(seed: string): (x: number, y: number) => number {
  const cache: Record<string, number> = {};
  function at(i: number, j: number): number {
    const key = i + ":" + j;
    if (!(key in cache)) cache[key] = K.rng(K.hash(seed + key))();
    return cache[key];
  }
  function one(x: number, y: number): number {
    const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v;
  }
  return (x, y) => one(x, y) * 0.55 + one(x * 2.1 + 7, y * 2.1 + 3) * 0.3 + one(x * 4.3 + 1, y * 4.3 + 9) * 0.15;
}

// Scattered marks that gather where the field is high: stains, verdigris, wear.
function patches(
  c: Ctx,
  k: CoverContext,
  f: (x: number, y: number) => number,
  count: number,
  cols: string[],
  rmin: number,
  rmax: number,
  a: number,
  cut: number,
  scale: number,
): void {
  for (let i = 0; i < count; i++) {
    const x = k.r() * 100, y = k.r() * 100, v = f(x * scale, y * scale);
    if (v < cut) continue;
    K.circle(c, x, y, rmin + (k.r() * (rmax - rmin) * (v - cut)) / (1 - cut), K.alpha(cols[Math.floor(k.r() * cols.length)], a * (0.4 + k.r() * 0.6)));
  }
}

export const surface = K.defineType("surface", [
  ["aluminium", "Brushed Aluminium", (c, k) => {
    const p = k.p(["#aab0b8", "#e9edf0", "#5a626c"]);
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, p[2]], [0.3 + k.s(0.1), p[1]], [0.5, p[0]], [0.82, "#7d858f"], [1, p[0]]]);
    c.fillRect(0, 0, 100, 100);
    for (let i = 0; i < 1100; i++) {
      const y = k.r() * 100, x = k.r() * 120 - 20, l = 8 + k.r() * 60;
      c.fillStyle = K.alpha(k.r() < 0.5 ? "#fff" : "#101418", 0.03 + k.r() * 0.11);
      c.fillRect(x, y, l, 0.12 + k.r() * 0.2);
    }
    // One countersunk screw, its slot left at whatever angle it was tightened to.
    const sx = 84, sy = 84;
    K.circle(c, sx, sy, 5.2, K.alpha("#000", 0.35));
    c.fillStyle = K.lin(c, sx - 4, sy - 4, sx + 4, sy + 4, [[0, "#f4f6f8"], [1, "#69717b"]]);
    K.circle(c, sx, sy, 4.4);
    c.fill();
    c.save();
    c.translate(sx, sy);
    c.rotate(0.6 + k.s(1.5));
    c.fillStyle = "#2a2f36";
    c.fillRect(-3.6, -0.5, 7.2, 1);
    c.restore();
    K.grain(c, k, 0.07);
  }],
  ["walnut", "Walnut", (c, k) => {
    const p = k.p(["#5a3a26", "#7a5236", "#3a2216", "#9a6e48"]);
    K.bg(c, p[0]);
    const n = K.noise("walnut" + (k.seeded ? k.v() : "")), kx = 58 + k.s(14), ky = 46 + k.s(14);
    for (let x = -4; x < 104; x += 0.55) {
      c.beginPath();
      for (let y = -2; y <= 102; y += 2) {
        // Grain runs up the board and parts around the knot like water round a stone.
        const dx = x - kx, dy = y - ky, d = Math.sqrt(dx * dx + dy * dy * 0.36), push = Math.exp((-d * d) / 190) * 15 * (dx < 0 ? -1 : 1);
        c.lineTo(x + push + (K.fbm(n, y * 0.03 + x * 0.02, 2) - 0.5) * 9, y);
      }
      const t = K.fbm(n, x * 0.35 + 40, 2);
      c.strokeStyle = K.alpha(t < 0.5 ? p[2] : p[3], 0.18 + Math.abs(t - 0.5) * 1.1);
      c.lineWidth = 0.22 + t * 0.5;
      c.stroke();
    }
    for (let r = 5; r > 0; r--) {
      c.beginPath();
      c.ellipse(kx, ky, r * 1.1, r * 1.9, 0, 0, 6.2832);
      c.fillStyle = r % 2 ? p[2] : K.mix(p[2], p[1], 0.5);
      c.fill();
    }
    c.fillStyle = K.alpha("#000", 0.3);
    c.fillRect(31.6, 0, 0.5, 100);
    K.grain(c, k, 0.08);
  }],
  ["linen", "Linen", (c, k) => {
    const p = k.p(["#cfc4a8", "#efe8d4", "#8f8468", "#b8402c"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 92; i++) {
      const pos = i * 1.1 + 0.2, slub = k.r() < 0.07 ? 0.5 : 0;
      c.fillStyle = K.alpha(p[1], 0.3 + k.r() * 0.5);
      c.fillRect(0, pos, 100, 0.55 + slub);
      c.fillStyle = K.alpha(p[2], 0.2 + k.r() * 0.4);
      c.fillRect(pos, 0, 0.42 + slub * 0.6, 100);
    }
    for (let j = 0; j < 92; j++) for (let q = j % 2; q < 92; q += 2) {
      c.fillStyle = K.alpha(p[1], 0.5);
      c.fillRect(q * 1.1 + 0.2, j * 1.1 + 0.2, 0.5, 0.55);
    }
    // A hem turned over twice and run through in red.
    const hy = 80 + k.s(5);
    c.fillStyle = K.alpha("#000", 0.12);
    c.fillRect(0, hy, 100, 1);
    c.fillStyle = K.alpha("#fff", 0.12);
    c.fillRect(0, hy + 1, 100, 19);
    for (let s = 0; s < 100; s += 3.6) {
      c.fillStyle = p[3];
      c.fillRect(s + 0.4, hy + 3.6, 2.4, 0.7);
    }
    K.grain(c, k, 0.1);
  }],
  ["marble", "Marble", (c, k) => {
    const p = k.p(["#eeece8", "#8a8f98", "#c9a45a", "#d9d8d4"]);
    K.bg(c, p[0]);
    const f = field("marble");
    patches(c, k, f, 300, [p[3], "#cfd2d6"], 3, 13, 0.16, 0.45, 0.03);
    const n = K.noise("vein" + (k.seeded ? k.v() : ""));
    function vein(x: number, y: number, a: number, len: number, w: number, col: string, depth: number): void {
      c.beginPath();
      c.moveTo(x, y);
      for (let i = 0; i < len; i++) {
        a += (K.fbm(n, i * 0.16 + x + depth * 31, 2) - 0.5) * 0.5;
        x += Math.cos(a) * 1.5;
        y += Math.sin(a) * 1.5;
        c.lineTo(x, y);
        if (depth < 2 && k.r() < 0.035) {
          c.strokeStyle = col;
          c.lineWidth = w;
          c.stroke();
          vein(x, y, a + (k.r() < 0.5 ? 0.6 : -0.6), len * 0.5, w * 0.55, col, depth + 1);
          c.beginPath();
          c.moveTo(x, y);
        }
      }
      c.strokeStyle = col;
      c.lineWidth = w;
      c.stroke();
    }
    c.lineCap = "round";
    vein(-4, 22 + k.s(10), 0.5, 90, 1.5, K.alpha(p[1], 0.5), 0);
    vein(20, -4, 1.15, 90, 0.8, K.alpha(p[1], 0.6), 0);
    vein(104, 40, 2.6, 80, 0.5, K.alpha(p[2], 0.85), 0);
    vein(-4, 70, 0.1, 80, 0.35, K.alpha(p[1], 0.7), 1);
    K.grain(c, k, 0.05);
  }],
  ["leather", "Saddle Leather", (c, k) => {
    const p = k.p(["#7a2f1c", "#5a1f12", "#a8502c", "#f0dcb0"]);
    c.fillStyle = K.rad(c, 40, 36, 5, 90, [[0, p[2]], [0.6, p[0]], [1, p[1]]]);
    c.fillRect(0, 0, 100, 100);
    for (let i = 0; i < 1500; i++) {
      const x = k.r() * 100, y = k.r() * 100, r = 0.5 + k.r() * 0.9;
      c.strokeStyle = K.alpha("#2a0c06", 0.12 + k.r() * 0.2);
      c.lineWidth = 0.22;
      c.beginPath();
      c.arc(x, y, r, k.r() * 6.28, k.r() * 6.28 + 2.6);
      c.stroke();
    }
    // A saddle-stitched seam: slanted stitches pulled tight into a pressed channel.
    const sy = 70 + k.s(8);
    [0, 6.5].forEach((o) => {
      c.strokeStyle = K.alpha("#000", 0.3);
      c.lineWidth = 1.6;
      c.beginPath();
      c.moveTo(0, sy + o);
      c.lineTo(100, sy + o - 5);
      c.stroke();
      for (let s = 1; s < 100; s += 4.2) {
        const yy = sy + o - s * 0.05;
        c.strokeStyle = p[3];
        c.lineWidth = 0.85;
        c.lineCap = "round";
        c.beginPath();
        c.moveTo(s, yy + 0.3);
        c.lineTo(s + 2.7, yy - 0.55);
        c.stroke();
      }
    });
    c.fillStyle = K.alpha("#fff", 0.07);
    c.beginPath();
    c.ellipse(26, 24, 30, 10, -0.5, 0, 6.2832);
    c.fill();
    K.grain(c, k, 0.08);
  }],
  ["cardboard", "Corrugated", (c, k) => {
    const p = k.p(["#b98f5a", "#a67c48", "#d8b88a", "#6a4a28"]);
    K.bg(c, p[0]);
    for (let x = 0; x < 100; x += 2.6) {
      c.fillStyle = K.lin(c, x, 0, x + 2.6, 0, [[0, K.alpha(p[2], 0.35)], [0.5, K.alpha(p[1], 0.4)], [1, K.alpha(p[2], 0.35)]]);
      c.fillRect(x, 0, 2.6, 100);
    }
    for (let i = 0; i < 260; i++) {
      c.fillStyle = K.alpha(k.r() < 0.5 ? p[3] : p[2], 0.25);
      c.fillRect(k.r() * 100, k.r() * 100, 0.3 + k.r() * 2.4, 0.22);
    }
    // Torn at the bottom: the liner is gone and the flutes show end-on.
    const ty = 78 + k.s(6), n = K.noise("tear");
    c.fillStyle = K.mix(p[1], "#000", 0.25);
    c.beginPath();
    c.moveTo(0, 101);
    for (let t = 0; t <= 100; t++) c.lineTo(t, ty + K.fbm(n, t * 0.12, 3) * 9);
    c.lineTo(100, 101);
    c.fill();
    c.strokeStyle = p[2];
    c.lineWidth = 0.9;
    c.beginPath();
    for (let w = 0; w <= 100; w += 0.5) c.lineTo(w, 95 + Math.sin(w * 1.2) * 3.2);
    c.stroke();
    c.fillStyle = K.alpha("#e8dcc0", 0.55);
    c.save();
    c.translate(50, 30 + k.s(6));
    c.rotate(-0.05 + k.s(0.06));
    c.fillRect(-60, -6, 120, 12);
    c.fillStyle = K.alpha("#fff", 0.2);
    c.fillRect(-60, -6, 120, 1.2);
    c.restore();
    K.grain(c, k, 0.1);
  }],
  ["concrete", "Board-Formed Concrete", (c, k) => {
    const p = k.p(["#9a9a96", "#b4b4ae", "#77777a", "#55514c"]);
    K.bg(c, p[0]);
    const f = field("concrete");
    for (let b = 0; b < 6; b++) {
      const y = b * 16.7;
      c.fillStyle = K.alpha(b % 2 ? "#fff" : "#000", 0.05 + k.r() * 0.06);
      c.fillRect(0, y, 100, 16.7);
      for (let g = 0; g < 26; g++) {
        c.fillStyle = K.alpha(k.r() < 0.5 ? p[1] : p[2], 0.28);
        c.fillRect(k.r() * 100 - 10, y + k.r() * 16.7, 10 + k.r() * 50, 0.2 + k.r() * 0.3);
      }
      c.fillStyle = K.alpha("#000", 0.28);
      c.fillRect(0, y, 100, 0.45);
      c.fillStyle = K.alpha("#fff", 0.2);
      c.fillRect(0, y + 0.45, 100, 0.3);
    }
    patches(c, k, f, 260, [p[2], p[1]], 1, 7, 0.14, 0.5, 0.05);
    for (let h = 0; h < 46; h++) K.circle(c, k.r() * 100, k.r() * 100, 0.2 + Math.pow(k.r(), 3) * 1.2, K.alpha("#2a2a2c", 0.6));
    // Tie holes from the formwork, and the rust that has wept from one of them.
    const wept = Math.floor(k.r() * 4 + (k.seeded ? k.v() * 4 : 0)) % 4;
    for (let t = 0; t < 4; t++) {
      const tx = 14 + t * 24, ty = 33.4;
      if (t === wept) {
        c.fillStyle = K.lin(c, 0, ty, 0, ty + 42, [[0, K.alpha("#8a4a20", 0.55)], [1, K.alpha("#8a4a20", 0)]]);
        c.fillRect(tx - 1.1, ty, 2.2, 42);
      }
      K.circle(c, tx, ty, 2.5, p[3]);
      K.circle(c, tx + 0.4, ty + 0.5, 1.9, "#2c2a28");
    }
    K.grain(c, k, 0.1);
  }],
  ["denim", "Selvedge Denim", (c, k) => {
    const p = k.p(["#1f3a6a", "#3a5f9a", "#12244a", "#e8882a", "#f1ece0"]);
    K.bg(c, p[0]);
    c.fillStyle = K.rad(c, 40 + k.s(14), 44 + k.s(10), 2, 50, [[0, K.alpha("#7fa0cc", 0.45)], [1, K.alpha("#7fa0cc", 0)]]);
    c.fillRect(0, 0, 100, 100);
    c.lineWidth = 0.42;
    for (let t = -100; t < 100; t += 0.95) {
      c.strokeStyle = K.alpha(p[2], 0.55);
      c.beginPath();
      c.moveTo(t, 100);
      c.lineTo(t + 100, 0);
      c.stroke();
    }
    for (let i = 0; i < 900; i++) {
      const x = k.r() * 100, y = k.r() * 100;
      c.fillStyle = K.alpha("#dfe8f4", 0.12 + k.r() * 0.3);
      c.fillRect(x, y, 0.3, 0.9 + k.r() * 1.6);
    }
    // The selvedge: the white edge with its red line, turned out along a felled seam.
    const sx = 72 + k.s(8);
    c.fillStyle = K.alpha("#000", 0.3);
    c.fillRect(sx - 0.6, 0, 0.6, 100);
    c.fillStyle = p[4];
    c.fillRect(sx, 0, 6, 100);
    c.fillStyle = "#c8281e";
    c.fillRect(sx + 2.6, 0, 0.8, 100);
    c.fillStyle = p[0];
    c.fillRect(sx + 6, 0, 30, 100);
    c.fillStyle = K.alpha("#000", 0.25);
    c.fillRect(sx + 6, 0, 0.6, 100);
    [sx - 4.6, sx - 2.2].forEach((lx) => {
      for (let s = 0; s < 100; s += 2.7) {
        c.fillStyle = p[3];
        c.fillRect(lx, s + 0.4, 0.75, 1.8);
      }
    });
    K.grain(c, k, 0.12);
  }],
  ["patina", "Copper Roof", (c, k) => {
    const p = k.p(["#a8552c", "#d07a45", "#3fae9a", "#8fd8c4", "#1f6a60"]);
    c.fillStyle = K.lin(c, 0, 0, 100, 100, [[0, p[1]], [1, p[0]]]);
    c.fillRect(0, 0, 100, 100);
    const f = field("patina" + (k.seeded ? Math.floor(k.v() * 99) : ""));
    patches(c, k, f, 1500, [p[2], p[3], p[4]], 0.6, 6, 0.5, 0.42, 0.035);
    for (let i = 0; i < 40; i++) {
      const x = k.r() * 100, y = k.r() * 60;
      if (f(x * 0.035, y * 0.035) < 0.5) continue;
      c.fillStyle = K.lin(c, 0, y, 0, y + 30, [[0, K.alpha(p[3], 0.5)], [1, K.alpha(p[3], 0)]]);
      c.fillRect(x, y, 0.4 + k.r() * 0.9, 30);
    }
    // Standing seams between the sheets.
    [24, 62].forEach((base) => {
      const sx = base + k.s(4);
      c.fillStyle = K.alpha("#000", 0.35);
      c.fillRect(sx + 1.6, 0, 1.3, 100);
      c.fillStyle = K.alpha("#fff", 0.28);
      c.fillRect(sx, 0, 1.6, 100);
    });
    K.grain(c, k, 0.11);
  }],
  ["velvet", "Velvet", (c, k) => {
    const p = k.p(["#0f3a2c", "#2f8a66", "#061c16"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 5; i++) {
      c.fillStyle = K.lin(c, i * 26 - 20 + k.s(4), 0, i * 26 + 18, 60, [[0, K.alpha(p[2], 0.75)], [0.5, K.alpha(p[1], 0.4)], [1, K.alpha(p[2], 0)]]);
      c.fillRect(0, 0, 100, 100);
    }
    // Someone drew a finger across the pile: brushed the other way it throws the light back.
    const pts = [[14, 70 + k.s(8)], [34, 52], [52, 60], [70, 34 + k.s(8)], [88, 30]];
    [13, 9.5, 6].forEach((w) => {
      K.brush(c, pts, w, K.alpha("#6fd8a8", 0.11), k.r, (t) => 0.55 + 0.45 * Math.sin(t * 3.14), 0.4);
    });
    for (let j = 0; j < 1400; j++) {
      c.fillStyle = K.alpha(k.r() < 0.6 ? "#000" : "#9fe8c8", 0.1 + k.r() * 0.12);
      c.fillRect(k.r() * 100, k.r() * 100, 0.22, 0.5 + k.r() * 0.7);
    }
    K.vignette(c, 0.35);
    K.grain(c, k, 0.1);
  }],
  ["brass", "Hammered Brass", (c, k) => {
    const p = k.p(["#b88a2c", "#f6dc8a", "#6a4a12"]);
    c.fillStyle = K.lin(c, 0, 0, 100, 100, [[0, "#d8ac48"], [1, p[0]]]);
    c.fillRect(0, 0, 100, 100);
    for (let j = -1; j < 13; j++) for (let i = -1; i < 13; i++) {
      const x = i * 8.6 + (j % 2) * 4.3 + (k.r() - 0.5) * 3.4 + k.s(0.6), y = j * 8 + (k.r() - 0.5) * 3.4, r = 3.6 + k.r() * 2.2;
      // Each blow leaves a shallow dish: dark on the side facing the light, bright on the far rim.
      c.fillStyle = K.lin(c, x - r * 0.7, y - r * 0.7, x + r * 0.7, y + r * 0.7, [[0, K.alpha(p[2], 0.5)], [0.5, K.alpha(p[0], 0.1)], [1, K.alpha(p[1], 0.6)]]);
      K.circle(c, x, y, r * 1.12);
      c.fill();
    }
    K.vignette(c, 0.25, "#3a2408");
    K.grain(c, k, 0.07);
  }],
  ["lacquer", "Lacquer", (c, k) => {
    const p = k.p(["#0c0c10", "#3a3a48", "#c8452c", "#f1e8d0"]);
    K.bg(c, p[0]);
    const cx = 8 + k.s(6), cy = 96 + k.s(4);
    for (let r = 26; r < 140; r += 0.75) {
      c.strokeStyle = K.alpha("#fff", 0.03 + k.r() * 0.07);
      c.lineWidth = 0.22;
      c.beginPath();
      c.arc(cx, cy, r, 0, 6.2832);
      c.stroke();
    }
    // The gaps between tracks are smooth, so they read as darker, wider rings.
    [44, 61, 83, 97, 118].forEach((g) => {
      c.strokeStyle = K.alpha("#000", 0.75);
      c.lineWidth = 1.3;
      c.beginPath();
      c.arc(cx, cy, g, 0, 6.2832);
      c.stroke();
    });
    c.save();
    c.globalCompositeOperation = "lighter";
    [[-0.95, 0.2, 0.5], [-0.42, 0.07, 0.3]].forEach((w) => {
      for (let s = 0; s < 12; s++) {
        const a0 = w[0] - w[1] * (1 - s / 12), a1 = w[0] + w[1] * (1 - s / 12);
        c.beginPath();
        c.moveTo(cx, cy);
        c.arc(cx, cy, 150, a0, a1);
        c.closePath();
        c.fillStyle = K.alpha("#dfe6ff", 0.035 * w[2] * 2);
        c.fill();
      }
    });
    c.restore();
    K.circle(c, cx, cy, 25, p[2]);
    K.circle(c, cx, cy, 24, K.mix(p[2], "#000", 0.12));
    K.circle(c, cx, cy, 2.2, p[0]);
    c.strokeStyle = K.alpha(p[3], 0.7);
    c.lineWidth = 0.4;
    c.beginPath();
    c.arc(cx, cy, 20, 0, 6.2832);
    c.stroke();
    K.grain(c, k, 0.08);
  }],
  ["plywood", "Plywood Edge", (c, k) => {
    const p = k.p(["#e2c690", "#8a6238", "#c9a468", "#f0dcae"]);
    K.bg(c, p[3]);
    const n = K.noise("ply" + (k.seeded ? k.v() : "")), top = 34 + k.s(8);
    for (let x = 0; x < 100; x += 0.7) {
      c.strokeStyle = K.alpha(p[1], 0.1 + K.fbm(n, x * 0.3, 2) * 0.3);
      c.lineWidth = 0.3;
      c.beginPath();
      for (let y = 0; y <= top; y += 3) c.lineTo(x + (K.fbm(n, y * 0.05 + x * 0.04, 2) - 0.5) * 12, y);
      c.stroke();
    }
    const plies = 9, h = (100 - top) / plies;
    for (let i = 0; i < plies; i++) {
      const y0 = top + i * h;
      c.fillStyle = i % 2 ? p[1] : p[0];
      c.fillRect(0, y0, 100, h + 0.2);
      for (let g = 0; g < 70; g++) {
        c.fillStyle = K.alpha(i % 2 ? "#3a2410" : p[2], 0.5);
        if (i % 2) c.fillRect(k.r() * 100, y0 + k.r() * h, 0.3 + k.r() * 0.6, 0.3 + k.r() * 0.5);
        else c.fillRect(k.r() * 100, y0 + k.r() * h, 3 + k.r() * 14, 0.2);
      }
      c.fillStyle = K.alpha("#2a1808", 0.5);
      c.fillRect(0, y0, 100, 0.3);
    }
    // A void in one inner ply, the kind a cheap sheet hides.
    c.fillStyle = "#1c1008";
    c.beginPath();
    c.ellipse(64 + k.s(20), top + h * 3.5, 5, h * 0.36, 0, 0, 6.2832);
    c.fill();
    c.fillStyle = K.alpha("#fff", 0.3);
    c.fillRect(0, top - 0.5, 100, 0.5);
    K.grain(c, k, 0.09);
  }],
  ["cork", "Cork Board", (c, k) => {
    const p = k.p(["#c08a52", "#8a5a2e", "#e0b47c", "#5a3618"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 1300; i++) {
      const x = k.r() * 100, y = k.r() * 100, s = 0.4 + Math.pow(k.r(), 2) * 2.2, t = k.r();
      c.fillStyle = K.alpha(t < 0.45 ? p[1] : t < 0.8 ? p[2] : p[3], 0.3 + k.r() * 0.45);
      c.beginPath();
      c.ellipse(x, y, s, s * (0.5 + k.r() * 0.5), k.r() * 3.14, 0, 6.2832);
      c.fill();
    }
    // Old pin holes, and one pin still in.
    for (let h = 0; h < 12; h++) K.circle(c, 10 + k.r() * 80, 10 + k.r() * 80, 0.45, "#2a1608");
    const px = 62 + k.s(16), py = 34 + k.s(14);
    c.fillStyle = K.alpha("#000", 0.3);
    c.beginPath();
    c.ellipse(px + 4, py + 5, 5.2, 2.6, 0.7, 0, 6.2832);
    c.fill();
    K.circle(c, px, py, 4.6, "#c8281e");
    K.circle(c, px - 1.3, py - 1.5, 1.5, K.alpha("#fff", 0.55));
    K.grain(c, k, 0.1);
  }],
]);
