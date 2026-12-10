/*
 * The shapes of the charts on the year image, in image pixels over a given box: month bars, the hour
 * clock, decade bars and the library's dot grid. Pure, so the painter only draws and the geometry is
 * tested on its own.
 */

/** A box on the image. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A rounded rectangle. */
export interface RectMark {
  x: number;
  y: number;
  w: number;
  h: number;
  r: number;
}

// ---- Month bars ----

export interface MonthBar extends RectMark {
  /** A month with no plays keeps a stub, so a short year shows where it began. */
  stub: boolean;
  peak: boolean;
  /** The centre of the bar, where its letter sits. */
  cx: number;
}

export interface MonthBarsGeometry {
  bars: MonthBar[];
  /** The letters' baseline and size under the bars. */
  labelY: number;
  labelSize: number;
}

/** Twelve bars across `box`, letters under them, heights in proportion to the plays. */
export function monthBars(plays: readonly number[], box: Box): MonthBarsGeometry {
  const count = Math.max(1, plays.length);
  const max = Math.max(1, ...plays);
  const labelSize = Math.max(10, Math.min(26, box.w / 30));
  const gap = box.w * 0.022;
  const bw = (box.w - (count - 1) * gap) / count;
  const floor = box.y + box.h - labelSize * 1.7;
  // Room above the tallest bar for its figure.
  const room = Math.max(0, floor - box.y - labelSize * 1.6);
  const stub = Math.max(3, room * 0.02);
  const bars = plays.map((value, i) => {
    const h = value > 0 ? Math.max(stub * 2, (value / max) * room) : stub;
    const x = box.x + i * (bw + gap);
    return { x, y: floor - h, w: bw, h, r: bw / 2, stub: value <= 0, peak: value > 0 && value === max, cx: x + bw / 2 };
  });
  return { bars, labelY: box.y + box.h - labelSize * 0.25, labelSize };
}

// ---- Hour clock ----

export interface ClockSpoke {
  hour: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  peak: boolean;
}

export interface ClockGeometry {
  cx: number;
  cy: number;
  /** The inner ring the spokes stand on. */
  ring: number;
  width: number;
  spokes: ClockSpoke[];
  /** The 00, 06, 12 and 18 marks. */
  labels: { text: string; x: number; y: number }[];
  labelSize: number;
}

/** Twenty-four spokes round the centre of `box`, each as long as its hour was busy; midnight on top. */
export function clockSpokes(hours: readonly number[], box: Box): ClockGeometry {
  const size = Math.min(box.w, box.h);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const labelSize = Math.max(10, size * 0.05);
  const ring = size * 0.2;
  const reach = size / 2 - labelSize * 2 - ring;
  const max = Math.max(1, ...hours);
  const width = Math.max(2, size * 0.034);
  const spokes = hours.map((value, hour) => {
    const a = ((hour * 15 - 90) * Math.PI) / 180;
    const len = Math.max(width * 0.5, (value / max) * reach);
    return {
      hour,
      x1: cx + Math.cos(a) * ring,
      y1: cy + Math.sin(a) * ring,
      x2: cx + Math.cos(a) * (ring + len),
      y2: cy + Math.sin(a) * (ring + len),
      peak: value > 0 && value === max,
    };
  });
  const out = ring + reach + labelSize * 1.2;
  const labels = [0, 6, 12, 18].map((hour) => {
    const a = ((hour * 15 - 90) * Math.PI) / 180;
    return { text: String(hour).padStart(2, "0"), x: cx + Math.cos(a) * out, y: cy + Math.sin(a) * out + labelSize * 0.35 };
  });
  return { cx, cy, ring, width, spokes, labels, labelSize };
}

// ---- Decade bars ----

export interface DecadeRow extends RectMark {
  /** The label's and the figure's baseline. */
  textY: number;
  labelX: number;
  valueX: number;
  lead: boolean;
}

/** One bar a row down `box`, the label in the first `labelW`, lengths in proportion to the values. */
export function decadeRows(values: readonly number[], box: Box, labelW: number): DecadeRow[] {
  const max = Math.max(1, ...values);
  const rowH = box.h / Math.max(1, values.length);
  const barH = Math.min(rowH * 0.55, 34);
  const valueW = labelW * 0.9;
  const room = Math.max(0, box.w - labelW - valueW);
  return values.map((value, i) => {
    const y = box.y + i * rowH + (rowH - barH) / 2;
    const w = Math.max(barH, (Math.max(0, value) / max) * room);
    return {
      x: box.x + labelW,
      y,
      w,
      h: barH,
      r: barH / 2,
      textY: y + barH * 0.72,
      labelX: box.x,
      valueX: box.x + labelW + w + barH * 0.4,
      lead: i === 0,
    };
  });
}

// ---- Library dots ----

export interface LibraryDots {
  cols: number;
  rows: number;
  /** Dot centres in reading order; the first `played` are lit. */
  dots: { x: number; y: number }[];
  played: number;
  radius: number;
}

/** The most dots drawn; past it, one dot stands for several albums. */
export const MAX_DOTS = 240;

/** One dot an album (or a share of them past MAX_DOTS) filling `box` row by row, the played ones first. */
export function libraryDots(total: number, played: number, box: Box): LibraryDots {
  const count = Math.min(MAX_DOTS, Math.max(0, total));
  if (count === 0) return { cols: 0, rows: 0, dots: [], played: 0, radius: 0 };
  // The column count that makes square cells fit the box best.
  const cols = Math.max(1, Math.round(Math.sqrt((count * box.w) / Math.max(1, box.h))));
  const rows = Math.ceil(count / cols);
  const cell = Math.min(box.w / cols, box.h / rows);
  const radius = cell * 0.32;
  const dots = Array.from({ length: count }, (_, i) => ({
    x: box.x + (i % cols) * cell + cell / 2,
    y: box.y + Math.floor(i / cols) * cell + cell / 2,
  }));
  const lit = total > 0 ? Math.round((Math.min(played, total) / total) * count) : 0;
  return { cols, rows, dots, played: lit, radius };
}
