// -- Framework Imports --
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";

// -- Icon Imports --
import { ChevronRight, ImageDown } from "lucide-react";

// -- Component Imports --
import { PlistoLogo } from "../../common/PlistoLogo";
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { StoryStep } from "./StoryStep";

// -- Hook Imports --
import { usePrefersReducedMotion } from "../../../hooks/usePrefersReducedMotion";

// -- Utils Imports --
import { paletteColor } from "../charts/chartGeometry";
import { bloomAlbum } from "./storySteps";

// -- Type Imports --
import type { Palette } from "../../covers/useCoverPalette";
import type { MonthBar } from "../../../state/year/reviewModel";
import type { StepSpec } from "./storySteps";
import type { StepView } from "./storyLines";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearStory.module.css";

/** How much of a step must show for it to count as arrived. */
const ARRIVED = 0.55;

const FOCUSABLE = 'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

/**
 * The year told one step a window: scroll, the wheel, the trackpad or the arrow keys move between snapped
 * steps, and a step animates each time it arrives. Dots on the right jump to a step, and a live region
 * names the step on show. Skip to the page, Escape and the last step's button land on the year's page;
 * its Save as image lands there with the image sheet open.
 */
export function YearStory({
  year,
  steps,
  views,
  months,
  palettes,
  onLand,
  onSave,
  onReplay,
}: {
  year: number;
  steps: readonly StepSpec[];
  views: readonly StepView[];
  months: readonly MonthBar[];
  palettes: ReadonlyMap<number, Palette | null>;
  onLand: () => void;
  onSave: () => void;
  onReplay: () => void;
}) {
  const t = useT();
  const reduced = usePrefersReducedMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const stepRefs = useRef<(HTMLElement | null)[]>([]);
  const [current, setCurrent] = useState(0);
  const [arrived, setArrived] = useState<ReadonlySet<number>>(() => new Set());
  const [top, setTop] = useState(0);

  // The layer covers the shell it is mounted in, which starts below the title bar.
  useLayoutEffect(() => {
    const shell = rootRef.current?.parentElement;
    if (!shell) return;
    const measure = () => setTop(shell.getBoundingClientRect().top);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, []);

  // A step arrives once most of it shows and leaves once it is gone, so scrolling back replays it.
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const io = new IntersectionObserver(
      (entries) => {
        setArrived((prev) => {
          const next = new Set(prev);
          for (const entry of entries) {
            const index = Number((entry.target as HTMLElement).dataset.index);
            if (entry.intersectionRatio >= ARRIVED) next.add(index);
            else if (!entry.isIntersecting) next.delete(index);
          }
          return next;
        });
        for (const entry of entries) {
          if (entry.intersectionRatio >= ARRIVED) setCurrent(Number((entry.target as HTMLElement).dataset.index));
        }
      },
      { root: scroller, threshold: [0, ARRIVED] },
    );
    for (const el of stepRefs.current) if (el) io.observe(el);
    return () => io.disconnect();
  }, [steps.length]);

  const go = useCallback(
    (index: number) => {
      const target = stepRefs.current[Math.max(0, Math.min(steps.length - 1, index))];
      scrollerRef.current?.scrollTo({ top: target?.offsetTop ?? 0, behavior: reduced ? "auto" : "smooth" });
    },
    [steps.length, reduced],
  );

  // The scroller takes focus so the wheel and the keys work at once; focus goes back where it was after.
  useEffect(() => {
    const before = document.activeElement;
    scrollerRef.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const onButton = event.target instanceof HTMLButtonElement;
      if (event.key === "Escape") {
        event.preventDefault();
        onLand();
      } else if (event.key === "ArrowDown" || event.key === "PageDown" || (event.key === " " && !onButton)) {
        event.preventDefault();
        go(current + 1);
      } else if (event.key === "ArrowUp" || event.key === "PageUp") {
        event.preventDefault();
        go(current - 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        go(0);
      } else if (event.key === "End") {
        event.preventDefault();
        go(steps.length - 1);
      } else if (event.key === "Tab") {
        // Focus stays inside the story while it covers the window.
        const items = Array.from(rootRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        const inside = rootRef.current?.contains(document.activeElement) ?? false;
        if (event.shiftKey && (document.activeElement === first || !inside)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !inside)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, go, onLand, steps.length]);

  const label = (i: number) => t((d) => d.year.story.stepLabel, { n: i + 1, total: steps.length, kicker: views[i].kicker });

  return (
    <div
      ref={rootRef}
      className={styles.layer}
      style={{ "--layer-top": `${top}px` } as CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-label={t((d) => d.year.story.label, { year })}
    >
      <div ref={scrollerRef} className={styles.scroller} tabIndex={-1}>
        {steps.map((step, i) => {
          const albumId = bloomAlbum(step);
          const last = i === steps.length - 1;
          return (
            <StoryStep
              key={step.kind}
              ref={(el) => {
                stepRefs.current[i] = el;
              }}
              index={i}
              step={step}
              view={views[i]}
              year={year}
              months={months}
              palettes={palettes}
              bloom={albumId != null ? paletteColor(palettes.get(albumId)) : null}
              arrived={arrived.has(i)}
              reduced={reduced}
              hint={i === 0 && steps.length > 1}
              end={
                last ? (
                  <>
                    <PrimaryButton onClick={onLand}>{t((d) => d.year.story.seePage)}</PrimaryButton>
                    <QuietButton onClick={onReplay}>{t((d) => d.year.story.replay)}</QuietButton>
                    <QuietButton onClick={onSave}>
                      <ImageDown size={15} strokeWidth={1.8} aria-hidden="true" />
                      {t((d) => d.year.export.open)}
                    </QuietButton>
                  </>
                ) : null
              }
            />
          );
        })}
      </div>

      <div className={styles.top}>
        <span className={styles.title}>
          <PlistoLogo height={22} />
          {t((d) => d.year.story.title, { year })}
        </span>
        <QuietButton onClick={onLand}>
          {t((d) => d.year.story.skip)}
          <ChevronRight size={14} strokeWidth={1.8} aria-hidden="true" />
        </QuietButton>
      </div>

      <nav className={styles.dots} aria-label={t((d) => d.year.story.stepsLabel)}>
        {steps.map((step, i) => (
          <button
            key={step.kind}
            type="button"
            className={styles.dot}
            aria-label={label(i)}
            aria-current={i === current ? "step" : undefined}
            onClick={() => go(i)}
          />
        ))}
      </nav>

      <div className={styles.live} aria-live="polite">
        {views[current] ? label(current) : ""}
      </div>
    </div>
  );
}
