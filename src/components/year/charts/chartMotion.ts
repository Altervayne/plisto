// -- Framework Imports --
import type { CSSProperties } from "react";

// -- Style Imports --
import styles from "./YearCharts.module.css";

/** How a chart shows its marks: grown or hidden, and whether they move on the way. */
export interface ChartMotion {
  /** Whether the marks are out. A chart that never animates leaves this on. */
  grown?: boolean;
  /** Whether the marks grow in order when `grown` turns on, rather than appearing at rest. */
  animate?: boolean;
}

/** The chart root's classes for a motion. */
export function chartClass({ grown = true, animate = false }: ChartMotion): string {
  return [styles.chart, grown ? styles.grown : "", animate ? "" : styles.still].filter(Boolean).join(" ");
}

/** A mark's place in the stagger. */
export const delay = (ms: number): CSSProperties => ({ "--d": `${Math.round(ms)}ms` }) as CSSProperties;

export { styles as chartStyles };
