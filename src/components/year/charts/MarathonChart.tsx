// -- Utils Imports --
import { formatClockTime } from "../../../lib/format";
import { chartClass, chartStyles, delay } from "./chartMotion";
import { marathonLayout } from "./marathonLayout";

// -- State Imports --
import { weekdayShort } from "../../../state/year/yearDates";

// -- i18n Imports --
import { useLocale } from "../../../i18n";

// -- Type Imports --
import type { ChartMotion } from "./chartMotion";

const HEIGHT = 86;

/**
 * The marathon at poster scale: a timeline over the hours it really ran, the nights it crossed shaded,
 * each midnight marked with the day it opened, and one tall tick per play rising through the run.
 */
export function MarathonChart({
  startAt,
  endAt,
  tracks,
  width,
  ...motion
}: {
  startAt: number;
  endAt: number;
  tracks: number;
  width: number;
} & ChartMotion) {
  const locale = useLocale();
  const { span, ticks, nights, midnights } = marathonLayout(startAt, endAt, tracks, width);
  const step = ticks.length > 0 ? Math.min(14, 1000 / ticks.length) : 0;
  return (
    <svg className={chartClass(motion)} width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden="true">
      {nights.map((n, i) => (
        <rect key={i} x={n.x} y={18} width={n.w} height={40} rx={4} fill="var(--veil)" />
      ))}
      {midnights.map((m) => (
        <g key={m.at}>
          <rect x={m.x - 0.5} y={18} width={1} height={40} fill="var(--veil-2)" />
          <text x={m.x} y={11} fontSize={12} textAnchor="middle" fill="var(--ink-3)">
            {weekdayShort(m.at, locale)}
          </text>
        </g>
      ))}
      <rect x={0} y={36} width={width} height={4} rx={2} fill="var(--veil-2)" />
      <rect className={chartStyles.stretch} x={span.x} y={32} width={span.w} height={12} rx={6} fill="var(--accent-weak)" />
      {ticks.map((x, i) => (
        <rect key={i} className={chartStyles.rise} style={delay(200 + i * step)} x={x} y={23} width={2.4} height={30} rx={1.2} fill="var(--accent)" />
      ))}
      <text x={span.x} y={80} fontSize={12} textAnchor="start" fill="var(--ink-3)">
        {formatClockTime(startAt)}
      </text>
      <text x={span.x + span.w} y={80} fontSize={12} textAnchor="end" fill="var(--ink-3)">
        {formatClockTime(endAt)}
      </text>
    </svg>
  );
}
