/*
 * Workshop: a design school's workshops, one object or study from each, in poster paint.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

const RED = "#d5302a", YEL = "#f0b81e", BLUE = "#1f4f9c", INK = "#16161a", PAPER = "#ece4d2";

function paint(c: Ctx, k: CoverContext): void { K.grain(c, k, 0.07); }

export const workshop = K.defineType("workshop", [
  ["homage", "Nested Squares", (c, k) => {
    const hues = [["#f3c623", "#f09a1c", "#e2651a", "#b5391c"], ["#9fd0d8", "#4f9fc0", "#1f5fa0", "#17306a"], ["#e8d8c0", "#c9a37a", "#8a5a3a", "#4a2a20"]];
    const p = k.p(hues[k.seeded ? Math.floor(k.v() * 3) : 0]);
    K.bg(c, p[3]);
    // Each square sits low in the one around it, so the stack reads as depth without one line of perspective.
    [[10, 80], [20, 60], [30, 40]].forEach((s, i) => { c.fillStyle = p[2 - i]; c.fillRect(s[0], s[0] * 1.5, s[1], s[1]); });
    paint(c, k);
  }],
  ["weave", "Wall Hanging", (c, k) => {
    const p = k.p([INK, "#c9a24a", "#e8dfc8", "#8a2f25", "#6f6a5c"]);
    K.bg(c, p[2]);
    let y = 0, row = 0;
    while (y < 100) {
      const h = [4, 7, 4, 11, 5, 8][row % 6];
      let x = 0, col = 0;
      while (x < 100) {
        const w = [9, 14, 6, 11, 17, 8][(col + row * 2) % 6];
        c.fillStyle = p[Math.floor(k.r() * 5 + (k.seeded && k.r() < 0.2 ? k.v() * 5 : 0)) % 5]; c.fillRect(x, y, w, h);
        x += w; col++;
      }
      y += h; row++;
    }
    // The warp shows through as fine vertical threads.
    for (let t = 0; t < 100; t += 0.8) { c.fillStyle = K.alpha(t % 1.6 < 0.8 ? "#000" : "#fff", 0.07); c.fillRect(t, 0, 0.4, 100); }
    K.grain(c, k, 0.09);
  }],
  ["elevation", "North Elevation", (c, k) => {
    const p = k.p(["#7fa6c9", "#f4f1e8", INK, RED, "#d9d3c2"]);
    K.bg(c, p[0]);
    c.fillStyle = p[4]; c.fillRect(0, 82, 100, 18);
    c.fillStyle = K.alpha("#000", 0.2); K.poly(c, [[14, 82], [86, 82], [98, 90], [26, 90]], c.fillStyle);
    c.fillStyle = p[1]; c.fillRect(14, 28, 72, 54); c.fillRect(60, 14, 26, 14);
    c.fillStyle = p[2];
    for (let f = 0; f < 3; f++) { c.fillRect(18, 34 + f * 15, 40, 9); c.fillStyle = p[1]; for (let m = 1; m < 8; m++) c.fillRect(18 + m * 5 - 0.3, 34 + f * 15, 0.6, 9); c.fillRect(18, 38.2 + f * 15, 40, 0.6); c.fillStyle = p[2]; }
    c.fillRect(64, 34, 18, 36); c.fillStyle = p[1]; for (let g = 1; g < 6; g++) c.fillRect(64, 34 + g * 6 - 0.3, 18, 0.6);
    c.fillStyle = p[3]; c.fillRect(66 + k.s(2), 72, 7, 10);
    c.fillStyle = p[2]; c.fillRect(64, 18, 18, 1.4);
    paint(c, k);
  }],
  ["lamp", "Table Lamp", (c, k) => {
    const p = k.p(["#20304a", "#f6f0dc", "#c9ccd0", "#8a9098", YEL]);
    K.bg(c, p[0]);
    const x = 50 + k.s(6);
    K.glow(c, x, 40, 56, p[4], 0.22);
    c.beginPath(); c.arc(x, 44, 26, Math.PI, 0); c.closePath(); c.fillStyle = p[1]; c.fill();
    c.fillStyle = p[3]; c.fillRect(x - 26, 43, 52, 2);
    c.fillStyle = K.alpha(p[2], 0.75); c.fillRect(x - 2.2, 45, 4.4, 36); c.fillStyle = K.alpha("#fff", 0.6); c.fillRect(x - 1.4, 45, 0.9, 36);
    c.beginPath(); c.ellipse(x, 83, 19, 3.6, 0, 0, 6.2832); c.fillStyle = p[2]; c.fill();
    c.fillStyle = p[3]; c.fillRect(x + 9, 45, 0.5, 14); K.circle(c, x + 9.2, 60, 1.1, p[3]);
    c.fillStyle = "#141c2c"; c.fillRect(0, 88, 100, 12);
    paint(c, k);
  }],
  ["stage", "Stage Figure", (c, k) => {
    const p = k.p([INK, RED, YEL, "#e9e3d2", BLUE]);
    K.bg(c, p[0]);
    const x = 50 + k.s(8);
    K.circle(c, x, 18, 9, p[3]);
    c.fillStyle = p[4]; c.fillRect(x - 3, 27, 6, 9);
    K.poly(c, [[x, 30], [x + 27, 70], [x - 27, 70]], p[1]);
    c.beginPath(); c.ellipse(x, 70, 27, 5, 0, 0, 6.2832); c.fillStyle = p[2]; c.fill();
    K.circle(c, x - 25, 43, 5, p[2]); K.circle(c, x + 25, 43, 5, p[2]);
    c.fillStyle = p[3]; c.fillRect(x - 7, 74, 3, 16); c.fillRect(x + 4, 74, 3, 16);
    K.circle(c, x - 5.5, 92, 3.2, p[4]); K.circle(c, x + 5.5, 92, 3.2, p[4]);
    paint(c, k);
  }],
  ["mobile", "Mobile", (c, k) => {
    const p = k.p([PAPER, INK, RED, YEL, BLUE]);
    K.bg(c, p[0]);
    const tilt = -0.1 + k.s(0.12);
    c.strokeStyle = p[1]; c.lineWidth = 0.6;
    K.line(c, 44, 0, 44, 18, p[1], 0.5);
    function arm(x: number, y: number, len: number, a: number, depth: number): void {
      const lx = x - Math.cos(a) * len * 0.4, ly = y - Math.sin(a) * len * 0.4, rx = x + Math.cos(a) * len * 0.6, ry = y + Math.sin(a) * len * 0.6;
      K.line(c, lx, ly, rx, ry, p[1], 0.7);
      K.line(c, lx, ly, lx, ly + 12, p[1], 0.4);
      if (depth === 0) K.circle(c, lx, ly + 12 + 11, 11, p[2]);
      if (depth === 1) K.poly(c, [[lx, ly + 12], [lx + 8, ly + 26], [lx - 8, ly + 26]], p[3]);
      if (depth === 2) { c.fillStyle = p[4]; c.fillRect(lx - 6, ly + 12, 12, 12); }
      K.line(c, rx, ry, rx, ry + 9, p[1], 0.4);
      if (depth < 2) arm(rx, ry + 9, len * 0.72, -a * 1.3, depth + 1); else K.circle(c, rx, ry + 9 + 4, 4, p[1]);
    }
    arm(44, 18, 46, tilt, 0);
    paint(c, k);
  }],
  ["pointline", "Point and Line", (c, k) => {
    const p = k.p(["#e6dcc4", INK, RED, YEL, BLUE]);
    K.bg(c, p[0]);
    K.circle(c, 30 + k.s(5), 32 + k.s(5), 19, p[1]); K.circle(c, 30, 32, 9, p[4]);
    K.poly(c, [[52, 92], [92, 84], [64, 46]], K.alpha(p[3], 0.92));
    c.lineCap = "butt";
    K.line(c, 6, 88, 96, 14 + k.s(6), p[1], 1.6); K.line(c, 44, 6, 78, 96, p[1], 0.5); K.line(c, 8, 60, 60, 70, p[2], 3.2);
    for (let i = 0; i < 6; i++) K.line(c, 70 + i * 3.4, 18, 78 + i * 3.4, 34, p[1], 0.5);
    c.strokeStyle = p[2]; c.lineWidth = 1.4; c.beginPath(); c.arc(74, 60, 15, 3.6, 5.9); c.stroke();
    K.circle(c, 84, 40, 3.4, p[2]);
    for (let q = 0; q < 12; q++) { c.fillStyle = (q + Math.floor(q / 4)) % 2 ? p[1] : p[0]; c.fillRect(10 + (q % 4) * 3.4, 72 + Math.floor(q / 4) * 3.4, 3.4, 3.4); }
    paint(c, k);
  }],
  ["photogram", "Photogram", (c, k) => {
    K.bg(c, "#0b0b0d");
    // Objects laid on photo paper under the lamp: where they overlap, less light got through and the print is paler.
    c.save(); c.globalCompositeOperation = "lighter";
    const x = 40 + k.s(8), y = 44 + k.s(8);
    K.circle(c, x, y, 26, "rgba(235,235,225,0.34)"); K.circle(c, x + 18, y + 14, 17, "rgba(235,235,225,0.34)");
    c.strokeStyle = "rgba(235,235,225,0.5)"; c.lineWidth = 2.6; c.beginPath(); c.arc(x + 18, y + 14, 25, 0, 6.2832); c.stroke();
    c.translate(50, 50); c.rotate(-0.6 + k.s(0.3));
    c.fillStyle = "rgba(235,235,225,0.3)"; c.fillRect(-60, -5, 120, 10); c.fillRect(-60, 16, 120, 1.2);
    for (let i = 0; i < 16; i++) c.fillRect(-36 + i * 4.4, -22, 1.5, 12);
    c.restore();
    K.vignette(c, 0.5); K.grain(c, k, 0.16);
  }],
  ["chess", "Chess Set", (c, k) => {
    const p = k.p(["#c9c2ae", "#1c1c20", "#f3eee0", RED]);
    K.bg(c, p[0]);
    for (let i = 0; i < 16; i++) { if ((i + Math.floor(i / 4)) % 2) { c.fillStyle = K.alpha("#000", 0.08); c.fillRect((i % 4) * 25, Math.floor(i / 4) * 25, 25, 25); } }
    const base = 80;
    function sq(x: number, s: number, col: string, y?: number): void { c.fillStyle = col; c.fillRect(x - s / 2, (y || base) - s, s, s); }
    sq(15, 14, p[1]); c.fillStyle = p[0]; c.fillRect(15 - 1.2, base - 14, 2.4, 5); c.fillRect(15 - 7, base - 12.4, 14, 2);
    sq(36, 14, p[1]); K.circle(c, 36, base - 21, 7, p[1]);
    sq(57, 15, p[1]); c.save(); c.translate(57, base - 23); c.rotate(0.785); c.fillStyle = k.seeded && k.v() < 0.5 ? p[1] : p[3]; c.fillRect(-6, -6, 12, 12); c.restore();
    sq(80, 16, p[2]); c.save(); c.translate(80, base - 8); c.rotate(0.785); c.strokeStyle = p[1]; c.lineWidth = 2.4; c.beginPath(); c.moveTo(-9, 0); c.lineTo(9, 0); c.moveTo(0, -9); c.lineTo(0, 9); c.stroke(); c.restore();
    c.fillStyle = K.alpha("#000", 0.16); c.fillRect(4, base, 92, 2.4);
    sq(26, 8, p[2], 46); sq(46, 8, p[2], 46); sq(66, 8, p[2], 46);
    paint(c, k);
  }],
  ["quarters", "Quarter Circles", (c, k) => {
    const p = k.p([PAPER, RED, BLUE, YEL, INK]);
    K.bg(c, p[0]);
    for (let i = 0; i < 16; i++) {
      const x = (i % 4) * 25, y = Math.floor(i / 4) * 25, q = Math.floor(k.r() * 4 + (k.seeded ? k.v() * 4 : 0)) % 4, col = p[1 + Math.floor(k.r() * 4)];
      c.fillStyle = (i * 7) % 5 === 0 ? p[4] : p[0]; c.fillRect(x, y, 25, 25);
      const cx = x + (q % 2) * 25, cy = y + (q > 1 ? 25 : 0);
      c.save(); c.beginPath(); c.rect(x, y, 25, 25); c.clip();
      K.circle(c, cx, cy, 25, col === p[4] && (i * 7) % 5 === 0 ? p[3] : col);
      if (k.r() < 0.4) K.circle(c, cx, cy, 12, p[0]);
      c.restore();
    }
    paint(c, k);
  }],
  ["stairway", "Stairway", (c, k) => {
    const p = k.p(["#d8c9a8", BLUE, "#e0862a", "#f3ecd8", INK, RED]);
    K.bg(c, p[0]);
    for (let s = 0; s < 8; s++) { c.fillStyle = s % 2 ? K.alpha("#000", 0.1) : K.alpha("#fff", 0.16); K.poly(c, [[0, 100 - s * 14], [100, 62 - s * 14], [100, 76 - s * 14], [0, 114 - s * 14]], c.fillStyle); }
    [[24, 70, 1, 1], [46, 52, 2, 1.1], [70, 36, 5, 0.9], [84, 60, 4, 0.7]].forEach((f) => {
      const x = f[0] + k.s(3), y = f[1], m = f[3];
      K.circle(c, x, y - 21 * m, 5 * m, p[3]);
      K.poly(c, [[x - 7 * m, y - 15 * m], [x + 7 * m, y - 15 * m], [x + 4 * m, y + 6 * m], [x - 4 * m, y + 6 * m]], p[f[2]]);
      c.fillStyle = p[f[2]]; c.fillRect(x - 3.6 * m, y + 6 * m, 3 * m, 15 * m); c.fillRect(x + 0.6 * m, y + 6 * m, 3 * m, 15 * m);
    });
    paint(c, k);
  }],
  ["wheel", "Colour Star", (c, k) => {
    const cols = ["#f3d21c", "#f2a81e", "#ea6a1e", "#d5302a", "#b02a6a", "#6a2f8f", "#3a3a9c", "#1f5fb0", "#1f8fa0", "#2a9a5a", "#7ab83a", "#c8cf2a"];
    K.bg(c, "#18181c");
    const rot = -Math.PI / 2 + (k.seeded ? Math.floor(k.v() * 12) * 0.5236 : 0);
    for (let i = 0; i < 12; i++) {
      const a = rot + i * 0.5236;
      c.fillStyle = cols[i]; c.beginPath(); c.arc(50, 50, 42, a - 0.2618 + 0.012, a + 0.2618 - 0.012); c.arc(50, 50, 30, a + 0.2618 - 0.016, a - 0.2618 + 0.016, true); c.fill();
      }
    // The star inside the ring: three primaries meeting at the centre, a secondary between each pair.
    const V = [0, 1, 2, 3, 4, 5].map((j) => { const a2 = rot + j * 1.0472; return [50 + Math.cos(a2) * 27, 50 + Math.sin(a2) * 27]; });
    ([["#ea6a1e", 0], ["#6a2f8f", 2], ["#2a9a5a", 4]] as [string, number][]).forEach((s) => { K.poly(c, [V[s[1]], V[(s[1] + 1) % 6], V[(s[1] + 2) % 6]], s[0]); });
    ([["#f3d21c", 0], ["#d5302a", 2], ["#1f5fb0", 4]] as [string, number][]).forEach((s) => { K.poly(c, [[50, 50], V[s[1]], V[(s[1] + 2) % 6]], s[0]); });
    paint(c, k);
  }],
  ["teapot", "Tea Infuser", (c, k) => {
    const p = k.p(["#8a2f25", "#d9dcdf", "#9aa0a8", "#17171a", "#f6f6f2"]);
    K.bg(c, p[0]);
    const x = 46 + k.s(5);
    c.fillStyle = K.alpha("#000", 0.22); c.beginPath(); c.ellipse(x + 4, 80, 30, 4, 0, 0, 6.2832); c.fill();
    c.beginPath(); c.arc(x, 48, 27, 0, Math.PI); c.closePath(); c.fillStyle = K.lin(c, x - 27, 0, x + 27, 0, [[0, p[2]], [0.3, p[4]], [0.55, p[1]], [1, p[2]]]); c.fill();
    c.fillStyle = p[1]; c.fillRect(x - 27, 45, 54, 3.4);
    c.fillStyle = p[3]; c.beginPath(); c.arc(x + 9, 45, 14, Math.PI, 0); c.arc(x + 9, 45, 10.4, 0, Math.PI, true); c.fill();
    K.circle(c, x - 8, 42.6, 3, p[3]);
    K.poly(c, [[x - 26, 50], [x - 38, 45], [x - 38, 49], [x - 22, 58]], p[1]);
    c.fillStyle = p[2]; c.fillRect(x - 14, 73, 28, 2.4); c.fillRect(x - 1.2, 61, 2.4, 26 - 12);
    paint(c, k);
  }],
  ["balance", "Balance", (c, k) => {
    const p = k.p([BLUE, YEL, PAPER, INK, RED]);
    K.bg(c, p[0]);
    const x = 46 + k.s(6);
    K.poly(c, [[x, 56], [x + 30, 94], [x - 30, 94]], p[3]);
    K.circle(c, x - 4, 34, 22.5, p[1]);
    c.save(); c.translate(x + 30, 24); c.rotate(0.3 + k.s(0.2)); c.fillStyle = p[4]; c.fillRect(-8, -8, 16, 16); c.restore();
    c.fillStyle = p[2]; c.fillRect(0, 94, 100, 6);
    paint(c, k);
  }]
]);
