// -- Utils Imports --
import { nightLayout } from "./nightLayout";

// -- i18n Imports --
import { useT } from "../../../i18n";

/** The longest night as a strip from 18:00 to 06:00: the session's span and one tick per play. */
export function NightStrip({
  startAt,
  endAt,
  tracks,
  width = 300,
}: {
  startAt: number;
  endAt: number;
  tracks: number;
  width?: number;
}) {
  const t = useT();
  const { span, ticks } = nightLayout(startAt, endAt, tracks, width);
  return (
    <svg width={width} height={28} viewBox={`0 0 ${width} 28`} aria-hidden="true" style={{ display: "block" }}>
      <rect x={0} y={9} width={width} height={2} rx={1} fill="var(--veil-2)" />
      <rect x={span.x} y={8} width={span.w} height={4} rx={2} fill="var(--accent-weak)" />
      {ticks.map((x, i) => (
        <rect key={i} x={x} y={5} width={1.4} height={10} rx={0.7} fill="var(--accent)" />
      ))}
      <text x={0} y={26} fontSize={9.5} fill="var(--ink-3)">
        18:00
      </text>
      <text x={width / 2} y={26} fontSize={9.5} textAnchor="middle" fill="var(--ink-3)">
        {t((d) => d.year.page.midnight)}
      </text>
      <text x={width} y={26} fontSize={9.5} textAnchor="end" fill="var(--ink-3)">
        06:00
      </text>
    </svg>
  );
}
