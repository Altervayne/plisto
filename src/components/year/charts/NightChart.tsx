// -- Utils Imports --
import { chartClass, chartStyles, delay } from "./chartMotion";
import { nightLayout, stripOffset } from "./nightLayout";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { ChartMotion } from "./chartMotion";

const HEIGHT = 86;
/** The hours marked under the strip, with how each label anchors. */
const MARKS: { hour: number; anchor: "start" | "middle" | "end" }[] = [
  { hour: 18, anchor: "start" },
  { hour: 21, anchor: "middle" },
  { hour: 0, anchor: "middle" },
  { hour: 3, anchor: "middle" },
  { hour: 6, anchor: "end" },
];

/**
 * The longest night at poster scale: the evening from 18:00 to 06:00, the session's span drawn over it
 * and one tall tick per play rising through it.
 */
export function NightChart({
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
  const t = useT();
  const { span, ticks } = nightLayout(startAt, endAt, tracks, width);
  const step = ticks.length > 0 ? Math.min(14, 1000 / ticks.length) : 0;
  return (
    <svg className={chartClass(motion)} width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} aria-hidden="true">
      <rect x={0} y={35} width={width} height={4} rx={2} fill="var(--veil-2)" />
      <rect className={chartStyles.stretch} x={span.x} y={31} width={span.w} height={12} rx={6} fill="var(--accent-weak)" />
      {ticks.map((x, i) => (
        <rect key={i} className={chartStyles.rise} style={delay(200 + i * step)} x={x} y={22} width={2.4} height={30} rx={1.2} fill="var(--accent)" />
      ))}
      {MARKS.map(({ hour, anchor }) => (
        <text key={hour} x={(stripOffset(hour) / 12) * width} y={80} fontSize={12} textAnchor={anchor} fill="var(--ink-3)">
          {hour === 0 ? t((d) => d.year.page.midnight) : `${String(hour).padStart(2, "0")}:00`}
        </text>
      ))}
    </svg>
  );
}
