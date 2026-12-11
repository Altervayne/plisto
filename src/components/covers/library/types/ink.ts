/*
 * Ink Room: one loaded brush or one pen, on paper that drinks.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx } from "../kit";

const SEAL = "#d3381c";

function paper(c: Ctx, col: string, fibre?: string): void {
  K.bg(c, col);
  const r = K.rng(404);
  c.lineWidth = 0.12; c.strokeStyle = K.alpha(fibre || "#6a5a40", 0.2);
  for (let i = 0; i < 70; i++) { const x = r() * 100, y = r() * 100, a = r() * 6.28, l = 1 + r() * 3; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l, y + Math.sin(a + 0.8) * l, x + Math.cos(a) * l * 2, y + Math.sin(a) * l * 2); c.stroke(); }
}

// Where the brush runs dry the hairs split and the paper shows through in streaks.
function dry(c: Ctx, path: number[][], width: number, col: string, r: K.Rand, from: number): void {
  const n = path.length, start = Math.floor(n * from);
  c.lineCap = "butt";
  for (let s = 0; s < 9; s++) {
    const off = (r() - 0.5) * width * 0.9, begin = start + Math.floor(r() * (n - start) * 0.6);
    c.beginPath();
    for (let i = begin; i < n; i++) {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.sqrt(dx * dx + dy * dy) || 1;
      c.lineTo(path[i][0] - dy / len * off, path[i][1] + dx / len * off);
    }
    c.strokeStyle = col; c.lineWidth = width * (0.03 + r() * 0.07); c.stroke();
  }
}

function seal(c: Ctx, x: number, y: number, s: number): void {
  K.rrect(c, x, y, s, s, s * 0.14, SEAL);
  // The carved mark is a ring and a dot: a maker's chop that spells nothing in any script.
  c.strokeStyle = "rgba(255,240,225,0.85)"; c.lineWidth = s * 0.1; c.beginPath(); c.arc(x + s / 2, y + s / 2, s * 0.26, 0.5, 5.6); c.stroke();
  circleDot(c, x + s / 2, y + s / 2, s * 0.08);
}

function circleDot(c: Ctx, x: number, y: number, r: number): void { c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fillStyle = "rgba(255,240,225,0.85)"; c.fill(); }

function press(t: number): number { return 0.35 + 0.65 * Math.pow(1 - t, 1.5) + (t < 0.08 ? -0.3 * (1 - t / 0.08) : 0); }

export const ink = K.defineType("ink", [
  ["enso", "Enso", (c, k) => {
    const ink = "#15130f"; paper(c, "#efe9da");
    const pts = [], cx = 50 + k.s(3), cy = 51 + k.s(3), start = -1.2 + k.s(0.6);
    for (let i = 0; i <= 22; i++) { const a = start + i / 22 * 5.75, rr = 31 + Math.sin(i * 0.7) * 1.4 - i * 0.12; pts.push([cx + Math.cos(a) * rr * 1.03, cy + Math.sin(a) * rr]); }
    const path = K.brush(c, pts, 11, ink, k.r, (t) => { return 0.5 + 0.5 * Math.pow(1 - t, 0.8) + (t < 0.05 ? 0.25 : 0); }, 1);
    dry(c, path, 10, "#efe9da", k.r, 0.5);
    seal(c, 80, 82, 8);
    K.grain(c, k, 0.1);
  }],
  ["threestrokes", "Three Strokes", (c, k) => {
    const ink = "#12110f"; paper(c, "#e9e4d6");
    [[24, 15, 0.42], [50, 10.5, 0.55], [75, 6, 0.3]].forEach((s, i) => {
      const y = s[0] + k.s(2), path = K.brush(c, [[10 + i * 3, y + 1], [34, y - 1.4], [62, y + 1], [90 - i * 6 + k.s(4), y - 1]], s[1], ink, k.r, press, 1.4);
      dry(c, path, s[1], "#e9e4d6", k.r, s[2]);
    });
    seal(c, 12, 84, 7);
    K.grain(c, k, 0.1);
  }],
  ["bamboo", "Bamboo", (c, k) => {
    const ink = "#1a2a22"; paper(c, "#eef0e4", "#55705a");
    [[30, 7.5, 0.06, 1], [50, 5.4, -0.03, 0.55], [67, 3.2, 0.1, 0.32]].forEach((st) => {
      let x = st[0] + k.s(3), y = 104;
      while (y > -6) {
        const len = 15 + k.r() * 9, nx = x + st[2] * len;
        K.brush(c, [[x, y], [(x + nx) / 2 + 0.5, y - len / 2], [nx, y - len + 1.4]], st[1], K.alpha(ink, st[3]), k.r, (t) => { return 0.86 + 0.14 * Math.cos(t * 6.28); }, 0.5);
        c.strokeStyle = K.alpha(ink, st[3]); c.lineWidth = 0.7; c.beginPath(); c.moveTo(nx - st[1] * 0.62, y - len + 0.6); c.quadraticCurveTo(nx, y - len - 0.4, nx + st[1] * 0.62, y - len + 0.6); c.stroke();
        x = nx; y -= len;
      }
    });
    for (let i = 0; i < 9; i++) {
      const lx = 52 + k.r() * 30, ly = 14 + k.r() * 34, a = 0.5 + k.r() * 1.3, l = 12 + k.r() * 11;
      K.brush(c, [[lx, ly], [lx + Math.cos(a) * l * 0.5 + 1.5, ly + Math.sin(a) * l * 0.5], [lx + Math.cos(a) * l, ly + Math.sin(a) * l]], 3.6, ink, k.r, (t) => { return Math.sin(Math.PI * Math.pow(t, 0.6)); }, 0.3);
    }
    seal(c, 84, 84, 7);
    K.grain(c, k, 0.1);
  }],
  ["reeds", "Reeds", (c, k) => {
    const ink = "#f1ead8"; paper(c, "#1c2a3c", "#8aa0c0");
    for (let i = 0; i < 11; i++) {
      const x = 12 + i * 7.4 + (k.r() - 0.5) * 5, lean = (k.r() - 0.35) * 30 + k.s(4), h = 44 + k.r() * 40, tx = x + lean, ty = 100 - h;
      K.brush(c, [[x, 102], [x + lean * 0.2, 100 - h * 0.5], [tx, ty]], 1.2, K.alpha(ink, 0.9), k.r, (t) => { return 1 - t * 0.75; }, 0.3);
      if (i % 3 !== 1) K.brush(c, [[tx, ty], [tx + lean * 0.05 + 0.5, ty - 5], [tx + lean * 0.1 + 0.8, ty - 10]], 3.4, i % 4 === 0 ? "#d9a441" : ink, k.r, (t) => { return Math.sin(Math.PI * t); }, 0.4);
    }
    K.circle(c, 76 + k.s(6), 22, 8, K.alpha("#f1ead8", 0.16));
    K.grain(c, k, 0.1);
  }],
  ["blot", "Folded Blot", (c, k) => {
    const ink = "#17141a"; paper(c, "#ece8e0");
    const n = K.noise("blot" + (k.seeded ? k.v() : "")), cells: number[][] = [];
    for (let i = 0; i < 16; i++) cells.push([k.r() * 26, 16 + k.r() * 68, 3 + k.r() * 10]);
    [1, -1].forEach((m) => {
      cells.forEach((b, bi) => {
        c.beginPath();
        for (let a = 0; a <= 6.3; a += 0.2) { const rr = b[2] * (0.7 + K.fbm(n, bi * 7 + Math.cos(a) * 1.3 + Math.sin(a) * 2.1 + 9, 2) * 0.7); c.lineTo(50 + m * (b[0] + Math.cos(a) * rr * 0.9 - 2), b[1] + Math.sin(a) * rr); }
        c.fillStyle = bi % 5 === 0 ? K.alpha(SEAL, 0.82) : K.alpha(ink, 0.9); c.fill();
      });
      for (let d = 0; d < 9; d++) { const dr = K.rng(d * 11 + 5); K.circle(c, 50 + m * (26 + dr() * 16), 12 + dr() * 76, 0.4 + dr() * 1.3, ink); }
    });
    c.fillStyle = K.alpha("#000", 0.06); c.fillRect(49.8, 0, 0.4, 100);
    K.grain(c, k, 0.1);
  }],
  ["mist", "Mist Mountains", (c, k) => {
    const ink = "#1c2026"; paper(c, "#e8e6de");
    const n = K.noise("mist" + (k.seeded ? k.v() : ""));
    K.circle(c, 70 + k.s(8), 22, 6.5, K.alpha(SEAL, 0.8));
    for (let i = 0; i < 5; i++) {
      const base = 36 + i * 13, amp = 26 - i * 2;
      c.beginPath(); c.moveTo(-1, 101);
      for (let x = -1; x <= 101; x++) c.lineTo(x, base + 12 - Math.pow(K.fbm(n, x * 0.035 + i * 13, 4), 1.6) * amp * 2.2);
      c.lineTo(101, 101); c.closePath();
      // Each range is dark at its crest and washes out to bare paper at its foot.
      c.fillStyle = K.lin(c, 0, base - amp, 0, base + 22, [[0, K.alpha(ink, 0.2 + i * 0.17)], [1, K.alpha(ink, 0)]]); c.fill();
    }
    seal(c, 8, 85, 7);
    K.grain(c, k, 0.11);
  }],
  ["oneline", "One Line", (c, k) => {
    const ink = "#1b1a2e"; paper(c, "#f2efe8");
    const pts = [], n = K.noise("line" + (k.seeded ? k.v() : ""));
    for (let i = 0; i < 46; i++) { const a = i * 0.47, rr = 9 + K.fbm(n, i * 0.21, 2) * 34; pts.push([50 + Math.cos(a) * rr * 1.1 + (i - 23) * 0.5, 50 + Math.sin(a * 1.31) * rr]); }
    K.wobble(c, pts, ink, 0.9, k.r, 1.2);
    K.circle(c, pts[0][0], pts[0][1], 1.5, ink);
    K.circle(c, pts[45][0], pts[45][1], 2.6, SEAL);
    K.grain(c, k, 0.09);
  }],
  ["hatch", "Hatched Stone", (c, k) => {
    const ink = "#20180f"; paper(c, "#eee5cf");
    const cx = 48 + k.s(4), cy = 50, R = 31, lx = -0.55, ly = -0.6;
    c.lineCap = "round";
    // Pen shading: one pass of strokes for the half tone, a crossed pass where the stone turns away.
    [[0.7, 0.18, 2.1], [-0.5, 0.52, 2.4], [1.4, 0.78, 2.9]].forEach((h) => {
      const ca = Math.cos(h[0]), sa = Math.sin(h[0]);
      for (let u = -R; u <= R; u += h[2] * (0.75 + k.r() * 0.5)) {
        let seg = null;
        for (let v = -R; v <= R; v += 1.2) {
          const x = u * ca - v * sa, y = u * sa + v * ca, d2 = (x * x + y * y) / (R * R), inside = d2 < 1;
          const z = inside ? Math.sqrt(1 - d2) : 0, shade = inside ? 1 - (x / R * lx + y / R * ly + z * 0.75) / 1.1 : 0;
          if (inside && shade > h[1]) { if (!seg) { seg = true; c.beginPath(); c.moveTo(cx + x + (k.r() - 0.5) * 0.8, cy + y + (k.r() - 0.5) * 0.8); } else c.lineTo(cx + x + (k.r() - 0.5) * 0.35, cy + y + (k.r() - 0.5) * 0.35); }
          else if (seg) { c.strokeStyle = ink; c.lineWidth = 0.32 + k.r() * 0.22; c.stroke(); seg = null; }
        }
        if (seg) { c.strokeStyle = ink; c.lineWidth = 0.4; c.stroke(); }
      }
    });
    for (let g = 0; g < 26; g++) { const gx = cx - 26 + g * 2.6 + k.r(); K.line(c, gx, 83 + k.r() * 1.5, gx + 7 + k.r() * 4, 84 + k.r() * 2, ink, 0.34); }
    K.grain(c, k, 0.1);
  }],
  ["spill", "Gold Spill", (c, k) => {
    const gold = "#e2b54a"; paper(c, "#121118", "#5a5570");
    const cx = 44 + k.s(8), cy = 46 + k.s(8), n = K.noise("spill" + (k.seeded ? k.v() : ""));
    c.fillStyle = gold; c.beginPath();
    for (let a = 0; a <= 6.3; a += 0.04) { const spike = Math.pow(K.fbm(n, a * 5.2, 2), 5) * 70, rr = 13 + K.fbm(n, a * 1.4 + 20, 3) * 8 + spike; c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    c.fill();
    for (let i = 0; i < 60; i++) { const da = k.r() * 6.28, d = 20 + Math.pow(k.r(), 1.6) * 50; K.circle(c, cx + Math.cos(da) * d, cy + Math.sin(da) * d, 0.25 + Math.pow(k.r(), 3) * 2.6, gold); }
    K.circle(c, cx - 4, cy - 4, 5, K.alpha("#fff3c8", 0.25));
    K.grain(c, k, 0.1);
  }],
  ["koi", "Two Koi", (c, k) => {
    const ink = "#16161c"; paper(c, "#e6ebe8", "#4a6a70");
    const rot = k.s(0.7);
    ([[0, ink], [Math.PI, SEAL]] as [number, string][]).forEach((f) => {
      const pts = [];
      for (let i = 0; i <= 8; i++) { const a = f[0] + rot + i * 0.3; pts.push([50 + Math.cos(a) * 24, 50 + Math.sin(a) * 24]); }
      K.brush(c, pts, 13, f[1], k.r, (t) => { return t < 0.2 ? 0.5 + t * 2.5 : Math.pow(1 - (t - 0.2) / 0.8, 0.8) + 0.06; }, 0.5);
      const e = pts[8], a2 = f[0] + rot + 2.4 + 1.57;
      K.brush(c, [e, [e[0] + Math.cos(a2 - 0.6) * 5, e[1] + Math.sin(a2 - 0.6) * 5], [e[0] + Math.cos(a2 - 0.9) * 10, e[1] + Math.sin(a2 - 0.9) * 10]], 3.4, K.alpha(f[1], 0.8), k.r);
      K.brush(c, [e, [e[0] + Math.cos(a2 + 0.5) * 5, e[1] + Math.sin(a2 + 0.5) * 5], [e[0] + Math.cos(a2 + 0.8) * 9, e[1] + Math.sin(a2 + 0.8) * 9]], 3, K.alpha(f[1], 0.8), k.r);
    });
    for (let r2 = 0; r2 < 3; r2++) { c.strokeStyle = K.alpha("#4a6a70", 0.22); c.lineWidth = 0.4; c.beginPath(); c.arc(50, 50, 38 + r2 * 4, 0.4 + r2, 2.2 + r2 * 1.3); c.stroke(); }
    K.grain(c, k, 0.1);
  }],
  ["downpour", "Downpour", (c, k) => {
    const ink = "#10131c"; paper(c, "#dfe3e4", "#4a5a6a");
    const lean = 0.3 + k.s(0.1);
    for (let i = 0; i < 46; i++) {
      const x = -20 + k.r() * 130, y = -10 + k.r() * 100, l = 10 + k.r() * 26, w = 0.5 + Math.pow(k.r(), 2) * 3.2;
      K.brush(c, [[x, y], [x - l * lean * 0.5, y + l * 0.5], [x - l * lean, y + l]], w, K.alpha(ink, 0.35 + k.r() * 0.6), k.r, (t) => { return Math.pow(t, 0.5) * (1 - Math.pow(t, 6)); }, 0.2);
    }
    seal(c, 82, 10, 7);
    K.grain(c, k, 0.1);
  }],
  ["asemic", "Unread Letter", (c, k) => {
    const ink = "#191512"; paper(c, "#eadfc6");
    // Writing with the meaning left out: columns of joined strokes that keep the rhythm of a hand.
    for (let col = 0; col < 4; col++) {
      const x = 80 - col * 20 + k.s(1.5);
      let y = 10;
      const glyphs = col === 3 ? 4 : 6;
      for (let g = 0; g < glyphs; g++) {
        const strokes = 2 + Math.floor(k.r() * 3);
        for (let s = 0; s < strokes; s++) {
          const ax = x + (k.r() - 0.5) * 9, ay = y + k.r() * 8, bx = x + (k.r() - 0.5) * 11, by = y + 3 + k.r() * 8;
          K.brush(c, [[ax, ay], [(ax + bx) / 2 + (k.r() - 0.5) * 6, (ay + by) / 2 + (k.r() - 0.5) * 4], [bx, by]], 1.4 + k.r() * 1.8, ink, k.r, press, 0.3);
        }
        y += 13.5;
      }
    }
    seal(c, 16, 80, 8);
    K.grain(c, k, 0.1);
  }],
  ["tideline", "Tide Lines", (c, k) => {
    const ink = "#1d3a66"; paper(c, "#eef0ee", "#4a6080");
    const n = K.noise("tide" + (k.seeded ? k.v() : ""));
    for (let i = 0; i < 7; i++) {
      const y = 12 + i * 12.5 + k.s(1.2), h = 7 + (i % 3) * 2.2, a = 0.18 + (i * 3 % 7) / 7 * 0.6, top = [], bot = [];
      for (let x = -2; x <= 102; x += 4) { top.push([x, y + (K.fbm(n, x * 0.07 + i * 9, 2) - 0.5) * 3]); bot.push([x, y + h + (K.fbm(n, x * 0.09 + i * 9 + 60, 2) - 0.5) * 5]); }
      K.poly(c, K.curve(top, 4).concat(K.curve(bot, 4).reverse()), K.alpha(ink, a));
      // Pigment settles at the lower edge of a wet stroke.
      c.beginPath(); K.curve(bot, 4).forEach((q) => { c.lineTo(q[0], q[1]); }); c.strokeStyle = K.alpha(ink, Math.min(1, a + 0.25)); c.lineWidth = 0.6; c.stroke();
    }
    K.grain(c, k, 0.1);
  }],
  ["branch", "Moon and Branch", (c, k) => {
    const ink = "#14110f"; paper(c, "#d9d6cc");
    K.circle(c, 60 + k.s(8), 40 + k.s(6), 25, "#f6f3e8");
    function limb(x: number, y: number, a: number, len: number, w: number, depth: number): void {
      const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
      K.brush(c, [[x, y], [(x + ex) / 2 + (k.r() - 0.5) * 5, (y + ey) / 2 + (k.r() - 0.5) * 5], [ex, ey]], w, ink, k.r, (t) => { return 1 - t * 0.45; }, 0.5);
      if (depth > 0) { limb(ex, ey, a + 0.3 + k.r() * 0.5, len * 0.72, w * 0.6, depth - 1); if (k.r() < 0.8) limb(ex, ey, a - 0.35 - k.r() * 0.5, len * 0.62, w * 0.55, depth - 1); }
      else for (let b = 0; b < 2; b++) K.circle(c, ex + (k.r() - 0.5) * 6, ey + (k.r() - 0.5) * 6, 1.1 + k.r() * 0.9, SEAL);
    }
    limb(-3, 88, -0.5 + k.s(0.08), 34, 5.2, 3);
    K.grain(c, k, 0.1);
  }]
]);
