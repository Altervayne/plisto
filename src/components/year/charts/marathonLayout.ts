/*
 * The geometry of the marathon as a timeline over the real hours it ran, across midnight and across days:
 * the run's span, one tick per play spaced evenly through it, the 18:00-to-06:00 nights it crossed and the
 * midnights on the way. Pure, so the layout is tested apart from the drawing.
 */

export interface MarathonLayout {
  /** The run's bar: left edge and width, in axis units. */
  span: { x: number; w: number };
  /** One x per play, in axis units. */
  ticks: number[];
  /** The nights on the axis, 18:00 to 06:00 local time, held to its ends. */
  nights: { x: number; w: number }[];
  /** Each local midnight inside the axis: its x and its unix seconds. */
  midnights: { x: number; at: number }[];
}

/** Unix seconds of a local wall-clock time: `days` after the local day holding `secs`, at `hour`. */
function localAt(secs: number, days: number, hour: number): number {
  const d = new Date(secs * 1000);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, hour).getTime() / 1000;
}

/** The start of the local hour holding `secs`. */
function hourFloor(secs: number): number {
  return localAt(secs, 0, new Date(secs * 1000).getHours());
}

/**
 * Lays the run out over an axis `width` wide, from the whole hour it started in to the whole hour after it
 * ended. Local times go through the calendar, so a daylight-saving change keeps midnight in place.
 */
export function marathonLayout(startAt: number, endAt: number, tracks: number, width: number): MarathonLayout {
  const from = hourFloor(startAt);
  const endFloor = hourFloor(endAt);
  const to = Math.max(from + 3600, endFloor < endAt ? endFloor + 3600 : endFloor);
  const toX = (secs: number) => ((Math.min(to, Math.max(from, secs)) - from) / (to - from)) * width;

  const length = Math.max(0, endAt - startAt);
  const count = Math.max(0, tracks);
  const ticks = Array.from({ length: count }, (_, i) => toX(startAt + (length * (i + 0.5)) / count));

  const nights: MarathonLayout["nights"] = [];
  const midnights: MarathonLayout["midnights"] = [];
  for (let day = -1; localAt(from, day, 18) < to; day++) {
    const dusk = localAt(from, day, 18);
    const dawn = localAt(from, day + 1, 6);
    if (dawn > from) nights.push({ x: toX(dusk), w: toX(dawn) - toX(dusk) });
    const midnight = localAt(from, day + 1, 0);
    if (midnight > from && midnight < to) midnights.push({ x: toX(midnight), at: midnight });
  }
  const x = toX(startAt);
  return { span: { x, w: toX(endAt) - x }, ticks, nights, midnights };
}
