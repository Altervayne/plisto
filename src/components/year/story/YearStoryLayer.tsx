// -- Framework Imports --
import { useCallback, useEffect, useMemo, useState } from "react";

// -- Component Imports --
import { YearStory } from "./YearStory";

// -- Hook Imports --
import { useAlbumIndex } from "../../../state/organize/store";

// -- State Imports --
import { useSetHistoryYear, useSetYearStory, useYearStory } from "../../../state/shell/store";
import { useMonthPalettes } from "../../../state/year/useMonthPalettes";
import { useYearLookups } from "../../../state/year/useYearLookups";
import { useYearReview } from "../../../state/year/useYearReview";
import { visualizerFamily } from "../../../state/year/visualizerFamily";
import { yearNow } from "../../../state/year/yearClock";
import { useOpenYearExport } from "../../../state/year/yearExport";
import { useMarkStorySeen, useYearEnabled } from "../../../state/year/yearPrefs";

// -- Utils Imports --
import { groupLabel } from "../../../state/player/visualizerRegistry";
import { kindName } from "../../player/visualizers/kindName";
import { describeStep } from "./storyLines";
import { bloomAlbum, storySteps } from "./storySteps";

// -- Type Imports --
import type { NoteContext } from "../review/noteText";
import type { VisualizerKind } from "../../../state/player/visualizerKind";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

/** The open story for one year, once its review is in hand. */
function StoryFor({ year, onLand }: { year: number; onLand: (save: boolean) => void }) {
  const t = useT();
  const locale = useLocale();
  const setYearStory = useSetYearStory();
  const markSeen = useMarkStorySeen();
  const lookups = useYearLookups();
  const albumIndex = useAlbumIndex();
  const { review, status } = useYearReview(year);
  const [replays, setReplays] = useState(0);

  const steps = useMemo(() => (review ? storySteps(review, Math.floor(yearNow().getTime() / 1000)) : null), [review]);
  const months = useMemo(() => (review ? review.months.map((m) => ({ plays: m.plays, albumId: m.album_id })) : []), [review]);
  const palettes = useMonthPalettes([...months.map((m) => m.albumId), ...(steps ?? []).map(bloomAlbum)]);

  // A year with nothing to tell, or one that cannot be read, closes without showing; one that shows is
  // marked seen, so entering it again lands on the page.
  const empty = steps != null && steps.length === 0;
  const shown = steps != null && steps.length > 0;
  useEffect(() => {
    if (empty || status === "error") setYearStory(null);
  }, [empty, status, setYearStory]);
  useEffect(() => {
    if (shown) markSeen(year);
  }, [shown, year, markSeen]);

  if (!review || !steps || !shown) return null;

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

  return (
    <YearStory
      key={replays}
      year={year}
      steps={steps}
      views={steps.map((step) => describeStep(step, year, ctx))}
      months={months}
      palettes={palettes}
      onLand={() => onLand(false)}
      onSave={() => onLand(true)}
      onReplay={() => setReplays((n) => n + 1)}
    />
  );
}

/**
 * The year's story over the whole shell, while one is open. Landing (Skip, Escape, the last step) closes
 * it onto the year's page in History; Save as image lands with the page's image sheet open. Switching
 * Year in Plisto off closes it.
 */
export function YearStoryLayer({ onShowHistory }: { onShowHistory: () => void }) {
  const year = useYearStory();
  const setYearStory = useSetYearStory();
  const setHistoryYear = useSetHistoryYear();
  const openExport = useOpenYearExport();
  const enabled = useYearEnabled();

  useEffect(() => {
    if (!enabled && year != null) setYearStory(null);
  }, [enabled, year, setYearStory]);

  const land = useCallback(
    (save: boolean) => {
      if (year == null) return;
      setHistoryYear(year);
      if (save) openExport(year);
      setYearStory(null);
      onShowHistory();
      // History puts itself back on its lists as it mounts, so the year and the sheet are set again once
      // it stands.
      window.setTimeout(() => {
        setHistoryYear(year);
        if (save) openExport(year);
      }, 0);
    },
    [year, setHistoryYear, openExport, setYearStory, onShowHistory],
  );

  if (year == null || !enabled) return null;
  return <StoryFor key={year} year={year} onLand={land} />;
}
