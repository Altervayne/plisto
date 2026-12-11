/*
 * Headline: the title is the picture, set the way a poster, a sign or a machine would set it. A cover with
 * no title sets the untitled word instead.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext } from "../kit";

const F = K.FONT;

function words(k: CoverContext): string[] {
  return (k.title || k.untitled).trim().split(/\s+/);
}

/** Breaks the title into n lines of even length, never splitting a word. */
function lines(k: CoverContext, n: number): string[] {
  const w = words(k), total = w.join(" ").length, out: string[] = [];
  let cur = "";
  n = Math.max(1, Math.min(n, w.length));
  const target = total / n;
  w.forEach((word, i) => {
    const next = cur ? cur + " " + word : word;
    if (cur && out.length < n - 1 && next.length > target * 1.15 && w.length - i >= n - out.length - 1) {
      out.push(cur);
      cur = word;
    } else cur = next;
  });
  if (cur) out.push(cur);
  return out;
}

/** A scratch canvas and its context: an OffscreenCanvas where there is one, so a worker can draw it too. */
function scratch(w: number, h: number): { canvas: OffscreenCanvas | HTMLCanvasElement; ctx: Ctx } | null {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(w, h);
    return { canvas, ctx: canvas.getContext("2d") as OffscreenCanvasRenderingContext2D };
  }
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext("2d") as CanvasRenderingContext2D };
}

/** Sets each line to the full measure, then squeezes or stretches the block to the box height, as wood type was chosen to fill a forme. */
function justified(
  c: Ctx,
  ls: string[],
  x: number,
  y: number,
  w: number,
  h: number,
  family: string,
  weight: string | number,
  cols: string[],
  gap: number,
): void {
  const sizes = ls.map((ln) => {
    K.setFont(c, weight, 10, family);
    return Math.min(10 * w / c.measureText(ln).width, h * 0.9);
  });
  const total = sizes.reduce((a, s) => a + s * 0.76, 0) + (ls.length - 1) * gap;
  const sy = Math.max(0.6, Math.min(1.6, h / total));
  let yy = 0;
  c.save();
  c.translate(x, y + (h - total * sy) / 2);
  c.scale(1, sy);
  ls.forEach((ln, i) => {
    K.setFont(c, weight, sizes[i], family);
    const mw = c.measureText(ln).width;
    c.fillStyle = cols[i % cols.length];
    c.textBaseline = "alphabetic";
    c.textAlign = "left";
    c.save();
    c.translate(0, yy + sizes[i] * 0.745);
    c.scale(w / mw, 1);
    c.fillText(ln, 0, 0);
    c.restore();
    yy += sizes[i] * 0.76 + gap;
  });
  c.restore();
}

