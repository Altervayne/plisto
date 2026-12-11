/*
 * After Hours: the city once the shops shut, lit by tubes, windows and tail lights.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

// A glass tube: a hot pale core, its colour around it, and the spill it throws on the wall behind.
function tube(c: Ctx, col: string, w: number, path: () => void, dead?: boolean): void {
  c.save();
  c.lineCap = "round"; c.lineJoin = "round";
  if (dead) { c.strokeStyle = K.mix(col, "#20202a", 0.72); c.lineWidth = w; path(); c.stroke(); c.restore(); return; }
  c.globalCompositeOperation = "lighter";
  [[w * 9, 0.05], [w * 5.5, 0.08], [w * 3, 0.16]].forEach((g) => { c.strokeStyle = K.alpha(col, g[1]); c.lineWidth = g[0]; path(); c.stroke(); });
  c.globalCompositeOperation = "source-over";
  c.strokeStyle = col; c.lineWidth = w; path(); c.stroke();
  c.strokeStyle = K.mix(col, "#ffffff", 0.78); c.lineWidth = w * 0.42; path(); c.stroke();
  c.restore();
}

function bricks(c: Ctx, base: string, mortar: string): void {
  K.bg(c, mortar);
  const r = K.rng(31);
  for (let row = 0; row < 17; row++) for (let i = -1; i < 9; i++) {
    c.fillStyle = K.mix(base, r() < 0.5 ? "#000000" : "#5a3040", r() * 0.3);
    c.fillRect(i * 12.5 + (row % 2) * 6.25 + 0.3, row * 6 + 0.3, 11.9, 5.4);
  }
}

function night(c: Ctx, k: CoverContext, g?: number): void { K.vignette(c, 0.26); K.grain(c, k, g || 0.1); }

export const afterhours = K.defineType("afterhours", [
  ["openlate", "Open Late", (c, k) => {
    const p = k.p(["#ff3d7a", "#38e8ff"]);
    bricks(c, "#2a1820", "#120b10");
    const cx = 46 + k.s(5), cy = 48 + k.s(4);
    tube(c, p[0], 1.5, () => { c.beginPath(); c.arc(cx, cy, 26, 0.5, 6.0); });
    tube(c, p[1], 1.5, () => { c.beginPath(); c.moveTo(cx - 12, cy); c.lineTo(cx + 40, cy); c.moveTo(cx + 30, cy - 9); c.lineTo(cx + 40, cy); c.lineTo(cx + 30, cy + 9); });
    night(c, k);
  }],
  ["vacancy", "No Vacancy", (c, k) => {
    const p = k.p(["#ffb02e", "#ff4a3d", "#59f0c0"]);
    K.bg(c, "#0b0d18");
    c.fillStyle = "#141826"; c.fillRect(18, 10, 64, 72); c.fillStyle = "#0e111c"; c.fillRect(46, 82, 8, 18);
    const dead = 1 + Math.floor(k.r() * 3 + (k.seeded ? k.v() * 3 : 0)) % 3;
    tube(c, p[0], 1.3, () => { c.beginPath(); c.rect(23, 15, 54, 62); });
    for (let i = 0; i < 4; i++) ((i) => {
      tube(c, i === 0 ? p[2] : p[1], 1.3, () => { c.beginPath(); c.moveTo(31, 27 + i * 13); c.lineTo(31 + (i === 0 ? 22 : 38 - (i % 2) * 8), 27 + i * 13); }, i === dead);
    })(i);
    night(c, k);
  }],
  ["wetstreet", "Wet Tarmac", (c, k) => {
    const p = k.p(["#ff3b30", "#ffb340", "#30e070", "#5ab8ff", "#f6f0ff"]);
    K.bg(c, "#07080f");
    const hz = 38;
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, "#141624"], [1, "#05060a"]]); c.fillRect(0, hz, 100, 62);
    c.save(); c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 11; i++) {
      const x = 6 + k.r() * 88 + k.s(3), y = hz - 4 - k.r() * 22, col = p[Math.floor(k.r() * 5)], rr = 1 + k.r() * 1.6;
      K.glow(c, x, y, rr * 5, col, 0.5); K.circle(c, x, y, rr, col);
      // The road keeps each lamp as a long broken smear straight below it.
      for (let j = 0; j < 22; j++) {
        const yy = hz + 1 + k.r() * 58, len = 2 + k.r() * 7, a = (1 - (yy - hz) / 62) * 0.34 * k.r();
        c.fillStyle = K.alpha(col, a); c.fillRect(x - rr * 1.3 + (k.r() - 0.5) * 2.4, yy, rr * 2.6, len);
      }
    }
    c.restore();
    c.fillStyle = "#04050a"; c.fillRect(0, hz - 0.6, 100, 1.4);
    night(c, k, 0.14);
  }],
  ["towerblock", "Tower Block", (c, k) => {
    const p = k.p(["#ffd27a", "#ff9a4a", "#8fd0ff", "#ff6a8a", "#b8ffb0"]);
    K.bg(c, "#0c1024");
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, "#0a0d1e"], [1, "#231a3a"]]); c.fillRect(0, 0, 100, 100);
    c.fillStyle = "#11131f"; c.fillRect(10, 8, 80, 92);
    const shift = k.seeded ? Math.floor(k.v() * 97) : 0;
    for (let row = 0; row < 11; row++) for (let col = 0; col < 8; col++) {
      const x = 14 + col * 9.2, y = 12 + row * 8, h = K.rng(K.hash("tb" + row + ":" + col + ":" + shift))(), lit = h < 0.36;
      c.fillStyle = lit ? p[Math.floor(h * 97) % 5] : "#191c2c"; c.fillRect(x, y, 7, 5.4);
      if (lit) { c.fillStyle = K.alpha("#000", 0.3); c.fillRect(x, y, 7 * ((h * 13) % 1) * 0.7, 5.4); K.glow(c, x + 3.5, y + 2.7, 7, c.fillStyle = p[Math.floor(h * 97) % 5], 0.12); }
    }
    night(c, k);
  }],
  ["taillights", "Tail Lights", (c, k) => {
    const p = k.p(["#ff2d3a", "#ff7a2a", "#fff1d0", "#ffd05a"]);
    K.bg(c, "#090611");
    c.save(); c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 44; i++) {
      const t = Math.pow(k.r(), 0.8), y = 40 + t * 46 + (k.r() - 0.5) * 8, side = k.r() < 0.5 ? -1 : 1;
      const x = 50 + side * (4 + t * 46 * k.r()) + k.s(3), rr = 1.6 + t * 6.5, col = side < 0 ? p[k.r() < 0.75 ? 0 : 1] : p[k.r() < 0.7 ? 2 : 3], a = 0.2 + k.r() * 0.4;
      // Out of focus, a lamp is a flat disc with a brighter rim.
      K.circle(c, x, y, rr, K.alpha(col, a));
      c.strokeStyle = K.alpha(col, a * 0.7); c.lineWidth = rr * 0.12; c.stroke();
    }
    c.restore();
    night(c, k, 0.15);
  }],
  ["laundromat", "Launderette", (c, k) => {
    const p = k.p(["#7ff0ff", "#eafcff", "#ff7ab0"]);
    K.bg(c, "#0a1620");
    c.fillStyle = "#c9d8d8"; c.fillRect(0, 22, 100, 58);
    c.fillStyle = "#9fb2b6"; c.fillRect(0, 76, 100, 4);
    c.fillStyle = K.lin(c, 0, 0, 0, 22, [[0, "#08131b"], [1, "#16303c"]]); c.fillRect(0, 0, 100, 22);
    c.fillStyle = p[1]; c.fillRect(6, 13, 88, 2.2); K.glow(c, 50, 14, 50, p[0], 0.4);
    const on = Math.floor(k.r() * 3 + (k.seeded ? k.v() * 3 : 0)) % 3;
    for (let i = 0; i < 3; i++) {
      const x = 19 + i * 31;
      c.fillStyle = "#e9f1f0"; c.fillRect(x - 13.5, 27, 27, 49); c.fillStyle = "#7d8f94"; c.fillRect(x - 10, 30, 12, 3);
      K.circle(c, x, 55, 11.5, "#55676c"); K.circle(c, x, 55, 9.3, i === on ? "#3a1a4a" : "#16242c");
      if (i === on) { c.save(); K.circle(c, x, 55, 9.3); c.clip(); c.fillStyle = p[2]; c.beginPath(); c.ellipse(x + 2 + k.s(2), 59, 8, 5, 0.5, 0, 6.2832); c.fill(); c.fillStyle = p[0]; c.beginPath(); c.ellipse(x - 4, 60, 5, 3.4, -0.6, 0, 6.2832); c.fill(); c.restore(); }
      c.strokeStyle = K.alpha("#fff", 0.35); c.lineWidth = 0.7; c.beginPath(); c.arc(x, 55, 7.6, 3.6, 4.6); c.stroke();
    }
    c.fillStyle = K.lin(c, 0, 80, 0, 100, [[0, "#3a4a50"], [1, "#0e181e"]]); c.fillRect(0, 80, 100, 20);
    night(c, k);
  }],
  ["nightcap", "Nightcap", (c, k) => {
    const p = k.p(["#ff4fd8", "#9dff5a", "#5ad0ff"]);
    bricks(c, "#161a2e", "#090b14");
    const x = 50 + k.s(6), tilt = k.s(0.12);
    c.save(); c.translate(x, 50); c.rotate(-0.12 + tilt);
    tube(c, p[0], 1.5, () => { c.beginPath(); c.moveTo(-26, -26); c.lineTo(26, -26); c.lineTo(0, 4); c.closePath(); c.moveTo(0, 4); c.lineTo(0, 30); c.moveTo(-14, 31); c.lineTo(14, 31); });
    tube(c, p[1], 1.4, () => { c.beginPath(); c.arc(6, -15, 3.6, 0, 6.2832); });
    tube(c, p[2], 1.1, () => { c.beginPath(); c.moveTo(9, -18); c.lineTo(24, -38); });
    c.restore();
    night(c, k);
  }],
  ["underpass", "Underpass", (c, k) => {
    const p = k.p(["#d8ffe8", "#3de0b0"]);
    K.bg(c, "#040807");
    const vx = 50 + k.s(12), vy = 48 + k.s(5);
    for (let i = 0; i < 10; i++) {
      const s = Math.pow(0.72, i), w = 70 * s, h = 52 * s, x = vx - w, y = vy - h, a = 0.9 - i * 0.07;
      c.fillStyle = K.mix("#1c3a34", "#050b0b", i / 10); c.fillRect(x, y, w * 2, h * 2);
      c.strokeStyle = K.alpha("#000", 0.6); c.lineWidth = 0.5 * s + 0.1; c.strokeRect(x, y, w * 2, h * 2);
      if (i === 6 + (k.seeded ? Math.floor(k.v() * 2) : 0)) continue;
      c.save(); c.globalCompositeOperation = "lighter";
      K.glow(c, vx, y + h * 0.14, w * 1.1, p[1], 0.42 * a);
      c.fillStyle = K.alpha(p[0], a); c.fillRect(vx - w * 0.42, y + h * 0.1, w * 0.84, Math.max(0.3, h * 0.045));
      c.restore();
    }
    night(c, k);
  }],
  ["kiosk", "Kiosk", (c, k) => {
    const p = k.p(["#ffe9a8", "#ff8a3a", "#3a2a5a"]);
    K.bg(c, "#06060e");
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, "#06060e"], [1, "#16122a"]]); c.fillRect(0, 0, 100, 100);
    const x = 56 + k.s(12);
    c.save(); c.globalCompositeOperation = "lighter"; K.glow(c, x, 60, 64, p[1], 0.5); K.glow(c, x, 56, 26, p[0], 0.35); c.restore();
    c.fillStyle = "#0d0c18"; c.fillRect(x - 17, 40, 34, 40); c.fillRect(x - 20, 36, 40, 5);
    c.fillStyle = p[0]; c.fillRect(x - 12, 47, 24, 15);
    c.fillStyle = K.alpha(p[1], 0.85); c.fillRect(x - 12, 47, 24, 3.2);
    c.fillStyle = "#1a1420"; c.fillRect(x - 3.2, 52.5, 5, 9.5); K.circle(c, x - 0.7, 51.4, 2.3, "#1a1420");
    c.fillStyle = K.lin(c, 0, 80, 0, 100, [[0, K.alpha(p[1], 0.3)], [1, K.alpha(p[1], 0)]]);
    K.poly(c, [[x - 12, 80], [x + 12, 80], [x + 26, 100], [x - 26, 100]], c.fillStyle);
    c.fillStyle = "#04040a"; c.fillRect(0, 80, 100, 0.8);
    night(c, k, 0.13);
  }],
  ["forecourt", "Forecourt", (c, k) => {
    const p = k.p(["#f4fff0", "#9aff9a", "#ff3a3a"]);
    K.bg(c, "#05070c");
    for (let s = 0; s < 30; s++) K.circle(c, k.r() * 100, k.r() * 34, 0.14 + k.r() * 0.16, K.alpha("#fff", 0.5));
    const y = 40 + k.s(4);
    K.poly(c, [[8, y], [92, y], [100, y + 7], [0, y + 7]], "#e8efe6");
    c.fillStyle = p[2]; c.fillRect(0, y + 7, 100, 1.5);
    c.save(); c.globalCompositeOperation = "lighter";
    c.fillStyle = K.lin(c, 0, y + 8, 0, 86, [[0, K.alpha(p[1], 0.5)], [1, K.alpha(p[1], 0.03)]]);
    K.poly(c, [[4, y + 8.5], [96, y + 8.5], [112, 86], [-12, 86]], c.fillStyle);
    c.restore();
    [28, 50, 72].forEach((px2) => { c.fillStyle = "#0a0f0e"; c.fillRect(px2 - 0.9, y + 8, 1.8, 30); c.fillStyle = "#101a16"; c.fillRect(px2 - 4, y + 25, 8, 14); c.fillStyle = p[0]; c.fillRect(px2 - 2.6, y + 27, 5.2, 3); });
    c.fillStyle = K.lin(c, 0, 79, 0, 100, [[0, "#1e2a22"], [1, "#05070a"]]); c.fillRect(0, y + 39, 100, 100);
    night(c, k);
  }],
  ["sodium", "Sodium Fog", (c, k) => {
    const p = k.p(["#ff9a2a", "#ffd9a0"]);
    K.bg(c, "#1a0f0a");
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, "#1c100a"], [0.62, "#5a3014"], [0.64, "#2a170c"], [1, "#120a06"]]); c.fillRect(0, 0, 100, 100);
    // A road of lamps going off into fog: each one further is smaller, dimmer and has a wider, flatter halo.
    const vx = 30 + k.s(10), vy = 63;
    for (let i = 6; i >= 0; i--) {
      const s = Math.pow(0.62, i), x = vx + (88 - vx) * s, top = vy - 52 * s, foot = vy + 30 * s;
      c.save(); c.globalCompositeOperation = "lighter";
      K.glow(c, x - 7 * s, top, 16 + 34 * s, p[0], 0.2 + 0.5 * s); K.glow(c, x - 7 * s, top, 3 + 7 * s, p[1], 0.95);
      c.fillStyle = K.rad(c, x - 7 * s, foot, 0, 30 * s + 4, [[0, K.alpha(p[0], 0.35 * s + 0.08)], [1, K.alpha(p[0], 0)]]); c.fillRect(0, vy, 100, 37);
      c.restore();
      c.fillStyle = K.alpha("#0a0504", 0.35 + s * 0.6); c.fillRect(x, top, Math.max(0.3, 1.5 * s), foot - top); c.fillRect(x - 7 * s, top - 0.8 * s, 7.6 * s, Math.max(0.3, 1.2 * s));
    }
    night(c, k, 0.16);
  }],
  ["pulse", "Pulse", (c, k) => {
    const p = k.p(["#38f0ff", "#ff3da8"]);
    K.bg(c, "#0a0a16");
    for (let g = 0; g < 9; g++) { c.fillStyle = K.alpha("#fff", 0.03); c.fillRect(0, 10 + g * 10, 100, 0.3); c.fillRect(10 + g * 10, 0, 0.3, 100); }
    const pts = [[6, 56], [26, 56], [32, 44], [39, 74], [47, 18 + k.s(6)], [55, 84 + k.s(4)], [61, 50], [68, 56], [94, 56]];
    tube(c, p[1], 1.2, () => { c.beginPath(); pts.forEach((q, i) => { if (i) c.lineTo(q[0] + 1.6, q[1] + 2.4); else c.moveTo(q[0] + 1.6, q[1] + 2.4); }); });
    tube(c, p[0], 1.5, () => { c.beginPath(); pts.forEach((q, i) => { if (i) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); }); });
    night(c, k);
  }],
  ["lasttrain", "Last Train", (c, k) => {
    const p = k.p(["#ffe2a0", "#fff6e0", "#ff5a4a"]);
    K.bg(c, "#070a14");
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, "#060814"], [0.6, "#1a1a34"], [1, "#0a0a12"]]); c.fillRect(0, 0, 100, 100);
    const y = 50 + k.s(8);
    c.save(); c.translate(50, y); c.rotate(-0.07); c.translate(-50, 0);
    c.fillStyle = "#0e101c"; c.fillRect(-10, -8, 120, 16);
    c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 12; i++) {
      const x = -6 + i * 9.4 + k.s(1);
      if (i % 5 === 4) continue;
      // The shutter stays open while the train passes: each window drags a tail.
      c.fillStyle = K.lin(c, x - 14, 0, x + 6, 0, [[0, K.alpha(p[0], 0)], [0.7, K.alpha(p[0], 0.75)], [1, p[1]]]); c.fillRect(x - 14, -5, 20, 6.5);
    }
    c.fillStyle = K.lin(c, 60, 0, 104, 0, [[0, K.alpha(p[2], 0)], [1, K.alpha(p[2], 0.9)]]); c.fillRect(40, 4.5, 64, 1);
    c.restore();
    c.fillStyle = "#04050a"; c.fillRect(0, 74, 100, 26);
    for (let j = 0; j < 7; j++) { c.fillStyle = "#04050a"; c.fillRect(8 + j * 15, 20, 0.8, 56); c.fillRect(8 + j * 15 - 3, 22, 6.8, 0.6); }
    night(c, k, 0.14);
  }]
]);
