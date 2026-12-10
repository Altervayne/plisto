// -- Utils Imports --
import { chartClass, chartStyles, delay } from "./chartMotion";
import { HBAR_ROW, hbars } from "./chartGeometry";

// -- Type Imports --
import type { ChartMotion } from "./chartMotion";

/** One row: its label, its value and the figure printed after the bar. */
export interface HBarRow {
  key: string;
  label: string;
  value: number;
  figure: string;
}

/** Horizontal bars, one a row, the first in the accent: decades by share, stars by count. */
export function HBarChart({
  rows,
  width,
  labelWidth,
  ...motion
}: {
  rows: readonly HBarRow[];
  width: number;
  labelWidth: number;
} & ChartMotion) {
  const marks = hbars(
    rows.map((r) => r.value),
    width,
    labelWidth,
  );
  const height = rows.length * HBAR_ROW;
  return (
    <svg className={chartClass(motion)} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {rows.map((row, i) => {
        const mark = marks[i];
        return (
          <g key={row.key}>
            <text x={0} y={mark.textY} fontSize={13} fontWeight={550} fill="var(--ink-2)">
              {row.label}
            </text>
            <rect
              className={chartStyles.stretch}
              style={delay(i * 90)}
              x={mark.x}
              y={mark.y}
              width={mark.w}
              height={mark.h}
              rx={mark.rx}
              fill={mark.lead ? "var(--accent)" : "color-mix(in srgb, var(--accent) 40%, var(--ink-3))"}
            />
            <text className={chartStyles.fade} style={delay(700 + i * 90)} x={mark.valueX} y={mark.textY} fontSize={12} fill="var(--ink-3)">
              {row.figure}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
