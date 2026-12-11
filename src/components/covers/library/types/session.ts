/*
 * Session Sleeves: a jazz label's house grid, two inks and one heavy face.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext, FitOptions } from "../kit";

const F = K.FONT;

// A printed stage photograph without the photograph: one coarse screen, lit from a spot.
function plate(
  c: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  ink: string,
  paper: string,
  sx: number,
  sy: number,
  reach: number,
  cell?: number,
): void {
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  c.fillStyle = paper;
  c.fillRect(x, y, w, h);
  K.halftone(
    c,
    (px, py) => {
      const d = Math.sqrt((px - sx) * (px - sx) + (py - sy) * (py - sy)) / reach;
      return Math.min(1, 0.08 + d * d * 0.95);
    },
    cell || 1.7,
    0.42,
    ink,
  );
  c.restore();
}

function title(c: Ctx, k: CoverContext, o: FitOptions): K.FitResult {
  o.family = o.family || F.din;
  o.weight = o.weight || 700;
  o.upper = o.upper !== false;
  o.lead = o.lead || 0.98;
  return K.fit(c, k.title, o);
}

export const session = K.defineType("session", [
  ["spotlight", "Spotlight", (c, k) => {
    const p = k.p(["#0d2a4f", "#9cc4e4", "#f3efe4", "#e8662a"]);
    K.bg(c, p[2]);
    plate(c, 0, 0, 100, 64, p[0], p[1], 34 + k.s(18), 26 + k.s(8), 46);
    c.fillStyle = p[3];
    c.fillRect(6, 70, 7, 7);
    title(c, k, { x: 17, y: 69, w: 77, h: 26, max: 13, lines: 2, fill: p[0] });
    K.grain(c, k, 0.1);
  }],
  ["pipes", "Organ Pipes", (c, k) => {
    const p = k.p(["#101014", "#e2b43c", "#f4f1e6"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 11; i++) {
      const h = 22 + k.r() * 46 + k.s(6);
      c.fillStyle = i === 7 ? p[2] : K.mix(p[1], p[0], k.r() * 0.35);
      c.fillRect(6 + i * 8.1, 94 - h, 6.3, h);
    }
    title(c, k, { x: 6, y: 6, w: 88, h: 22, max: 12, lines: 2, fill: p[2] });
    K.grain(c, k, 0.1);
  }],
  ["contact", "Contact Sheet", (c, k) => {
    const p = k.p(["#3a1420", "#e9a0a8", "#f6f0e6", "#c0283c"]);
    K.bg(c, p[2]);
    const hot = Math.floor(k.r() * 9) + (k.seeded ? Math.floor(k.v() * 3) : 0);
    for (let i = 0; i < 12; i++) {
      const x = 5 + (i % 4) * 23, y = 5 + Math.floor(i / 4) * 21;
      if (i % 12 === hot % 12) {
        c.fillStyle = p[3];
        c.fillRect(x, y, 21, 19);
      } else plate(c, x, y, 21, 19, p[0], p[1], x + k.r() * 21, y + k.r() * 19, 18 + k.r() * 14, 1.5);
    }
    title(c, k, { x: 5, y: 70, w: 90, h: 25, max: 13, lines: 2, fill: p[0], family: F.black, weight: 900 });
    K.grain(c, k, 0.1);
  }],
  ["halfpast", "Half Past", (c, k) => {
    const p = k.p(["#f1ece0", "#d8321f", "#17171a"]);
    K.bg(c, p[0]);
    K.circle(c, 82 + k.s(5), 40 + k.s(5), 46, p[1]);
    c.strokeStyle = p[0];
    c.lineWidth = 2.6;
    c.lineCap = "butt";
    const a = -2.2 + k.s(0.8);
    K.line(c, 82, 40, 82 + Math.cos(a) * 38, 40 + Math.sin(a) * 38, p[0], 2.6);
    K.line(c, 82, 40, 82 + Math.cos(a + 2.4) * 24, 40 + Math.sin(a + 2.4) * 24, p[0], 3.6);
    title(c, k, { x: 6, y: 62, w: 62, h: 33, max: 12, lines: 3, fill: p[2], valign: "bottom" });
    K.grain(c, k, 0.09);
  }],
  ["slant", "Yellow Slant", (c, k) => {
    const p = k.p(["#12305a", "#f2c22e", "#e9e4d4"]);
    K.bg(c, p[0]);
    const t = 18 + k.s(8);
    K.poly(c, [[38 + t, 22], [96, 22], [96 - t, 100], [38, 100]], p[1]);
    K.poly(c, [[10 + t, 22], [28 + t, 22], [28, 100], [10, 100]], K.mix(p[0], "#000", 0.35));
    c.fillStyle = p[2];
    c.fillRect(0, 0, 100, 17);
    title(c, k, { x: 5, y: 2.5, w: 90, h: 13, max: 9, lines: 1, fill: p[0], family: F.black, weight: 900, valign: "middle" });
    K.grain(c, k, 0.1);
  }],
  ["voices", "Three Voices", (c, k) => {
    const p = k.p(["#0e0e10", "#f25c3a", "#f2d23c", "#58b8c8"]);
    K.bg(c, p[0]);
    const words = k.title.toUpperCase().split(/\s+/).filter(Boolean), rows = Math.max(3, Math.min(4, words.length));
    // Each line of the title takes one voice's colour; a title too short leaves the bars to sing alone.
    const lines: string[] = [];
    for (let i = 0; i < rows; i++) lines.push("");
    words.forEach((w, i) => {
      const at = Math.min(rows - 1, Math.floor((i * rows) / words.length));
      lines[at] += (lines[at] ? " " : "") + w;
    });
    const rh = 88 / rows;
    for (let j = 0; j < rows; j++) {
      const col = p[1 + (j % 3)], y = 6 + j * rh;
      if (lines[j] && words.length >= rows - 1) {
        K.fit(c, lines[j], { x: 6, y, w: 88, h: rh, max: rh * 1.02, lines: 1, fill: col, family: F.impact, weight: 400, valign: "middle" });
      } else {
        c.fillStyle = col;
        c.fillRect(6, y + rh * 0.16, 30 + k.r() * 58, rh * 0.66);
      }
    }
    K.grain(c, k, 0.1);
  }],
  ["steps", "Steps", (c, k) => {
    const p = k.p(["#e9e2d0", "#1f5a4a", "#12332b", "#e88a2c"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 6; i++) {
      c.fillStyle = i === 3 + Math.round(k.s(1.4)) ? p[3] : i % 2 ? p[1] : p[2];
      c.fillRect(6 + i * 14.8, 6 + i * 9.5, 14, 14 + (5 - i) * 2);
    }
    title(c, k, { x: 6, y: 62, w: 60, h: 32, max: 12, lines: 3, fill: p[2], valign: "bottom" });
    K.grain(c, k, 0.1);
  }],
  ["column", "Side Column", (c, k) => {
    const p = k.p(["#3d0f4a", "#e6a2e0", "#f4efe6", "#141216"]);
    K.bg(c, p[2]);
    plate(c, 0, 0, 58, 100, p[0], p[1], 20 + k.s(12), 34 + k.s(14), 60, 1.9);
    c.fillStyle = p[3];
    c.fillRect(62, 6, 32, 2.2);
    title(c, k, { x: 62, y: 11, w: 32, h: 60, max: 10, lines: 5, fill: p[3], family: F.franklin, weight: 500, upper: false, lead: 1.02 });
    c.fillStyle = p[0];
    c.fillRect(62, 86, 8, 8);
    K.grain(c, k, 0.1);
  }],
  ["pageone", "Page One", (c, k) => {
    const p = k.p(["#efe6d2", "#21486b", "#c9462c"]);
    K.bg(c, p[0]);
    c.fillStyle = p[1];
    c.fillRect(8, 8, 26, 58 + k.s(8));
    K.circle(c, 62 + k.s(4), 37, 25, p[2]);
    c.fillStyle = p[0];
    c.fillRect(37, 36, 60, 1.6);
    c.save();
    c.font = "italic 400 10px " + F.serif;
    K.fit(c, k.title, { x: 8, y: 70, w: 84, h: 24, max: 11.5, lines: 2, fill: p[1], family: F.serif, weight: "italic 700", valign: "bottom" });
    c.restore();
    K.grain(c, k, 0.1);
  }],
  ["drop", "The Drop", (c, k) => {
    const p = k.p(["#f2eee4", "#131316", "#d5281e"]);
    K.bg(c, p[0]);
    const hit = 5 + Math.round(k.s(2.4));
    for (let i = 0; i < 9; i++) {
      c.fillStyle = i === hit ? p[2] : p[1];
      c.fillRect(6 + i * 10, i === hit ? 40 : 24, 7.6, 46);
    }
    title(c, k, { x: 6, y: 5, w: 88, h: 15, max: 9.5, lines: 1, fill: p[1], family: F.black, weight: 900, valign: "middle" });
    K.grain(c, k, 0.08);
  }],
  ["quarter", "Quarter Turn", (c, k) => {
    const p = k.p(["#2a160e", "#e8792b", "#f3c98a", "#f6efe2"]);
    K.bg(c, p[0]);
    const cols = [p[1], p[2], p[1], K.mix(p[1], p[0], 0.5), p[2]];
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.arc(100, 100, 84 - i * 14 + k.s(2), 0, 6.2832);
      c.fillStyle = cols[i];
      c.fill();
    }
    K.circle(c, 100, 100, 12, p[0]);
    title(c, k, { x: 6, y: 6, w: 56, h: 30, max: 11, lines: 3, fill: p[3] });
    K.grain(c, k, 0.1);
  }],
  ["valves", "Three Valves", (c, k) => {
    const p = k.p(["#1d5c3c", "#f0e7c8", "#0f2e20", "#f2b42e"]);
    K.bg(c, p[0]);
    const down = Math.floor(k.r() * 3 + (k.seeded ? k.v() * 3 : 0)) % 3;
    for (let i = 0; i < 3; i++) {
      const x = 22 + i * 28, y = i === down ? 40 : 30;
      c.fillStyle = p[2];
      c.fillRect(x - 3, y, 6, 62 - y);
      K.circle(c, x, y, 10.5, i === down ? p[3] : p[1]);
    }
    c.fillStyle = p[2];
    c.fillRect(8, 62, 84, 3);
    title(c, k, { x: 8, y: 70, w: 84, h: 24, max: 11, lines: 2, fill: p[1], align: "center", valign: "middle" });
    K.grain(c, k, 0.1);
  }],
  ["diagonal", "Cut Time", (c, k) => {
    const p = k.p(["#f0eadc", "#1a1a1e", "#2a62c8"]);
    K.bg(c, p[0]);
    const m = 58 + k.s(10);
    c.save();
    K.poly(c, [[0, 0], [m + 22, 0], [m - 22, 100], [0, 100]]);
    c.clip();
    plate(c, 0, 0, 100, 100, p[1], p[2], 22, 30, 70, 2.1);
    c.restore();
    c.save();
    c.translate(94, 94);
    c.rotate(-Math.PI / 2);
    title(c, k, { x: 0, y: -22, w: 88, h: 22, max: 10, lines: 2, fill: p[1], valign: "bottom" });
    c.restore();
    K.grain(c, k, 0.1);
  }],
]);