export const headline = K.defineType("headline", [
  ["flyposter", "Fly Poster", (c, k) => {
    const p = k.p(["#f2d83a", "#17171a", "#d8281e"]);
    K.bg(c, p[0]);
    const ls = lines(k, 4).map((s) => s.toUpperCase());
    justified(c, ls, 6, 6, 88, 88, F.impact, 400, [p[1], p[1], p[2]], 2.4);
    K.grain(c, k, 0.3, "screen");
    K.grain(c, k, 0.08);
  }],
  ["splitflap", "Split Flap", (c, k) => {
    const p = k.p(["#0c0d10", "#25282f", "#f2efe4", "#f0b81e"]);
    K.bg(c, p[0]);
    const cols = 9, rows = 5, text = words(k).join(" ").toUpperCase(), ls: string[] = [];
    let cur = "";
    text.split(" ").forEach((w) => {
      if ((cur + " " + w).trim().length > cols && cur) {
        ls.push(cur);
        cur = w;
      } else cur = (cur + " " + w).trim();
    });
    if (cur) ls.push(cur);
    const top = Math.max(0, Math.floor((rows - ls.length) / 2)), cw = 9.6, ch = 16.2;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const x = 6.9 + i * cw, y = 9.6 + j * ch, chr = (ls[j - top] || "").charAt(i);
        K.rrect(c, x, y, cw - 1.2, ch - 2, 0.9, p[1]);
        if (chr && chr !== " ") K.text(c, chr, x + (cw - 1.2) / 2, y + 11, 700, 11.5, F.din, j - top === 0 ? p[3] : p[2], "center");
        // The hinge line across each flap, and the flap below sitting a shade darker.
        c.fillStyle = K.alpha("#000", 0.22);
        c.fillRect(x, y + (ch - 2) / 2, cw - 1.2, (ch - 2) / 2);
        c.fillStyle = p[0];
        c.fillRect(x, y + (ch - 2) / 2 - 0.2, cw - 1.2, 0.4);
      }
    }
    K.grain(c, k, 0.08);
  }],
  ["initial", "Drop Cap", (c, k) => {
    const p = k.p(["#f1e9d8", "#b8281e", "#1c1a18"]);
    K.bg(c, p[0]);
    const t = words(k).join(" "), first = t.charAt(0).toUpperCase();
    c.save();
    c.font = "italic 700 128px " + F.serif;
    c.fillStyle = p[1];
    c.textBaseline = "alphabetic";
    const w = c.measureText(first).width;
    c.fillText(first, 44 - w / 2 + k.s(6), 92 + k.s(4));
    c.restore();
    c.fillStyle = p[2];
    c.fillRect(8, 8, 84, 0.6);
    K.fit(c, t, { x: 8, y: 11, w: 60, h: 30, max: 8.4, lines: 3, fill: p[2], family: F.serif, weight: 700, lead: 1.08 });
    K.grain(c, k, 0.08);
  }],
  ["echo", "Echo", (c, k) => {
    const p = k.p(["#14122a", "#ff5a7a", "#ffd23a", "#5ad0e8"]);
    K.bg(c, p[0]);
    const ls = lines(k, 2).map((s) => s.toUpperCase()), n = 6, h = 88 / n;
    // The same line struck six times, each pass fainter and a little further out of step.
    for (let i = n - 1; i >= 0; i--) {
      c.save();
      c.globalAlpha = Math.pow(1 - i / n, 1.7);
      c.translate(i * (1.2 + k.s(0.4)), 0);
      justified(c, [ls[i % ls.length]], 6, 6 + i * h, 88, h - 1.6, F.din, 700, [i === 0 ? p[2] : i % 2 ? p[1] : p[3]], 0);
      c.restore();
    }
    K.grain(c, k, 0.1);
  }],
  ["spine", "Spine", (c, k) => {
    const p = k.p(["#1f4f9c", "#f3efe4", "#f0b81e"]);
    K.bg(c, p[0]);
    c.fillStyle = p[2];
    c.fillRect(0, 0, 100, 5);
    const ls = lines(k, 2).map((s) => s.toUpperCase());
    c.save();
    c.translate(0, 100);
    c.rotate(-Math.PI / 2);
    justified(c, ls, 5, 5, 87, ls.length > 1 ? 90 : 62, F.black, 900, [p[1], p[1]], 2);
    c.restore();
    K.grain(c, k, 0.08);
  }],
  ["rim", "Label Rim", (c, k) => {
    const p = k.p(["#17171a", "#e8452c", "#f3efe4", "#101012"]);
    K.bg(c, p[0]);
    for (let r = 49; r > 31; r -= 0.9) {
      c.strokeStyle = K.alpha("#fff", 0.05 + (Math.floor(r * 7) % 3) * 0.02);
      c.lineWidth = 0.25;
      c.beginPath();
      c.arc(50, 50, r, 0, 6.2832);
      c.stroke();
    }
    K.circle(c, 50, 50, 31, p[1]);
    K.circle(c, 50, 50, 2.6, p[3]);
    c.strokeStyle = K.alpha(p[2], 0.6);
    c.lineWidth = 0.35;
    c.beginPath();
    c.arc(50, 50, 17.5, 0, 6.2832);
    c.stroke();
    // The title runs round the label the way a pressing plant sets it, repeated until the ring is full.
    const t = words(k).join(" ").toUpperCase() + "  -  ", size = 5.6, R = 23.6;
    c.save();
    K.setFont(c, 700, size, F.din);
    c.fillStyle = p[2];
    c.textAlign = "center";
    c.textBaseline = "alphabetic";
    const per = c.measureText(t).width + t.length * 0.5, reps = Math.max(1, Math.round(2 * Math.PI * R / per));
    let full = "";
    for (let i = 0; i < reps; i++) full += t;
    const step = 2 * Math.PI / full.length;
    let a = -Math.PI / 2 + k.s(1.5);
    for (let q = 0; q < full.length; q++) {
      c.save();
      c.translate(50 + Math.cos(a) * R, 50 + Math.sin(a) * R);
      c.rotate(a + Math.PI / 2);
      c.fillText(full.charAt(q), 0, 0);
      c.restore();
      a += step;
    }
    c.restore();
    K.fit(c, words(k).join(" "), { x: 36, y: 55, w: 28, h: 9, max: 3.4, lines: 2, fill: p[3], family: F.ui, weight: 600, align: "center", valign: "middle" });
    K.grain(c, k, 0.09);
  }],
  ["stencil", "Crate Stencil", (c, k) => {
    const p = k.p(["#5a6a3a", "#f1ecd8", "#3a4626"]);
    K.bg(c, p[0]);
    for (let b = 0; b < 4; b++) {
      c.fillStyle = K.alpha("#000", 0.16);
      c.fillRect(0, b * 25, 100, 0.6);
      c.fillStyle = K.alpha(b % 2 ? "#fff" : "#000", 0.04);
      c.fillRect(0, b * 25, 100, 25);
    }
    const ls = lines(k, 3).map((s) => s.toUpperCase());
    c.save();
    c.translate(50, 50);
    c.rotate(-0.04 + k.s(0.04));
    c.translate(-50, -50);
    // Overspray first: a soft halo where the paint drifted past the card.
    ls.forEach((_, i) => {
      K.glow(c, 50, 50 - (ls.length - 1) * 11 + i * 22, 40, p[1], 0.07);
    });
    justified(c, ls, 9, 14, 82, 72, F.din, 700, [p[1]], 4);
    // Bridges: the strips of card that hold the middles of the letters in.
    c.fillStyle = p[0];
    for (let x = 12; x < 92; x += 6.3) c.fillRect(x + k.r() * 1.5, 12, 0.85, 76);
    c.restore();
    K.grain(c, k, 0.34, "multiply");
    K.grain(c, k, 0.1);
  }],
  ["typewriter", "Carbon Copy", (c, k) => {
    const p = k.p(["#ece6d4", "#22202a", "#c8281e"]);
    K.bg(c, p[0]);
    const t = words(k).join(" "), size = Math.max(4.2, Math.min(9, 150 / Math.max(8, t.length)));
    c.save();
    K.setFont(c, 700, size, F.slab);
    c.textBaseline = "alphabetic";
    // Typed over and over down the sheet; the ribbon slips to red on one line and a key sticks now and then.
    const rows = Math.floor(86 / (size * 1.5)), red = Math.floor(k.r() * rows + (k.seeded ? k.v() * rows : 0)) % rows;
    for (let j = 0; j < rows; j++) {
      const x = 7 + (j % 3) * size * 0.6, y = 12 + j * size * 1.5;
      for (let i = 0; i < t.length; i++) {
        const cw = size * 0.6, cx = x + i * cw;
        if (cx > 94) break;
        c.fillStyle = K.alpha(j === red ? p[2] : p[1], 0.45 + k.r() * 0.55);
        c.fillText(t.charAt(i), cx, y + (k.r() - 0.5) * 0.5);
        if (k.r() < 0.03) c.fillText(t.charAt(i), cx + 0.5, y + 0.3);
      }
    }
    c.restore();
    K.grain(c, k, 0.1);
  }],
  ["dotmatrix", "Dot Matrix", (c, k) => {
    const p = k.p(["#0c0a08", "#ffb020", "#3a2a10"]);
    K.bg(c, p[0]);
    const cols = 50, rows = 50, ls = lines(k, 4).map((s) => s.toUpperCase());
    let lit: Uint8ClampedArray | null = null;
    const off = scratch(cols * 4, rows * 4);
    if (off) {
      const o = off.ctx;
      o.scale(cols * 4 / 100, rows * 4 / 100);
      justified(o, ls, 6, 8, 88, 84, F.din, 700, ["#fff"], 5);
      lit = o.getImageData(0, 0, cols * 4, rows * 4).data;
    }
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const on = lit !== null && lit[((j * 4 + 2) * cols * 4 + i * 4 + 2) * 4 + 3] > 110;
        K.circle(c, 1 + i * 2, 1 + j * 2, 0.72, on ? p[1] : p[2]);
      }
    }
    c.save();
    c.globalCompositeOperation = "lighter";
    K.glow(c, 50, 50, 60, p[1], 0.12);
    c.restore();
    K.grain(c, k, 0.06);
  }],
  ["overprint", "Two Colours", (c, k) => {
    const p = k.p(["#f3f0e6", "#ff4f7a", "#1f8fd0"]);
    K.bg(c, p[0]);
    const w = words(k), half = Math.ceil(w.length / 2), a = w.slice(0, half).join(" "), b = w.slice(half).join(" ") || a;
    c.save();
    c.globalCompositeOperation = "multiply";
    // Two italic lines printed one over the other; where they cross the inks make a third colour.
    justified(c, [a], 5, 8 + k.s(3), 90, 52, F.serif, "italic 700", [p[1]], 0);
    justified(c, [b], 5, 40 + k.s(3), 90, 52, F.serif, "italic 700", [p[2]], 0);
    c.restore();
    K.grain(c, k, 0.3, "screen");
    K.grain(c, k, 0.07);
  }],
  ["monogram", "Monogram", (c, k) => {
    const p = k.p(["#0f3a40", "#e8c66a", "#0a2a2e"]);
    K.bg(c, p[0]);
    let w = words(k).filter((s) => /[A-Za-z0-9]/.test(s) && !/^(the|a|an|of|at|and|for|in|on|to)$/i.test(s));
    if (!w.length) w = words(k);
    const mono = w.slice(0, 3).map((s) => s.replace(/[^A-Za-z0-9]/g, "").charAt(0).toUpperCase()).join("");
    c.strokeStyle = p[1];
    c.lineWidth = 1.1;
    c.beginPath();
    c.arc(50, 50, 40, 0, 6.2832);
    c.stroke();
    c.lineWidth = 0.35;
    c.beginPath();
    c.arc(50, 50, 37, 0, 6.2832);
    c.stroke();
    for (let i = 0; i < 48; i++) {
      const a = i * 0.1309 + k.s(0.06);
      K.line(c, 50 + Math.cos(a) * 42.5, 50 + Math.sin(a) * 42.5, 50 + Math.cos(a) * 45.5, 50 + Math.sin(a) * 45.5, p[1], 0.5);
    }
    K.fit(c, mono, { x: 16, y: 26, w: 68, h: 48, max: mono.length > 2 ? 34 : 44, lines: 1, fill: p[1], family: F.didone, weight: 700, align: "center", valign: "middle", track: 0.02 });
    K.grain(c, k, 0.09);
  }],
  ["staircase", "Staircase", (c, k) => {
    const p = k.p(["#e8452c", "#f6f0e2", "#17171a"]);
    K.bg(c, p[0]);
    const ls = lines(k, 4), n = ls.length, h = 88 / n;
    ls.forEach((ln, i) => {
      const size = Math.min(h * 1.05, 30);
      K.setFont(c, 900, size, F.black);
      const mw = c.measureText(ln).width, room = 88 - (n > 1 ? i * (24 / (n - 1)) : 0), s = Math.min(1, room / mw);
      K.text(c, ln, 6 + (n > 1 ? i * (24 / (n - 1)) : 0) + k.s(1.5), 6 + i * h + h * 0.8, 900, size * s, F.black, i % 2 ? p[2] : p[1], "left", -0.03);
    });
    K.grain(c, k, 0.08);
  }],
  ["knockout", "Knockout", (c, k) => {
    const p = k.p(["#111118", "#ff5a3a", "#ffc83a", "#3ad0c0", "#6a5af0"]);
    K.bg(c, p[0]);
    // The letters are windows cut in a dark card; a striped sheet shows through them.
    const n = Math.max(64, Math.min(1200, Math.round(k.size))), off = scratch(n, n);
    if (!off) return;
    const o = off.ctx;
    o.scale(n / 100, n / 100);
    justified(o, lines(k, 3).map((s) => s.toUpperCase()), 6, 6, 88, 88, F.black, 900, ["#fff"], 2);
    o.globalCompositeOperation = "source-atop";
    const tilt = 0.5 + k.s(0.3);
    o.translate(50, 50);
    o.rotate(tilt);
    for (let i = -12; i < 12; i++) {
      o.fillStyle = p[1 + ((i + 12) % 4)];
      o.fillRect(-80, i * 7, 160, 7.1);
    }
    c.drawImage(off.canvas, 0, 0, 100, 100);
    K.grain(c, k, 0.1);
  }],
  ["ransom", "Cut-Out Letters", (c, k) => {
    const papers = k.p(["#f3efe2", "#f2d83a", "#16161a", "#d8281e", "#9fd0e0", "#f1b8c8", "#e8e2d0"]);
    const faces: [string, string | number][] = [[F.impact, 400], [F.serif, 700], [F.black, 900], [F.slab, 700], [F.din, 700], [F.serif, "italic 700"], [F.franklin, 500], [F.ui, 800]];
    K.bg(c, "#c9b99a");
    for (let g = 0; g < 60; g++) {
      c.fillStyle = K.alpha("#6a5030", 0.1);
      c.fillRect(0, k.r() * 100, 100, 0.2);
    }
    const ls = lines(k, 4), rowH = 88 / ls.length;
    ls.forEach((ln, j) => {
      const chars = ln.split(""), size = Math.min(rowH * 0.74, 84 / Math.max(1, chars.length) * 1.5), cw = Math.min(size * 0.82, 86 / chars.length), x = 50 - cw * chars.length / 2 + cw / 2, y = 6 + j * rowH + rowH / 2;
      chars.forEach((ch, i) => {
        if (ch === " ") return;
        // Each letter keeps the scrap it was cut out on: a different paper, face and slant, none of them cut square.
        const pi = Math.floor(k.r() * papers.length), paper = papers[pi], face = faces[Math.floor(k.r() * faces.length)], ink = pi === 2 || pi === 3 ? "#f6f2e6" : pi === 1 && k.r() < 0.4 ? "#d8281e" : "#16161a";
        c.save();
        c.translate(x + i * cw + (k.r() - 0.5) * 0.8, y + (k.r() - 0.5) * 2.4 + k.s(0.8));
        c.rotate((k.r() - 0.5) * 0.24);
        const hw = cw * 0.47, hh = size * 0.56, j2 = (): number => (k.r() - 0.5) * 1.4;
        K.poly(c, [[-hw + 0.6, -hh + 0.9], [hw + 0.6, -hh + 0.9], [hw + 0.6, hh + 0.9], [-hw + 0.6, hh + 0.9]], K.alpha("#000", 0.25));
        K.poly(c, [[-hw + j2(), -hh + j2()], [hw + j2(), -hh + j2()], [hw + j2(), hh + j2()], [-hw + j2(), hh + j2()]], paper);
        K.setFont(c, face[1], size * 0.9, face[0]);
        c.fillStyle = ink;
        c.textAlign = "center";
        c.textBaseline = "alphabetic";
        const m = c.measureText(ch).width, sx = Math.min(1, hw * 1.7 / m);
        c.scale(sx, 1);
        c.fillText(k.r() < 0.5 ? ch.toUpperCase() : ch, 0, size * 0.32);
        c.restore();
      });
    });
    K.grain(c, k, 0.1);
  }],
]);
