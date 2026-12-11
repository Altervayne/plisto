/*
 * Back of the Notebook: what a ballpoint draws in the margin while the record plays.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

const F = K.FONT;
const BLUE = "#1f3fa8", BLACK = "#1c1c22", RED = "#d02a2a", PENCIL = "#5a5a60";

type Kind = "lined" | "legal" | "grid" | "dots" | "kraft" | "black";

function paper(c: Ctx, kind: Kind): void {
  const r = K.rng(77);
  let i: number;
  if (kind === "lined" || kind === "legal") {
    K.bg(c, kind === "legal" ? "#f6e98a" : "#f6f5ee");
    for (i = 12; i < 100; i += 6.4) { c.fillStyle = K.alpha(kind === "legal" ? "#4a7ab8" : "#7aa0d8", 0.55); c.fillRect(0, i, 100, 0.28); }
    c.fillStyle = K.alpha("#e04a4a", 0.7); c.fillRect(13, 0, 0.3, 100); if (kind === "legal") c.fillRect(14, 0, 0.3, 100);
    if (kind === "lined") [18, 50, 82].forEach((y) => { K.circle(c, 5.4, y, 2.2, "#22232a"); K.circle(c, 5.4, y, 2.2); c.strokeStyle = K.alpha("#000", 0.2); c.lineWidth = 0.3; c.stroke(); });
  } else if (kind === "grid") {
    K.bg(c, "#f4f6f4");
    for (i = 0; i <= 100; i += 5) { c.fillStyle = K.alpha("#6aa8c8", i % 25 === 0 ? 0.6 : 0.32); c.fillRect(i, 0, 0.22, 100); c.fillRect(0, i, 100, 0.22); }
  } else if (kind === "dots") {
    K.bg(c, "#f3f1ea");
    for (let y = 5; y < 100; y += 6) for (let x = 5; x < 100; x += 6) K.circle(c, x, y, 0.32, "#a8a8a8");
  } else if (kind === "kraft") {
    K.bg(c, "#c2a070");
    for (i = 0; i < 240; i++) { c.fillStyle = K.alpha(r() < 0.5 ? "#7a5a30" : "#e8d0a0", 0.2); c.fillRect(r() * 100, r() * 100, 0.4 + r() * 2.4, 0.2); }
  } else K.bg(c, "#17171c");
}

// A ballpoint line: gone over twice, never in quite the same place, with a blob where the pen rested.
function pen(c: Ctx, k: CoverContext, pts: number[][], col: string, w?: number, shake?: number): void {
  K.wobble(c, pts, K.alpha(col, 0.85), w || 0.6, k.r, shake == null ? 0.9 : shake);
  K.wobble(c, pts, K.alpha(col, 0.55), (w || 0.6) * 0.8, k.r, shake == null ? 0.9 : shake);
}

function loop(pts: number[][]): number[][] { return pts.concat([pts[0], pts[1]]); }

// Shading by scribble: one zigzag kept inside the shape by the clip.
function scribble(c: Ctx, k: CoverContext, pts: number[][], col: string, gap: number, ang?: number): void {
  c.save(); K.poly(c, pts); c.clip();
  c.translate(50, 50); c.rotate(ang || -0.8); c.translate(-50, -50);
  const z = []; for (let y = -30, i = 0; y < 130; y += gap, i++) z.push([i % 2 ? 130 : -30, y + (k.r() - 0.5) * gap * 0.6]);
  c.beginPath(); z.forEach((q) => { c.lineTo(q[0], q[1]); }); c.strokeStyle = K.alpha(col, 0.7); c.lineWidth = 0.5; c.lineJoin = "round"; c.stroke();
  c.restore();
}

function done(c: Ctx, k: CoverContext): void { K.grain(c, k, 0.08); }

export const notebook = K.defineType("notebook", [
  ["cubes", "Margin Cubes", (c, k) => {
    paper(c, "lined");
    [[40, 70, 15], [58, 64, 15], [48, 49, 15], [70, 44, 11], [30, 40, 9], [62, 26, 8]].forEach((q, i) => {
      const x = q[0] + k.s(3), y = q[1] + k.s(3), s = q[2], d = s * 0.45, col = i === 3 ? RED : BLUE;
      pen(c, k, loop([[x, y], [x + s, y], [x + s, y + s], [x, y + s]]), col);
      pen(c, k, [[x, y], [x + d, y - d], [x + s + d, y - d], [x + s, y]], col);
      pen(c, k, [[x + s + d, y - d], [x + s + d, y + s - d], [x + s, y + s]], col);
      scribble(c, k, [[x + s, y], [x + s + d, y - d], [x + s + d, y + s - d], [x + s, y + s]], col, 1.5);
    });
    done(c, k);
  }],
  ["spirals", "Spirals", (c, k) => {
    paper(c, "grid");
    ([[30, 32, 22, BLUE], [70, 60, 26, BLACK], [26, 76, 14, RED], [76, 20, 11, BLUE], [50, 88, 7, BLACK]] as [number, number, number, string][]).forEach((s) => {
      const pts = [], turns = s[2] / 2.6, cx = s[0] + k.s(4), cy = s[1] + k.s(4);
      for (let a = 0; a < turns * 6.28; a += 0.5) { const r = a / (turns * 6.28) * s[2]; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
      K.wobble(c, pts, K.alpha(s[3], 0.85), 0.6, k.r, 0.7);
    });
    done(c, k);
  }],
  ["stars", "Five Points", (c, k) => {
    paper(c, "legal");
    for (let i = 0; i < 9; i++) {
      const cx = 26 + (i % 3) * 27 + (k.r() - 0.5) * 9 + k.s(2), cy = 18 + Math.floor(i / 3) * 29 + (k.r() - 0.5) * 9, R = 7 + k.r() * 7, rot = k.r() * 1.2, pts = [];
      // Drawn the way everyone learns it: five strokes without lifting the pen.
      for (let p = 0; p <= 5; p++) { const a = rot - 1.57 + p * 2.513; pts.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]); }
      c.beginPath(); pts.forEach((q) => { c.lineTo(q[0] + (k.r() - 0.5) * 1.2, q[1] + (k.r() - 0.5) * 1.2); });
      c.strokeStyle = K.alpha(i === 4 ? RED : BLUE, 0.85); c.lineWidth = 0.6; c.lineJoin = "round"; c.lineCap = "round"; c.stroke();
      if (i % 4 === 1) { const o = []; for (let q2 = 0; q2 < 10; q2++) { const a2 = rot - 1.57 + q2 * 0.628, rr = q2 % 2 ? R * 0.38 : R; o.push([cx + Math.cos(a2) * rr, cy + Math.sin(a2) * rr]); } scribble(c, k, o, BLUE, 1.2); }
    }
    done(c, k);
  }],
  ["titlepage", "Title Page", (c, k) => {
    paper(c, "lined");
    const t = k.title || k.untitled;
    c.save(); c.translate(56, 46); c.rotate(-0.06 + k.s(0.04)); c.translate(-56, -46);
    // Block capitals gone over until they are bold, with a shadow added when the song ran long.
    K.fit(c, t, { x: 19.2, y: 15.2, w: 74, h: 60, max: 20, lines: 4, lead: 1, fill: K.alpha(RED, 0.7), family: F.marker, weight: 700, upper: true, valign: "middle", align: "center" });
    const res = K.fit(c, t, { x: 18, y: 14, w: 74, h: 60, max: 20, lines: 4, lead: 1, fill: BLUE, family: F.marker, weight: 700, upper: true, valign: "middle", align: "center" });
    c.restore();
    const uy = Math.min(90, res.bottom + 5);
    pen(c, k, [[24, uy], [40, uy - 1.6], [56, uy + 1], [72, uy - 1.2], [88, uy]], BLUE, 0.8, 1.2);
    pen(c, k, [[28, uy + 3], [46, uy + 2], [66, uy + 4], [84, uy + 2.6]], BLUE, 0.6, 1.2);
    done(c, k);
  }],
  ["squares", "Filled Squares", (c, k) => {
    paper(c, "grid");
    const cx = 9 + Math.round(k.s(2)), cy = 9 + Math.round(k.s(2));
    for (let j = 2; j < 18; j++) for (let i = 2; i < 18; i++) {
      const d = Math.abs(i - cx) + Math.abs(j - cy);
      if (d % 3 !== 0 || d > 9) continue;
      const x = i * 5, y = j * 5;
      // Pencil, one square at a time, each shaded in whichever direction the hand was resting.
      c.save(); c.beginPath(); c.rect(x + 0.3, y + 0.3, 4.4, 4.4); c.clip();
      c.strokeStyle = K.alpha(d === 0 ? RED : PENCIL, 0.75); c.lineWidth = 0.5; c.beginPath();
      const flip = k.r() < 0.5;
      for (let h = -5; h < 6; h += 0.9) { c.moveTo(x + h + (k.r() - 0.5) * 0.4, flip ? y : y + 5); c.lineTo(x + h + 5, flip ? y + 5 : y); }
      c.stroke(); c.restore();
    }
    done(c, k);
  }],
  ["plane", "Paper Plane", (c, k) => {
    paper(c, "dots");
    const x = 66 + k.s(6), y = 28 + k.s(5);
    pen(c, k, loop([[x + 20, y - 12], [x - 14, y + 2], [x - 2, y + 7]]), BLACK, 0.6, 0.6);
    pen(c, k, [[x + 20, y - 12], [x - 2, y + 7], [x, y + 16], [x + 5, y + 9]], BLACK, 0.6, 0.6);
    pen(c, k, [[x + 5, y + 9], [x + 20, y - 12]], BLACK, 0.6, 0.6);
    scribble(c, k, [[x - 2, y + 7], [x, y + 16], [x + 5, y + 9]], BLACK, 1.1);
    // Where it has been: one loop and a long glide, in dashes.
    const trail = K.curve([[x - 14, y + 12], [x - 30, y + 24], [x - 42, y + 16], [x - 36, y + 4], [x - 24, y + 14], [x - 32, y + 40], [x - 56, y + 56], [8, 90]], 10);
    c.strokeStyle = K.alpha(BLUE, 0.85); c.lineWidth = 0.55; c.lineCap = "round";
    for (let i = 0; i < trail.length - 2; i += 3) { c.beginPath(); c.moveTo(trail[i][0] + (k.r() - 0.5) * 0.6, trail[i][1]); c.lineTo(trail[i + 2][0], trail[i + 2][1] + (k.r() - 0.5) * 0.6); c.stroke(); }
    done(c, k);
  }],
  ["eye", "Gel Pen Eye", (c, k) => {
    paper(c, "black");
    const W = "#f1f0ea", S = "#b8c4d8", cx = 50 + k.s(4), cy = 50 + k.s(4);
    pen(c, k, [[cx - 34, cy], [cx - 16, cy - 15], [cx, cy - 19], [cx + 16, cy - 15], [cx + 34, cy]], W, 0.7);
    pen(c, k, [[cx - 34, cy], [cx - 16, cy + 13], [cx, cy + 16], [cx + 16, cy + 13], [cx + 34, cy]], W, 0.7);
    const iris = []; for (let a = 0; a <= 6.4; a += 0.4) iris.push([cx + Math.cos(a) * 15, cy + Math.sin(a) * 15]);
    pen(c, k, iris, S, 0.6, 0.6);
    for (let i = 0; i < 34; i++) { const a2 = i * 0.1848 + k.r() * 0.1, r0 = 6 + k.r() * 2, r1 = 11 + k.r() * 3.4; K.line(c, cx + Math.cos(a2) * r0, cy + Math.sin(a2) * r0, cx + Math.cos(a2) * r1, cy + Math.sin(a2) * r1, K.alpha(i % 5 ? S : "#f0c84a", 0.8), 0.4); }
    K.circle(c, cx, cy, 5.6, W); K.circle(c, cx + 1.6, cy - 1.8, 1.5, "#17171c");
    for (let l = 0; l < 9; l++) { const lx = cx - 26 + l * 6.5, ly = cy - 19 + Math.pow(Math.abs(l - 4) / 4, 2) * 14; pen(c, k, [[lx, ly + 3], [lx + (l - 4) * 0.8, ly - 2], [lx + (l - 4) * 1.6, ly - 7 - k.r() * 3]], W, 0.5, 0.5); }
    done(c, k);
  }],
  ["amp", "Practice Amp", (c, k) => {
    paper(c, "lined");
    const x = 30 + k.s(4), y = 26 + k.s(4);
    pen(c, k, loop([[x, y], [x + 50, y], [x + 50, y + 56], [x, y + 56]]), BLACK, 0.8);
    pen(c, k, [[x, y + 12], [x + 50, y + 12]], BLACK, 0.6);
    for (let kn = 0; kn < 5; kn++) { const kx = x + 7 + kn * 9, ring = []; for (let a = 0; a <= 6.6; a += 0.8) ring.push([kx + Math.cos(a) * 2.4, y + 6 + Math.sin(a) * 2.4]); pen(c, k, ring, BLACK, 0.5, 0.4); K.line(c, kx, y + 6, kx + Math.cos(kn * 1.3 + k.s(2)) * 2.4, y + 6 + Math.sin(kn * 1.3) * 2.4, BLACK, 0.5); }
    [19, 13, 6].forEach((r, i) => { const ring = []; for (let a = 0; a <= 6.5; a += 0.35) ring.push([x + 25 + Math.cos(a) * r, y + 34 + Math.sin(a) * r]); pen(c, k, ring, BLACK, 0.6, 0.7); if (i === 2) scribble(c, k, ring, BLACK, 1.1); });
    // It is loud: the pen says so in red.
    [[x + 58, y + 14, 0.3], [x + 62, y + 40, -0.2], [x - 12, y + 22, 2.9]].forEach((b) => {
      c.save(); c.translate(b[0], b[1]); c.rotate(b[2]); pen(c, k, [[0, 0], [7, -3], [5, 1], [13, -2]], RED, 0.7, 0.5); c.restore();
    });
    done(c, k);
  }],
  ["orbits", "Orbits", (c, k) => {
    paper(c, "dots");
    const cx = 50 + k.s(4), cy = 52 + k.s(4), tilt = -0.3 + k.s(0.2);
    const sun = []; for (let a = 0; a < 40; a += 0.7) sun.push([cx + Math.cos(a) * (1 + a * 0.13), cy + Math.sin(a) * (1 + a * 0.13)]);
    K.wobble(c, sun, K.alpha("#e89a1c", 0.9), 0.7, k.r, 0.8);
    ([[15, 0.5, BLUE], [24, 2.6, RED], [33, 4.4, BLACK], [43, 1.4, BLUE]] as [number, number, string][]).forEach((o, i) => {
      const ring = []; for (let t = 0; t <= 6.5; t += 0.3) ring.push([cx + Math.cos(t) * o[0] * Math.cos(tilt) - Math.sin(t) * o[0] * 0.42 * Math.sin(tilt), cy + Math.cos(t) * o[0] * Math.sin(tilt) + Math.sin(t) * o[0] * 0.42 * Math.cos(tilt)]);
      K.wobble(c, ring, K.alpha(BLACK, 0.6), 0.4, k.r, 0.5);
      const pa = o[1] + k.s(1.5), px2 = cx + Math.cos(pa) * o[0] * Math.cos(tilt) - Math.sin(pa) * o[0] * 0.42 * Math.sin(tilt), py = cy + Math.cos(pa) * o[0] * Math.sin(tilt) + Math.sin(pa) * o[0] * 0.42 * Math.cos(tilt), pr = 1.6 + i * 0.7;
      const body = []; for (let b = 0; b <= 6.6; b += 0.7) body.push([px2 + Math.cos(b) * pr, py + Math.sin(b) * pr]);
      pen(c, k, body, o[2], 0.6, 0.4); scribble(c, k, body, o[2], 0.9);
      if (i === 2) pen(c, k, [[px2 - 6, py + 1.6], [px2, py - 0.4], [px2 + 6, py - 2]], o[2], 0.5, 0.3);
    });
    for (let s = 0; s < 9; s++) { const sx = 8 + k.r() * 84, sy = 6 + k.r() * 88; K.line(c, sx - 1.2, sy, sx + 1.2, sy, BLUE, 0.4); K.line(c, sx, sy - 1.2, sx, sy + 1.2, BLUE, 0.4); }
    done(c, k);
  }],
  ["scallops", "Fineliner Scales", (c, k) => {
    paper(c, "kraft");
    const R = 8.4;
    let n = 0;
    const inked = Math.floor(k.r() * 5 + (k.seeded ? k.v() * 5 : 0)) % 5;
    for (let row = 12; row >= 0; row--) for (let x = -R + (row % 2 ? R : 0); x < 100 + R; x += R * 2) {
      const y = 100 - row * R * 0.9 + 3; n++;
      c.beginPath(); c.arc(x, y, R, Math.PI, 0); c.closePath(); c.fillStyle = n % 5 === inked ? BLACK : "#c2a070"; c.fill();
      // Each scale is one arc and then smaller arcs inside it until there is no room left.
      for (let q = 0; q < 4; q++) { const pts = [], rr = R * (1 - q * 0.24); for (let a = Math.PI; a <= 6.3; a += 0.35) pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]); K.wobble(c, pts, n % 5 === inked ? "#e8d0a0" : BLACK, q ? 0.35 : 0.6, k.r, 0.5); }
    }
    done(c, k);
  }],
  ["arrows", "This Way", (c, k) => {
    paper(c, "grid");
    const odd = Math.floor(k.r() * 20 + (k.seeded ? k.v() * 20 : 0)) % 20;
    for (let i = 0; i < 20; i++) {
      const x = 10 + (i % 4) * 22 + (k.r() - 0.5) * 6, y = 12 + Math.floor(i / 4) * 18.5 + (k.r() - 0.5) * 5, l = 11 + k.r() * 5, back = i === odd, col = back ? RED : BLUE;
      c.save(); c.translate(x + l / 2, y); c.rotate((back ? Math.PI : 0) + (k.r() - 0.5) * 0.3);
      pen(c, k, [[-l / 2, 0], [0, 0.5], [l / 2, 0]], col, 0.7, 0.6);
      pen(c, k, [[l / 2 - 4, -3.2], [l / 2, 0], [l / 2 - 4, 3.2]], col, 0.7, 0.5);
      c.restore();
    }
    done(c, k);
  }],
  ["tally", "Tally", (c, k) => {
    paper(c, "legal");
    const total = 37 + Math.round(k.s(9));
    let n = 0;
    const ring = 2 + Math.floor(k.r() * 4);
    for (let row = 0; row < 5 && n < total; row++) for (let g = 0; g < 3 && n < total; g++) {
      const x = 20 + g * 26, y = 15 + row * 17.4;
      for (let s = 0; s < 4 && n < total; s++, n++) pen(c, k, [[x + s * 3.6, y], [x + s * 3.6 + (k.r() - 0.5), y + 11]], BLACK, 0.7, 0.6);
      if (n < total) { pen(c, k, [[x - 2.4, y + 9], [x + 13.4, y + 2]], BLACK, 0.7, 0.6); n++; }
      if (row * 3 + g === ring) { const o = []; for (let a = 0; a <= 6.9; a += 0.5) o.push([x + 5.4 + Math.cos(a) * 12, y + 5.6 + Math.sin(a) * 8.4]); pen(c, k, o, RED, 0.7, 0.9); }
    }
    done(c, k);
  }],
  ["highlighter", "Highlighted", (c, k) => {
    paper(c, "lined");
    const marks: Record<number, string> = { 2: "#fff03a", 5: "#ff8ad0", 9: "#8af0a0" }, shift = k.seeded ? Math.floor(k.v() * 3) : 0;
    for (let l = 0; l < 13; l++) {
      const y = 12 + l * 6.4 + 6.4 - 1.4, len = 40 + k.r() * 40;
      let pts: number[][] = [];
      if (marks[(l + shift) % 13]) { c.save(); c.globalCompositeOperation = "multiply"; c.fillStyle = K.alpha(marks[(l + shift) % 13], 0.85); c.beginPath(); c.moveTo(17 + k.r() * 2, y - 3.6); c.lineTo(18 + len + k.r() * 2, y - 4 + k.r()); c.lineTo(18.6 + len, y + 1.2); c.lineTo(16.4, y + 1.4 + k.r() * 0.6); c.fill(); c.restore(); }
      // Handwriting too small to read: loops and gaps with the rhythm of words.
      for (let x = 0; x < len; x += 1.5) { if (k.r() < 0.13) { if (pts.length > 2) K.wobble(c, pts, K.alpha(BLUE, 0.85), 0.45, k.r, 0.5); pts = []; x += 1.6; continue; } pts.push([17 + x, y - (Math.floor(x / 1.5) % 2 ? 2.6 * (0.5 + k.r() * 0.8) : 0.2)]); }
      if (pts.length > 2) K.wobble(c, pts, K.alpha(BLUE, 0.85), 0.45, k.r, 0.5);
    }
    // The mug went down on the page at some point.
    const mx = 70 + k.s(10), my = 70 + k.s(8);
    c.strokeStyle = K.alpha("#8a5a2a", 0.3); c.lineWidth = 1.3; c.beginPath(); c.arc(mx, my, 14, 0.4, 5.6); c.stroke();
    c.strokeStyle = K.alpha("#8a5a2a", 0.2); c.lineWidth = 0.5; c.beginPath(); c.arc(mx, my, 15.2, 0, 6.2832); c.stroke();
    done(c, k);
  }]
]);
