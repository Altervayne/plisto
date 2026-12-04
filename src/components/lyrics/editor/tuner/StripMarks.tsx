// -- Icon Imports --
import { ChevronLeft, ChevronRight } from "lucide-react";

// -- Utils Imports --
import { stampLabel } from "../../../../lib/lyrics/draftModel";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Type Imports --
import type { Dict } from "../../../../i18n/en";
import type { Bound, LineSpan, StopWhy } from "../../../../state/lyrics/lineTune";
import type { StripWindow } from "./stripModel";

// -- Style Imports --
import styles from "./TunerStrip.module.css";

/** A tag this close to a strip edge hangs inward, so it is never cut off. */
const TAG_ROOM_PX = 120;

/** What each stop says on its marker. */
const WHY: Record<StopWhy, (d: Dict) => string> = {
  prevEnd: (d) => d.lyricsEditor.whyPrevEnd,
  prevStart: (d) => d.lyricsEditor.whyPrevStart,
  songStart: (d) => d.lyricsEditor.whySongStart,
  nextStart: (d) => d.lyricsEditor.whyNextStart,
  ownEnd: (d) => d.lyricsEditor.whyOwnEnd,
  ownStart: (d) => d.lyricsEditor.whyOwnStart,
  songEnd: (d) => d.lyricsEditor.whySongEnd,
};

/** One marker to draw: a plain tick, a tagged bound, or the stop a drag ran into. */
interface Mark {
  ms: number;
  tag: string | null;
  bound: boolean;
  stop: boolean;
}

/**
 * The strip's markers: a faint tick per other stamp in view, a solid tagged one for each stamp bounding
 * the line, the warn stop a request was held at, and the restamp's "was" ghost. A bound outside the
 * window hangs its tag on the edge it lies past.
 */
export function StripMarks({
  win,
  width,
  rtl,
  x,
  marks,
  bounds,
  stop,
  wasMs,
}: {
  win: StripWindow;
  width: number;
  rtl: boolean;
  x: (ms: number) => number;
  marks: readonly number[];
  bounds: Pick<LineSpan, "prev" | "nextMs">;
  stop: Bound | null;
  wasMs: number | null;
}) {
  const t = useT();
  const inView = (ms: number) => ms >= win.startMs && ms <= win.startMs + win.lenMs;

  const tagged: { ms: number; text: string }[] = [];
  if (bounds.prev) {
    const time = stampLabel(bounds.prev.at);
    tagged.push({
      ms: bounds.prev.at,
      text:
        bounds.prev.why === "prevEnd"
          ? t((d) => d.lyricsEditor.tunePrevEnds, { time })
          : t((d) => d.lyricsEditor.tunePrev, { time }),
    });
  }
  if (bounds.nextMs != null) {
    tagged.push({ ms: bounds.nextMs, text: t((d) => d.lyricsEditor.tuneNext, { time: stampLabel(bounds.nextMs) }) });
  }

  const byMs = new Map<number, Mark>();
  for (const ms of marks) if (inView(ms)) byMs.set(ms, { ms, tag: null, bound: false, stop: false });
  for (const b of tagged) if (inView(b.ms)) byMs.set(b.ms, { ms: b.ms, tag: b.text, bound: true, stop: false });
  if (stop && inView(stop.at)) {
    const prior = byMs.get(stop.at);
    byMs.set(stop.at, {
      ms: stop.at,
      tag: t(WHY[stop.why]),
      bound: prior?.bound ?? false,
      stop: true,
    });
  }

  const side = (px: number) => (px > width - TAG_ROOM_PX ? "l" : px < TAG_ROOM_PX ? "r" : undefined);
  // An earlier time lies past the left edge, unless the line runs right to left.
  const edgeOf = (ms: number) => ((ms < win.startMs) !== rtl ? "l" : "r");

  return (
    <>
      {Array.from(byMs.values()).map((m) => {
        const px = x(m.ms);
        return (
          <i
            key={m.ms}
            className={styles.mk}
            style={{ left: px }}
            data-bound={m.bound ? "" : undefined}
            data-stop={m.stop ? "" : undefined}
            aria-hidden="true"
          >
            {m.tag ? (
              <span className={styles.tag} data-side={side(px)}>
                {m.tag}
              </span>
            ) : null}
          </i>
        );
      })}
      {tagged
        .filter((b) => !inView(b.ms))
        .map((b) => {
          const at = edgeOf(b.ms);
          return (
            <span key={`edge-${b.ms}`} className={styles.edgeTag} data-side={at} aria-hidden="true">
              {at === "l" ? <ChevronLeft size={10} strokeWidth={2} /> : null}
              {b.text}
              {at === "r" ? <ChevronRight size={10} strokeWidth={2} /> : null}
            </span>
          );
        })}
      {wasMs != null && inView(wasMs) ? (
        <i className={styles.was} style={{ left: x(wasMs) }} aria-hidden="true">
          <span className={styles.wasTag}>{t((d) => d.lyricsEditor.tuneWas, { time: stampLabel(wasMs) })}</span>
        </i>
      ) : null}
    </>
  );
}
