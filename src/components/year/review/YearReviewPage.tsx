// -- Framework Imports --
import { useMemo } from "react";

// -- Icon Imports --
import { ChevronLeft, GalleryHorizontal, ImageDown, Play, RotateCcw } from "lucide-react";

// -- Component Imports --
import { EmptyState } from "../../common/EmptyState";
import { PendingSpinner } from "../../common/PendingSpinner";
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";
import { SegmentedControl } from "../../common/SegmentedControl";
import { YearSleeve } from "../YearSleeve";
import { YearExportModal } from "../export/YearExportModal";
import { LinerNotes } from "./LinerNotes";
import { YearCredits } from "./YearCredits";

// -- Hook Imports --
import { useAlbumIndex } from "../../../state/organize/store";

// -- State Imports --
import { usePlayerActions } from "../../../state/player/store";
import { useSetHistoryYear, useSetYearStory } from "../../../state/shell/store";
import { useOpenYearBrowse } from "../../../state/year/yearBrowse";
import { useCloseYearExport, useOpenYearExport, useYearExportOpen } from "../../../state/year/yearExport";
import { hasPlays, playTheYear, reviewPage } from "../../../state/year/reviewModel";
import { useMonthPalettes } from "../../../state/year/useMonthPalettes";
import { useYearList, useYearReview } from "../../../state/year/useYearReview";
import { useYearLookups } from "../../../state/year/useYearLookups";
import { visualizerFamily } from "../../../state/year/visualizerFamily";
import { yearNow } from "../../../state/year/yearClock";
import { doorModel, switchYears } from "../../../state/year/yearWindow";

// -- Utils Imports --
import { groupLabel } from "../../../state/player/visualizerRegistry";
import { kindName } from "../../player/visualizers/kindName";
import { creditsOf } from "./creditsText";
import { describeNote } from "./noteText";

// -- Type Imports --
import type { NoteContext } from "./noteText";
import type { VisualizerKind } from "../../../state/player/visualizerKind";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearReviewPage.module.css";

/**
 * One year as a record: the sleeve with its credits on the left, Side A's liner notes on the right. The
 * page takes History's place; Back returns to the lists and a year switch appears when several years have
 * plays. A year with no plays shows the sealed sleeve and its buttons stay dim.
 */
export function YearReviewPage({ year }: { year: number }) {
  const t = useT();
  const locale = useLocale();
  const setYear = useSetHistoryYear();
  const setYearStory = useSetYearStory();
  const openBrowse = useOpenYearBrowse();
  const { review, status } = useYearReview(year);
  const list = useYearList();
  const lookups = useYearLookups();
  const albumIndex = useAlbumIndex();
  const { play } = usePlayerActions();
  const exporting = useYearExportOpen(year);
  const openExport = useOpenYearExport();
  const closeExport = useCloseYearExport();

  const page = useMemo(() => (review ? reviewPage(review, Math.floor(yearNow().getTime() / 1000)) : null), [review]);
  const palettes = useMonthPalettes(page?.months.map((m) => m.albumId) ?? []);
  const years = list ? switchYears(doorModel(list, yearNow())) : null;

  const header = (
    <div className={styles.header}>
      <QuietButton onClick={() => setYear(null)} aria-label={t((d) => d.year.page.backLabel)}>
        <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
        {t((d) => d.year.page.back)}
      </QuietButton>
      <h1 className={styles.title}>{t((d) => d.year.page.title, { year })}</h1>
      {years ? (
        <SegmentedControl
          segments={years.map((value) => ({ value: String(value), label: String(value) }))}
          value={String(year)}
          onChange={(value) => setYear(Number(value))}
          label={t((d) => d.year.page.yearSwitch)}
        />
      ) : null}
      <div className={styles.actions}>
        <QuietButton disabled={!page || !hasPlays(page)} onClick={() => setYearStory(year)}>
          <RotateCcw size={15} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.year.story.replayStory)}
        </QuietButton>
        <QuietButton disabled={!page || !hasPlays(page)} onClick={() => openBrowse(year)}>
          <GalleryHorizontal size={15} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.year.browse.open)}
        </QuietButton>
        <QuietButton disabled={!page || !hasPlays(page)} onClick={() => openExport(year)}>
          <ImageDown size={15} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.year.export.open)}
        </QuietButton>
        <PrimaryButton
          disabled={!page || !hasPlays(page)}
          onClick={() => review && play(playTheYear(review), 0, { kind: "history" })}
        >
          <Play size={14} strokeWidth={2} aria-hidden="true" />
          {t((d) => d.year.page.play)}
        </PrimaryButton>
      </div>
    </div>
  );

  if (!page || !review) {
    return (
      <div className={styles.view}>
        {header}
        {status === "error" ? (
          <EmptyState tone="warn" title={t((d) => d.year.page.errorTitle)} line={t((d) => d.year.page.errorLine)} />
        ) : (
          <PendingSpinner title={t((d) => d.year.page.loadingLabel)} />
        )}
      </div>
    );
  }

  const ctx: NoteContext = {
    t,
    locale,
    album: lookups.album,
    track: lookups.track,
    trackAlbumId: (trackId) => albumIndex.get(trackId)?.id ?? null,
    visualizerName: (kind) => kindName(kind as VisualizerKind, t),
    visualizerFamilyName: (kind) => {
      const family = visualizerFamily(kind);
      return family ? groupLabel(family, t) : null;
    },
  };
  const credits = creditsOf(page, t, locale);
  const notes = page.notes.map((spec) => describeNote(spec, ctx));
  const side = t((d) => (page.state === "first" ? d.year.page.sideAFirst : d.year.page.sideA));

  return (
    <div className={styles.view}>
      {header}
      <ScrollArea className={styles.scroll} contentClassName={styles.body}>
        <div className={styles.sleeveCol}>
          <YearSleeve months={page.months} year={year} size={300} palettes={palettes} sealed={page.state === "none"} />
          <YearCredits credits={credits} />
        </div>
        <div className={styles.sideA}>
          <LinerNotes label={side} notes={notes} />
          {credits.liner ? <p className={styles.liner}>{credits.liner}</p> : null}
        </div>
      </ScrollArea>
      {exporting ? (
        <YearExportModal review={review} page={page} noteContext={ctx} palettes={palettes} onClose={closeExport} />
      ) : null}
    </div>
  );
}
