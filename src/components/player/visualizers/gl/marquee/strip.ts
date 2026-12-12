/*
 * The title as a strip of lamp values for the Marquee board. The text is drawn with the system font at lamp size,
 * supersampled, and read back once per title, so any script and any length runs. Each column knows the letter it
 * belongs to and where that letter's centre sits, so a letter can move as one piece. A dot closes the strip, so a
 * short title repeats round the board with a dot between.
 */

// -- Local Imports --
import { clamp } from "../shared/lines";

// Rows of a glyph: two for accents, nine for capitals, two below the line.
export const GLYPH_ROWS = 13;
// The em, the baseline row and the supersampling of the raster, in lamps.
const GLYPH_EM = 12.9;
const GLYPH_BASE = 11;
const GLYPH_SS = 4;

export interface Strip {
  // Lamp values, GLYPH_ROWS per column.
  tape: Float32Array;
  // Columns in one pass of the title and its dot.
  TW: number;
  // The letter each column belongs to, -1 for the gaps.
  chrOf: Int16Array;
  // The centre column of each letter.
  centre: number[];
  // The board column the strip starts at.
  at: number;
}

type Segments = { segment: (s: string) => Iterable<{ segment: string }> };

function graphemes(text: string): string[] {
  const Seg = (Intl as unknown as { Segmenter?: new () => Segments }).Segmenter;
  if (Seg) return Array.from(new Seg().segment(text), (s) => s.segment);
  return Array.from(text);
}

/** The title as a strip of lamp values, GLYPH_ROWS high, with the column range of each letter. */
export function rasterStrip(text: string, scratch: (w: number, h: number) => OffscreenCanvas): Strip {
  const cv = scratch(1, 1);
  const c = cv.getContext("2d", { willReadFrequently: true });
  if (!c) throw new Error("2d context unavailable");
  const font = `600 ${(GLYPH_EM * GLYPH_SS).toFixed(1)}px "Segoe UI", "Helvetica Neue", Arial, sans-serif`;
  c.font = font;
  const cells: { ch: string; u: number; adv: number; pad: number }[] = [];
  let u = 0;
  for (const ch of graphemes(text.trim().toLocaleUpperCase())) {
    if (/^\s+$/.test(ch)) {
      u += 5;
      continue;
    }
    const w = c.measureText(ch).width / GLYPH_SS;
    const adv = Math.max(2, Math.ceil(w - 0.2));
    cells.push({ ch, u, adv, pad: (adv - w) / 2 });
    u += adv + 1;
  }
  // The dot between two passes of the title.
  const dot = u + 4;
  const TW = dot + 2 + 5;
  cv.width = TW * GLYPH_SS;
  cv.height = GLYPH_ROWS * GLYPH_SS;
  c.font = font;
  c.textBaseline = "alphabetic";
  c.fillStyle = "#fff";
  for (const g of cells) c.fillText(g.ch, (g.u + g.pad) * GLYPH_SS, GLYPH_BASE * GLYPH_SS);
  const px = c.getImageData(0, 0, cv.width, cv.height).data;
  const tape = new Float32Array(TW * GLYPH_ROWS);
  const chrOf = new Int16Array(TW).fill(-1);
  const centre: number[] = [];
  for (let x = 0; x < TW; x++) {
    for (let y = 0; y < GLYPH_ROWS; y++) {
      let a = 0;
      for (let j = 0; j < GLYPH_SS; j++) for (let i = 0; i < GLYPH_SS; i++) a += px[((y * GLYPH_SS + j) * cv.width + x * GLYPH_SS + i) * 4 + 3];
      const cov = a / (255 * GLYPH_SS * GLYPH_SS);
      tape[x * GLYPH_ROWS + y] = clamp((cov - 0.3) / 0.3, 0, 1);
    }
  }
  cells.forEach((g, n) => {
    for (let x = g.u; x < g.u + g.adv + 1 && x < TW; x++) chrOf[x] = n;
    centre.push(g.u + g.adv / 2);
  });
  for (let x = dot; x < dot + 2; x++) {
    chrOf[x] = centre.length;
    for (let y = 6; y < 8; y++) tape[x * GLYPH_ROWS + y] = 1;
  }
  centre.push(dot + 1);
  return { tape, TW, chrOf, centre, at: 0 };
}

/** The lamp value of a strip at its column x and fractional glyph row y. */
export function stripAt(tape: Float32Array, x: number, y: number): number {
  if (y <= -1 || y >= GLYPH_ROWS) return 0;
  const y0 = Math.floor(y);
  const fy = y - y0;
  const col = x * GLYPH_ROWS;
  const a = y0 >= 0 ? tape[col + y0] : 0;
  const b = y0 + 1 < GLYPH_ROWS ? tape[col + y0 + 1] : 0;
  return a + (b - a) * fy;
}
