/*
 * Simple Shapes: the plain covers Plisto draws for an album it has to invent.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { CoverContext, CoverDef, Ctx, Fill } from "../kit";

const TAU = 6.2832;

type Figure = (c: Ctx, k: CoverContext, g1: string, g2: string, f: string) => void;

/**
 * One stand-in: a ground that runs corner to corner between two colours, and one figure in the third.
 * pal is [ground, second ground, figure]. Clean by nature: no grain, no wear.
 */
function cover(id: string, name: string, pal: string[], figure: Figure): CoverDef {
  return [id, name, (c, k) => {
    const p = k.p(pal);
    c.fillStyle = K.lin(c, 0, 0, 100, 100, [[0, p[0]], [1, p[1]]]);
    c.fillRect(-1, -1, 102, 102);
    figure(c, k, p[0], p[1], p[2]);
  }];
}

function fill(c: Ctx, col: Fill, a: number): void {
  c.globalAlpha = a;
  c.fillStyle = col;
}

function stroke(c: Ctx, col: Fill, w: number, a: number): void {
  c.globalAlpha = a;
  c.strokeStyle = col;
  c.lineWidth = w;
  c.stroke();
  c.globalAlpha = 1;
}

function disc(c: Ctx, x: number, y: number, r: number, col: string, a: number): void {
  fill(c, col, a);
  K.circle(c, x, y, r, col);
  c.globalAlpha = 1;
}

function pill(c: Ctx, x: number, y: number, w: number, h: number, col: string, a: number): void {
  fill(c, col, a);
  K.rrect(c, x, y, w, h, Math.min(w, h) / 2, col);
  c.globalAlpha = 1;
}

function box(c: Ctx, x: number, y: number, w: number, h: number, col: string, a: number): void {
  fill(c, col, a);
  c.fillRect(x, y, w, h);
  c.globalAlpha = 1;
}

function ring(c: Ctx, x: number, y: number, r: number, a0?: number, a1?: number): void {
  c.beginPath();
  c.arc(x, y, r, a0 == null ? 0 : a0, a1 == null ? TAU : a1);
}

