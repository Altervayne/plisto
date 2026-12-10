// -- Framework Imports --
import { useMemo } from "react";
import type { CSSProperties } from "react";

// -- Icon Imports --
import { Heart } from "lucide-react";

// -- Component Imports --
import { Cover } from "../../common/Cover/Cover";
import { VisualizerGlyph } from "../../player/visualizers/VisualizerGlyph";
import { YearSleeve } from "../YearSleeve";
import { ClockChart } from "../charts/ClockChart";
import { HBarChart } from "../charts/HBarChart";
import { LibraryGrid } from "../charts/LibraryGrid";
import { MarathonChart } from "../charts/MarathonChart";
import { MonthChart } from "../charts/MonthChart";
import { NightChart } from "../charts/NightChart";
import { RepeatTicks } from "../charts/RepeatTicks";

// -- Hook Imports --
import { useAlbumCover } from "../../albums/useAlbumCover";

// -- State Imports --
import { useAlbums, useSingles } from "../../../state/organize/store";

// -- Utils Imports --
import { paletteColor } from "../charts/chartGeometry";
import { addedStack } from "./storySteps";
import { decadeName, hourLabel } from "./storyLines";

// -- Type Imports --
import type { Palette } from "../../covers/useCoverPalette";
import type { MonthBar } from "../../../state/year/reviewModel";
import type { VisualizerKind } from "../../../state/player/visualizerKind";
import type { StepSpec } from "./storySteps";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./StoryArt.module.css";

const STAR = "\u2605";

function KnownCover({ albumId }: { albumId: number }) {
  return <Cover src={useAlbumCover(albumId, "detail").src} alt="" />;
}

/** An album's cover, or the placeholder recess when the album is not filed. */
function AlbumCover({ albumId }: { albumId: number | null }) {
  return albumId != null ? <KnownCover albumId={albumId} /> : <Cover src={null} />;
}

/** A cover with its record behind it, the label in the album's colour. */
function CoverRecord({ albumId, label }: { albumId: number; label: string | null }) {
  return (
    <div className={styles.record} style={label ? ({ "--label": label } as CSSProperties) : undefined}>
      <div className={styles.disc}>
        <i />
      </div>
      <div className={styles.cover}>
        <AlbumCover albumId={albumId} />
      </div>
    </div>
  );
}

/** A small deterministic random source, so the same album always wears the same dust. */
function seeded(seed: number): () => number {
  let s = seed % 2147483647 || 1;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** Dust specks over a 100 by 100 box, settled more thickly toward the top edge. */
function DustSpecks({ seed }: { seed: number }) {
  const specks = useMemo(() => {
    const rnd = seeded(seed * 97 + 13);
    return Array.from({ length: 150 }, () => ({
      x: rnd() * 100,
      y: Math.pow(rnd(), 1.5) * 100,
      r: 0.18 + rnd() * 0.55,
      o: 0.35 + rnd() * 0.5,
    }));
  }, [seed]);
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
      {specks.map((p, i) => (
        <circle key={i} cx={p.x} cy={p.y} r={p.r} fill="#f4f0e8" opacity={p.o} />
      ))}
    </svg>
  );
}

function FirstAddedStack({ albumId, year }: { albumId: number; year: number }) {
  const albums = useAlbums();
  const singles = useSingles();
  const ids = useMemo(() => addedStack([...albums, ...singles], albumId, year), [albums, singles, albumId, year]);
  return (
    <div className={styles.stack}>
      {ids.map((id, i) => (
        <span key={id} style={{ "--i": i + (3 - ids.length) } as CSSProperties}>
          <AlbumCover albumId={id} />
        </span>
      ))}
    </div>
  );
}

/**
 * The art of one story step. Charts grow when `arrived` turns on; under reduced motion they show at
 * rest. `palettes` carries the cover colours of the albums the year's months lean on.
 */
export function StoryArt({
  step,
  year,
  months,
  palettes,
  arrived,
}: {
  step: StepSpec;
  year: number;
  months: readonly MonthBar[];
  palettes: ReadonlyMap<number, Palette | null>;
  arrived: boolean;
}) {
  const t = useT();
  const motion = { grown: arrived, animate: true };
  const colorOf = (albumId: number | null) => (albumId != null ? paletteColor(palettes.get(albumId)) : null);

  const art = (() => {
    switch (step.kind) {
      case "opening":
        return (
          <div className={styles.rise}>
            <YearSleeve months={months} year={year} size={340} palettes={palettes} slide={arrived} />
          </div>
        );
      case "months":
        return <MonthChart plays={step.plays} colors={step.albumIds.map(colorOf)} width={520} height={280} {...motion} />;
      case "clock":
        return <ClockChart hours={step.hours} size={360} center={hourLabel(step.peak)} {...motion} />;
      case "decades":
        return (
          <HBarChart
            rows={step.rows.map((row) => ({
              key: String(row.decade ?? "rest"),
              label: decadeName(row, t),
              value: row.percent,
              figure: `${row.percent}%`,
            }))}
            width={440}
            labelWidth={72}
            {...motion}
          />
        );
      case "topAlbum":
        return <CoverRecord albumId={step.albumId} label={colorOf(step.albumId)} />;
      case "onRepeat":
        return (
          <div className={styles.repeat}>
            <div className={styles.small}>
              <AlbumCover albumId={step.albumId} />
            </div>
            <RepeatTicks plays={step.plays} bestDay={step.bestDayPlays} {...motion} />
          </div>
        );
      case "longestNight":
        return <NightChart startAt={step.startAt} endAt={step.endAt} tracks={step.tracks} width={520} {...motion} />;
      case "marathon":
        return <MarathonChart startAt={step.startAt} endAt={step.endAt} tracks={step.tracks} width={520} {...motion} />;
      case "hearts":
        return step.rated > 0 ? (
          <HBarChart
            rows={[5, 4, 3, 2, 1].map((stars) => ({
              key: String(stars),
              label: STAR.repeat(stars),
              value: step.stars[stars - 1] ?? 0,
              figure: (step.stars[stars - 1] ?? 0).toLocaleString(),
            }))}
            width={440}
            labelWidth={84}
            {...motion}
          />
        ) : (
          <Heart className={styles.heart} size={180} strokeWidth={1.4} fill="currentColor" aria-hidden="true" />
        );
      case "firstAdded":
        return <FirstAddedStack albumId={step.albumId} year={year} />;
      case "rediscovered":
        return (
          <div className={styles.dusted}>
            <AlbumCover albumId={step.albumId} />
            <div className={styles.dust}>
              <DustSpecks seed={step.albumId} />
            </div>
          </div>
        );
      case "visualizer":
        return (
          <div className={styles.visualizer}>
            <VisualizerGlyph kind={step.visualizerKind as VisualizerKind} size={120} />
          </div>
        );
      case "karaoke":
        return (
          <div className={styles.karaoke} aria-hidden="true">
            <span>{"\u266A"}</span>
            <span className={styles.sung}>{t((d) => d.year.story.karaoke.kicker)}</span>
            <span>{"\u266A \u266A"}</span>
          </div>
        );
      case "library":
        return <LibraryGrid total={step.total} played={step.played} width={440} height={300} {...motion} />;
    }
  })();

  return <div className={`${styles.root} ${arrived ? styles.in : ""}`}>{art}</div>;
}
