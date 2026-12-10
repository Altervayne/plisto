/*
 * The shapes of the year charts: month bars, the hour clock, horizontal bars, repeat ticks and the library
 * grid, in plain units over a given box. Pure, so the story's SVG charts and the image painter draw the
 * same marks from one source. Marks come in drawing order, which the animated charts stagger by.
 */

/** A rounded rectangle, in chart units. */
export interface RectMark {
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
}

// ---- Month bars ----

export interface MonthBarMark extends RectMark {
  /** A month with no plays: a short stub, so a short year shows where it began. */
  stub: boolean;
  /** The busiest month, whose figure rides above its bar. */
  peak: boolean;
  /** The letter's centre under the bar. */
  cx: number;
}

export interface MonthBarsLayout {
  bars: MonthBarMark[];
  /** The letters' baseline and size. */
  labelY: number;
  fontSize: number;
}

/** The stub height of a month with no plays. */
const STUB_H = 3;
/** The least height of a month that has plays, so a lone play still reads as a bar. */
const MIN_BAR_H = 4;

/** Twelve bars over a `w` by `h` box, letters under them, heights in proportion to the plays. */
export function monthBars(plays: readonly number[], w: number, h: number): MonthBarsLayout {
  const max = Math.max(1, ...plays);
  const peakPlays = Math.max(0, ...plays);
  const gap = Math.max(3, w * 0.019);
  const fontSize = Math.max(6, Math.min(11, w / 44));
  const count = Math.max(1, plays.length);
  const bw = (w - (count - 1) * gap) / count;
  const room = h - fontSize * 3;
  const floor = h - fontSize * 1.6;
  const bars = plays.map((value, i) => {
    const bh = value > 0 ? Math.max(MIN_BAR_H, (value / max) * room) : STUB_H;
    const x = i * (bw + gap);
    return {
      x,
      y: floor - bh,
      w: bw,
      h: bh,
      rx: Math.min(6, bw / 2),
      stub: value <= 0,
      peak: value > 0 && value === peakPlays,
      cx: x + bw / 2,
    };
  });
  return { bars, labelY: h - 3, fontSize };
}

// ---- Hour clock ----

export interface ClockSegment extends RectMark {
  hour: number;
  /** Degrees the segment turns about the centre, 0 at midnight, clockwise. */
  angle: number;
  /** The busiest hour. */
  hot: boolean;
}

export interface ClockLayout {
  c: number;
  /** The inner ring's radius. */
  ring: number;
  segments: ClockSegment[];
  /** The 00, 06, 12 and 18 marks. */
  labels: { text: string; x: number; y: number }[];
  fontSize: number;
}

/** Twenty-four segments round a `size` square, each as long as its hour was busy. */
export function clockSegments(hours: readonly number[], size: number): ClockLayout {
  const c = size / 2;
  const r0 = size * 0.2;
  const len = size * 0.21;
  const max = Math.max(1, ...hours);
  const peak = Math.max(0, ...hours);
  const sw = size * 0.036;
  const segments = hours.map((value, hour) => {
    const l = Math.max(2, (value / max) * len);
    return {
      hour,
      angle: hour * 15,
      x: c - sw / 2,
      y: c - r0 - l,
      w: sw,
      h: l,
      rx: sw / 2,
      hot: value > 0 && value === peak,
    };
  });
  const fontSize = size * 0.036;
  const labels = [0, 6, 12, 18].map((hour) => {
    const a = ((hour * 15 - 90) * Math.PI) / 180;
    const rr = r0 + len + size * 0.055;
    return { text: String(hour).padStart(2, "0"), x: c + Math.cos(a) * rr, y: c + Math.sin(a) * rr + fontSize / 3 };
  });
  return { c, ring: r0 - 6, segments, labels, fontSize };
}

// ---- Horizontal bars ----

export interface HBarMark extends RectMark {
  /** The label's and the figure's baseline. */
  textY: number;
  /** Where the figure starts, right of the bar. */
  valueX: number;
  /** The first row, drawn in the accent. */
  lead: boolean;
}

