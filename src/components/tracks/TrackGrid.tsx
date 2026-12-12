// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

// -- Library Imports --
import {
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";

// -- Icon Imports --
import { ArrowUpToLine, ChevronsDownUp, ChevronsUpDown, Crop, Disc, Disc3, FolderOpen, Info, ListEnd, ListPlus, ListStart, Pencil, Play, Scissors, Trash2 } from "lucide-react";

// -- Component Imports --
import { ScrollArea } from "../common/ScrollArea/ScrollArea";
import { SearchField } from "../common/SearchField";
import { EmptyState } from "../common/EmptyState";
import { QuietButton } from "../common/QuietButton";
import { ConfirmDialog } from "../common/ConfirmDialog/ConfirmDialog";
import { FacetFilter } from "./FacetFilter";
import { GroupByControl } from "./GroupByControl";
import { GroupHeader } from "./GroupHeader";
import { SortControl } from "./SortControl";
import { sortFieldsFor } from "./trackSort";
import { TrackGridHeader } from "./TrackGridHeader";
import { TrackRow } from "./TrackRow";
import { TrackCardWall } from "./TrackCardWall";
import { ratingMenuEntries } from "../rating/ratingMenuEntries";
import { usePinMenuEntry } from "../home/pinned/pinMenuEntry";
import { lyricsMenuEntry } from "../lyrics/lyricsMenuEntry";
import { AlbumPicker } from "../organize/AlbumPicker";
import { PlaylistPicker } from "../playlists/PlaylistPicker";
import { reportPlaylistFailure } from "../playlists/reportPlaylistFailure";

// -- Hook Imports --
import { useWriteGate } from "../organize/useWriteGate";

// -- State Imports --
import {
  useAppStore,
  useEditTrack,
  useHoldSync,
  usePurgeGoneTracks,
  useReleaseSync,
} from "../../state/store";
import { useScanIssuesStore } from "../../state/scanIssues";
import {
  useAddSelection,
  useAlbums,
  useAssignTracks,
  useCreateSingle,
  useGenres,
  useRemoveSelection,
  useSelectRange,
  useSelection,
  useToggleSelect,
} from "../../state/organize/store";
import {
  useAddTracksToPlaylist,
  useCreatePlaylist,
  usePlaylists,
} from "../../state/playlists/store";
import { usePlayerActions, usePlayerEnabled } from "../../state/player/store";
import { announceAfterBlock } from "../../state/player/queueToast";
import { openInEditor } from "../../state/trackEditor/editorGuard";
import { useViewKeys } from "../../state/shell/viewKeys";
import { openStampSheet } from "../../state/fileWrites/store";
import { useStampFiles } from "../../state/preferences/store";

// -- Utils Imports --
import { gridTemplate, toColumnDefs, trackColumns, trackGlobalFilter } from "./trackColumns";
import { EMPTY_HISTORY, EMPTY_INDEX, filterByFacets, isMissingMetadata } from "./trackFacets";
import { UNTAGGED_KEY, flattenGroups, groupRows } from "./trackGrouping";
import { revealFile } from "../../lib/opener";
import { canSplice } from "../../lib/splice";
import { menuStampTarget } from "../../lib/stampScope";
import { visualizerMenuItem } from "../player/visualizers/contextPicker/visualizerMenuItem";
import { coverMenuItem } from "../covers/coverMenuItem";
import { trackCoverItem } from "../covers/coverTargets";

// -- Type Imports --
import type { SelectModifiers } from "./TrackRow";
import type { TrackColumn } from "./trackColumns";
import type { GridFacet, GroupDimension } from "./trackFacets";
import type { TrackGroup } from "./trackGrouping";
import type { MenuEntry } from "../common/ContextMenu";
import type { FilesViewMode, GridSort } from "../../state/store";
import type {
  AlbumRow,
  HistoryStat,
  PlaybackSource,
  PlayFrom,
  TrackEditFields,
  TrackRow as TrackRowData,
} from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./TrackGrid.module.css";

const ROW_HEIGHT = 40;
// The seed height for a group header, corrected once the real header measures. It only trims the first
// paint's layout shift, so an approximation is enough.
const GROUP_HEADER_HEIGHT = 56;

// A stable empty chip set, so a plain browser (facets off) never rebuilds the pre-filter each render.
const NO_FACETS: GridFacet[] = [];

// A stable empty group list, so the ungrouped path holds one reference rather than a fresh array.
const NO_GROUPS: TrackGroup[] = [];

const NO_ROWS: TrackRowData[] = [];

/** The filename without its extension: everything before the last dot, or the whole name when it has none. */
function filenameStem(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot > 0 ? filename.slice(0, dot) : filename;
}

/**
 * The track grid: TanStack Table holds the sorted and filtered row model over the loaded rows,
 * TanStack Virtual windows the DOM to the visible slice. Sort, search, and the facet chips are
 * controlled by the caller, so each destination owns its own filter set and they never leak across.
 * The search pill and the persistent summary share the toolbar above the header. A row click reports
 * its track up for the detail peek. A `tracks` list scopes the grid to a subset (a folder view);
 * without it the grid spans the whole index. `columns` picks the visible column set; `enableFacets`
 * drops the facet filter for a plain browser; `source` tags what the queue plays from. Passing
 * `onGroupByChange` arms the group-by control and the collapsible section headers; without it the body
 * stays flat. `onVisibleCount` reports the unique filtered row count so a caller's header stays honest.
 * `albumIndex` joins each track to the album it is filed into, so All Tracks resolves album, album-artist,
 * and year from the container; left at the empty default, the grid keeps the loose edit-over-raw.
 * `historyIndex` supplies the play-log stat the History columns read; every other caller leaves it empty
 * and those columns never appear. `revealId` asks the list to scroll one track's row into view once;
 * `onRevealed` fires after, found or not, so the caller can drop the request.
 */
export function TrackGrid({
  tracks,
  summary,
  view = "table",
  columns = trackColumns,
  enableFacets = true,
  albumIndex = EMPTY_INDEX,
  historyIndex = EMPTY_HISTORY,
  source = { kind: "files" },
  from,
  sort,
  onSortChange,
  search,
  onSearchChange,
  facets = NO_FACETS,
  onFacetsChange,
  missingMetadata = false,
  onMissingMetadataChange,
  gone = false,
  onGoneChange,
  groupBy = "none",
  onGroupByChange,
  onVisibleCount,
  selectedId,
  onSelect,
  revealId = null,
  onRevealed,
}: {
  tracks?: TrackRowData[];
  summary?: ReactNode;
  // How the body draws. Cards only fit the flat file list, so the caller passes it only there.
  view?: FilesViewMode;
  columns?: TrackColumn[];
  enableFacets?: boolean;
  // The track-to-album join for All Tracks; the file browser and album drawer leave it at the empty
  // default, so their rows stay on the loose edit-over-raw.
  albumIndex?: Map<number, AlbumRow>;
  // The play-log stat join for History; every other caller leaves it empty and its columns never show.
  historyIndex?: Map<number, HistoryStat>;
  source?: PlaybackSource;
  // Where a play from the grid came from for the play log, when `source` alone does not tell.
  from?: PlayFrom;
  sort: GridSort;
  onSortChange: (sort: GridSort) => void;
  search: string;
  onSearchChange: (search: string) => void;
  facets?: GridFacet[];
  onFacetsChange?: (facets: GridFacet[]) => void;
  // The All Tracks missing-metadata narrowing, composed on top of the facets. Files leaves it unset.
  missingMetadata?: boolean;
  onMissingMetadataChange?: (on: boolean) => void;
  // The All Tracks gone-from-disk narrowing, composed on top of the facets. While on, the toolbar arms
  // the purge. Files leaves it unset.
  gone?: boolean;
  onGoneChange?: (on: boolean) => void;
  groupBy?: GroupDimension;
  onGroupByChange?: (groupBy: GroupDimension) => void;
  onVisibleCount?: (count: number) => void;
  selectedId: number | null;
  onSelect: (track: TrackRowData) => void;
  revealId?: number | null;
  onRevealed?: () => void;
}) {
  // A caller that feeds its own rows never reads the store's, so their churn does not re-render it.
  const allTracks = useAppStore((s) => (tracks ? NO_ROWS : s.tracks));
  const t = useT();
  const scoped = tracks ?? allTracks;
  const columnDefs = useMemo(
    () => toColumnDefs(columns, albumIndex, historyIndex, sort),
    [columns, albumIndex, historyIndex, sort],
  );
  const template = useMemo(() => gridTemplate(columns), [columns]);

  const sorting = sort;
  const globalFilter = search;
  const setSorting = onSortChange;
  const setGlobalFilter = onSearchChange;
  // A plain browser drops the facet control, so its chips are always empty and the pre-filter is a no-op.
  const activeFacets = enableFacets ? facets : NO_FACETS;
  const activeMissing = enableFacets && missingMetadata;
  const activeGone = enableFacets && gone;

  // Genre facets read the per-track vocabulary membership, so resolve ids to names through the vocabulary.
  const genres = useGenres();
  const genreNameById = useMemo(
    () => new Map(genres.map((g) => [g.id, g.name] as const)),
    [genres],
  );

  // The chip facets pre-filter the rows client-side, then the missing-metadata narrowing folds in (a
  // track must pass the facets AND be missing metadata); the table runs the free-text search and sort
  // over what is left, so all of it composes and both the table and the card wall read the same rows.
  const data = useMemo(() => {
    const byFacets = filterByFacets(scoped, activeFacets, genreNameById, albumIndex);
    const byMissing = activeMissing
      ? byFacets.filter((t) => isMissingMetadata(t, albumIndex))
      : byFacets;
    return activeGone ? byMissing.filter((t) => t.missing_at != null) : byMissing;
  }, [scoped, activeFacets, activeMissing, activeGone, genreNameById, albumIndex]);

  const table = useReactTable({
    data,
    columns: columnDefs,
    state: { sorting, globalFilter },
    onSortingChange: (updater) =>
      setSorting(typeof updater === "function" ? updater(sorting) : updater),
    onGlobalFilterChange: (updater) =>
      setGlobalFilter(typeof updater === "function" ? updater(globalFilter) : updater),
    globalFilterFn: trackGlobalFilter,
    // The default decides a column is searchable by sniffing the first row's value, which drops
    // title/artist/album the moment the first file is untagged - the common case in a messy
    // library. Gate on each column's enableGlobalFilter instead.
    getColumnCanGlobalFilter: () => true,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const rows = table.getRowModel().rows;

  // Report the unique filtered row count (the sorted row model, before any genre duplication), so a
  // caller's header reflects the narrowed view rather than the whole library.
  useEffect(() => {
    onVisibleCount?.(rows.length);
  }, [rows.length, onVisibleCount]);

  // Grouping is the last presentational pass, folding the already-sorted rows under section headers. It
  // arms only when the caller wired the control and picked a dimension; otherwise the body stays flat.
  const grouping = onGroupByChange != null && groupBy !== "none";
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  // A dimension change retires the old keys, so start each dimension fully expanded.
  useEffect(() => {
    setCollapsed(new Set());
  }, [groupBy]);

  // The sorted, filtered rows unwrapped from the table model, held once so the card wall and the grouping
  // pass share one array rather than remapping per render.
  const originals = useMemo(() => rows.map((r) => r.original), [rows]);

  const groups = useMemo(() => {
    // grouping narrows groupBy to a real dimension, so the "none" default never reaches groupRows.
    if (!grouping) return NO_GROUPS;
    return groupRows(originals, groupBy, genreNameById, albumIndex);
  }, [grouping, originals, groupBy, genreNameById, albumIndex]);
  const flat = useMemo(() => flattenGroups(groups, collapsed), [groups, collapsed]);

  const toggleCollapse = (key: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const allCollapsed = groups.length > 0 && groups.every((g) => collapsed.has(g.key));
  const toggleCollapseAll = () =>
    setCollapsed(allCollapsed ? new Set() : new Set(groups.map((g) => g.key)));

  // Selection is keyed by track_id in the store, so it survives sort and filter. The anchor is a
  // row's index in the current sorted/filtered view, so a shift-range respects the order on screen.
  const selection = useSelection();
  const toggleSelect = useToggleSelect();
  const selectRange = useSelectRange();
  const addSelection = useAddSelection();
  const removeSelection = useRemoveSelection();
  const anchorRef = useRef<number | null>(null);
  const selecting = selection.size > 0;

  // The tri-state over the current view: every row selected, some, or none. The select-all control
  // adds or removes only these rows, so selections held in other folders ride through untouched.
  const rowIds = rows.map((r) => r.original.id);
  const selectedInView = rowIds.reduce((n, id) => (selection.has(id) ? n + 1 : n), 0);
  const selectAll =
    rowIds.length > 0 && selectedInView === rowIds.length
      ? "all"
      : selectedInView > 0
        ? "some"
        : "none";
  const onToggleAll = () => {
    if (selectAll === "all") removeSelection(rowIds);
    else addSelection(rowIds);
  };

  // The shell's Ctrl+F lands in this grid's search, and Ctrl+A picks the rows the view shows.
  const searchRef = useRef<HTMLInputElement>(null);
  useViewKeys({
    focusSearch: () => {
      searchRef.current?.focus();
      searchRef.current?.select();
    },
    selectAll: () => {
      if (rowIds.length > 0) addSelection(rowIds);
    },
  });

  const handleToggle = (trackId: number, mods: SelectModifiers) => {
    const index = rows.findIndex((r) => r.original.id === trackId);
    if (mods.shift && anchorRef.current != null) {
      const anchor = anchorRef.current;
      const [lo, hi] = anchor <= index ? [anchor, index] : [index, anchor];
      selectRange(rows.slice(lo, hi + 1).map((r) => r.original.id));
      return;
    }
    toggleSelect(trackId);
    anchorRef.current = index;
  };

  // The right-click menu acts on the one row it opened over, never the multi-selection: each entry
  // targets that track alone. The two "Add to..." pickers hold that track id while open, so choosing
  // lands on it even after the menu has closed.
  const { play, addToQueue, playNext } = usePlayerActions();
  const playerEnabled = usePlayerEnabled();
  const albums = useAlbums();
  const assignTracks = useAssignTracks();
  const createSingle = useCreateSingle();
  const editTrack = useEditTrack();
  const playlists = usePlaylists();
  const addTracksToPlaylist = useAddTracksToPlaylist();
  const createPlaylist = useCreatePlaylist();
  const albumsGate = useWriteGate("albums");
  const playlistsGate = useWriteGate("playlists");
  const pinEntry = usePinMenuEntry();
  const stampFiles = useStampFiles();
  // A flat list is not a container, so playing from it plays just that track; the source tag still
  // names where it came from.
  const playTrack = (trackId: number) => play([trackId], 0, source, undefined, from);
  const [albumPickerTrack, setAlbumPickerTrack] = useState<number | null>(null);
  const [playlistPickerTrack, setPlaylistPickerTrack] = useState<number | null>(null);

  // Seeds the title from the filename stem through the track's own edit path, the same write the peek
  // makes, so it reflects at once and reverts like any typed title.
  const applyFilenameAsTitle = (track: TrackRowData) => {
    const edits: TrackEditFields = {
      title: track.title_edit,
      artist: track.artist_edit,
      album: track.album_edit,
      album_artist: track.album_artist_edit,
      year: track.year_edit,
      disc_no: track.disc_edit,
    };
    void editTrack(track.id, { ...edits, title: filenameStem(track.filename) });
  };

  // Play is the keyboard and assistive route the hover triangle cannot be. A gone source greys it out
  // with the reason.
  const buildMenu = (track: TrackRowData): MenuEntry[] => {
    // Write tags is the exception: it takes the selection when the row is in it.
    const stamp = menuStampTarget(track.id, selection, rowIds);
    // Split and Trim are gated on a container the cutter can slice; a format it cannot greys them out
    // with the reason.
    const spliceable = canSplice(track.ext);
    const spliceTip = spliceable ? undefined : t((d) => d.splice.unsupported);
    // Its own group after the play rows: Set cover always, Visualizer only while the player is on.
    const cover = trackCoverItem(
      track.id,
      track.title_edit ?? track.raw_title ?? track.filename,
      track.artist_edit ?? track.raw_artist ?? "",
      albumIndex.get(track.id),
      t((d) => d.albums.untitled),
    );
    const visualizerItem = playerEnabled ? visualizerMenuItem({ track: track.id }, t) : null;
    const visualizerGroup: MenuEntry[] = [
      { separator: true },
      coverMenuItem(cover.target, t, cover.ofAlbum),
      ...(visualizerItem ? [visualizerItem] : []),
      { separator: true },
    ];
    return [
      // Play leads the menu only while the player is on; off, the whole scattered play surface goes quiet.
      ...(playerEnabled
        ? [
            {
              icon: <Play size={16} strokeWidth={1.8} />,
              label: t((d) => d.player.play),
              onSelect: () => playTrack(track.id),
              disabled: track.missing_at != null,
              tooltip: track.missing_at != null ? t((d) => d.player.fileMissing) : undefined,
            } satisfies MenuEntry,
            {
              icon: <ListStart size={16} strokeWidth={1.8} />,
              label: t((d) => d.player.playNext),
              onSelect: () => announceAfterBlock(playNext([track.id], source, undefined, from)),
              disabled: track.missing_at != null,
              tooltip: track.missing_at != null ? t((d) => d.player.fileMissing) : undefined,
            } satisfies MenuEntry,
            {
              icon: <ListEnd size={16} strokeWidth={1.8} />,
              label: t((d) => d.player.addToQueue),
              onSelect: () => addToQueue([track.id], source, undefined, from),
              disabled: track.missing_at != null,
              tooltip: track.missing_at != null ? t((d) => d.player.fileMissing) : undefined,
            } satisfies MenuEntry,
          ]
        : []),
      ...ratingMenuEntries(t, track.id, playerEnabled),
      ...visualizerGroup,
      {
        icon: <FolderOpen size={16} strokeWidth={1.8} />,
        label: t((d) => d.tracks.goToFile),
        onSelect: () => void revealFile(track.source_path),
      },
      {
        icon: <Info size={16} strokeWidth={1.8} />,
        label: t((d) => d.tracks.details),
        onSelect: () => onSelect(track),
      },
      {
        icon: <Scissors size={16} strokeWidth={1.8} />,
        label: t((d) => d.splice.split),
        onSelect: () => openInEditor("split", { kind: "track", trackId: track.id }),
        disabled: !spliceable,
        tooltip: spliceTip,
      },
      {
        icon: <Crop size={16} strokeWidth={1.8} />,
        label: t((d) => d.splice.trim),
        onSelect: () => openInEditor("trim", { kind: "track", trackId: track.id }),
        disabled: !spliceable,
        tooltip: spliceTip,
      },
      lyricsMenuEntry(t, track.id),
      {
        icon: <ArrowUpToLine size={16} strokeWidth={1.8} />,
        label: t((d) => d.tracks.useFilenameAsTitle),
        onSelect: () => applyFilenameAsTitle(track),
      },
      { separator: true },
      {
        icon: <Disc size={16} strokeWidth={1.8} />,
        label: t((d) => d.selection.addToAlbum),
        disabled: albumsGate.blocked,
        tooltip: albumsGate.tip,
        onSelect: () => setAlbumPickerTrack(track.id),
      },
      {
        icon: <ListPlus size={16} strokeWidth={1.8} />,
        label: t((d) => d.playlists.addTo),
        disabled: playlistsGate.blocked,
        tooltip: playlistsGate.tip,
        onSelect: () => setPlaylistPickerTrack(track.id),
      },
      pinEntry([{ kind: "track", id: track.id }], track.title_edit ?? track.raw_title ?? track.filename),
      ...(stampFiles
        ? [
            {
              icon: <Pencil size={16} strokeWidth={1.8} />,
              label: t((d) => d.fileWrites.entry.menuItem, { n: stamp.trackIds.length }),
              onSelect: () => openStampSheet(stamp.scope),
            } satisfies MenuEntry,
          ]
        : []),
      {
        icon: <Disc3 size={16} strokeWidth={1.8} />,
        label: t((d) => d.singles.make, { n: 1 }),
        disabled: albumsGate.blocked,
        tooltip: albumsGate.tip,
        onSelect: () => void createSingle(track.id),
      },
    ];
  };

  // The ScrollArea hands its viewport here, so the virtualizer scrolls the bespoke surface. Grouped, it
  // windows the flattened header-and-row list; flat, the plain rows. Keying by content, not index, keeps
  // a measured header height pinned to its group as a collapse shifts every following index.
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const getItemKey = useCallback(
    (index: number) => {
      if (!grouping) return rows[index]?.original.id ?? index;
      const item = flat[index];
      if (!item) return index;
      return item.type === "header" ? `h:${item.group.key}` : `r:${item.groupKey}:${item.track.id}`;
    },
    [grouping, rows, flat],
  );
  const virtualizer = useVirtualizer({
    count: grouping ? flat.length : rows.length,
    getScrollElement: () => scrollRef.current,
    // A header runs taller than a row; its exact height is measured, so this is only the seed estimate.
    estimateSize: (index) =>
      grouping && flat[index]?.type === "header" ? GROUP_HEADER_HEIGHT : ROW_HEIGHT,
    getItemKey,
    overscan: 8,
  });

  const headers = table.getHeaderGroups()[0]?.headers ?? [];
  const cards = view === "cards";

  // Scroll a revealed row to the middle of the list. The card wall windows its own rows, so it keeps its
  // scroll; a row the view does not hold (filtered out, or under a collapsed group) has nowhere to go.
  // Either way the request is spent.
  useEffect(() => {
    if (revealId == null) return;
    if (!cards) {
      const index = grouping
        ? flat.findIndex((item) => item.type === "row" && item.track.id === revealId)
        : rows.findIndex((row) => row.original.id === revealId);
      if (index >= 0) virtualizer.scrollToIndex(index, { align: "center" });
    }
    onRevealed?.();
  }, [revealId, cards, grouping, flat, rows, virtualizer, onRevealed]);

  const searching = globalFilter.trim().length > 0;
  const noMatch =
    rows.length === 0 && (searching || activeFacets.length > 0 || activeMissing || activeGone);
  // A settled gone-filter view: the gone narrowing is the only active one and nothing is left, so every
  // source is in place. It reads as done, not as a dead filter, so it carries no clear-filters escape.
  const goneSettled =
    activeGone && rows.length === 0 && !searching && activeFacets.length === 0 && !activeMissing;
  const onPlayRow = playerEnabled
    ? (played: TrackRowData) => playTrack(played.id)
    : undefined;
  // Loosen a filter that matched nothing: clear the search, the facet chips, and both the missing-metadata
  // and gone narrowings back to the full view.
  const clearFilters = () => {
    setGlobalFilter("");
    onFacetsChange?.([]);
    onMissingMetadataChange?.(false);
    onGoneChange?.(false);
  };

  // The purge acts on the whole gone set currently shown: with the gone filter on, every visible row is
  // gone, so their ids are the target. The confirm holds the count; on confirm the store drops them and
  // reloads, so the rows vanish here and everywhere they were derived.
  const purgeGoneTracks = usePurgeGoneTracks();
  const [confirmPurge, setConfirmPurge] = useState(false);
  const holdSync = useHoldSync();
  const releaseSync = useReleaseSync();
  // The confirm names a count, so background sync deltas wait while it is open.
  useEffect(() => {
    if (!confirmPurge) return;
    holdSync("purgeConfirm");
    return () => releaseSync("purgeConfirm");
  }, [confirmPurge, holdSync, releaseSync]);
  const goneIds = useMemo(
    () => originals.filter((r) => r.missing_at != null).map((r) => r.id),
    [originals],
  );

  // The settled gone-empty copy is one sentence; split on its " - " into a headline and a calmer line so
  // it reads like every other terminal state. Both locales carry the same separator.
  const goneEmpty = t((d) => d.tracks.goneEmpty);
  const goneDash = goneEmpty.indexOf(" - ");
  const goneEmptyTitle = goneDash > 0 ? goneEmpty.slice(0, goneDash) : goneEmpty;
  const goneEmptyLine = goneDash > 0 ? goneEmpty.slice(goneDash + 3) : "";

  return (
    <div className={styles.grid} style={{ "--track-cols": template } as CSSProperties}>
      <div className={styles.toolbar}>
        <div className={styles.search}>
          <SearchField
            ref={searchRef}
            value={globalFilter}
            onChange={setGlobalFilter}
            placeholder={t((d) => d.tracks.search)}
          />
        </div>
        {onGroupByChange ? (
          <div className={styles.controls}>
            {enableFacets && onFacetsChange ? (
              <FacetFilter
                tracks={scoped}
                genreNameById={genreNameById}
                albumIndex={albumIndex}
                facets={facets}
                onChange={onFacetsChange}
                missingMetadata={missingMetadata}
                onMissingMetadataChange={onMissingMetadataChange ?? (() => {})}
                gone={gone}
                onGoneChange={onGoneChange ?? (() => {})}
              />
            ) : null}
            {/* The purge arms only while the gone filter is on and something is shown, so it is unreachable
             * from the ordinary view - a deliberate accident guard. */}
            {activeGone && goneIds.length > 0 ? (
              <QuietButton onClick={() => setConfirmPurge(true)}>
                <Trash2 size={15} strokeWidth={1.8} aria-hidden="true" />
                {t((d) => d.tracks.removeGone)}
              </QuietButton>
            ) : null}
            <GroupByControl groupBy={groupBy} onChange={onGroupByChange} />
            {/* Cards carry no column headers, so their sort lives here; the list keeps its header sort. */}
            {cards ? <SortControl sort={sort} fields={sortFieldsFor(columns)} onChange={onSortChange} /> : null}
            {grouping ? (
              <button
                type="button"
                className={styles.collapseAll}
                aria-label={
                  allCollapsed ? t((d) => d.tracks.expandAll) : t((d) => d.tracks.collapseAll)
                }
                onClick={toggleCollapseAll}
              >
                {allCollapsed ? (
                  <ChevronsUpDown size={15} strokeWidth={1.8} aria-hidden="true" />
                ) : (
                  <ChevronsDownUp size={15} strokeWidth={1.8} aria-hidden="true" />
                )}
              </button>
            ) : null}
          </div>
        ) : enableFacets && onFacetsChange ? (
          <div className={styles.filter}>
            <FacetFilter
              tracks={scoped}
              genreNameById={genreNameById}
              albumIndex={albumIndex}
              facets={facets}
              onChange={onFacetsChange}
              missingMetadata={missingMetadata}
              onMissingMetadataChange={onMissingMetadataChange ?? (() => {})}
              gone={gone}
              onGoneChange={onGoneChange ?? (() => {})}
            />
          </div>
        ) : null}
        {summary ? <div className={styles.summary}>{summary}</div> : null}
      </div>

      {cards ? null : (
        <TrackGridHeader
          headers={headers}
          columns={columns}
          selectAll={selectAll}
          onToggleAll={onToggleAll}
        />
      )}

      <ScrollArea
        className={styles.scroll}
        contentClassName={cards ? styles.canvas : styles.scrollInner}
        viewportRef={scrollRef}
      >
        {noMatch ? (
          goneSettled ? (
            <EmptyState tone="good" title={goneEmptyTitle} line={goneEmptyLine} />
          ) : (
            <EmptyState
              tone="idle"
              title={t((d) => d.tracks.noMatchTitle)}
              line={
                searching
                  ? t((d) => d.tracks.noMatch, { q: globalFilter.trim() })
                  : t((d) => d.tracks.noFilterMatch)
              }
              action={
                <QuietButton onClick={clearFilters}>{t((d) => d.tracks.clearFilters)}</QuietButton>
              }
            />
          )
        ) : cards ? (
          <TrackCardWall
            scrollRef={scrollRef}
            rows={originals}
            albumIndex={albumIndex}
            grouping={grouping}
            groups={groups}
            collapsed={collapsed}
            onToggleCollapse={toggleCollapse}
            selectedId={selectedId}
            selection={selection}
            selecting={selecting}
            onOpen={onSelect}
            onToggleSelect={handleToggle}
            onPlay={onPlayRow}
            buildMenu={buildMenu}
          />
        ) : grouping ? (
          <div className={styles.body} style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const entry = flat[item.index];
              if (!entry) return null;
              const y: CSSProperties = { transform: `translateY(${item.start}px)` };
              if (entry.type === "header") {
                const group = entry.group;
                return (
                  <GroupHeader
                    key={`h:${group.key}`}
                    index={item.index}
                    measureRef={virtualizer.measureElement}
                    style={y}
                    label={group.key === UNTAGGED_KEY ? t((d) => d.tracks.untagged) : group.label}
                    count={group.rows.length}
                    collapsed={collapsed.has(group.key)}
                    first={item.index === 0}
                    onToggle={() => toggleCollapse(group.key)}
                  />
                );
              }
              const track = entry.track;
              return (
                <TrackRow
                  key={`r:${entry.groupKey}:${track.id}`}
                  track={track}
                  columns={columns}
                  albumIndex={albumIndex}
                  historyIndex={historyIndex}
                  active={track.id === selectedId}
                  selected={selection.has(track.id)}
                  selecting={selecting}
                  onSelect={onSelect}
                  onToggle={handleToggle}
                  onPlay={onPlayRow}
                  buildMenu={buildMenu}
                  style={y}
                />
              );
            })}
          </div>
        ) : (
          <div className={styles.body} style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => {
              const track = rows[item.index].original;
              return (
                <TrackRow
                  key={track.id}
                  track={track}
                  columns={columns}
                  albumIndex={albumIndex}
                  historyIndex={historyIndex}
                  active={track.id === selectedId}
                  selected={selection.has(track.id)}
                  selecting={selecting}
                  onSelect={onSelect}
                  onToggle={handleToggle}
                  onPlay={onPlayRow}
                  buildMenu={buildMenu}
                  style={{ transform: `translateY(${item.start}px)` }}
                />
              );
            })}
          </div>
        )}
      </ScrollArea>

      {albumPickerTrack != null ? (
        <AlbumPicker
          albums={albums}
          onChoose={(albumId) => {
            assignTracks(albumId, [albumPickerTrack]);
            setAlbumPickerTrack(null);
          }}
          onClose={() => setAlbumPickerTrack(null)}
        />
      ) : null}

      {playlistPickerTrack != null ? (
        <PlaylistPicker
          playlists={playlists}
          onChoose={(playlistId) => {
            addTracksToPlaylist(playlistId, [playlistPickerTrack]).catch(reportPlaylistFailure);
            setPlaylistPickerTrack(null);
          }}
          onCreate={(name) => {
            const trackId = playlistPickerTrack;
            void (async () => {
              const playlistId = await createPlaylist(name);
              await addTracksToPlaylist(playlistId, [trackId]);
            })().catch(reportPlaylistFailure);
            setPlaylistPickerTrack(null);
          }}
          onClose={() => setPlaylistPickerTrack(null)}
        />
      ) : null}

      <ConfirmDialog
        open={confirmPurge}
        prompt={t((d) => d.tracks.goneConfirm, { n: goneIds.length })}
        confirmLabel={t((d) => d.tracks.goneConfirmButton, { n: goneIds.length })}
        cancelLabel={t((d) => d.common.cancel)}
        destructive
        onConfirm={() =>
          void purgeGoneTracks(goneIds).then(() => useScanIssuesStore.getState().refreshStanding())
        }
        onClose={() => setConfirmPurge(false)}
      />
    </div>
  );
}
