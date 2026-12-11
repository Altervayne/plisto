/*
 * Twelve-Inch: club records in plain card sleeves, one spot colour, the ring the disc wore into the card.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

const F = K.FONT;

// Years in a crate press the record's edge through the card: a pale ring on dark sleeves, a grey one on light.
function wear(c: Ctx, light: boolean, amount: number): void {
  const r = K.rng(808), col = light ? "#000" : "#fff";
  c.lineCap = "round";
  for (let i = 0; i < 150; i++) {
    const a = r() * 6.2832, rr = 45.5 + (r() - 0.5) * 2.4;
    c.strokeStyle = K.alpha(col, (0.03 + r() * 0.1) * amount);
    c.lineWidth = 0.2 + r() * 0.7;
    c.beginPath();
    c.arc(50, 51, rr, a, a + 0.05 + r() * 0.3);
    c.stroke();
  }
  for (let e = 0; e < 60; e++) {
    const t = r() * 100, side = Math.floor(r() * 4), d = r() * r() * 2.2;
    c.fillStyle = K.alpha(col, 0.1 * amount + r() * 0.12);
    c.fillRect(
      side === 0 ? t : side === 1 ? 100 - d : side === 2 ? t : 0,
      side === 0 ? 0 : side === 1 ? t : side === 2 ? 100 - d : t,
      side % 2 ? d : 1 + r() * 3,
      side % 2 ? 1 + r() * 3 : d,
    );
  }
}

// The die-cut hole: card edge, a band of black vinyl, then the paper label and the spindle hole.
function hole(c: Ctx, label: (x: number, y: number) => void, x?: number, y?: number): void {
  const hx = x == null ? 50 : x, hy = y == null ? 50 : y;
  K.circle(c, hx + 0.5, hy + 0.7, 17.6, K.alpha("#000", 0.35));
  K.circle(c, hx, hy, 17, "#0c0c0f");
  c.strokeStyle = K.alpha("#fff", 0.09);
  c.lineWidth = 0.2;
  for (let r = 15.6; r < 17; r += 0.45) {
    c.beginPath();
    c.arc(hx, hy, r, 0, 6.2832);
    c.stroke();
  }
  c.save();
  K.circle(c, hx, hy, 15);
  c.clip();
  label(hx, hy);
  c.restore();
  K.circle(c, hx, hy, 1.15, "#0c0c0f");
}

// A rubber stamp: uneven pressure, a rule round it, never quite level.
function stamp(c: Ctx, k: CoverContext, x: number, y: number, w: number, h: number, col: string, tilt: number): void {
  if (!k.title) return;
  c.save();
  c.translate(x + w / 2, y + h / 2);
  c.rotate(tilt + k.s(0.05));
  c.globalAlpha = 0.86;
  c.strokeStyle = col;
  c.lineWidth = 0.7;
  c.strokeRect(-w / 2, -h / 2, w, h);
  K.fit(c, k.title, { x: -w / 2 + 2, y: -h / 2 + 1.2, w: w - 4, h: h - 2.4, max: 7, lines: 2, lead: 1, fill: col, family: F.din, weight: 700, upper: true, align: "center", valign: "middle", track: 0.06 });
  c.restore();
}

// The typed line keeps its place and its face, but on a small cover it is set up to twice as large
// and less loosely spaced, into whatever width the sleeve has free beside it.
function typed(c: Ctx, k: CoverContext, x: number, y: number, w: number, col: string, align?: "left" | "right"): void {
  if (!k.title) return;
  const up = Math.max(1, Math.min(2, k.px * 6.4 / 3.6)), wide = Math.min(w * up, align === "right" ? x + w - 6 : 94 - x);
  if (align === "right") x += w - wide;
  K.fit(c, k.title, { x, y: y + 9 - 9 * up, w: wide, h: 9 * up, max: 3.6 * up, min: 2.2, lines: 2, lead: 1.25 - (up - 1) * 0.15, fill: col, family: F.mono, weight: 700, upper: true, align: align || "left", valign: "bottom", track: 0.14 - (up - 1) * 0.1 });
}

export const twelveinch = K.defineType("twelveinch", [
  ["whitelabel", "White Label", (c, k) => {
    K.bg(c, "#141416");
    hole(c, (x, y) => {
      K.circle(c, x, y, 15, "#f1efe8");
      K.wobble(c, [[x - 9, y - 6], [x - 3, y - 8], [x + 2, y - 5.4], [x + 8, y - 7.4]], "#1b2a6a", 0.6, k.r, 1.2);
    });
    stamp(c, k, 8, 78, 44, 13, "#d9d6cc", -0.05);
    wear(c, false, 1);
    K.grain(c, k, 0.1);
  }],
  ["kraft", "Kraft Sleeve", (c, k) => {
    const p = k.p(["#b8925c", "#d8281e"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 300; i++) {
      c.fillStyle = K.alpha(k.r() < 0.5 ? "#6a4a20" : "#f0d8a8", 0.16);
      c.fillRect(k.r() * 100, k.r() * 100, 0.4 + k.r() * 2.6, 0.2);
    }
    hole(c, (x, y) => {
      K.circle(c, x, y, 15, p[1]);
      c.strokeStyle = K.alpha("#000", 0.5);
      c.lineWidth = 0.4;
      c.beginPath();
      c.arc(x, y, 11, 0, 6.2832);
      c.stroke();
    });
    stamp(c, k, 46, 8, 46, 14, "#1c1814", 0.06);
    wear(c, true, 1.2);
    K.grain(c, k, 0.1);
  }],
  ["split", "Split Label", (c, k) => {
    const p = k.p(["#8f9196", "#f3d23a", "#141416"]);
    K.bg(c, p[0]);
    const a = -0.5 + k.s(0.9);
    hole(c, (x, y) => {
      K.circle(c, x, y, 15, p[1]);
      c.beginPath();
      c.arc(x, y, 15, a, a + Math.PI);
      c.closePath();
      c.fillStyle = p[2];
      c.fill();
    });
    typed(c, k, 6, 85, 60, p[2]);
    wear(c, true, 1);
    K.grain(c, k, 0.1);
  }],
  ["testpressing", "Test Pressing", (c, k) => {
    K.bg(c, "#e9e7e0");
    hole(c, (x, y) => {
      K.circle(c, x, y, 15, "#f6f5f0");
      c.fillStyle = "#b8b6ae";
      for (let l = 0; l < 4; l++) c.fillRect(x - 10, y + 4 + l * 2.6, 20, 0.25);
      K.text(c, "TEST", x, y - 5.4, 700, 3.4, F.mono, "#1c1c1e", "center", 0.2);
    });
    // The pressing plant's sticker, filled in on a typewriter.
    c.save();
    c.translate(27, 16);
    c.rotate(-0.03 + k.s(0.03));
    c.fillStyle = K.alpha("#000", 0.12);
    c.fillRect(-20.4, -8.4, 42, 18);
    c.fillStyle = "#fbfaf4";
    c.fillRect(-21, -9, 42, 18);
    c.fillStyle = "#d8281e";
    c.fillRect(-21, -9, 42, 2.4);
    K.fit(c, k.title, { x: -19, y: -5.4, w: 38, h: 13, max: 4.4, lines: 3, lead: 1.15, fill: "#1c1c1e", family: F.slab, weight: 700, valign: "middle" });
    c.restore();
    wear(c, true, 1);
    K.grain(c, k, 0.09);
  }],
  ["rings", "Rings", (c, k) => {
    const p = k.p(["#101014", "#3ad8e8"]);
    K.bg(c, p[0]);
    hole(c, (x, y) => {
      K.circle(c, x, y, 15, "#0a0a0c");
      for (let r = 14; r > 2; r -= 2.4) {
        c.strokeStyle = p[1];
        c.lineWidth = 0.9;
        c.beginPath();
        c.arc(x, y, r, 0, 6.2832);
        c.stroke();
      }
    });
    c.strokeStyle = K.alpha(p[1], 0.9);
    c.lineWidth = 0.35;
    [24, 31, 38].forEach((r) => {
      c.beginPath();
      c.arc(50, 50, r + k.s(1), 0, 6.2832);
      c.stroke();
    });
    typed(c, k, 6, 86, 60, p[1]);
    wear(c, false, 0.8);
    K.grain(c, k, 0.1);
  }],
  ["discobag", "Disco Bag", (c, k) => {
    const p = k.p(["#e8386a", "#f6e9d0", "#2a1a4a", "#f0b81e"]);
    K.bg(c, p[0]);
    hole(c, (x, y) => {
      for (let i = 0; i < 16; i++) {
        c.beginPath();
        c.moveTo(x, y);
        c.arc(x, y, 15, i * 0.3927 + k.s(0.2), (i + 1) * 0.3927 + k.s(0));
        c.closePath();
        c.fillStyle = i % 2 ? p[1] : p[3];
        c.fill();
      }
      K.circle(c, x, y, 4.6, p[2]);
    });
    // The thumb notch cut in the top edge of a company sleeve.
    K.circle(c, 50, -3, 9, "#17171a");
    stamp(c, k, 52, 78, 42, 13, p[2], -0.04);
    wear(c, true, 1);
    K.grain(c, k, 0.1);
  }],
  ["oneline", "One Line", (c, k) => {
    const p = k.p(["#0e0e10", "#f1efe8", "#ff5a1e"]);
    K.bg(c, p[0]);
    const y = 61 + k.s(10);
    c.fillStyle = p[1];
    c.fillRect(0, y, 100, 0.7);
    c.fillStyle = p[2];
    c.fillRect(72 + k.s(10), y - 2.2, 5, 5);
    typed(c, k, 6, y - 12, 62, p[1]);
    wear(c, false, 1);
    K.grain(c, k, 0.1);
  }],
  ["dotgrid", "Dot Grid", (c, k) => {
    const p = k.p(["#eceae4", "#121214", "#ff3a2a"]);
    K.bg(c, p[0]);
    const n = 9, hot = Math.floor(k.r() * 81 + (k.seeded ? k.v() * 81 : 0)) % 81, gone = (hot * 7 + 13) % 81;
    for (let i = 0; i < 81; i++) {
      if (i === gone) continue;
      K.circle(c, 14 + (i % n) * 9, 12 + Math.floor(i / n) * 8.2, 2.1, i === hot ? p[2] : p[1]);
    }
    typed(c, k, 12, 86.5, 76, p[1]);
    wear(c, true, 1);
    K.grain(c, k, 0.09);
  }],
  ["interference", "Interference", (c, k) => {
    const p = k.p(["#f0eee8", "#121214"]);
    K.bg(c, p[0]);
    const d = 5 + k.s(3);
    c.strokeStyle = p[1];
    c.lineWidth = 0.55;
    for (let r = 2; r < 80; r += 2.2) {
      c.beginPath();
      c.arc(50 - d, 46, r, 0, 6.2832);
      c.stroke();
      c.beginPath();
      c.arc(50 + d, 54, r, 0, 6.2832);
      c.stroke();
    }
    wear(c, true, 0.8);
    K.grain(c, k, 0.09);
  }],
  ["barcode", "Bars", (c, k) => {
    const p = k.p(["#c9ccd0", "#111113", "#2a5af0"]);
    c.fillStyle = K.lin(c, 0, 0, 100, 100, [[0, "#dfe1e4"], [0.5, p[0]], [1, "#a8acb2"]]);
    c.fillRect(0, 0, 100, 100);
    let x = 6, i = 0;
    const hot = 6 + Math.floor(k.r() * 10 + (k.seeded ? k.v() * 10 : 0));
    while (x < 94) {
      let w = 0.5 + Math.pow(k.r(), 2) * 5.5;
      if (x + w > 94) w = 94 - x;
      c.fillStyle = i === hot ? p[2] : p[1];
      c.fillRect(x, 6, w, 74);
      x += w + 0.6 + k.r() * 2.4;
      i++;
    }
    typed(c, k, 6, 85, 88, p[1]);
    wear(c, true, 1);
    K.grain(c, k, 0.08);
  }],
  ["offset", "Offset Squares", (c, k) => {
    const p = k.p(["#5a5c62", "#f1efe8", "#c8f03a"]);
    K.bg(c, p[0]);
    const d = 9 + k.s(4);
    c.lineWidth = 0.8;
    c.strokeStyle = p[1];
    c.strokeRect(22, 20, 44, 44);
    c.strokeStyle = p[2];
    c.strokeRect(22 + d, 20 + d, 44, 44);
    typed(c, k, 6, 86, 60, p[1]);
    wear(c, false, 0.9);
    K.grain(c, k, 0.1);
  }],
  ["diagonal", "Diagonal", (c, k) => {
    const p = k.p(["#111114", "#ff7a1e", "#f1efe8"]);
    K.bg(c, p[0]);
    const o = k.s(14);
    K.line(c, -2, 78 + o, 102, 14 + o, p[1], 1);
    K.line(c, -2, 84 + o, 102, 20 + o, K.alpha(p[2], 0.5), 0.25);
    typed(c, k, 44, 86, 50, p[2], "right");
    wear(c, false, 1);
    K.grain(c, k, 0.1);
  }],
  ["sticker", "Promo Sticker", (c, k) => {
    const p = k.p(["#17171a", "#d8f03a", "#f1efe8"]);
    K.bg(c, p[0]);
    hole(c, (x, y) => {
      K.circle(c, x, y, 15, "#26262b");
      K.circle(c, x, y, 6, p[2]);
    });
    // A day-glo sticker slapped on by the shop, one edge already lifting.
    const sx = 77 + k.s(4), sy = 22 + k.s(4);
    K.circle(c, sx + 0.6, sy + 0.9, 16, K.alpha("#000", 0.4));
    K.circle(c, sx, sy, 16, p[1]);
    c.save();
    K.circle(c, sx, sy, 16);
    c.clip();
    c.fillStyle = K.alpha("#fff", 0.35);
    K.poly(c, [[sx + 6, sy - 17], [sx + 17, sy - 17], [sx + 17, sy - 5]], c.fillStyle);
    c.restore();
    c.save();
    c.translate(sx, sy);
    c.rotate(-0.2 + k.s(0.1));
    K.fit(c, k.title, { x: -12, y: -9, w: 24, h: 18, max: 5.4, min: 2, lines: 3, lead: 1, fill: "#17171a", family: F.din, weight: 700, upper: true, align: "center", valign: "middle" });
    c.restore();
    wear(c, false, 1);
    K.grain(c, k, 0.1);
  }],
]);
