/*
 * The year image as a list of draw operations: a layout, its items, a shape and the resolved content in,
 * positioned tiles, text, covers, charts and the sleeve out, in image pixels. Colours are named inks the
 * painter resolves for the look, so one composition serves both looks. Pure: the preview and the saved
 * file paint the same list, and every placement is tested without a canvas.
 */

// -- Local Imports --
import { CHART_ITEMS, SHAPE_SIZE } from "./exportChoices";

// -- Type Imports --
import type { ExportItem, ExportLayout, ExportShape } from "./exportChoices";
import type { Box } from "./exportCharts";
import type { ExportContent, ExportEntry } from "./exportContent";

/** A colour role the painter resolves for the look. */
export type Ink = "ink" | "ink2" | "ink3" | "accent";

export type ChartItem = "months" | "clock" | "decades" | "library";

export interface TextOp {
  op: "text";
  x: number;
  /** The baseline. */
  y: number;
  text: string;
  size: number;
  weight: number;
  ink: Ink;
  align: "left" | "right" | "center";
  maxW: number;
  /** Small capitals with tracking, for a kind label. */
  caps?: boolean;
  /** Shrinks the type to fit `maxW` instead of cutting it with an ellipsis. */
  fit?: boolean;
  /** Starts this gap after the end of the text op before it, ignoring `x`. */
  follow?: number;
}

export type Op =
  | { op: "tile"; x: number; y: number; w: number; h: number; r: number }
  | TextOp
  | { op: "cover"; x: number; y: number; size: number; r: number; albumId: number | null }
  | { op: "sleeve"; x: number; y: number; size: number }
  | { op: "chart"; item: ChartItem; box: Box }
  | { op: "logo"; x: number; y: number; h: number };

export interface Composition {
  width: number;
  height: number;
  ops: Op[];
}

const PAD = 72;
const FOOT_H = 40;

const isChart = (item: ExportItem): item is ChartItem => CHART_ITEMS.has(item);

/** The One chart hero: the first chart picked, else Plays per month when the year has it, else none. */
export function heroOf(items: readonly ExportItem[], content: ExportContent): ChartItem | null {
  const picked = items.find(isChart);
  if (picked) return picked;
  return content.entries.months ? "months" : null;
}

const text = (over: Omit<TextOp, "op" | "align" | "weight" | "ink"> & Partial<TextOp>): TextOp => ({
  op: "text",
  align: "left",
  weight: 500,
  ink: "ink",
  ...over,
});

/** The logo and "Counted on my own PC" along the bottom edge. */
function foot(width: number, height: number, content: ExportContent): Op[] {
  const y = height - PAD;
  return [
    { op: "logo", x: PAD, y: y - FOOT_H, h: FOOT_H },
    text({ x: width - PAD, y: y - 10, text: content.foot, size: 22, ink: "ink3", align: "right", maxW: width / 2 }),
  ];
}

/** One list row: kind label, name, and the figure on the right. */
function row(entry: ExportEntry, x: number, y: number, w: number, scale: number): Op[] {
  const ops: Op[] = [
    text({ x, y: y + 22 * scale, text: entry.label, size: 19 * scale, weight: 600, ink: "ink3", caps: true, maxW: w - 160 }),
    text({ x, y: y + 66 * scale, text: entry.what, size: 36 * scale, weight: 600, maxW: w - 190 }),
  ];
  if (entry.right) {
    ops.push(text({ x: x + w, y: y + 62 * scale, text: entry.right, size: 30 * scale, ink: "ink2", align: "right", maxW: 170 }));
  }
  return ops;
}

/** The rows of `items` stacked from `top`, each `rowH` tall. */
function rows(items: readonly ExportItem[], content: ExportContent, top: number, rowH: number, width: number): Op[] {
  const scale = Math.min(1, rowH / 120);
  return items.flatMap((item, i) => {
    const entry = content.entries[item];
    return entry ? row(entry, PAD, top + i * rowH, width - PAD * 2, scale) : [];
  });
}

function liner(items: readonly ExportItem[], content: ExportContent, width: number, height: number): Op[] {
  const tall = height > width;
  const sleeve = tall ? 400 : 330;
  // The record peeks out of the sleeve by a fifth of its size.
  const textX = PAD + sleeve * 1.2 + 44;
  const textW = width - PAD - textX;
  const mid = PAD + sleeve / 2;
  const listTop = PAD + sleeve + (tall ? 64 : 44);
  const listBottom = height - PAD - FOOT_H - 40;
  const rowH = Math.min(128, (listBottom - listTop) / Math.max(1, items.length));
  return [
    { op: "sleeve", x: PAD, y: PAD, size: sleeve },
    text({ x: textX, y: mid - 14, text: content.title, size: 92, weight: 680, maxW: textW, fit: true }),
    text({ x: textX, y: mid + 40, text: content.tag, size: 28, ink: "ink3", maxW: textW }),
    text({ x: textX, y: mid + 80, text: content.summary, size: 28, ink: "ink3", maxW: textW }),
    ...rows(items, content, listTop, rowH, width),
    ...foot(width, height, content),
  ];
}

