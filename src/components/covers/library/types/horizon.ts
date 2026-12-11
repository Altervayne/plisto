/*
 * Horizons: weather and land on colour film, one named hour each.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

function sky(c: Ctx, stops: [number, string][], y0?: number, y1?: number): void { c.fillStyle = K.lin(c, 0, y0 || 0, 0, y1 == null ? 100 : y1, stops); c.fillRect(-1, -1, 102, 102); }

function ridge(c: Ctx, n: (x: number) => number, base: number, amp: number, freq: number, off: number, col: string, oct?: number): void {
  c.beginPath(); c.moveTo(-1, 101);
  for (let x = -1; x <= 101; x += 1) c.lineTo(x, base - K.fbm(n, x * freq + off, oct || 4) * amp);
  c.lineTo(101, 101); c.closePath(); c.fillStyle = col; c.fill();
}

function film(c: Ctx, k: CoverContext, g?: number): void { K.vignette(c, 0.22); K.grain(c, k, g || 0.13); }

export const horizon = K.defineType("horizon", [
  ["bluehour", "Blue Hour", (c, k) => {
    const p = k.p(["#0b1436", "#27418f", "#c98aa6", "#f6d7a8"]), hz = 58 + k.s(6), mx = 66 + k.s(14);
    sky(c, [[0, p[0]], [0.42, p[1]], [0.56, p[2]], [0.6, p[3]]], 0, 100);
    K.circle(c, mx, 22, 4.2, "#f4f0e2");
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, K.mix(p[1], p[0], 0.3)], [1, "#060b20"]]); c.fillRect(0, hz, 100, 100 - hz);
    for (let i = 0; i < 70; i++) {
      const y = hz + 1 + Math.pow(k.r(), 1.4) * (99 - hz), w = (1.5 + k.r() * 6) * (0.4 + (y - hz) / 40);
      c.fillStyle = K.alpha("#f4e6c8", 0.25 + k.r() * 0.5); c.fillRect(mx - w / 2 + (k.r() - 0.5) * (y - hz) * 0.5, y, w, 0.45 + (y - hz) * 0.012);
    }
    film(c, k);
  }],
  ["dunes", "Erg", (c, k) => {
    const p = k.p(["#f3c9a0", "#e79a55", "#c2622c", "#6e2f1c", "#3e1a14"]);
    sky(c, [[0, "#d98f6a"], [0.5, p[0]]], 0, 60);
    K.circle(c, 24 + k.s(10), 20, 7, "#fff1d8");
    const n = K.noise("erg" + (k.seeded ? k.v() : ""));
    for (let i = 0; i < 4; i++) {
      const base = 44 + i * 17, off = i * 7.3;
      // The lit face, then the slip face in shadow hanging under each crest.
      c.beginPath(); c.moveTo(-1, 101);
      for (let x = -1; x <= 101; x++) c.lineTo(x, base - Math.sin(x * 0.05 + off) * 7 - K.fbm(n, x * 0.02 + off, 2) * 12);
      c.lineTo(101, 101); c.closePath(); c.fillStyle = p[1 + (i > 1 ? 1 : 0)]; c.fill();
      c.beginPath();
      for (let x = -1; x <= 101; x++) c.lineTo(x, base - Math.sin(x * 0.05 + off) * 7 - K.fbm(n, x * 0.02 + off, 2) * 12);
      for (let x = 101; x >= -1; x--) c.lineTo(x, base - Math.sin(x * 0.05 + off) * 7 - K.fbm(n, x * 0.02 + off, 2) * 12 + 5 + Math.max(0, Math.cos(x * 0.05 + off)) * 15);
      c.closePath(); c.fillStyle = p[3 + (i > 1 ? 1 : 0)]; c.fill();
    }
    film(c, k);
  }],
  ["aurora", "Aurora", (c, k) => {
    const p = k.p(["#04101c", "#0b2a3a", "#3cf0a0", "#b46cf0"]);
    sky(c, [[0, p[0]], [1, p[1]]]);
    for (let s = 0; s < 60; s++) K.circle(c, k.r() * 100, k.r() * 70, 0.12 + k.r() * 0.22, K.alpha("#fff", 0.4 + k.r() * 0.5));
    const n = K.noise("aur" + (k.seeded ? k.v() : ""));
    c.save(); c.globalCompositeOperation = "lighter";
    for (let x = 0; x < 100; x += 0.7) {
      const f = K.fbm(n, x * 0.035, 3), top = 12 + f * 34 + Math.sin(x * 0.09) * 6, len = 20 + K.fbm(n, x * 0.2 + 50, 2) * 34, a = 0.05 + Math.pow(K.fbm(n, x * 0.11 + 9, 2), 2) * 0.42;
      c.fillStyle = K.lin(c, 0, top - 6, 0, top + len, [[0, K.alpha(p[3], 0)], [0.18, K.alpha(p[3], a * 0.7)], [0.42, K.alpha(p[2], a)], [1, K.alpha(p[2], 0)]]);
      c.fillRect(x, top - 6, 0.85, len + 6);
    }
    c.restore();
    const m = K.noise("aur-ridge");
    ridge(c, m, 86, 16, 0.05, 2, "#071019", 4);
    c.fillStyle = "#dfe9ee"; ridge(c, m, 97, 7, 0.03, 30, "#c9d6de", 2);
    film(c, k, 0.15);
  }],
  ["thunderhead", "Thunderhead", (c, k) => {
    const p = k.p(["#2d6fb5", "#8fc0e4", "#fff6e6", "#e9b98f", "#7a6a8c"]);
    sky(c, [[0, p[0]], [1, p[1]]]);
    const cx = 52 + k.s(8);
    // Shadowed body first, lit towers over it, the lamp at upper left.
    function puffs(col: string, dx: number, dy: number, shrink: number): void {
      const r = K.rng(77);
      c.fillStyle = col;
      for (let i = 0; i < 46; i++) {
        const t = r(), y = 82 - t * 62, spread = t > 0.82 ? 44 : 14 + (1 - t) * 20, x = cx + (r() - 0.5) * spread * 2, rad = (5 + r() * 8) * (t > 0.82 ? 0.75 : 1) * shrink;
        c.beginPath(); c.arc(x + dx, y + dy, rad, 0, 6.2832); c.fill();
      }
    }
    puffs(p[4], 2.5, 2.5, 1.05); puffs(p[3], 0.8, 0.8, 1); puffs(p[2], -1.6, -1.8, 0.84);
    c.fillStyle = K.lin(c, 0, 78, 0, 100, [[0, K.alpha("#2b3550", 0)], [0.3, "#2b3550"], [1, "#1a2136"]]); c.fillRect(0, 78, 100, 22);
    c.fillStyle = "#141a2a"; c.fillRect(0, 93, 100, 7);
    film(c, k);
  }],
  ["terraces", "Terraces", (c, k) => {
    const p = k.p(["#17402e", "#2f7d4a", "#8fc65a", "#d9e88a", "#f3f0c0"]);
    K.bg(c, p[0]);
    const n = K.noise("ter" + (k.seeded ? k.v() : ""));
    for (let i = 0; i < 13; i++) {
      const base = 4 + i * 8.2;
      c.beginPath(); c.moveTo(-1, 101);
      for (let x = -1; x <= 101; x++) c.lineTo(x, base + Math.sin(x * 0.045 + i * 0.5) * (4 + i * 0.7) + K.fbm(n, x * 0.03 + i * 3, 2) * 9 + (x - 50) * (i - 6) * 0.03);
      c.lineTo(101, 101); c.closePath();
      c.fillStyle = i % 3 === 1 ? K.mix("#9cc9d8", p[4], 0.3) : K.mix(p[1], p[3], (i * 5 % 7) / 7); c.fill();
      c.strokeStyle = p[0]; c.lineWidth = 0.7; c.stroke();
    }
    film(c, k);
  }],
  ["saltflat", "Salt Flat", (c, k) => {
    const p = k.p(["#f6c7d2", "#f8e6d0", "#9ab8e0", "#5a6ea8"]), hz = 50;
    sky(c, [[0, p[3]], [0.3, p[2]], [0.47, p[1]], [0.5, "#fff"], [0.53, p[1]], [0.7, p[2]], [1, p[3]]]);
    const n = K.noise("salt");
    c.fillStyle = "#3a3f66";
    c.beginPath(); c.moveTo(0, hz);
    for (let x = 0; x <= 100; x++) c.lineTo(x, hz - K.fbm(n, x * 0.06, 3) * 5 * Math.sin(x / 100 * Math.PI));
    for (let x = 100; x >= 0; x--) c.lineTo(x, hz + K.fbm(n, x * 0.06, 3) * 5 * Math.sin(x / 100 * Math.PI));
    c.fill();
    const sx = 30 + k.s(14);
    K.circle(c, sx, hz - 13, 3.2, "#fff6e0"); K.circle(c, sx, hz + 13, 3.2, K.alpha("#fff6e0", 0.75));
    // One walker and the mirror under them give the flat its size.
    const wx = 70 + k.s(10);
    c.fillStyle = "#1c1d33"; c.fillRect(wx, hz - 3.4, 0.7, 3.4); c.fillStyle = K.alpha("#1c1d33", 0.55); c.fillRect(wx, hz, 0.7, 3.4);
    film(c, k, 0.11);
  }],
  ["furrows", "Furrows", (c, k) => {
    const p = k.p(["#e8b23a", "#b87a1e", "#5a3a12", "#3a5f9a", "#cfe0ee"]), hz = 44 + k.s(5), vx = 50 + k.s(22);
    sky(c, [[0, p[3]], [1, p[4]]], 0, hz);
    for (let i = 0; i < 9; i++) { const cy = 8 + k.r() * (hz - 16), cx2 = k.r() * 100; for (let j = 0; j < 5; j++) K.circle(c, cx2 + j * 3.4 + (k.r() - 0.5) * 2, cy + (k.r() - 0.5) * 2, 2.4 + k.r() * 2.2, K.alpha("#fff", 0.82)); }
    c.fillStyle = p[0]; c.fillRect(0, hz, 100, 100 - hz);
    for (let f = -14; f < 14; f++) K.poly(c, [[vx, hz], [vx + f * 13, 100], [vx + (f + 0.5) * 13, 100]], ((f % 2) + 2) % 2 ? p[1] : p[2]);
    c.fillStyle = K.lin(c, 0, hz, 0, hz + 14, [[0, K.alpha(p[0], 0.95)], [1, K.alpha(p[0], 0)]]); c.fillRect(0, hz, 100, 14);
    c.fillStyle = "#2c4a2a"; c.fillRect(0, hz - 1.1, 100, 1.3);
    for (let t = 0; t < 5; t++) K.circle(c, 12 + t * 3.1 + k.s(3), hz - 2.4, 1.9, "#2c4a2a");
    film(c, k);
  }],
  ["startrails", "Star Trails", (c, k) => {
    const p = k.p(["#050816", "#12224a", "#f2e2c0"]);
    sky(c, [[0, p[0]], [1, p[1]]]);
    const px = 62 + k.s(14), py = 30 + k.s(8), sweep = 0.5 + k.r() * 0.2;
    c.lineCap = "round";
    for (let i = 0; i < 130; i++) {
      const r = 2 + Math.pow(k.r(), 0.7) * 96, a = k.r() * 6.2832, tint = k.r();
      c.beginPath(); c.arc(px, py, r, a, a + sweep);
      c.strokeStyle = K.alpha(tint < 0.2 ? "#ffcf9a" : tint < 0.4 ? "#a9c8ff" : p[2], 0.25 + k.r() * 0.65);
      c.lineWidth = 0.14 + k.r() * 0.34; c.stroke();
    }
    const n = K.noise("pines");
    c.fillStyle = "#03050c"; c.beginPath(); c.moveTo(0, 100);
    for (let x = 0; x <= 100; x += 1.25) { const h = 12 + K.fbm(n, x * 0.08, 2) * 12 + (Math.floor(x / 1.25) % 2 ? 5 * k.r() : 0); c.lineTo(x, 100 - h); }
    c.lineTo(100, 100); c.fill();
    film(c, k, 0.16);
  }],
  ["fjord", "Fjord", (c, k) => {
    const p = k.p(["#cfd9dc", "#8ea3ac", "#4c626c", "#22323a", "#0f1a20"]), hz = 60;
    sky(c, [[0, "#9fb2ba"], [1, p[0]]], 0, hz);
    const n = K.noise("fj" + (k.seeded ? k.v() : ""));
    function wall(side: number, reach: number, col: string, off: number): void {
      [1, -1].forEach((m) => {
        c.beginPath(); c.moveTo(side ? 101 : -1, hz);
        for (let i = 0; i <= reach; i++) { const x = side ? 100 - i : i, t = i / reach, h = (1 - t * t) * (54 + off) * (0.6 + K.fbm(n, i * 0.09 + off, 3) * 0.6); c.lineTo(x, hz - h * m * (m < 0 ? 0.75 : 1)); }
        c.lineTo(side ? 100 - reach : reach, hz); c.closePath();
        c.fillStyle = m < 0 ? K.mix(col, p[4], 0.3) : col; c.fill();
      });
    }
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, p[0]], [1, p[2]]]); c.fillRect(0, hz, 100, 40);
    wall(0, 74, p[1], 3); wall(1, 70, p[2], 11); wall(0, 44, p[3], 20); wall(1, 34, p[4], 31);
    c.fillStyle = K.alpha("#e8eff0", 0.5); c.fillRect(0, hz - 0.3, 100, 0.6);
    for (let i = 0; i < 26; i++) { c.fillStyle = K.alpha("#e8eff0", 0.12 + k.r() * 0.2); c.fillRect(k.r() * 90, hz + 2 + k.r() * 38, 4 + k.r() * 14, 0.35); }
    film(c, k);
  }],
  ["mackerel", "Mackerel Sky", (c, k) => {
    const p = k.p(["#2b3d7a", "#8a6aa8", "#f08a6a", "#ffd9a0"]);
    sky(c, [[0, p[0]], [0.55, p[1]], [0.86, p[2]], [1, p[3]]]);
    // Rows of small cloud cells that shrink and tighten towards the horizon, lit from below.
    for (let row = 0; row < 15; row++) {
      const t = row / 14, y = 4 + Math.pow(t, 0.72) * 78, sz = 5.6 * (1 - t * 0.8), gap = sz * 2.5;
      for (let x = -gap + (row % 2) * gap * 0.5 + k.s(2); x < 100 + gap; x += gap) {
        const jx = (k.r() - 0.5) * sz * 0.9, jy = (k.r() - 0.5) * sz * 0.5;
        if (k.r() < 0.13) continue;
        c.fillStyle = K.mix("#fff0ea", p[2], 0.2 + t * 0.4);
        c.beginPath(); c.ellipse(x + jx, y + jy + sz * 0.16, sz, sz * 0.48, 0, 0, 6.2832); c.fill();
        c.fillStyle = K.mix(p[1], p[0], 0.35 - t * 0.3);
        c.beginPath(); c.ellipse(x + jx, y + jy - sz * 0.1, sz * 0.96, sz * 0.4, 0, 0, 6.2832); c.fill();
      }
    }
    c.fillStyle = "#1a1730"; c.fillRect(0, 93, 100, 7);
    for (let i = 0; i < 16; i++) c.fillRect(i * 6.6 + k.r() * 3, 93 - k.r() * 4.5, 2 + k.r() * 4, 6);
    film(c, k);
  }],
  ["atoll", "Atoll", (c, k) => {
    const p = k.p(["#0a3f78", "#0f6fa8", "#27b8c0", "#9fe8d8", "#f6eccb"]);
    K.bg(c, p[0]);
    const n = K.noise("atoll" + (k.seeded ? k.v() : "")), cx = 50 + k.s(6), cy = 50 + k.s(6);
    function ring(r: number, wob: number, col: string): void {
      c.beginPath();
      for (let a = 0; a <= 6.3; a += 0.05) { const rr = r * (0.8 + K.fbm(n, Math.cos(a) * 1.6 + 5, 3) * 0.25 + K.fbm(n, Math.sin(a) * 1.6 + 30, 3) * 0.25) + wob; c.lineTo(cx + Math.cos(a) * rr * 1.08, cy + Math.sin(a) * rr * 0.92); }
      c.closePath(); c.fillStyle = col; c.fill();
    }
    ring(44, 0, p[1]); ring(38, 0, p[2]); ring(34, 0, p[4]); ring(31, 0, p[3]); ring(26, 0, p[2]); ring(19, 0, p[1]);
    for (let i = 0; i < 12; i++) { const a = k.r() * 6.28, d = 6 + k.r() * 12; K.circle(c, cx + Math.cos(a) * d, cy + Math.sin(a) * d, 0.8 + k.r() * 1.6, K.alpha(p[3], 0.7)); }
    // Surf line on the windward side only.
    c.strokeStyle = K.alpha("#fff", 0.8); c.lineWidth = 0.6; c.beginPath(); c.arc(cx, cy, 43, 2.4, 4.6); c.stroke();
    film(c, k);
  }],
  ["rainfront", "Rain Front", (c, k) => {
    const p = k.p(["#2a2f3c", "#5a6472", "#c9c2a8", "#e9d9a0", "#6f7a3a"]), hz = 80;
    sky(c, [[0, p[0]], [0.36, p[1]], [0.4, p[2]], [0.8, p[3]]]);
    const n = K.noise("rain");
    c.fillStyle = p[0]; c.beginPath(); c.moveTo(0, 0);
    for (let x = 0; x <= 100; x++) c.lineTo(x, 30 + K.fbm(n, x * 0.07, 3) * 14);
    c.lineTo(100, 0); c.fill();
    const from = 12 + k.s(8), to = 62 + k.s(10);
    for (let i = 0; i < 90; i++) {
      const rx = from + k.r() * (to - from), top = 32 + k.r() * 8;
      c.strokeStyle = K.alpha(p[0], 0.1 + k.r() * 0.28); c.lineWidth = 0.3 + k.r() * 0.9;
      c.beginPath(); c.moveTo(rx, top); c.lineTo(rx - 9, hz); c.stroke();
    }
    c.fillStyle = p[4]; c.fillRect(0, hz, 100, 20);
    c.fillStyle = K.mix(p[4], "#000", 0.35); c.fillRect(0, hz, 100, 1.2);
    K.line(c, 0, 92, 100, 86, K.alpha("#e8dcae", 0.8), 1.1);
    film(c, k);
  }],
  ["mesa", "Mesa", (c, k) => {
    const p = k.p(["#f5b46a", "#f08050", "#b8402c", "#6e1f22", "#33121a"]);
    sky(c, [[0, "#7a3a6a"], [0.4, p[1]], [0.72, p[0]], [1, "#ffe6b0"]], 0, 74);
    K.circle(c, 68 + k.s(12), 60, 9, "#fff0c8");
    function butte(x: number, w: number, h: number, col: string): void {
      const top = 74 - h;
      K.poly(c, [[x - w * 1.5, 76], [x - w * 0.62, top + h * 0.55], [x - w * 0.5, top + 1], [x - w * 0.44, top], [x + w * 0.46, top], [x + w * 0.52, top + h * 0.5], [x + w * 1.4, 76]], col);
    }
    butte(20, 9, 16, p[2]); butte(84 + k.s(4), 6, 22, p[2]); butte(48 + k.s(6), 15, 34, p[3]); butte(31, 3.2, 27, p[3]);
    c.fillStyle = p[4]; c.fillRect(0, 74, 100, 26);
    c.fillStyle = K.lin(c, 0, 74, 0, 100, [[0, p[3]], [1, p[4]]]); c.fillRect(0, 74, 100, 26);
    K.poly(c, [[44, 100], [50, 75], [51, 75], [62, 100]], K.alpha(p[0], 0.5));
    film(c, k);
  }]
]);
