/*
 * Gatefold: the airbrushed other worlds a seventies prog label wrapped round a double album.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

function sky(c: Ctx, stops: [number, string][]): void {
  c.fillStyle = K.lin(c, 0, 0, 0, 100, stops);
  c.fillRect(-1, -1, 102, 102);
}

function stars(c: Ctx, k: CoverContext, n: number, ymax: number): void {
  for (let i = 0; i < n; i++) {
    const s = Math.pow(k.r(), 4);
    K.circle(c, k.r() * 100, k.r() * ymax, 0.12 + s * 0.5, K.alpha("#fff", 0.35 + k.r() * 0.6));
  }
}

// An airbrushed ball: masked hard at the edge, sprayed soft inside, with the lamp high on the left.
function ball(c: Ctx, x: number, y: number, r: number, light: string, mid: string, dark: string): void {
  c.fillStyle = K.rad(c, x - r * 0.38, y - r * 0.42, r * 0.05, r * 1.25, [[0, light], [0.45, mid], [1, dark]]);
  K.circle(c, x, y, r);
  c.fill();
}

// A chromed ball shows the whole world bent round it: sky above, a dark horizon line, the ground below.
function chrome(c: Ctx, x: number, y: number, r: number, skyTop: string, skyLow: string, ground: string): void {
  c.save();
  K.circle(c, x, y, r);
  c.clip();
  c.fillStyle = K.lin(c, 0, y - r, 0, y + r, [[0, skyTop], [0.46, skyLow], [0.5, "#fff8ec"], [0.52, "#1a1020"], [0.6, ground], [1, K.mix(ground, "#000", 0.5)]]);
  c.fillRect(x - r, y - r, r * 2, r * 2);
  c.fillStyle = K.rad(c, x, y, r * 0.6, r, [[0, K.alpha("#000", 0)], [1, K.alpha("#000", 0.45)]]);
  c.fillRect(x - r, y - r, r * 2, r * 2);
  c.restore();
  K.glow(c, x - r * 0.4, y - r * 0.48, r * 0.3, "#ffffff", 0.95);
}

// A chequered plain running to the horizon at hz.
function checker(c: Ctx, hz: number, a: string, b: string, vx: number): void {
  c.fillStyle = a;
  c.fillRect(0, hz, 100, 100 - hz);
  for (let row = 0; row < 12; row++) {
    const y0 = hz + (100 - hz) * Math.pow(row / 12, 2.2), y1 = hz + (100 - hz) * Math.pow((row + 1) / 12, 2.2);
    for (let i = -14; i < 14; i++) {
      if ((i + row + 40) % 2) continue;
      const s0 = (y0 - hz) / (100 - hz) * 3.4 + 0.02, s1 = (y1 - hz) / (100 - hz) * 3.4 + 0.02;
      K.poly(c, [[vx + i * 14 * s0, y0], [vx + (i + 1) * 14 * s0, y0], [vx + (i + 1) * 14 * s1, y1], [vx + i * 14 * s1, y1]], b);
    }
  }
  c.fillStyle = K.lin(c, 0, hz, 0, hz + 16, [[0, K.alpha(a, 0.9)], [1, K.alpha(a, 0)]]);
  c.fillRect(0, hz, 100, 16);
}

function spray(c: Ctx, k: CoverContext): void {
  K.vignette(c, 0.3);
  K.grain(c, k, 0.14);
}

export const gatefold = K.defineType("gatefold", [
  ["chromeball", "Chrome Sphere", (c, k) => {
    const p = k.p(["#2a1a5a", "#e8508a", "#ffb060", "#3a2a6a", "#f0e0c8"]), hz = 62, x = 50 + k.s(12), y = 40 + k.s(5);
    sky(c, [[0, p[0]], [0.4, p[1]], [0.62, p[2]]]);
    checker(c, hz, p[3], p[4], 50 + k.s(20));
    c.fillStyle = K.alpha("#000", 0.4);
    c.beginPath();
    c.ellipse(x + 3, 84, 17, 3.6, 0, 0, 6.2832);
    c.fill();
    chrome(c, x, y, 21, p[0], p[1], p[3]);
    spray(c, k);
  }],
  ["ringed", "Ringed Giant", (c, k) => {
    const p = k.p(["#06081c", "#1a2a5a", "#f0c890", "#c8683a", "#5a2a3a", "#2ad0c0"]);
    sky(c, [[0, p[0]], [1, p[1]]]);
    stars(c, k, 110, 100);
    const x = 56 + k.s(8), y = 46 + k.s(5), r = 27, tilt = -0.36 + k.s(0.2);
    function ring(front: boolean): void {
      c.save();
      c.translate(x, y);
      c.rotate(tilt);
      c.scale(1, 0.26);
      const bands: [number, string, number, number][] = [[49, p[2], 0.75, 3.4], [44, p[3], 0.6, 2.4], [39.6, p[5], 0.55, 1.6], [36, p[2], 0.35, 1.2]];
      bands.forEach((g) => {
        c.strokeStyle = K.alpha(g[1], g[2]);
        c.lineWidth = g[3];
        c.beginPath();
        c.arc(0, 0, g[0], front ? 0 : Math.PI, front ? Math.PI : 6.2832);
        c.stroke();
      });
      c.restore();
    }
    ring(false);
    ball(c, x, y, r, "#ffe8c0", p[3], p[4]);
    c.save();
    K.circle(c, x, y, r);
    c.clip();
    c.translate(x, y);
    c.rotate(tilt);
    for (let b = -5; b < 6; b++) {
      c.fillStyle = K.alpha(b % 2 ? "#fff0d0" : "#5a2030", 0.14);
      c.fillRect(-r, b * 5.2 + k.r() * 2, r * 2, 2 + k.r() * 2.4);
    }
    c.restore();
    ring(true);
    const n = K.noise("ringed-ground");
    c.fillStyle = "#04050e";
    c.beginPath();
    c.moveTo(0, 100);
    for (let q = 0; q <= 100; q += 2) c.lineTo(q, 92 - K.fbm(n, q * 0.06, 3) * 12);
    c.lineTo(100, 100);
    c.fill();
    spray(c, k);
  }],
  ["monolith", "Two Suns", (c, k) => {
    const p = k.p(["#3a1a4a", "#e8683a", "#ffd080", "#b8582a", "#5a2418"]), hz = 66;
    sky(c, [[0, p[0]], [0.45, p[1]], [0.66, p[2]]]);
    K.glow(c, 24, hz - 6, 30, "#fff4d0", 0.7);
    K.circle(c, 24 + k.s(4), hz - 7, 6, "#fff8e0");
    K.circle(c, 38 + k.s(4), hz - 15, 2.6, "#ffe0b0");
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, p[3]], [1, p[4]]]);
    c.fillRect(0, hz, 100, 34);
    const x = 62 + k.s(8);
    // A slab stood on the plain, edge to the suns: one face blazing, one in shadow, a shadow thrown long.
    K.poly(c, [[x + 6, 90], [x + 14, 90], [100 + 30, 98], [100 + 30, 104]], K.alpha("#1a0a10", 0.5));
    K.poly(c, [[x, 16], [x + 11, 14], [x + 11, 90], [x, 92]], "#140c1a");
    K.poly(c, [[x, 16], [x - 3.4, 15], [x - 3.4, 91], [x, 92]], K.lin(c, 0, 16, 0, 92, [[0, "#ffe0a0"], [1, p[1]]]));
    c.fillStyle = K.lin(c, 0, 16, 0, 92, [[0, K.alpha(p[1], 0.35)], [0.5, K.alpha(p[1], 0)]]);
    c.fillRect(x, 14, 11, 78);
    spray(c, k);
  }],
  ["stairs", "Stair to the Door", (c, k) => {
    const p = k.p(["#12204a", "#5a4a9a", "#f0a0b0", "#f6ecd8"]);
    sky(c, [[0, p[0]], [0.6, p[1]], [1, p[2]]]);
    stars(c, k, 50, 46);
    for (let cl = 0; cl < 22; cl++) {
      const cx = k.r() * 110 - 5, cy = 72 + k.r() * 30;
      ball(c, cx, cy, 6 + k.r() * 9, "#fff6f0", "#e8b0c0", "#8a6aa8");
    }
    const dx = 66 + k.s(8), dy = 22;
    K.glow(c, dx, dy + 8, 26, "#fff2c0", 0.6);
    c.fillStyle = "#fff6d8";
    c.fillRect(dx - 5, dy, 10, 17);
    c.fillStyle = p[0];
    c.fillRect(dx - 6.2, dy - 1.2, 1.2, 18.2);
    c.fillRect(dx + 5, dy - 1.2, 1.2, 18.2);
    c.fillRect(dx - 6.2, dy - 1.2, 12.4, 1.2);
    for (let s = 0; s < 13; s++) {
      const t = s / 12, x = dx - 5 - t * 30 + Math.sin(t * 3) * 6, y = dy + 17 + t * 60, w = 10 + t * 16;
      c.fillStyle = p[3];
      c.fillRect(x, y, w, 2.4 + t * 1.6);
      c.fillStyle = K.alpha(p[0], 0.55);
      c.fillRect(x, y + 2.4 + t * 1.6, w, 2.2 + t * 1.6);
    }
    spray(c, k);
  }],
  ["rainbow", "Rainbow Road", (c, k) => {
    const p = k.p(["#0a1838", "#2a5a8a", "#f0d0a0"]), bands = ["#e8384a", "#f08a2a", "#f6d83a", "#4ab85a", "#3a8ae0", "#6a4ac8"];
    sky(c, [[0, p[0]], [0.7, p[1]], [1, p[2]]]);
    stars(c, k, 70, 60);
    const cx = 22 + k.s(10), cy = 100;
    bands.forEach((col, i) => {
      c.strokeStyle = col;
      c.lineWidth = 4.2;
      c.beginPath();
      c.arc(cx, cy, 72 - i * 4.1, Math.PI, 0);
      c.stroke();
    });
    c.strokeStyle = K.alpha("#fff", 0.25);
    c.lineWidth = 1;
    c.beginPath();
    c.arc(cx, cy, 73.6, Math.PI, 0);
    c.stroke();
    // It comes down on a small rock adrift in the sky.
    const ix = cx + 61, iy = 92;
    K.poly(c, [[ix - 22, iy - 4], [ix + 16, iy - 4], [ix + 6, iy + 12], [ix - 4, iy + 20], [ix - 12, iy + 9]], "#3a2a4a");
    c.beginPath();
    c.ellipse(ix - 3, iy - 4, 20, 4.4, 0, 0, 6.2832);
    c.fillStyle = "#5ab86a";
    c.fill();
    ball(c, 82 + k.s(6), 20, 7, "#fff8e0", "#e8d8b0", "#8a7a8a");
    spray(c, k);
  }],
  ["crystal", "Crystal Range", (c, k) => {
    const p = k.p(["#1a0a3a", "#6a2a8a", "#f08aa8", "#5ae0e8", "#e8f8ff", "#1a6a9a"]);
    sky(c, [[0, p[0]], [0.6, p[1]], [1, p[2]]]);
    stars(c, k, 60, 50);
    K.circle(c, 22 + k.s(8), 24, 9, "#fff0e0");
    const spires = [[18, 44, 9], [34, 58, 7], [50, 78, 12], [66, 52, 8], [80, 64, 10], [92, 40, 7], [6, 30, 7]];
    spires.forEach((s) => {
      const x = s[0] + k.s(2), h = s[1], w = s[2], top = 100 - h;
      // Each spire is cut in three faces: one lit, one in its own colour, one turned away.
      K.poly(c, [[x - w, 100], [x - w * 0.8, top + h * 0.16], [x, top], [x, 100]], K.lin(c, 0, top, 0, 100, [[0, p[4]], [1, p[3]]]));
      K.poly(c, [[x, top], [x + w * 0.7, top + h * 0.2], [x + w, 100], [x, 100]], K.lin(c, 0, top, 0, 100, [[0, p[3]], [1, p[5]]]));
      K.poly(c, [[x, top], [x + w * 0.24, top + h * 0.24], [x + w * 0.2, 100], [x, 100]], K.alpha("#fff", 0.28));
    });
    c.fillStyle = K.lin(c, 0, 84, 0, 100, [[0, K.alpha(p[0], 0)], [1, K.alpha(p[0], 0.85)]]);
    c.fillRect(0, 84, 100, 16);
    spray(c, k);
  }],
  ["egg", "The Egg", (c, k) => {
    const p = k.p(["#0c2a3a", "#2a8a8a", "#f6e0a8", "#c89a5a", "#6a4a2a"]), hz = 70;
    sky(c, [[0, p[0]], [0.7, p[1]], [0.72, p[2]]]);
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, p[3]], [1, p[4]]]);
    c.fillRect(0, hz, 100, 30);
    for (let m = 0; m < 3; m++) ball(c, 14 + m * 11 + k.s(2), 14 + m * 4, 2 + m * 1.4, "#fff", "#c8d8d8", "#4a6a70");
    const x = 54 + k.s(8), y = 50;
    c.fillStyle = K.alpha("#000", 0.35);
    c.beginPath();
    c.ellipse(x + 8, 84, 26, 4.4, 0, 0, 6.2832);
    c.fill();
    c.save();
    c.translate(x, y);
    c.beginPath();
    c.moveTo(0, -36);
    c.bezierCurveTo(21, -36, 27, 2, 27, 12);
    c.bezierCurveTo(27, 28, 15, 36, 0, 36);
    c.bezierCurveTo(-15, 36, -27, 28, -27, 12);
    c.bezierCurveTo(-27, 2, -21, -36, 0, -36);
    c.closePath();
    c.fillStyle = K.rad(c, -9, -14, 2, 46, [[0, "#fffaf0"], [0.5, "#e8d8c0"], [1, "#7a6a70"]]);
    c.fill();
    // It has begun to hatch: light, not a bird, is coming out of the crack.
    c.strokeStyle = "#fff8c0";
    c.lineWidth = 1.1;
    c.lineJoin = "miter";
    c.beginPath();
    c.moveTo(-3, -30);
    c.lineTo(3, -19);
    c.lineTo(-4, -11);
    c.lineTo(5, -1);
    c.lineTo(-1, 8);
    c.stroke();
    c.restore();
    c.save();
    c.globalCompositeOperation = "lighter";
    K.glow(c, x, y - 12, 22, "#fff2a0", 0.6);
    c.restore();
    spray(c, k);
  }],
  ["islands", "Falling Water", (c, k) => {
    const p = k.p(["#f0b8a0", "#8ac8e0", "#3a78b8", "#4a3a4a", "#5aa85a", "#e8f8ff"]);
    sky(c, [[0, p[2]], [0.6, p[1]], [1, p[0]]]);
    for (let cl = 0; cl < 12; cl++) ball(c, k.r() * 110 - 5, 84 + k.r() * 20, 7 + k.r() * 8, "#fff", "#f0d0d0", "#a890b0");
    [[30, 36, 20], [70, 60, 14], [84, 24, 8]].forEach((isl) => {
      const x = isl[0] + k.s(4), y = isl[1] + k.s(3), w = isl[2];
      c.fillStyle = K.lin(c, 0, y, 0, y + 40, [[0, K.alpha(p[5], 0.95)], [1, K.alpha(p[5], 0)]]);
      c.fillRect(x + w * 0.3, y, w * 0.16, 44);
      K.poly(c, [[x - w, y], [x + w, y], [x + w * 0.5, y + w * 0.6], [x + w * 0.1, y + w * 1.3], [x - w * 0.4, y + w * 0.7]], K.lin(c, x - w, 0, x + w, 0, [[0, "#7a5a6a"], [1, p[3]]]));
      c.beginPath();
      c.ellipse(x, y, w, w * 0.2, 0, 0, 6.2832);
      c.fillStyle = p[4];
      c.fill();
      for (let t = 0; t < 3; t++) {
        const tx = x - w * 0.5 + t * w * 0.34;
        c.fillStyle = "#3a2a2a";
        c.fillRect(tx - 0.3, y - w * 0.3, 0.6, w * 0.3);
        ball(c, tx, y - w * 0.36, w * 0.15, "#a8e88a", "#3a8a4a", "#1a4a2a");
      }
    });
    spray(c, k);
  }],
  ["eye", "Watcher", (c, k) => {
    const p = k.p(["#1a0a2a", "#8a1a4a", "#f08a2a", "#ffe08a", "#0a3a4a"]), hz = 60;
    sky(c, [[0, p[0]], [0.4, p[1]], [0.6, p[2]]]);
    const x = 50 + k.s(6), y = 38 + k.s(4);
    for (let i = 0; i < 24; i++) {
      c.save();
      c.translate(x, y);
      c.rotate(i * 0.2618);
      K.poly(c, [[20, -1.6], [70, 0], [20, 1.6]], K.alpha(p[3], i % 2 ? 0.5 : 0.22));
      c.restore();
    }
    const rings: [number, string][] = [[19, p[3]], [15.4, "#fff8e8"], [11, "#2a9aa8"], [10, "#167a8a"], [5, "#0a0a14"]];
    rings.forEach((rg) => {
      K.circle(c, x, y, rg[0], rg[1]);
    });
    for (let s = 0; s < 30; s++) {
      const a = s * 0.209;
      K.line(c, x + Math.cos(a) * 5.4, y + Math.sin(a) * 5.4, x + Math.cos(a) * 10.6, y + Math.sin(a) * 10.6, K.alpha("#0a3a4a", 0.5), 0.3);
    }
    K.circle(c, x - 2, y - 2.2, 1.5, "#fff");
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, p[4]], [1, "#04141c"]]);
    c.fillRect(0, hz, 100, 40);
    for (let w = 0; w < 44; w++) {
      const wy = hz + 1 + Math.pow(k.r(), 1.3) * 38, ww = (2 + k.r() * 9) * (0.4 + (wy - hz) / 30);
      c.fillStyle = K.alpha(p[3], 0.2 + k.r() * 0.4);
      c.fillRect(x - ww / 2 + (k.r() - 0.5) * (wy - hz) * 0.7, wy, ww, 0.5);
    }
    spray(c, k);
  }],
  ["pyramids", "Three Moons", (c, k) => {
    const p = k.p(["#0a1430", "#3a2a6a", "#e8a070", "#f6d8a0", "#a8683a", "#3a1a2a"]), hz = 72;
    sky(c, [[0, p[0]], [0.6, p[1]], [0.72, p[2]]]);
    stars(c, k, 80, 52);
    for (let m = 0; m < 3; m++) {
      const mx = 26 + m * 24 + k.s(2), my = 22 - Math.sin(m * 1.57) * 6;
      ball(c, mx, my, 5.4, "#fffaf0", "#d8d0c8", "#6a6078");
      c.save();
      K.circle(c, mx, my, 5.6);
      c.clip();
      K.circle(c, mx + (m - 1) * 6.4 + (m === 1 ? 20 : 0), my, 5.8, K.alpha(p[0], 0.92));
      c.restore();
    }
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, p[4]], [1, p[5]]]);
    c.fillRect(0, hz, 100, 28);
    [[26, 22, 0.8], [76, 18, 0.7], [52, 34, 1]].forEach((py) => {
      const x = py[0] + k.s(3), h = py[1], top = hz + 4 - h;
      K.poly(c, [[x, top], [x + h * 0.95, hz + 4], [x + h * 0.2, hz + 7]], K.mix(p[5], p[4], 0.3));
      K.poly(c, [[x, top], [x + h * 0.2, hz + 7], [x - h * 0.9, hz + 4]], K.lin(c, 0, top, 0, hz + 6, [[0, p[3]], [1, p[2]]]));
    });
    spray(c, k);
  }],
  ["portal", "Arches", (c, k) => {
    const cols = k.p(["#f6d83a", "#f08a2a", "#e8384a", "#b82a8a", "#5a2a9a", "#2a3a9a"]);
    K.bg(c, "#06071a");
    const cx = 50 + k.s(10), base = 100;
    // Arch inside arch, each one a step further off, to a doorway full of stars.
    for (let i = 0; i < 6; i++) {
      const w = 48 - i * 6.4, h = 86 - i * 11;
      c.beginPath();
      c.moveTo(cx - w, base);
      c.lineTo(cx - w, base - h + w);
      c.arc(cx, base - h + w, w, Math.PI, 0);
      c.lineTo(cx + w, base);
      c.closePath();
      c.fillStyle = K.lin(c, cx - w, 0, cx + w, 0, [[0, K.mix(cols[i], "#000", 0.35)], [0.5, cols[i]], [1, K.mix(cols[i], "#000", 0.5)]]);
      c.fill();
    }
    const w2 = 9.6, h2 = 20;
    c.save();
    c.beginPath();
    c.moveTo(cx - w2, base);
    c.lineTo(cx - w2, base - h2 + w2);
    c.arc(cx, base - h2 + w2, w2, Math.PI, 0);
    c.lineTo(cx + w2, base);
    c.closePath();
    c.fillStyle = "#04061a";
    c.fill();
    c.clip();
    for (let s = 0; s < 26; s++) K.circle(c, cx - 10 + k.r() * 20, 78 + k.r() * 22, 0.15 + k.r() * 0.3, "#fff");
    c.restore();
    c.fillStyle = K.lin(c, 0, 86, 0, 100, [[0, K.alpha("#000", 0)], [1, K.alpha("#000", 0.6)]]);
    c.fillRect(0, 86, 100, 14);
    spray(c, k);
  }],
  ["skyship", "Cloud Schooner", (c, k) => {
    const p = k.p(["#1a2a5a", "#7a5a9a", "#f0a888", "#fff4e0", "#2a1a2a"]);
    sky(c, [[0, p[0]], [0.55, p[1]], [1, p[2]]]);
    stars(c, k, 60, 40);
    ball(c, 76 + k.s(8), 24 + k.s(4), 13, "#fffaf0", "#f0e0c8", "#a898a8");
    const x = 40 + k.s(8), y = 58 + k.s(4);
    K.poly(c, [[x - 20, y], [x + 22, y], [x + 16, y + 8], [x - 14, y + 8]], p[4]);
    K.poly(c, [[x + 22, y], [x + 31, y - 4], [x + 22, y + 2]], p[4]);
    [[-10, 26], [2, 32], [13, 24]].forEach((m, i) => {
      c.fillStyle = p[4];
      c.fillRect(x + m[0] - 0.4, y - m[1], 0.8, m[1]);
      c.beginPath();
      c.moveTo(x + m[0] + 0.6, y - m[1] + 1);
      c.quadraticCurveTo(x + m[0] + 11, y - m[1] * 0.6, x + m[0] + 0.6, y - 3);
      c.closePath();
      c.fillStyle = i === 1 ? p[3] : "#f0d8c8";
      c.fill();
    });
    for (let cl = 0; cl < 20; cl++) ball(c, k.r() * 110 - 5, 70 + Math.pow(k.r(), 0.6) * 34, 6 + k.r() * 9, "#fff6f0", "#f0b8b0", "#8a6a9a");
    spray(c, k);
  }],
  ["hourglass", "Last Hour", (c, k) => {
    const p = k.p(["#2a0a1a", "#a83a2a", "#f0b050", "#e8d8a8", "#6a2a1a"]), hz = 74;
    sky(c, [[0, p[0]], [0.6, p[1]], [0.74, p[2]]]);
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, "#c8884a"], [1, p[4]]]);
    c.fillRect(0, hz, 100, 26);
    const x = 50 + k.s(8), run = k.seeded ? 0.2 + k.v() * 0.6 : 0.45;
    c.fillStyle = K.alpha("#000", 0.35);
    c.beginPath();
    c.ellipse(x + 10, 90, 24, 3.6, 0, 0, 6.2832);
    c.fill();
    function bulb(): void {
      c.beginPath();
      c.moveTo(x - 17, 14);
      c.lineTo(x + 17, 14);
      c.bezierCurveTo(x + 17, 36, x + 2, 44, x + 1.4, 50);
      c.bezierCurveTo(x + 2, 56, x + 17, 64, x + 17, 86);
      c.lineTo(x - 17, 86);
      c.bezierCurveTo(x - 17, 64, x - 2, 56, x - 1.4, 50);
      c.bezierCurveTo(x - 2, 44, x - 17, 36, x - 17, 14);
      c.closePath();
    }
    // The sand left in the top bulb is the same desert the glass stands in.
    c.save();
    bulb();
    c.clip();
    c.fillStyle = K.alpha("#d8f0f0", 0.18);
    c.fillRect(x - 20, 10, 40, 80);
    c.fillStyle = p[3];
    c.fillRect(x - 20, 14 + 30 * run, 40, 36 - 30 * run);
    c.fillStyle = p[3];
    c.fillRect(x - 0.35, 50, 0.7, 36);
    K.poly(c, [[x - 17, 86], [x + 17, 86], [x, 86 - 26 * run]], p[3]);
    c.restore();
    bulb();
    c.strokeStyle = K.alpha("#fff", 0.6);
    c.lineWidth = 0.5;
    c.stroke();
    c.fillStyle = "#3a1a10";
    c.fillRect(x - 20, 11, 40, 3.4);
    c.fillRect(x - 20, 86, 40, 3.4);
    c.fillStyle = K.alpha("#fff", 0.35);
    c.fillRect(x - 13, 18, 1.6, 14);
    spray(c, k);
  }],
]);
