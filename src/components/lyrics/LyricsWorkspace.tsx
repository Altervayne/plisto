// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";

// -- Component Imports --
import { IconButton } from "../common/IconButton";
import { Tooltip } from "../common/Tooltip";
import { ListToggleIcon } from "./ListToggleIcon";
import { LyricsChips } from "./LyricsChips";
import { LyricsPane } from "./LyricsPane";
import { LyricsSearch } from "./LyricsSearch";
import { LyricsTrackList } from "./LyricsTrackList";
import type { ListEmpty } from "./LyricsTrackList";

// -- State Imports --
import { useTracks } from "../../state/store";
import { useAlbumIndex } from "../../state/organize/store";
import { useLyricsListCollapsed, useSetLyricsListCollapsed } from "../../state/preferences/store";
import {
  useLyricsFilter,
  useLyricsHeldId,
  useLyricsLandSeq,
  useLyricsQuery,
  useLyricsSelectedId,
  useLyricsWorkspace,
} from "../../state/lyrics/workspace";
import { selectGuarded } from "../../state/lyrics/draft";
import {
  chipCounts,
  isPreIndex,
  searchEntries,
  stepId,
  visibleEntries,
} from "../../state/lyrics/listModel";
import type { LyricsFilter } from "../../state/lyrics/listModel";

// -- Utils Imports --
import { searchTokens } from "../../lib/tokenMatch";
import { buildLyricsEntries } from "./lyricsEntries";

// -- i18n Imports --
import { useT } from "../../i18n";
import type { Translate } from "../../i18n";

// -- Style Imports --
import styles from "./LyricsWorkspace.module.css";

/** The chip's name, as the chip and the count line read it. */
function kindName(kind: LyricsFilter, t: Translate): string {
  if (kind === "none") return t((d) => d.lyricsWorkspace.kindNone);
  return kind === "plain" ? t((d) => d.lyricsWorkspace.kindPlain) : t((d) => d.lyricsWorkspace.kindSynced);
}

/** What an empty list says: a search that matched nothing, or a chip with nothing behind it. */
function emptyFor(typed: string | null, filter: LyricsFilter | null, t: Translate): ListEmpty {
  if (typed != null) {
    return {
      title: t((d) => d.lyricsWorkspace.noMatchTitle, { q: typed }),
      line: filter
        ? t((d) => d.lyricsWorkspace.noMatchChip)
        : t((d) => d.lyricsWorkspace.noMatchSearch),
    };
  }
  if (filter === "none") {
    return { title: t((d) => d.lyricsWorkspace.noneEmptyTitle), line: t((d) => d.lyricsWorkspace.noneEmptyLine) };
  }
  if (filter === "plain") {
    return { title: t((d) => d.lyricsWorkspace.plainEmptyTitle), line: t((d) => d.lyricsWorkspace.plainEmptyLine) };
  }
  return { title: t((d) => d.lyricsWorkspace.syncedEmptyTitle), line: t((d) => d.lyricsWorkspace.syncedEmptyLine) };
}

/**
 * The Lyrics destination: a searchable, filterable track list beside the editor's pane. Search narrows
 * first and the chips filter its result, so their counts always describe the list that would show. A door
 * from elsewhere lands here with its track selected and the search and chip cleared (the store applies it).
 * The list collapses so the pane takes the width; the choice is a preference, so a door keeps it. With no
 * track selected the list always shows, since the expand control lives in the track's header. A
 * collapsed list stays mounted and inert, so it can slide shut and open again.
 */