export const standins = K.defineType("standins", [
  cover("sun", "Low Sun", ["#2f4a3a", "#88a86b", "#f1e3b8"], (c, k, g1, _g2, f) => {
    disc(c, 50 + k.s(14), 58, 22, f, 0.92);
    box(c, 0, 70, 100, 30, g1, 0.8);
  }),
  cover("stripes", "Six Stripes", ["#3b2a52", "#e0567a", "#ffd2a8"], (c, k, _g1, g2, f) => {
    const odd = k.seeded && k.v() < 0.5 ? 0 : 1;
    for (let i = 0; i < 6; i++) pill(c, 8 + i * 15, 14, 7, 72, i % 2 === odd ? f : g2, 0.9);
  }),
  cover("dots", "Dot Field", ["#0f1f4a", "#2d62c8", "#9fd0ff"], (c, k, _g1, _g2, f) => {
    let a = 7, b = 3;
    if (k.seeded) {
      a = 3 + Math.floor(k.v() * 6);
      b = 2 + Math.floor(k.v() * 5);
    }
    for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) disc(c, 17 + x * 13.2, 17 + y * 13.2, 1.2 + ((x * a + y * b) % 5) * 0.9, f, 0.85);
  }),
  cover("arc", "Two Arcs", ["#c4521f", "#f2b33d", "#fff2d6"], (c, k, g1, _g2, f) => {
    const x = 50 + k.s(10);
    ring(c, x, 92, 55, Math.PI, TAU);
    stroke(c, f, 9, 0.9);
    ring(c, x, 92, 35, Math.PI, TAU);
    stroke(c, g1, 7, 0.7);
  }),
  cover("rings", "Target", ["#e9e1cf", "#c97f5b", "#2b3442"], (c, k, _g1, _g2, f) => {
    const x = 64 + k.s(10), y = 40 + k.s(8);
    ring(c, x, y, 26);
    stroke(c, f, 3, 1);
    ring(c, x, y, 16);
    stroke(c, f, 2, 0.7);
    disc(c, x, y, 6, f, 1);
  }),
  cover("blocks", "Two Blocks", ["#5d6f7c", "#b8c4c9", "#f3efe6"], (c, k, _g1, g2, f) => {
    box(c, 16, 22, 44, 56, f, 0.9);
    box(c, 44 + k.s(5), 40 + k.s(5), 40, 40, g2, 0.85);
  }),
  cover("waves", "Five Waves", ["#561c2e", "#a8344f", "#f5c6c6"], (c, k, _g1, _g2, f) => {
    const lift = 10 + k.s(5);
    for (let i = 0; i < 5; i++) {
      const y = 40 + i * 10;
      c.beginPath();
      c.moveTo(0, y);
      c.quadraticCurveTo(25, y - lift, 50, y);
      c.quadraticCurveTo(75, y + lift, 100, y);
      stroke(c, f, 2.4, 0.95 - i * 0.15);
    }
  }),
  cover("water", "Sun on Water", ["#f6c98a", "#2a5a78", "#f9dba8"], (c, k, g1, g2, f) => {
    c.fillStyle = K.lin(c, 0, 0, 0, 100, [[0, g1], [0.5, K.mix(g1, "#d6402f", 0.62)], [1, g2]]);
    c.fillRect(0, 0, 100, 100);
    disc(c, 50, 49, 19, f, 1);
    for (let i = 0; i < 9; i++) {
      fill(c, K.mix(g2, i % 2 ? "#3aa0b8" : "#14365a", 0.5), 0.18 + k.r() * 0.22);
      c.beginPath();
      c.ellipse(k.r() * 100, 59 + k.r() * 43, 16 + k.r() * 43, 3 + k.r() * 8, 0, 0, TAU);
      c.fill();
    }
    c.globalAlpha = 1;
    c.fillStyle = K.lin(c, 0, 58, 0, 100, [[0, K.alpha("#14283f", 0)], [1, K.alpha("#14283f", 0.85)]]);
    c.fillRect(0, 58, 100, 42);
    const x = 50 + k.s(4);
    for (let i = 0; i < 6; i++) box(c, x - 13.7 + i * 1.2, 68.4 + i * 4.3, 27.4 - i * 2.4, 1, f, 0.55);
  }),
  cover("orbit", "Night Orbit", ["#1d1a38", "#07070d", "#7a5cff"], (c, k, g1, g2, f) => {
    c.fillStyle = K.rad(c, 50, 58, 4, 78, [[0, g1], [1, g2]]);
    c.fillRect(0, 0, 100, 100);
    ring(c, 50, 50, 29.3);
    stroke(c, f, 1.2, 1);
    ring(c, 50, 50, 18.8, 3.6, 5.6);
    stroke(c, K.hue(f, -78), 2.7, 1);
    ring(c, 50, 50, 41);
    stroke(c, "#ffffff", 0.4, 0.25);
    for (let i = 0; i < 26; i++) disc(c, k.r() * 100, k.r() * 100, 0.3 + k.r() * 0.6, K.mix("#ffb478", "#fffadc", k.r()), 0.35 + k.r() * 0.5);
    const a = k.seeded ? k.v() * TAU : 0;
    disc(c, 50 + Math.cos(a) * 29.3, 50 + Math.sin(a) * 29.3, 2.7, K.hue(f, 92), 1);
  }),
  cover("poster", "Primary Poster", ["#f7f1e2", "#f7f1e2", "#1a1a1a"], (c, k, _g1, _g2, f) => {
    const q = k.p(["#ffd23f", "#ee5a4d", "#2f6fd6", "#1b9e77"]);
    disc(c, 33 + k.s(4), 35, 21.5, q[0], 1);
    c.beginPath();
    c.arc(64.5, 78, 29.3, Math.PI, 0);
    c.lineTo(93.8, 100);
    c.lineTo(35.2, 100);
    c.closePath();
    c.fillStyle = q[1];
    c.fill();
    for (let i = 0; i < 3; i++) box(c, 58.6, 11.7 + i * 11.7, 33.2, 7.8, q[2], 1);
    K.poly(c, [[7.8, 91.8], [29.3, 58.6], [50.8, 91.8]], q[3]);
    c.strokeStyle = f;
    c.lineWidth = 1.6;
    c.strokeRect(4.7, 4.7, 90.6, 90.6);
  }),
  cover("months", "Twelve Months", ["#22262e", "#3d4a52", "#efe7d6"], (c, k, _g1, g2, f) => {
    // One bar per month, as tall as the month was busy; a quiet month keeps a stub.
    const r = k.seeded ? k.v : k.r, warm = K.hue(g2, 150);
    for (let i = 0; i < 12; i++) {
      const h = i === 1 ? 1.8 : 7 + Math.pow(r(), 0.8) * 46, x = 9 + i * 7.1;
      c.fillStyle = K.lin(c, 0, 80, 0, 80 - h, [[0, K.mix(warm, f, 0.25)], [1, f]]);
      K.rrect(c, x, 80 - h, 4.6, h, 2.3, c.fillStyle);
    }
  }),
  cover("rays", "Filament", ["#1d1d24", "#f4d23c", "#f9f6e8"], (c, k, _g1, _g2, f) => {
    const x = 42, y = 42, turn = k.s(0.26);
    disc(c, x, y, 9, f, 0.95);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU + turn, r0 = 15, r1 = i % 2 ? 23 : 30;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
      c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      c.lineCap = "round";
      stroke(c, f, 2.6, i % 2 ? 0.6 : 0.9);
    }
  }),
  cover("fan", "Sundial", ["#d9b56a", "#7a4b23", "#fdf4dc"], (c, k, _g1, g2, f) => {
    const dark = 1 + (k.seeded ? Math.floor(k.v() * 3) : 0);
    for (let i = 0; i < 4; i++) {
      ring(c, 0, 100, 24 + i * 18, -Math.PI / 2, 0);
      stroke(c, i === dark ? g2 : f, 7, i === dark ? 0.8 : 0.92 - i * 0.12);
    }
  }),
  cover("lanes", "Lanes", ["#06323b", "#13a3a0", "#d8fff6"], (c, k, _g1, g2, f) => {
    const len = [58, 34, 70, 46, 62];
    for (let i = 0; i < 5; i++) pill(c, 12 + (i % 2) * 14 + k.s(5), 17 + i * 14.5, len[i], 6.6, i === 2 ? g2 : f, 0.92 - (i % 2) * 0.3);
  }),
  cover("steps", "Stairs", ["#d8d4ea", "#6b5fb5", "#1d1a33"], (c, k, g1, _g2, f) => {
    const n = 5 + (k.seeded ? Math.floor(k.v() * 3) - 1 : 0), w = 76 / n;
    for (let i = 0; i < n; i++) box(c, 12 + i * w, 84 - (i + 1) * (60 / n), w + 0.2, (i + 1) * (60 / n), f, 0.9);
    disc(c, 24, 26, 7, g1, 0.85);
  }),
  cover("half", "Half Past", ["#22304f", "#8a9ad6", "#f0d9c0"], (c, k, g1, _g2, f) => {
    const y = 50 + k.s(8);
    fill(c, f, 0.92);
    c.beginPath();
    c.arc(50, y, 30, Math.PI / 2, Math.PI * 1.5);
    c.closePath();
    c.fill();
    fill(c, g1, 0.7);
    c.beginPath();
    c.arc(50, y, 30, -Math.PI / 2, Math.PI / 2);
    c.closePath();
    c.fill();
    c.globalAlpha = 1;
  }),
  cover("peak", "Northbound", ["#2a2e2c", "#9aa79b", "#e6ece4"], (c, k, g1, _g2, f) => {
    const x = 44 + k.s(8);
    fill(c, g1, 0.55);
    K.poly(c, [[38, 84], [x + 26, 36], [96, 84]], c.fillStyle);
    fill(c, f, 0.92);
    K.poly(c, [[8, 84], [x, 22], [x + 38, 84]], c.fillStyle);
    c.globalAlpha = 1;
  }),
  cover("crescent", "Small Hours", ["#141018", "#6a3f78", "#e8c6f0"], (c, k, _g1, _g2, f) => {
    // The moon's own edge, then back along the edge of the disc that bites it, between the two points where they cross.
    const bite = 11 + k.s(6), ax = 46, ay = 46, ar = 24, bx = ax + bite, by = ay - 6 - bite * 0.5, br = 21;
    const dx = bx - ax, dy = by - ay, d = Math.sqrt(dx * dx + dy * dy), m = Math.atan2(dy, dx);
    const wa = Math.acos((d * d + ar * ar - br * br) / (2 * d * ar)), wb = Math.acos((d * d + br * br - ar * ar) / (2 * d * br));
    fill(c, f, 0.94);
    c.beginPath();
    c.arc(ax, ay, ar, m + wa, m - wa + TAU);
    c.arc(bx, by, br, m + Math.PI + wb, m + Math.PI - wb, true);
    c.closePath();
    c.fill();
    c.globalAlpha = 1;
    [[74, 70, 1.6], [82, 58, 1], [66, 80, 1]].forEach((s) => disc(c, s[0], s[1], s[2], f, 0.8));
  }),
  cover("pair", "Second Helping", ["#f2e6c9", "#d0623c", "#283039"], (c, k, g1, _g2, f) => {
    const gap = 13 + k.s(6);
    disc(c, 50 - gap, 46, 24, f, 0.9);
    disc(c, 50 + gap, 56, 24, g1, 0.82);
  }),
  cover("quarters", "Four Quarters", ["#2c3b2e", "#d7d26b", "#f4f1dc"], (c, k, g1, _g2, f) => {
    // Each tile holds a quarter disc; the turn of each one is the pattern.
    const turns = [0, 1, 3, 2], r = k.seeded ? k.v : null;
    for (let i = 0; i < 4; i++) {
      const x = 14 + (i % 2) * 37, y = 14 + Math.floor(i / 2) * 37, t = r ? Math.floor(r() * 4) : turns[i];
      const cx = x + (t === 1 || t === 2 ? 35 : 0), cy = y + (t >= 2 ? 35 : 0);
      fill(c, i === 3 ? g1 : f, i === 3 ? 0.75 : 0.9);
      c.beginPath();
      c.moveTo(cx, cy);
      c.arc(cx, cy, 35, (t * Math.PI) / 2, ((t + 1) * Math.PI) / 2);
      c.closePath();
      c.fill();
    }
    c.globalAlpha = 1;
  }),
  cover("slant", "Parallel", ["#f05a3a", "#1f2a44", "#fbe8d6"], (c, k, g1, _g2, f) => {
    c.save();
    c.translate(50, 50);
    c.rotate(-0.62 + k.s(0.2));
    for (let i = 0; i < 3; i++) pill(c, -34 + i * 6, -23 + i * 17, 62, 11, i === 1 ? g1 : f, i === 1 ? 0.8 : 0.92);
    c.restore();
  }),
]);