/** The height of one row of horizontal bars. */
export const HBAR_ROW = 34;

/** One bar a row over a `w` wide box, labels in the first `labelW`, lengths in proportion to the values. */
export function hbars(values: readonly number[], w: number, labelW: number): HBarMark[] {
  const max = Math.max(1, ...values);
  const room = Math.max(0, w - labelW - 48);
  return values.map((value, i) => {
    const bw = (Math.max(0, value) / max) * room;
    return {
      x: labelW,
      y: i * HBAR_ROW + 6,
      w: bw,
      h: 18,
      rx: 9,
      textY: i * HBAR_ROW + 19,
      valueX: labelW + bw + 8,
      lead: i === 0,
    };
  });
}

// ---- Repeat ticks ----

/** Past this many plays each tick stands for several, so a heavy repeat still fits its box. */
export const MAX_TICKS = 90;
const TICK_COLS = 15;
const TICK_STEP_X = 22;
const TICK_STEP_Y = 40;

export interface RepeatTicksLayout {
  ticks: (RectMark & { hot: boolean })[];
  width: number;
  height: number;
}

/**
 * One tick a play in rows of fifteen, the best day's plays lit as one run in the middle. Over
 * `MAX_TICKS` plays the ticks scale down in number, the lit run with them.
 */
export function repeatTicks(plays: number, bestDay: number): RepeatTicksLayout {
  const per = Math.max(1, Math.ceil(plays / MAX_TICKS));
  const n = Math.max(0, Math.round(plays / per));
  const hot = Math.min(n, Math.max(0, Math.round(bestDay / per)));
  const from = Math.floor((n - hot) / 2);
  const ticks = Array.from({ length: n }, (_, i) => ({
    x: (i % TICK_COLS) * TICK_STEP_X,
    y: Math.floor(i / TICK_COLS) * TICK_STEP_Y,
    w: 10,
    h: 28,
    rx: 5,
    hot: hot >= 2 && i >= from && i < from + hot,
  }));
  const rows = Math.max(1, Math.ceil(n / TICK_COLS));
  return { ticks, width: TICK_COLS * TICK_STEP_X, height: rows * TICK_STEP_Y - (TICK_STEP_Y - 28) };
}

// ---- Library grid ----

/** Past this many albums each square stands for several. */
export const MAX_CELLS = 1200;

export interface LibraryGridLayout {
  cells: (RectMark & { lit: boolean })[];
  width: number;
  height: number;
  /** Albums each square stands for. */
  per: number;
}

/**
 * One square an album, the played ones lit first, laid out to fill a `w` by `h` box as squarely as the
 * count allows.
 */
export function libraryGrid(total: number, played: number, w: number, h: number): LibraryGridLayout {
  const per = Math.max(1, Math.ceil(total / MAX_CELLS));
  const n = Math.max(0, Math.ceil(total / per));
  const lit = Math.min(n, Math.round(Math.max(0, played) / per));
  if (n === 0) return { cells: [], width: 0, height: 0, per };
  // The largest pitch whose rows still fit the box.
  let cols = Math.max(1, Math.ceil(Math.sqrt((n * w) / h)));
  let pitch = w / cols;
  while (Math.ceil(n / cols) * pitch > h && cols < n) {
    cols += 1;
    pitch = w / cols;
  }
  pitch = Math.min(pitch, 20);
  const s = pitch * 0.8;
  const cells = Array.from({ length: n }, (_, i) => ({
    x: (i % cols) * pitch,
    y: Math.floor(i / cols) * pitch,
    w: s,
    h: s,
    rx: Math.min(3, s / 4),
    lit: i < lit,
  }));
  const rows = Math.ceil(n / cols);
  return { cells, width: cols * pitch - (pitch - s), height: rows * pitch - (pitch - s), per };
}

// ---- Colours ----

/** An album's dominant cover colour as CSS, or null for an album with no palette. */
export function paletteColor(palette: readonly (readonly [number, number, number])[] | null | undefined): string | null {
  const first = palette?.[0];
  return first ? `rgb(${first[0]},${first[1]},${first[2]})` : null;
}
