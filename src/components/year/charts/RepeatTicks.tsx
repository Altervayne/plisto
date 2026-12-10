// -- Utils Imports --
import { chartClass, chartStyles, delay } from "./chartMotion";
import { repeatTicks } from "./chartGeometry";

// -- Type Imports --
import type { ChartMotion } from "./chartMotion";

/** A track on repeat as a rain of ticks, one a play, the best day's run lit in the accent. */
export function RepeatTicks({ plays, bestDay, ...motion }: { plays: number; bestDay: number } & ChartMotion) {
  const { ticks, width, height } = repeatTicks(plays, bestDay);
  return (
    <svg className={chartClass(motion)} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {ticks.map((tick, i) => (
        <rect
          key={i}
          className={chartStyles.rise}
          style={delay(i * 22)}
          x={tick.x}
          y={tick.y}
          width={tick.w}
          height={tick.h}
          rx={tick.rx}
          fill={tick.hot ? "var(--accent)" : "color-mix(in srgb, var(--ink-3) 55%, transparent)"}
        />
      ))}
    </svg>
  );
}