export function LyricsWorkspace() {
  const t = useT();
  const tracks = useTracks();
  const albumIndex = useAlbumIndex();
  const query = useLyricsQuery();
  const filter = useLyricsFilter();
  const selectedId = useLyricsSelectedId();
  const heldId = useLyricsHeldId();
  const landSeq = useLyricsLandSeq();
  const { setQuery, toggleFilter } = useLyricsWorkspace.getState();
  const listCollapsed = useLyricsListCollapsed();
  const setListCollapsed = useSetLyricsListCollapsed();
  const collapseRef = useRef<HTMLButtonElement | null>(null);
  const expandRef = useRef<HTMLButtonElement | null>(null);
  // The control that takes focus once a collapse or an expand has rendered: the other one, as the
  // pressed one unmounts.
  const [focusTo, setFocusTo] = useState<"collapse" | "expand" | null>(null);
  useEffect(() => {
    if (focusTo == null) return;
    (focusTo === "expand" ? expandRef : collapseRef).current?.focus();
    setFocusTo(null);
  }, [focusTo]);
  // Grows when a selection should put the caret in the lyrics: a row click or a door, not the arrow keys,
  // which keep focus in the list so they can go on stepping.
  const [focusAsk, setFocusAsk] = useState(0);
  useEffect(() => {
    if (landSeq > 0) setFocusAsk((n) => n + 1);
  }, [landSeq]);

  const entries = useMemo(() => buildLyricsEntries(tracks, albumIndex), [tracks, albumIndex]);
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e] as const)), [entries]);
  const tokens = useMemo(() => searchTokens(query), [query]);
  const searched = useMemo(() => searchEntries(entries, tokens), [entries, tokens]);
  const preIndex = useMemo(() => isPreIndex(entries), [entries]);
  const counts = useMemo(() => chipCounts(searched), [searched]);
  const rows = useMemo(
    () => visibleEntries(searched, filter, heldId, preIndex),
    [searched, filter, heldId, preIndex],
  );

  // The chips do nothing before the index, whatever was pressed.
  const activeFilter = preIndex ? null : filter;
  let count: string;
  if (tokens.length > 0) {
    count = t((d) => d.lyricsWorkspace.resultCount, { n: rows.length });
  } else if (activeFilter) {
    count = t((d) => d.lyricsWorkspace.kindCount, {
      n: counts[activeFilter],
      kind: kindName(activeFilter, t).toLowerCase(),
    });
  } else {
    count = t((d) => d.lyricsWorkspace.trackCount, { n: entries.length });
  }

  const selected = selectedId == null ? null : (byId.get(selectedId) ?? null);
  const collapsed = listCollapsed && selected != null;
  const collapseLabel = t((d) => d.lyricsWorkspace.collapseList);
  const at = selected ? rows.findIndex((r) => r.id === selected.id) : -1;
  const previousId = stepId(rows, selectedId, -1);
  const nextId = stepId(rows, selectedId, 1);
  const position =
    at >= 0 ? t((d) => d.lyricsWorkspace.position, { n: at + 1, total: rows.length }) : null;

  // The held row reads dimmed once its kind no longer matches the chip it was saved out of.
  const heldOut =
    heldId != null && activeFilter != null && byId.get(heldId)?.kind !== activeFilter;

  // Moving off a track with unsaved lyrics asks first.
  const onStep = (step: -1 | 1) => {
    const id = step < 0 ? previousId : nextId;
    if (id != null) selectGuarded(id);
  };
  const onSelect = (id: number, via: "pointer" | "key") => {
    selectGuarded(id, via === "pointer" ? () => setFocusAsk((n) => n + 1) : undefined);
  };

  return (
    <div className={styles.view} data-collapsed={collapsed ? "" : undefined}>
      <div className={styles.listClip} inert={collapsed || undefined}>
        <div className={styles.list}>
          <div className={styles.head}>
            <h1 className={styles.title}>{t((d) => d.lyricsWorkspace.title)}</h1>
            <span className={styles.count}>{count}</span>
            {selected ? (
              <span className={styles.collapse}>
                <Tooltip label={collapseLabel}>
                  <IconButton
                    ref={collapseRef}
                    aria-label={collapseLabel}
                    onClick={() => {
                      setListCollapsed(true);
                      setFocusTo("expand");
                    }}
                  >
                    <ListToggleIcon open={false} />
                  </IconButton>
                </Tooltip>
              </span>
            ) : null}
          </div>
          <LyricsSearch value={query} onChange={setQuery} />
          <LyricsChips filter={activeFilter} counts={counts} disabled={preIndex} onToggle={toggleFilter} />
          {preIndex ? <p className={styles.note}>{t((d) => d.lyricsWorkspace.preIndexNote)}</p> : null}
          <LyricsTrackList
            rows={rows}
            selectedId={selectedId}
            dimmedId={heldOut ? heldId : null}
            preIndex={preIndex}
            empty={emptyFor(tokens.length > 0 ? query.trim() : null, activeFilter, t)}
            focusSeq={landSeq}
            onSelect={onSelect}
          />
        </div>
      </div>
      <LyricsPane
        entry={selected}
        position={position}
        canPrevious={previousId != null && previousId !== selectedId}
        canNext={nextId != null && nextId !== selectedId}
        onStep={onStep}
        focusAsk={focusAsk}
        expandRef={expandRef}
        onExpand={
          collapsed
            ? () => {
                setListCollapsed(false);
                setFocusTo("collapse");
              }
            : null
        }
      />
    </div>
  );
}
