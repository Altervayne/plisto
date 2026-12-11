/*
 * Mixtape: home-recorded cassettes, their cards and their labels, titled by hand.
 */

// -- Local Imports --
import * as K from "../kit";

// -- Type Imports --
import type { Ctx, CoverContext, FitOptions } from "../kit";

const F = K.FONT;

interface HandOptions extends FitOptions {
  tilt?: number;
}

function hand(c: Ctx, k: CoverContext, o: HandOptions): K.FitResult {
  o.family = o.family || F.hand;
  o.weight = o.weight || 400;
  o.lead = o.lead || 1.05;
  c.save();
  c.translate(o.x + o.w / 2, o.y + o.h / 2);
  c.rotate(o.tilt == null ? -0.025 : o.tilt);
  c.translate(-o.x - o.w / 2, -o.y - o.h / 2);
  const res = K.fit(c, k.title, o);
  c.restore();
  return res;
}

function reel(c: Ctx, x: number, y: number, pack: number, rot: number, tape: string, hub: string): void {
  K.circle(c, x, y, pack, tape);
  c.strokeStyle = K.alpha("#fff", 0.08);
  c.lineWidth = 0.25;
  for (let r = 5.5; r < pack; r += 1.1) {
    c.beginPath();
    c.arc(x, y, r, 0, 6.2832);
    c.stroke();
  }
  K.circle(c, x, y, 4.6, hub);
  K.circle(c, x, y, 2.5, "#15151a");
  for (let i = 0; i < 6; i++) {
    const a = rot + i * 1.0472;
    K.line(c, x + Math.cos(a) * 2.5, y + Math.sin(a) * 2.5, x + Math.cos(a) * 1.3, y + Math.sin(a) * 1.3, hub, 0.8);
  }
}

interface CassetteOptions {
  shell: string;
  label?: string;
  /** Colour bands across the label as [colour, y, height]. */
  stripes?: [string, number, number][];
  /** A see-through shell. */
  clear?: boolean;
  /** How far through the side the tape is, 0..1. */
  fill?: number;
  rot?: number;
}

/**
 * A cassette face-on in a 100 x 63 box. The title area above the window stays empty for the caller,
 * as a blank label does.
 */
function cassette(c: Ctx, o: CassetteOptions): void {
  const fill = o.fill == null ? 0.3 : o.fill, shell = o.shell;
  c.fillStyle = K.alpha("#000", 0.28);
  K.rrect(c, 1.2, 2, 100, 63, 3.2);
  c.fill();
  K.rrect(c, 0, 0, 100, 63, 3.2, shell);
  c.fillStyle = K.alpha("#fff", 0.14);
  c.fillRect(2, 0.6, 96, 0.7);
  if (o.clear) {
    c.save();
    K.rrect(c, 2, 2, 96, 59, 2);
    c.clip();
    reel(c, 35.5, 28, 6 + fill * 15, o.rot || 0, "#3a2418", "#f1efe8");
    reel(c, 64.5, 28, 6 + (1 - fill) * 15, (o.rot || 0) + 0.4, "#3a2418", "#f1efe8");
    c.restore();
    K.rrect(c, 2, 2, 96, 59, 2, K.alpha(shell, 0.5));
  }
  if (o.label) {
    K.rrect(c, 6, 5, 88, 41, 1.6, o.label);
    (o.stripes || []).forEach((s) => {
      c.fillStyle = s[0];
      c.fillRect(6, s[1], 88, s[2]);
    });
  }
  if (!o.clear) {
    K.rrect(c, 27, 20, 46, 16, 2.4, "#15151a");
    c.save();
    K.rrect(c, 28, 21, 44, 14, 1.8);
    c.clip();
    c.fillStyle = "#2a2a30";
    c.fillRect(28, 21, 44, 14);
    reel(c, 35.5, 28, 6 + fill * 9, o.rot || 0, "#3a2418", "#f1efe8");
    reel(c, 64.5, 28, 6 + (1 - fill) * 9, (o.rot || 0) + 0.4, "#3a2418", "#f1efe8");
    c.fillStyle = K.alpha("#fff", 0.1);
    K.poly(c, [[44, 21], [52, 21], [46, 35], [38, 35]], c.fillStyle);
    c.restore();
  }
  K.poly(c, [[17, 63], [21.5, 49], [78.5, 49], [83, 63]], K.mix(shell, "#000", o.clear ? 0.45 : 0.16));
  K.circle(c, 30, 57, 1.7, "#15151a");
  K.circle(c, 70, 57, 1.7, "#15151a");
  c.fillStyle = "#15151a";
  c.fillRect(40.5, 56.6, 3, 2.6);
  c.fillRect(56.5, 56.6, 3, 2.6);
  [[4, 4], [96, 4], [4, 59], [96, 59], [50, 52]].forEach((s) => {
    K.circle(c, s[0], s[1], 1.35, K.mix(shell, "#000", 0.4));
    K.line(c, s[0] - 0.8, s[1], s[0] + 0.8, s[1], K.alpha("#fff", 0.4), 0.25);
  });
}

