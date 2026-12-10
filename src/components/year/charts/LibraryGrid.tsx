// -- Utils Imports --
import { chartClass, chartStyles, delay } from "./chartMotion";
import { libraryGrid } from "./chartGeometry";

// -- Type Imports --
import type { ChartMotion } from "./chartMotion";

/** How long the lit squares take to all come on. */
const STAGGER_MS = 1400;

/** The library as a grid of squares, one an album, the ones played this year lit, inside a `width` by `height` box. */
export function LibraryGrid({
  total,
  played,
  width,
  height,
  ...motion
}: {
  total: number;
  played: number;
  width: number;
  height: number;
} & ChartMotion) {
  const grid = libraryGrid(total, played, width, height);
  return (
    <svg className={chartClass(motion)} width={grid.width} height={grid.height} viewBox={`0 0 ${grid.width} ${grid.height}`} aria-hidden="true">
      {grid.cells.map((cell, i) => (
        <rect
          key={i}
          className={cell.lit ? chartStyles.fade : undefined}
          style={cell.lit ? delay((i / grid.cells.length) * STAGGER_MS) : undefined}
          x={cell.x}
          y={cell.y}
          width={cell.w}
          height={cell.h}
          rx={cell.rx}
          fill={cell.lit ? "var(--accent)" : "var(--veil-2)"}
        />
      ))}
    </svg>
  );
}
