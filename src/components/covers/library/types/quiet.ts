/*
 * Quiet Editions: a chamber label's sleeves, mostly empty, the title small and to one side.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

const F = K.FONT;

// The label's one typographic rule: light sans, small, wide margins, never centred.
function title(c: Ctx, k: CoverContext, x: number, y: number, col: string, align?: "left" | "center" | "right", w?: number): void {
  K.fit(c, k.title, { x, y, w: w || 56, h: 16, max: 5.4, min: 2.8, lines: 3, lead: 1.2, fill: col, family: F.ui, weight: 400, align: align || "left", valign: "top", track: 0.02 });
}

function field(c: Ctx, stops: [number, string][], ang?: boolean): void {
  c.fillStyle = ang ? K.lin(c, 0, 0, 100, 100, stops) : K.lin(c, 0, 0, 0, 100, stops);
  c.fillRect(-1, -1, 102, 102);
}

// A hairline never goes under most of a device pixel, so a small cover keeps its one mark.
function thin(k: CoverContext, w: number): number {
  return Math.max(w, k.px * 0.85);
}

// Small figures grow a little on a small cover, up to twice their drawn size.
function lift(k: CoverContext): number {
  return Math.max(1, Math.min(2, k.px * 1.5));
}

function hush(c: Ctx, k: CoverContext, g?: number): void {
  K.vignette(c, 0.18);
  K.grain(c, k, g || 0.15);
}

export const quiet = K.defineType("quiet", [
  ["greysea", "Grey Sea", (c, k) => {
    const p = k.p(["#c9cdd0", "#aab2b8", "#6a747c", "#4a545c"]), hz = 58 + k.s(8);
    c.fillStyle = K.lin(c, 0, 0, 0, hz, [[0, p[0]], [1, p[1]]]);
    c.fillRect(0, 0, 100, hz);
    c.fillStyle = K.lin(c, 0, hz, 0, 100, [[0, p[2]], [1, p[3]]]);
    c.fillRect(0, hz, 100, 100 - hz);
    c.fillStyle = K.lin(c, 0, hz - 3, 0, hz + 3, [[0, K.alpha(p[1], 0)], [0.5, K.alpha("#dfe3e6", 0.55)], [1, K.alpha(p[2], 0)]]);
    c.fillRect(0, hz - 3, 100, 6);
    title(c, k, 8, 8, "#2a3036");
    hush(c, k);
  }],
  ["oneline", "Plumb Line", (c, k) => {
    const p = k.p(["#e6e4de", "#1c1c1e"]);
    K.bg(c, p[0]);
    const x = 70 + k.s(10);
    const lw = thin(k, 0.3);
    c.fillStyle = p[1];
    c.fillRect(x - lw / 2, 0, lw, 74 + k.s(8));
    K.circle(c, x, 75 + k.s(0), 1.1 * lift(k), p[1]);
    title(c, k, 8, 78, "#1c1c1e");
    hush(c, k, 0.12);
  }],
  ["snowfence", "Snow Fence", (c, k) => {
    const p = k.p(["#eceef0", "#d4d9de", "#3a3e44"]);
    field(c, [[0, p[1]], [0.5, p[0]], [1, "#f6f7f8"]]);
    // Posts going away over a rise; the snow has taken the wire between them.
    for (let i = 0; i < 11; i++) {
      const t = i / 10, x = 8 + t * 84 + k.s(0.6), y = 62 - Math.sin(t * 2.6) * 9 - t * 6, h = (7 - t * 4.6) * (0.75 + lift(k) * 0.25);
      c.fillStyle = K.alpha(p[2], 0.85 - t * 0.5);
      c.fillRect(x, y - h, thin(k, 0.5 - t * 0.2), h);
      c.fillStyle = K.alpha(p[1], 0.7);
      c.fillRect(x + 0.5, y - 0.3, h * 1.4, 0.35);
    }
    title(c, k, 8, 8, "#3a3e44");
    hush(c, k, 0.12);
  }],
  ["bluefield", "Blue Field", (c, k) => {
    const p = k.p(["#12244a", "#1a3466", "#e8e6dc"]);
    field(c, [[0, p[0]], [1, p[1]]], true);
    c.strokeStyle = p[2];
    c.lineWidth = thin(k, 0.3);
    c.beginPath();
    c.arc(64 + k.s(12), 60 + k.s(12), 9, 0, 6.2832);
    c.stroke();
    title(c, k, 8, 8, p[2]);
    hush(c, k);
  }],
  ["birch", "Birches", (c, k) => {
    const p = k.p(["#b8bcb4", "#e9e8e0", "#2a2c2a", "#8a8f86"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 9; i++) {
      const x = 2 + i * 11.4 + (k.r() - 0.5) * 5 + k.s(1), w = 2.2 + k.r() * 3.6, far = k.r() < 0.4;
      c.fillStyle = K.lin(c, x, 0, x + w, 0, [[0, far ? "#d2d3cc" : p[1]], [0.7, far ? "#c4c6be" : "#dcdbd2"], [1, p[3]]]);
      c.fillRect(x, 0, w, 100);
      if (far) continue;
      for (let m = 0; m < 9; m++) {
        const my = k.r() * 100;
        c.fillStyle = K.alpha(p[2], 0.75);
        c.beginPath();
        c.ellipse(x + w * (0.3 + k.r() * 0.5), my, w * (0.14 + k.r() * 0.3), 0.3 + k.r() * 0.5, 0, 0, 6.2832);
        c.fill();
      }
    }
    c.fillStyle = K.alpha(p[0], 0.78);
    c.fillRect(0, 76, 100, 24);
    title(c, k, 8, 81, "#1c1e1c");
    hush(c, k);
  }],
  ["tidemarks", "Tide Marks", (c, k) => {
    const p = k.p(["#c8bea8", "#a89c84", "#5a5244", "#e0d8c6"]);
    field(c, [[0, p[3]], [1, p[0]]]);
    const n = K.noise("quiet-tide" + (k.seeded ? k.v() : ""));
    let y = 30;
    for (let i = 0; i < 9; i++) {
      y += 3 + k.r() * 9;
      if (y > 96) break;
      c.beginPath();
      for (let x = -1; x <= 101; x += 2) c.lineTo(x, y + (K.fbm(n, x * 0.04 + i * 8, 3) - 0.5) * 7);
      c.strokeStyle = K.alpha(p[2], 0.25 + k.r() * 0.5);
      c.lineWidth = thin(k, 0.2 + k.r() * 0.5);
      c.stroke();
    }
    title(c, k, 8, 8, "#3a3428");
    hush(c, k);
  }],
  ["windowlight", "Afternoon", (c, k) => {
    const p = k.p(["#1e1c1a", "#2e2a26", "#e8c890"]);
    field(c, [[0, p[0]], [1, p[1]]], true);
    // The window itself is out of frame; its light has moved this far along the wall.
    c.save();
    c.translate(56 + k.s(10), 44 + k.s(6));
    c.transform(1, 0.22, -0.3, 1, 0, 0);
    c.fillStyle = K.alpha(p[2], 0.1);
    c.fillRect(-14, -19, 28, 38);
    for (let q = 0; q < 4; q++) {
      c.fillStyle = K.lin(c, 0, -17, 0, 17, [[0, K.alpha(p[2], 0.85)], [1, K.alpha(p[2], 0.5)]]);
      c.fillRect(-12 + (q % 2) * 12.6, -17 + Math.floor(q / 2) * 17.6, 11.4, 16.4);
    }
    c.restore();
    title(c, k, 8, 80, "#d8d2c6");
    hush(c, k, 0.18);
  }],
  ["wire", "Three Birds", (c, k) => {
    const p = k.p(["#d8dce0", "#c2c8ce", "#1c1e22"]);
    field(c, [[0, p[1]], [1, p[0]]]);
    const sag = (x: number, y0: number): number => y0 + Math.sin(x / 100 * Math.PI) * 7;
    [34, 42].forEach((y0) => {
      c.beginPath();
      for (let x = 0; x <= 100; x += 2) c.lineTo(x, sag(x, y0 + k.s(2)));
      c.strokeStyle = p[2];
      c.lineWidth = thin(k, 0.25);
      c.stroke();
    });
    [[58, 34], [63, 34], [30, 42]].forEach((b) => {
      const x = b[0] + k.s(8), y = sag(x, b[1]), s = lift(k);
      c.fillStyle = p[2];
      c.beginPath();
      c.ellipse(x, y - 1.5 * s, s, 1.6 * s, 0.2, 0, 6.2832);
      c.fill();
      K.circle(c, x + 0.5 * s, y - 3.2 * s, 0.7 * s, p[2]);
      K.poly(c, [[x - 0.6 * s, y - 0.6 * s], [x - 2.2 * s, y + 1.6 * s], [x - 0.2 * s, y]], p[2]);
    });
    title(c, k, 8, 78, "#1c1e22");
    hush(c, k, 0.13);
  }],
  ["ember", "Ember", (c, k) => {
    const p = k.p(["#0c0c0e", "#e85a1e"]);
    K.bg(c, p[0]);
    const x = 66 + k.s(16), y = 58 + k.s(16);
    c.save();
    c.globalCompositeOperation = "lighter";
    K.glow(c, x + 2, y + 2, 22, p[1], 0.22);
    c.restore();
    c.fillStyle = p[1];
    c.fillRect(x, y, 4, 4);
    title(c, k, 8, 8, "#d8d6d0");
    hush(c, k);
  }],
  ["frost", "Frost", (c, k) => {
    const p = k.p(["#b8ccd8", "#dfeaf0", "#ffffff", "#7a98ac"]);
    field(c, [[0, p[3]], [0.6, p[0]], [1, p[1]]], true);
    // Ice grows in from one corner of the pane in feathers, each barb leaving the spine at the same angle.
    c.lineCap = "round";
    function feather(x: number, y: number, a: number, len: number, depth: number): void {
      const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
      K.line(c, x, y, ex, ey, K.alpha(p[2], 0.5 + depth * 0.12), Math.max(0.16 + depth * 0.12, k.px * (0.3 + depth * 0.25)));
      if (!depth) return;
      for (let t = 0.15; t < 1; t += 0.11 + k.r() * 0.06) {
        const bx = x + (ex - x) * t, by = y + (ey - y) * t, l = len * (1 - t) * 0.5;
        feather(bx, by, a + 1.05, l, depth - 1);
        feather(bx, by, a - 1.05, l, depth - 1);
      }
    }
    for (let f = 0; f < 6; f++) feather(100 + k.r() * 6, 100 + k.r() * 6, Math.PI + 0.14 + f * 0.26 + k.s(0.05), 30 + k.r() * 44, 2);
    title(c, k, 8, 8, "#24384a");
    hush(c, k, 0.12);
  }],
  ["band", "Dry Brush", (c, k) => {
    const p = k.p(["#c8c6c0", "#1a2a4a"]);
    K.bg(c, p[0]);
    const y = 44 + k.s(8);
    for (let i = 0; i < 150; i++) {
      // One pass of a wide, nearly dry brush: every hair runs out of paint at its own point.
      const yy = y + (k.r() - 0.5) * 24, x0 = 4 + k.r() * 8, len = 50 + Math.pow(k.r(), 0.6) * 44;
      c.fillStyle = K.lin(c, x0, 0, x0 + len, 0, [[0, K.alpha(p[1], 0.7)], [0.6, K.alpha(p[1], 0.45)], [1, K.alpha(p[1], 0)]]);
      c.fillRect(x0, yy, len, 0.25 + k.r() * 0.9);
    }
    title(c, k, 8, 80, "#1a2a4a");
    hush(c, k, 0.13);
  }],
  ["stone", "One Stone", (c, k) => {
    const p = k.p(["#d9d6ce", "#55585c", "#8a8d90", "#2c2e32"]);
    field(c, [[0, "#e4e1da"], [1, p[0]]], true);
    const x = 60 + k.s(10), y = 58 + k.s(8), n = K.noise("stone" + (k.seeded ? k.v() : ""));
    c.fillStyle = K.rad(c, x + 5, y + 7, 2, 24, [[0, K.alpha("#000", 0.3)], [1, K.alpha("#000", 0)]]);
    c.beginPath();
    c.ellipse(x + 5, y + 7, 24, 9, 0, 0, 6.2832);
    c.fill();
    c.beginPath();
    for (let a = 0; a <= 6.3; a += 0.1) {
      const r = 13 + K.fbm(n, Math.cos(a) * 1.2 + 4, 2) * 5 + K.fbm(n, Math.sin(a) * 1.2 + 20, 2) * 4;
      c.lineTo(x + Math.cos(a) * r * 1.3, y + Math.sin(a) * r * 0.72);
    }
    c.closePath();
    c.fillStyle = K.rad(c, x - 6, y - 5, 1, 26, [[0, p[2]], [0.6, p[1]], [1, p[3]]]);
    c.fill();
    c.save();
    c.clip();
    c.strokeStyle = K.alpha("#e8e8e4", 0.5);
    c.lineWidth = 0.5;
    c.beginPath();
    c.moveTo(x - 22, y + 3 + k.s(3));
    c.quadraticCurveTo(x, y - 4, x + 24, y + 1);
    c.stroke();
    c.restore();
    title(c, k, 8, 8, "#2c2e32");
    hush(c, k, 0.13);
  }],
  ["poles", "Mooring Poles", (c, k) => {
    const p = k.p(["#cfd4d2", "#b4bcba", "#2a3032"]), hz = 56;
    field(c, [[0, p[1]], [0.56, p[0]], [1, p[1]]]);
    for (let i = 0; i < 5; i++) {
      const x = 30 + i * 12 + (k.r() - 0.5) * 5 + k.s(2), h = 10 + k.r() * 12, lean = (k.r() - 0.5) * 2.4;
      const pw = Math.max(0.9, k.px);
      K.poly(c, [[x, hz], [x + pw, hz], [x + pw + lean, hz - h], [x + lean, hz - h]], p[2]);
      // In still water the reflection is as long as the pole, only broken.
      for (let s = 0; s < h; s += 1.1) {
        c.fillStyle = K.alpha(p[2], 0.5 - s / h * 0.4);
        c.fillRect(x + (k.r() - 0.5) * 0.7 - lean * s / h, hz + s + 0.3, pw, 0.7);
      }
    }
    title(c, k, 8, 8, "#2a3032");
    hush(c, k, 0.13);
  }],
]);