function place(c: Ctx, x: number, y: number, w: number, rot: number, fn: () => void): void {
  c.save();
  c.translate(x, y);
  c.rotate(rot);
  c.scale(w / 100, w / 100);
  c.translate(-50, -31.5);
  fn();
  c.restore();
}

function turn(k: CoverContext): number {
  return k.seeded ? k.v() : 0.3;
}

export const mixtape = K.defineType("mixtape", [
  ["sidea", "Side A", (c, k) => {
    const p = k.p(["#e8742c", "#f1ead8", "#f6f2e6", "#2a2a30", "#1f4f9c"]);
    K.bg(c, p[0]);
    place(c, 50, 52 + k.s(2), 90, -0.04 + k.s(0.05), () => {
      cassette(c, { shell: p[1], label: p[2], stripes: [[p[0], 38, 3], [p[4], 42, 2.4]], fill: turn(k), rot: turn(k) * 6 });
      for (let l = 0; l < 2; l++) {
        c.fillStyle = K.alpha("#000", 0.16);
        c.fillRect(10, 12.4 + l * 5.6, 80, 0.25);
      }
      hand(c, k, { x: 10, y: 6.4, w: 80, h: 12, max: 8, lines: 1, fill: "#1b2a6a", valign: "middle" });
    });
    K.grain(c, k, 0.09);
  }],
  ["chrome", "Chrome", (c, k) => {
    const p = k.p(["#23252c", "#16171c", "#c9ccd2", "#d8281e", "#f0c020"]);
    c.fillStyle = K.lin(c, 0, 0, 100, 100, [[0, "#3a3d48"], [1, p[0]]]);
    c.fillRect(0, 0, 100, 100);
    place(c, 50, 50, 92, 0.05 + k.s(0.05), () => {
      cassette(c, { shell: p[1], label: p[2], stripes: [[p[3], 5, 2.6], [p[4], 7.6, 1.2], ["#15151a", 39, 7]], fill: turn(k), rot: turn(k) * 5 });
      hand(c, k, { x: 10, y: 9.4, w: 80, h: 10, max: 7.4, lines: 1, fill: "#15151a", family: F.marker, weight: 700, valign: "middle" });
    });
    K.grain(c, k, 0.1);
  }],
  ["clearshell", "Clear Shell", (c, k) => {
    const p = k.p(["#f5d0e0", "#ff5a9a", "#3ad0c8", "#fff8f0"]);
    K.bg(c, p[0]);
    for (let i = 0; i < 7; i++) {
      K.poly(c, [[-10 + i * 20, 100], [0 + i * 20, 100], [40 + i * 20, 0], [30 + i * 20, 0]], K.alpha(i % 2 ? p[1] : p[2], 0.5));
    }
    place(c, 50, 52, 90, -0.07 + k.s(0.05), () => {
      cassette(c, { shell: "#bfeee8", clear: true, fill: turn(k), rot: turn(k) * 5 });
      K.rrect(c, 12, 5, 76, 9.5, 1, p[3]);
      hand(c, k, { x: 14, y: 5.2, w: 72, h: 9, max: 6.6, lines: 1, fill: "#c8186a", valign: "middle", tilt: 0 });
    });
    K.grain(c, k, 0.08);
  }],
  ["jcard", "J-Card", (c, k) => {
    const p = k.p(["#f4efe0", "#e8452c", "#f09a1c", "#f3d23a", "#16161a"]);
    K.bg(c, "#2a2c34");
    c.fillStyle = K.alpha("#000", 0.3);
    c.fillRect(11, 5, 82, 93);
    c.fillStyle = p[0];
    c.fillRect(9, 3, 82, 93);
    // The card's printed bands run off one corner; the ruled lines are for whoever fills it in.
    c.save();
    c.beginPath();
    c.rect(9, 3, 82, 93);
    c.clip();
    [p[1], p[2], p[3]].forEach((col, i) => {
      K.poly(c, [[9, 62 + i * 9 + k.s(2)], [91, 34 + i * 9], [91, 43 + i * 9], [9, 71 + i * 9]], col);
    });
    c.fillStyle = p[4];
    c.fillRect(9, 90, 82, 6);
    c.restore();
    for (let l = 0; l < 3; l++) {
      c.fillStyle = K.alpha("#000", 0.2);
      c.fillRect(15, 17 + l * 9, 70, 0.3);
    }
    hand(c, k, { x: 15, y: 8, w: 70, h: 27, max: 9, lines: 3, lead: 1, fill: "#1b2a6a", valign: "top" });
    c.fillStyle = K.alpha("#fff", 0.14);
    K.poly(c, [[9, 3], [40, 3], [9, 60]], c.fillStyle);
    K.grain(c, k, 0.09);
  }],
  ["spines", "Shoebox", (c, k) => {
    const cols = k.p(["#f1ead8", "#1c1c22", "#e8742c", "#f6f2e6", "#2f6f8a", "#f3d23a", "#d9d4c4", "#c8281e"]);
    K.bg(c, "#3a2a20");
    const mine = 2 + Math.floor(k.r() * 3 + (k.seeded ? k.v() * 3 : 0)) % 4;
    for (let i = 0; i < 7; i++) {
      const y = 2 + i * 14, x = 3 + (k.r() - 0.5) * 3, col = i === mine ? cols[3] : cols[(i * 3 + 1) % 8], dark = col === cols[1] || col === cols[4] || col === cols[7];
      c.fillStyle = K.alpha("#000", 0.35);
      c.fillRect(x + 0.8, y + 1, 94, 12.4);
      c.fillStyle = col;
      c.fillRect(x, y, 94, 12.2);
      c.fillStyle = K.alpha("#fff", 0.25);
      c.fillRect(x, y, 94, 0.6);
      c.fillStyle = K.alpha("#fff", 0.1);
      c.fillRect(x, y + 0.6, 94, 3);
      if (i === mine) {
        c.fillStyle = cols[7];
        c.fillRect(x, y, 5, 12.2);
        hand(c, k, { x: x + 8, y: y + 0.6, w: 82, h: 11, max: 8, lines: 1, fill: "#15151a", family: F.marker, weight: 700, valign: "middle", tilt: -0.01 });
      } else {
        c.fillStyle = cols[(i * 5 + 2) % 8];
        c.fillRect(x + 70 + k.r() * 10, y, 4 + k.r() * 8, 12.2);
        // The other tapes have their own scrawl, too far off to read.
        K.wobble(c, [[x + 8, y + 6.5], [x + 16, y + 5], [x + 24, y + 7.4], [x + 32, y + 5.4], [x + 38 + k.r() * 16, y + 6.6]], K.alpha(dark ? "#fff" : "#1b2a6a", 0.75), 0.7, k.r, 1.6);
      }
    }
    K.grain(c, k, 0.1);
  }],
  ["dymo", "Label Maker", (c, k) => {
    const p = k.p(["#2f6f8a", "#c8281e", "#f6f6f2"]);
    K.bg(c, p[0]);
    place(c, 54, 62, 96, 0.16, () => {
      cassette(c, { shell: "#1c1c22", label: "#e8e4d8", stripes: [["#f09a1c", 39, 7]], fill: turn(k), rot: 1 });
    });
    // Embossed tape: the letters are stretched white where the die pressed them up.
    const words = (k.title || "").toUpperCase().split(/\s+/).filter(Boolean);
    let lines: string[] = [], cur = "";
    words.forEach((w) => {
      if ((cur + " " + w).trim().length > 13 && cur) {
        lines.push(cur);
        cur = w;
      } else cur = (cur + " " + w).trim();
    });
    if (cur) lines.push(cur);
    lines = lines.slice(0, 3);
    if (!lines.length) lines = [""];
    lines.forEach((ln, i) => {
      const w = Math.max(30, Math.min(88, ln.length * 6.4 + 8)), y = 10 + i * 13.5, x = 6 + (i % 2) * 3 + k.s(2);
      c.save();
      c.translate(x, y);
      c.rotate(-0.05 + i * 0.035 + k.s(0.02));
      c.fillStyle = K.alpha("#000", 0.3);
      c.fillRect(0.6, 0.9, w, 9.6);
      c.fillStyle = p[1];
      c.fillRect(0, 0, w, 9.6);
      c.fillStyle = K.alpha("#fff", 0.16);
      c.fillRect(0, 0, w, 1.2);
      if (ln) K.fit(c, ln, { x: 4, y: 0.4, w: w - 8, h: 9, max: 7.4, lines: 1, fill: p[2], family: F.mono, weight: 700, valign: "middle", track: 0.12 });
      c.restore();
    });
    K.grain(c, k, 0.09);
  }],
  ["masking", "Masking Tape", (c, k) => {
    const p = k.p(["#17171c", "#e6d6a8", "#2a2a32"]);
    K.bg(c, p[0]);
    // Close on the window of a black shell, with a strip of masking tape for a label.
    K.rrect(c, 6, 40, 88, 46, 5, "#0c0c10");
    c.save();
    K.rrect(c, 8, 42, 84, 42, 4);
    c.clip();
    c.fillStyle = "#24242c";
    c.fillRect(8, 42, 84, 42);
    const f = turn(k);
    c.save();
    c.translate(27, 63);
    c.scale(2.6, 2.6);
    reel(c, 0, 0, 6 + f * 9, f * 6, "#3a2418", "#f1efe8");
    c.restore();
    c.save();
    c.translate(73, 63);
    c.scale(2.6, 2.6);
    reel(c, 0, 0, 6 + (1 - f) * 9, f * 6 + 0.5, "#3a2418", "#f1efe8");
    c.restore();
    c.fillStyle = K.alpha("#fff", 0.07);
    K.poly(c, [[44, 42], [60, 42], [46, 84], [30, 84]], c.fillStyle);
    c.restore();
    for (let s = 0; s < 4; s++) K.circle(c, s % 2 ? 95 : 5, s < 2 ? 5 : 95, 1.8, p[2]);
    c.save();
    c.translate(50, 22);
    c.rotate(-0.035 + k.s(0.03));
    c.fillStyle = K.alpha("#000", 0.4);
    c.fillRect(-49, -10, 100, 22);
    c.fillStyle = p[1];
    c.beginPath();
    c.moveTo(-51, -11);
    for (let y = -11; y <= 11; y += 2.2) c.lineTo(50 + (y / 2.2 % 2 ? 1.4 : 0), y);
    c.lineTo(-51, 11);
    c.fill();
    for (let g = 0; g < 40; g++) {
      c.fillStyle = K.alpha("#8a7a4a", 0.12);
      c.fillRect(-51, -11 + k.r() * 22, 102, 0.2);
    }
    K.fit(c, k.title, { x: -45, y: -9.5, w: 90, h: 19, max: 11, lines: 2, lead: 0.95, fill: "#15151a", family: F.marker, weight: 700, valign: "middle" });
    c.restore();
    K.grain(c, k, 0.1);
  }],
  ["unspooled", "Chewed Tape", (c, k) => {
    const p = k.p(["#f3d23a", "#16161a", "#f6f2e6", "#d8281e"]);
    K.bg(c, p[0]);
    // The deck ate it: a loop of tape pulled out of the shell and left where it fell.
    const n = K.noise("tangle" + (k.seeded ? k.v() : "")), pts: K.Pt[] = [[60, 62]];
    for (let i = 1; i < 22; i++) {
      const a = i * 0.9 + K.fbm(n, i * 0.4, 2) * 5, r = 10 + K.fbm(n, i * 0.3 + 9, 2) * 26;
      pts.push([46 + Math.cos(a) * r * 1.2, 36 + Math.sin(a) * r * 0.8]);
    }
    pts.push([40, 62]);
    const path = K.curve(pts, 10);
    c.lineJoin = "round";
    c.lineCap = "round";
    c.strokeStyle = K.alpha("#000", 0.18);
    c.lineWidth = 1.9;
    c.beginPath();
    path.forEach((q) => c.lineTo(q[0] + 0.8, q[1] + 1.4));
    c.stroke();
    c.strokeStyle = "#4a2c1a";
    c.lineWidth = 1.6;
    c.beginPath();
    path.forEach((q) => c.lineTo(q[0], q[1]));
    c.stroke();
    c.strokeStyle = K.alpha("#c89a6a", 0.6);
    c.lineWidth = 0.35;
    c.beginPath();
    path.forEach((q) => c.lineTo(q[0] - 0.3, q[1] - 0.4));
    c.stroke();
    place(c, 50, 92, 78, Math.PI + k.s(0.04), () => {
      cassette(c, { shell: p[1], label: p[2], stripes: [[p[3], 38, 3]], fill: 0.1, rot: 2 });
      c.save();
      c.translate(50, 12);
      c.rotate(Math.PI);
      hand(c, k, { x: -40, y: -5.5, w: 80, h: 11, max: 7.4, lines: 1, fill: "#1b2a6a", valign: "middle", tilt: 0 });
      c.restore();
    });
    K.grain(c, k, 0.09);
  }],
  ["tracklist", "Track List", (c, k) => {
    const p = k.p(["#f3eedc", "#1b2a6a", "#d8281e", "#9ab8d8"]);
    K.bg(c, p[0]);
    c.fillStyle = p[2];
    c.fillRect(0, 0, 100, 3);
    hand(c, k, { x: 7, y: 5, w: 86, h: 17, max: 10, lines: 2, lead: 0.92, fill: p[1], valign: "middle" });
    c.fillStyle = p[1];
    c.fillRect(7, 24, 86, 0.5);
    c.fillRect(49.8, 27, 0.4, 68);
    K.text(c, "A", 7, 33, 700, 6, F.din, p[2]);
    K.text(c, "B", 54, 33, 700, 6, F.din, p[2]);
    for (let s = 0; s < 2; s++) {
      for (let l = 0; l < 7; l++) {
        const x = 7 + s * 47, y = 41 + l * 8;
        c.fillStyle = p[3];
        c.fillRect(x, y + 1.6, 39, 0.3);
        if (l === 6 && s === 1) continue;
        // Song names in a quick hand: joined loops that stop at different lengths.
        const len = 14 + k.r() * 22 + (k.seeded ? k.v() * 4 : 0), pts: K.Pt[] = [];
        for (let q = 0; q <= len; q += 2.2) pts.push([x + q, y + (q / 2.2 % 2 ? -2.2 : 0.6) * (0.6 + k.r() * 0.7)]);
        K.wobble(c, pts, K.alpha(p[1], 0.85), 0.5, k.r, 0.9);
        if (k.r() < 0.2) K.line(c, x - 1, y - 0.6, x + len + 2, y - 1.2, K.alpha(p[1], 0.8), 0.5);
      }
    }
    K.grain(c, k, 0.09);
  }],
  ["rewind", "Pencil Rewind", (c, k) => {
    const p = k.p(["#3ab0a0", "#f6f2e6", "#f0b81e", "#e88a9a", "#16161a"]);
    K.bg(c, p[0]);
    place(c, 44, 60, 86, -0.12 + k.s(0.05), () => {
      cassette(c, { shell: p[1], label: "#fff8ec", stripes: [[p[3], 38, 6]], fill: turn(k), rot: 0.4 });
      hand(c, k, { x: 10, y: 6.4, w: 80, h: 12, max: 8, lines: 1, fill: "#1b2a6a", valign: "middle" });
    });
    // The pencil goes through the left hub, the cheap way to wind a tape back.
    const hx = 56.4, hy = 55.6;
    c.save();
    c.translate(hx, hy);
    c.rotate(2.45 + k.s(0.12));
    c.translate(0, -16);
    c.fillStyle = K.alpha("#000", 0.22);
    c.fillRect(-3 + 1.4, -70 + 2, 6, 78);
    c.fillStyle = p[2];
    c.fillRect(-3, -62, 6, 70);
    c.fillStyle = K.alpha("#000", 0.14);
    c.fillRect(1, -62, 2, 70);
    c.fillStyle = K.alpha("#fff", 0.25);
    c.fillRect(-3, -62, 1.4, 70);
    c.fillStyle = "#b8bcc4";
    c.fillRect(-3, -68, 6, 6);
    c.fillStyle = p[3];
    K.rrect(c, -3, -76, 6, 8.6, 1.6, p[3]);
    K.poly(c, [[-3, 8], [3, 8], [0, 17]], "#e8c9a0");
    K.poly(c, [[-1.1, 13.6], [1.1, 13.6], [0, 17]], p[4]);
    c.restore();
    K.grain(c, k, 0.09);
  }],
  ["ninety", "Ninety Minutes", (c, k) => {
    const p = k.p(["#14141a", "#e8452c", "#f09a1c", "#f3d23a", "#f6f2e6", "#3a8fc8"]);
    K.bg(c, p[0]);
    // The wrapper a blank tape was sold in: ruled gold lines, a run of hot bands and the length set large.
    for (let g = 0; g < 12; g++) {
      c.fillStyle = K.alpha(p[3], 0.3);
      c.fillRect(0, 6 + g * 4, 100, 0.25);
    }
    [p[1], p[2], p[3], p[5]].forEach((col, i) => {
      c.fillStyle = col;
      c.fillRect(0, 58 + i * 5.4 + k.s(1), 100 - i * 13, 4.2);
    });
    K.text(c, "90", 5, 52, 700, 50, F.din, p[4], "left", -0.04);
    K.text(c, "MIN", 71, 52, 600, 8, F.din, p[2], "left", 0.1);
    c.fillStyle = p[4];
    c.fillRect(6, 84, 88, 10);
    hand(c, k, { x: 9, y: 84.4, w: 82, h: 9.4, max: 7, lines: 1, fill: "#1b2a6a", valign: "middle", tilt: -0.012 });
    K.grain(c, k, 0.1);
  }],
  ["openreel", "Open Reel", (c, k) => {
    const p = k.p(["#c8452c", "#d9dce0", "#8a9098", "#4a2c1a", "#f1ead8"]);
    K.bg(c, p[0]);
    const cx = 44 + k.s(5), cy = 54 + k.s(5), rot = turn(k) * 2.1, pack = 20 + turn(k) * 18;
    K.circle(c, cx + 1.6, cy + 2.4, 43, K.alpha("#000", 0.25));
    K.circle(c, cx, cy, 39.5, p[3]);
    c.strokeStyle = K.alpha("#fff", 0.07);
    c.lineWidth = 0.25;
    for (let r = 14; r < 39; r += 1.2) {
      c.beginPath();
      c.arc(cx, cy, r, 0, 6.2832);
      c.stroke();
    }
    // The flange: three windows cut through it show how much tape is left on the hub.
    c.save();
    c.beginPath();
    c.arc(cx, cy, 43, 0, 6.2832);
    for (let i = 0; i < 3; i++) {
      const a = rot + i * 2.0944;
      c.moveTo(cx + Math.cos(a - 0.62) * 15, cy + Math.sin(a - 0.62) * 15);
      c.arc(cx, cy, 15, a - 0.62, a + 0.62);
      c.arc(cx, cy, 37, a + 0.5, a - 0.5, true);
      c.closePath();
    }
    c.fillStyle = K.lin(c, cx - 40, cy - 40, cx + 40, cy + 40, [[0, "#f1f3f5"], [0.5, p[1]], [1, p[2]]]);
    c.fill("evenodd");
    c.restore();
    c.save();
    c.beginPath();
    for (let j = 0; j < 3; j++) {
      const b = rot + j * 2.0944;
      c.moveTo(cx + Math.cos(b - 0.62) * 15, cy + Math.sin(b - 0.62) * 15);
      c.arc(cx, cy, 15, b - 0.62, b + 0.62);
      c.arc(cx, cy, 37, b + 0.5, b - 0.5, true);
      c.closePath();
    }
    c.clip();
    c.beginPath();
    c.arc(cx, cy, 43, 0, 6.2832);
    c.arc(cx, cy, pack, 0, 6.2832, true);
    c.fillStyle = K.mix(p[0], "#000", 0.25);
    c.fill("evenodd");
    c.restore();
    K.circle(c, cx, cy, 5, p[2]);
    K.circle(c, cx, cy, 2.2, "#15151a");
    for (let s = 0; s < 3; s++) {
      const sa = rot + 1.05 + s * 2.0944;
      K.circle(c, cx + Math.cos(sa) * 8.6, cy + Math.sin(sa) * 8.6, 1.3, "#15151a");
    }
    c.save();
    c.translate(72, 13);
    c.rotate(0.1);
    c.fillStyle = K.alpha("#000", 0.25);
    c.fillRect(-25.2, -7.2, 52, 16);
    c.fillStyle = p[4];
    c.fillRect(-26, -8, 52, 16);
    K.fit(c, k.title, { x: -23, y: -7, w: 46, h: 14, max: 6.6, lines: 2, lead: 0.98, fill: "#1b2a6a", family: F.hand, weight: 400, valign: "middle" });
    c.restore();
    K.grain(c, k, 0.09);
  }],
]);
