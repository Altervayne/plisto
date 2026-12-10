// -- Utils Imports --
import { chartClass, chartStyles, delay } from "./chartMotion";
import { clockSegments } from "./chartGeometry";

// -- Type Imports --
import type { ChartMotion } from "./chartMotion";

/**
 * The hour clock: one segment an hour round a ring, midnight at the top, as long as the hour was busy.
 * The busiest hour is lit in the accent and named in the middle.
 */
export function ClockChart({
  hours,
  size,
  center,
  ...motion
}: {
  hours: readonly number[];
  size: number;
  /** The text in the middle, the busiest hour as "23:00". */
  center: string | null;
} & ChartMotion) {
  const { c, ring, segments, labels, fontSize } = clockSegments(hours, size);
  return (
    <svg className={chartClass(motion)} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
      <circle cx={c} cy={c} r={ring} fill="none" stroke="var(--veil-2)" strokeWidth={1} />
      {segments.map((seg) => (
        <g key={seg.hour} transform={`rotate(${seg.angle} ${c} ${c})`}>
          <rect
            className={chartStyles.rise}
            style={delay(seg.hour * 35)}
            x={seg.x}
            y={seg.y}
            width={seg.w}
            height={seg.h}
            rx={seg.rx}
            fill={seg.hot ? "var(--accent)" : "color-mix(in srgb, var(--accent) 45%, var(--ink-3))"}
          />
        </g>
      ))}
      {labels.map((label) => (
        <text key={label.text} x={label.x} y={label.y} fontSize={fontSize} textAnchor="middle" fill="var(--ink-3)">
          {label.text}
        </text>
      ))}
      {center ? (
        <text
          className={chartStyles.fade}
          style={delay(1000)}
          x={c}
          y={c + size * 0.02}
          fontSize={size * 0.06}
          fontWeight={680}
          textAnchor="middle"
          fill="var(--ink)"
        >
          {center}
        </text>
      ) : null}
    </svg>
  );
}
