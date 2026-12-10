/*
 * The geometry of the longest night as a strip from 18:00 to 06:00: the span of the session and one tick
 * per play, spaced evenly through it. Pure, so the layout is tested apart from the drawing.
 */

/** The hours the strip covers. */
const STRIP_HOURS = 12;

/** The strip offset of a local hour of day, in hours after 18:00 (negative before it). */
export function stripOffset(hour: number): number {
  return hour >= 12 ? hour - 18 : hour + 6;
}

/** A unix-seconds stamp as a local hour of day with its fraction. */
export function localHour(secs: number): number {
  const d = new Date(secs * 1000);
  return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
}

export interface NightLayout {
  /** The session's bar: left edge and width, in strip units. */
  span: { x: number; w: number };
  /** One x per play, in strip units. */
  ticks: number[];
}

/** Lays the session out over a strip `width` wide. Ticks past the strip's ends are held to them. */
export function nightLayout(startAt: number, endAt: number, tracks: number, width: number): NightLayout {
  const clamp = (hours: number) => Math.min(STRIP_HOURS, Math.max(0, hours));
  const toX = (hours: number) => (clamp(hours) / STRIP_HOURS) * width;
  const startOffset = stripOffset(localHour(startAt));
  const hours = Math.max(0, (endAt - startAt) / 3600);
  const count = Math.max(0, tracks);
  const ticks = Array.from({ length: count }, (_, i) => toX(startOffset + (hours * (i + 0.5)) / count));
  const x = toX(startOffset);
  return { span: { x, w: Math.max(0, toX(startOffset + hours) - x) }, ticks };
}