function oneChart(items: readonly ExportItem[], content: ExportContent, width: number, height: number): Op[] {
  const tall = height > width;
  const hero = heroOf(items, content);
  const lines = items.filter((item) => item !== hero).slice(0, 3);
  const rowH = tall ? 116 : 98;
  const linesTop = height - PAD - FOOT_H - 36 - lines.length * rowH;
  const ops: Op[] = [
    text({ x: PAD, y: PAD + 76, text: content.title, size: 88, weight: 680, maxW: width - PAD * 2, fit: true }),
    text({ x: PAD, y: PAD + 124, text: content.subLine, size: 26, ink: "ink3", maxW: width - PAD * 2 }),
  ];
  if (hero) {
    const caption = content.entries[hero]?.what ?? "";
    const captionY = linesTop - 36;
    const top = PAD + 164;
    const box = { x: PAD, y: top, w: width - PAD * 2, h: Math.max(0, captionY - 64 - top) };
    ops.push({ op: "chart", item: hero, box });
    ops.push(text({ x: width / 2, y: captionY, text: caption, size: 38, weight: 650, align: "center", maxW: width - PAD * 2 }));
  }
  return [...ops, ...rows(lines, content, linesTop, rowH, width), ...foot(width, height, content)];
}

/** One grid tile's contents inside its box. */
function tile(item: ExportItem, entry: ExportEntry, box: Box): Op[] {
  const inner = 30;
  const x = box.x + inner;
  const w = box.w - inner * 2;
  const ops: Op[] = [
    { op: "tile", x: box.x, y: box.y, w: box.w, h: box.h, r: 28 },
    text({ x, y: box.y + inner + 16, text: entry.label, size: 17, weight: 600, ink: "ink3", caps: true, maxW: w }),
  ];
  const top = box.y + inner + 40;
  const bottom = box.y + box.h - inner;
  if (isChart(item)) {
    const caption = item === "months" ? null : (entry.sub ?? entry.what);
    const chartBottom = caption ? bottom - 40 : bottom;
    ops.push({ op: "chart", item, box: { x, y: top, w, h: chartBottom - top } });
    if (caption) ops.push(text({ x, y: bottom - 4, text: caption, size: 22, ink: "ink2", maxW: w }));
    return ops;
  }
  if (entry.figure) {
    ops.push(text({ x, y: top + 96, text: entry.figure, size: 104, weight: 680, maxW: w, fit: true }));
    if (entry.sub) ops.push(text({ x, y: top + 148, text: entry.sub, size: 22, ink: "ink2", maxW: w }));
    return ops;
  }
  const cover = Math.min(w * 0.34, bottom - top);
  const textX = x + cover + 24;
  const textW = w - cover - 24;
  ops.push({ op: "cover", x, y: top + 8, size: cover, r: 14, albumId: entry.albumId });
  ops.push(text({ x: textX, y: top + 8 + cover / 2 - 6, text: entry.what, size: 26, weight: 600, maxW: textW }));
  if (entry.sub) ops.push(text({ x: textX, y: top + 8 + cover / 2 + 32, text: entry.sub, size: 22, ink: "ink2", maxW: textW }));
  return ops;
}

function grid(items: readonly ExportItem[], content: ExportContent, width: number, height: number): Op[] {
  const top = PAD + 112;
  const bottom = height - PAD - FOOT_H - 32;
  const gap = 28;
  const w = (width - PAD * 2 - gap) / 2;
  const h = (bottom - top - gap) / 2;
  const ops: Op[] = [
    text({ x: PAD, y: PAD + 70, text: content.title, size: 80, weight: 680, maxW: width / 2, fit: true }),
    text({ x: PAD, y: PAD + 70, text: content.subLine, size: 26, ink: "ink3", maxW: width / 2 - PAD, follow: 26 }),
  ];
  items.slice(0, 4).forEach((item, i) => {
    const entry = content.entries[item];
    if (!entry) return;
    const box = { x: PAD + (i % 2) * (w + gap), y: top + Math.floor(i / 2) * (h + gap), w, h };
    ops.push(...tile(item, entry, box));
  });
  return [...ops, ...foot(width, height, content)];
}

/** The image for a layout, its items in order, a shape and the content. */
export function composeExport(
  layout: ExportLayout,
  shape: ExportShape,
  items: readonly ExportItem[],
  content: ExportContent,
): Composition {
  const { width, height } = SHAPE_SIZE[shape];
  const ops =
    layout === "liner"
      ? liner(items, content, width, height)
      : layout === "chart"
        ? oneChart(items, content, width, height)
        : grid(items, content, width, height);
  return { width, height, ops };
}
