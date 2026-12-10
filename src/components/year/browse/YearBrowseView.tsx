// -- Framework Imports --
import { useCallback, useMemo } from "react";

// -- Icon Imports --
import { ChevronLeft } from "lucide-react";

// -- Component Imports --
import { BrowseStage } from "../../collection/browse/BrowseStage";
import { BrowseToolbar } from "../../collection/browse/BrowseToolbar";
import { PendingSpinner } from "../../common/PendingSpinner";
import { QuietButton } from "../../common/QuietButton";

// -- State Imports --
import { ALL_KINDS } from "../../../state/collection/store";
import { useAlbums, useGenres, useMembership, useSingles } from "../../../state/organize/store";
import { useSetHistoryYear } from "../../../state/shell/store";
import { useYearBrowseStore } from "../../../state/year/yearBrowse";
import { useYearReview } from "../../../state/year/useYearReview";
import { yearNow } from "../../../state/year/yearClock";

// -- Utils Imports --
import { browseOrder } from "../../collection/browse/browseOrder";
import { YEAR_BROWSE_BYS, yearNote, yearShelf } from "./yearShelf";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./YearBrowseView.module.css";

/**
 * Browse my year: the Browse shelf over the records played in the year, grouped by default by the
 * month each was played most, with its plays in the year under the focused record. Its grouping, chips
 * and focus are its own. Sleeves stay clean here: a year's records are the ones that were played.
 */
export function YearBrowseView({
  year,
  onOpenPlayer,
  onReturn,
}: {
  year: number;
  onOpenPlayer: () => void;
  /** Brings History back to the screen, for Escape after a flight already reached the Player. */
  onReturn: () => void;
}) {
  const t = useT();
  const { review } = useYearReview(year);
  const albums = useAlbums();
  const singles = useSingles();
  const membership = useMembership();
  const genres = useGenres();
  const groupBy = useYearBrowseStore((s) => s.groupBy);
  const setGroupBy = useYearBrowseStore((s) => s.setGroupBy);
  const storedKinds = useYearBrowseStore((s) => s.kinds);
  const toggleKind = useYearBrowseStore((s) => s.toggleKind);
  const focusId = useYearBrowseStore((s) => s.focus[year] ?? null);
  const focusOn = useYearBrowseStore((s) => s.focusOn);
  const close = useYearBrowseStore((s) => s.close);
  const open = useYearBrowseStore((s) => s.open);
  const setHistoryYear = useSetHistoryYear();

  const shelf = useMemo(() => (review ? yearShelf(review) : null), [review]);
  const counts = useMemo(() => {
    const has = (a: { id: number }) => shelf?.filter.has(a.id) ?? false;
    return { albums: albums.filter(has).length, singles: singles.filter(has).length };
  }, [albums, singles, shelf]);
  // As on the Collection's shelf, the chips filter only while the year played both kinds.
  const kinds = counts.albums > 0 && counts.singles > 0 ? storedKinds : ALL_KINDS;
  const records = useMemo(() => [...albums, ...singles], [albums, singles]);
  const { order, nowYear } = useMemo(() => {
    const now = yearNow().getTime() / 1000;
    return {
      order: browseOrder({
        albums: records,
        membership,
        genres,
        by: groupBy,
        kinds,
        now,
        filter: shelf?.filter ?? new Set<number>(),
        peaks: shelf?.peaks,
      }),
      nowYear: new Date(now * 1000).getUTCFullYear(),
    };
  }, [records, membership, genres, groupBy, kinds, shelf]);

  const onFocusId = useCallback((albumId: number) => focusOn(year, albumId), [focusOn, year]);
  const onBackToBrowse = () => {
    setHistoryYear(year);
    open(year);
    onReturn();
  };

  const backLabel = t((d) => d.year.browse.backLabel, { year });
  return (
    <div className={styles.view}>
      <div className={styles.header}>
        <QuietButton onClick={close} aria-label={backLabel}>
          <ChevronLeft size={15} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.year.browse.back, { year })}
        </QuietButton>
        <h1 className={styles.title}>{t((d) => d.year.browse.title)}</h1>
      </div>
      {shelf ? (
        <BrowseStage
          order={order}
          nowYear={nowYear}
          focusId={focusId}
          onFocusId={onFocusId}
          filed={groupBy === "genre"}
          infoNote={(album) => yearNote(shelf, album.id, t)}
          onOpenPlayer={onOpenPlayer}
          onBackToBrowse={onBackToBrowse}
          toolbar={(readout) => (
            <BrowseToolbar
              kinds={kinds}
              counts={counts}
              groupBy={groupBy}
              options={YEAR_BROWSE_BYS}
              readout={readout}
              onToggleKind={toggleKind}
              onGroupBy={setGroupBy}
            />
          )}
        />
      ) : (
        <PendingSpinner title={t((d) => d.year.page.loadingLabel)} />
      )}
    </div>
  );
}
