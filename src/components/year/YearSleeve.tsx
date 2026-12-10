// -- Framework Imports --
import { useId } from "react";
import type { CSSProperties } from "react";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";

// -- Type Imports --
import type { Palette } from "../covers/useCoverPalette";
import type { MonthBar } from "../../state/year/reviewModel";

// -- Style Imports --
import styles from "./YearSleeve.module.css";

/** Below this size the sleeve is a glyph: no record, no lettering. */
const GLYPH_MAX = 48;

const STUB = "rgba(255,255,255,0.18)";
const NEUTRAL: [number, number, number] = [150, 150, 164];

const rgb = ([r, g, b]: [number, number, number]) => `rgb(${r},${g},${b})`;

/** A colour pulled toward white, for the lit top of a bar. */
function lift([r, g, b]: [number, number, number]): [number, number, number] {
  return [r + (255 - r) * 0.4, g + (255 - g) * 0.4, b + (255 - b) * 0.4].map(Math.round) as [number, number, number];
}

/** A bar's foot and tip colours from its album's palette. */
function barColors(palette: Palette | null | undefined): { foot: string; tip: string } {
  const base = palette?.[0] ?? NEUTRAL;
  return { foot: rgb(base), tip: rgb(palette?.[1] ?? lift(base)) };
}

/**
 * The year as a record sleeve: one bar a month as tall as the month was busy, each in the colours of the
 * month's most played album, with the record peeking out behind and its label in the busiest month's
 * colour. A month with no plays keeps a stub, so a short year shows where it began. `sealed` is the
 * year with no plays: no record, a sheen over the plastic. Like cover art, the sleeve keeps its own dark
 * ground in both themes. `slide` plays the record out of the sleeve each time it turns on, to a wider
 * peek than the resting one; under reduced motion the record shows at that peek without moving.
 */
export function YearSleeve({
  months,
  year,
  size,
  palettes,
  sealed = false,
  slide,
}: {
  months: readonly MonthBar[];
  year: number;
  size: number;
  palettes: ReadonlyMap<number, Palette | null>;
  sealed?: boolean;
  slide?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const uid = useId().replace(/:/g, "");
  const glyph = size < GLYPH_MAX;
  const max = Math.max(1, ...months.map((m) => m.plays));
  const busiest = months.reduce<MonthBar | null>((best, m) => (m.albumId != null && (!best || m.plays > best.plays) ? m : best), null);
  const labelPalette = busiest?.albumId != null ? palettes.get(busiest.albumId) : null;
  const labelColor = labelPalette?.[0] ? rgb(labelPalette[0]) : "var(--ink-3)";
  const letters = new Intl.DateTimeFormat(locale, { month: "narrow" });
  const radius = Math.max(4, size * 0.053);
  const frame = { "--sleeve-size": `${size}px`, "--sleeve-radius": `${radius}px` } as CSSProperties;

  return (
    <div className={`${styles.sleeve} ${sealed ? styles.sealed : ""} ${slide ? styles.slide : ""}`} style={frame} role="img" aria-label={t((d) => d.year.sleeve.label, { year })}>
      {sealed || glyph ? null : (
        <div className={styles.disc}>
          <i style={{ background: labelColor }} />
        </div>
      )}
      <div className={styles.front}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          <defs>
            <linearGradient id={`g${uid}`} x1="0" y1="0" x2="0.4" y2="1">
              <stop offset="0" stopColor="#242430" />
              <stop offset="1" stopColor="#131318" />
            </linearGradient>
            {months.map((m, i) => {
              const { foot, tip } = m.albumId != null ? barColors(palettes.get(m.albumId)) : { foot: STUB, tip: STUB };
              return (
                <linearGradient key={i} id={`b${uid}${i}`} x1="0" y1="1" x2="0" y2="0">
                  <stop offset="0" stopColor={foot} />
                  <stop offset="1" stopColor={tip} />
                </linearGradient>
              );
            })}
          </defs>
          <rect width="100" height="100" fill={`url(#g${uid})`} />
          {glyph ? null : (
            <>
              <text x="8" y="15" fontSize="11" fontWeight="700" letterSpacing="-0.4" fill="#f1f1f6">
                {year}
              </text>
              <text x="8.4" y="21.5" fontSize="3.4" fontWeight="600" letterSpacing="0.35" fill="rgba(255,255,255,0.6)">
                {t((d) => d.year.sleeve.caption)}
              </text>
            </>
          )}
          {months.map((m, i) => {
            const h = m.plays > 0 ? 5 + (m.plays / max) * 44 : 1.6;
            return <rect key={i} x={9 + i * 7.1} y={78 - h} width="4.6" height={h} rx="2.3" fill={`url(#b${uid}${i})`} />;
          })}
          {glyph
            ? null
            : months.map((_, i) => (
                <text key={i} x={11.3 + i * 7.1} y="86" fontSize="3" textAnchor="middle" fill="rgba(255,255,255,0.45)" fontWeight="600">
                  {letters.format(new Date(2001, i, 1)).toUpperCase()}
                </text>
              ))}
        </svg>
      </div>
    </div>
  );
}
