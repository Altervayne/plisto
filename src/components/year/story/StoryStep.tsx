// -- Framework Imports --
import type { CSSProperties, ReactNode, Ref } from "react";

// -- Icon Imports --
import { ChevronDown } from "lucide-react";

// -- Component Imports --
import { StoryArt } from "./StoryArt";

// -- Hook Imports --
import { useCountUp } from "./useCountUp";

// -- Type Imports --
import type { Palette } from "../../covers/useCoverPalette";
import type { MonthBar } from "../../../state/year/reviewModel";
import type { StepSpec } from "./storySteps";
import type { StepView } from "./storyLines";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearStory.module.css";

/** The statement, its number counting up when the step arrives. */
function Big({ view, arrived, reduced }: { view: StepView; arrived: boolean; reduced: boolean }) {
  const n = useCountUp(view.count?.to ?? 0, arrived, reduced);
  return <h2 className={styles.big}>{view.count ? view.count.render(n) : view.big}</h2>;
}

/**
 * One step of the story, a window high: the words on the left, the art on the right, a bloom of the
 * step's colour behind. `arrived` brings the words and art in; the last step carries the way out.
 */
export function StoryStep({
  ref,
  index,
  step,
  view,
  year,
  months,
  palettes,
  bloom,
  arrived,
  reduced,
  hint,
  end,
}: {
  ref?: Ref<HTMLElement>;
  index: number;
  step: StepSpec;
  view: StepView;
  year: number;
  months: readonly MonthBar[];
  palettes: ReadonlyMap<number, Palette | null>;
  bloom: string | null;
  arrived: boolean;
  reduced: boolean;
  hint: boolean;
  end: ReactNode;
}) {
  const t = useT();
  return (
    <section
      ref={ref}
      data-index={index}
      className={`${styles.step} ${arrived ? styles.in : ""}`}
      style={bloom ? ({ "--bloom": bloom } as CSSProperties) : undefined}
      aria-label={view.kicker}
    >
      <div className={styles.text}>
        <span className={styles.kicker}>{view.kicker}</span>
        <Big view={view} arrived={arrived} reduced={reduced} />
        <p className={styles.line}>{view.line}</p>
        {view.data ? <p className={styles.data}>{view.data}</p> : null}
        {end ? <div className={styles.end}>{end}</div> : null}
      </div>
      <div className={styles.art}>
        <StoryArt step={step} year={year} months={months} palettes={palettes} arrived={arrived} />
      </div>
      {hint ? (
        <div className={styles.hint} aria-hidden="true">
          {t((d) => d.year.story.scroll)}
          <ChevronDown size={16} strokeWidth={1.8} />
        </div>
      ) : null}
    </section>
  );
}
