// -- Utils Imports --
import { chartClass, chartStyles, delay } from "./chartMotion";
import { monthBars } from "./chartGeometry";

// -- i18n Imports --
import { useLocale } from "../../../i18n";

// -- Type Imports --
import type { ChartMotion } from "./chartMotion";

/** A month that has plays but no album colour. */
const PLAIN = "color-mix(in srgb, var(--accent) 45%, var(--ink-3))";

/**
 * Plays per month: twelve bars in the colours of each month's most played album, the busiest month's
 * figure over its bar. A month with no plays keeps a stub.
 */
export function MonthChart({
  plays,
  colors,
  width,
  height,
  ...motion
}: {
  plays: readonly number[];
  /** One colour a month; null takes the plain tint. */
  colors: readonly (string | null)[];
  width: number;
  height: number;
} & ChartMotion) {
  const locale = useLocale();
  const letters = new Intl.DateTimeFormat(locale, { month: "narrow" });
  const { bars, labelY, fontSize } = monthBars(plays, width, height);
  return (
    <svg className={chartClass(motion)} width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      {bars.map((bar, i) => (
        <g key={i}>
          <rect
            className={chartStyles.rise}
            style={delay(i * 60)}
            x={bar.x}
            y={bar.y}
            width={bar.w}
            height={bar.h}
            rx={bar.rx}
            fill={bar.stub ? "var(--veil-2)" : (colors[i] ?? PLAIN)}
          />
          <text x={bar.cx} y={labelY} fontSize={fontSize} textAnchor="middle" fill="var(--ink-3)">
            {letters.format(new Date(2001, i, 1)).toUpperCase()}
          </text>
          {bar.peak ? (
            <text
              className={chartStyles.fade}
              style={delay(900)}
              x={bar.cx}
              y={bar.y - fontSize * 0.5}
              fontSize={fontSize + 1}
              fontWeight={650}
              textAnchor="middle"
              fill="var(--ink)"
            >
              {plays[i].toLocaleString(locale)}
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  );
}
