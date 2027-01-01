// -- Framework Imports --
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FocusEvent, KeyboardEvent, ReactNode } from "react";

// -- Icon Imports --
import { ArrowRight } from "lucide-react";

// -- Hook Imports --
import { useMountTransition } from "../../hooks/useMountTransition";

// -- Component Imports --
import { EmptyState } from "../common/EmptyState";
import { ScrollArea } from "../common/ScrollArea/ScrollArea";
import { SegmentedControl } from "../common/SegmentedControl";
import { DateRangePicker } from "../common/DateRangePicker/DateRangePicker";
import { AlbumDeleteConfirm } from "./AlbumDeleteConfirm";
import { AlbumCard } from "./AlbumCard";
import { AlbumExportDialog } from "./AlbumExportDialog";
import { PlaylistPicker } from "../playlists/PlaylistPicker";
import { PinPicker } from "../home/pinned/PinPicker";
import { usePinGate } from "../home/pinned/pinMenuEntry";
import { reportPlaylistFailure } from "../playlists/reportPlaylistFailure";
import { PrimaryButton } from "../common/PrimaryButton";
import { QuietButton } from "../common/QuietButton";
import { Tooltip } from "../common/Tooltip";
import { MergeAlbumsVerb } from "../albumTwins/MergeAlbumsVerb";
import { SameNamedChip } from "../albumTwins/SameNamedChip";

// -- State Imports --
import { useCreatePlaylist, usePlaylists, usePlaylistsStore } from "../../state/playlists/store";
import { useDeleteAlbums, useOrganizeStore } from "../../state/organize/store";
import { useViewKeys } from "../../state/shell/viewKeys";
import { useClearCollectionHandoff, useCollectionHandoff } from "../../state/collection/store";
import { useOrganizeEnabled } from "../../state/player/store";

// -- Hook Imports --
import { usePlaylistAdd } from "../playlists/usePlaylistAdd";
import { useWriteGate } from "../organize/useWriteGate";

// -- Utils Imports --
import { planLanding } from "./handoffLanding";
import { measureColumns, nextAlbumIndex } from "./albumWallNav";
import { albumsInPlaylists, pickedAlbumIds } from "./albumPlaylists";

// -- Type Imports --
import type { PlaylistAdd } from "../playlists/usePlaylistAdd";
import type { AlbumRow } from "../../types";
import type { DateRange } from "../common/DateRangePicker/DateRangePicker";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./AlbumGrid.module.css";

/** How long a landed card keeps its lift marker: two beats of the land keyframe plus a margin. */
const LAND_MS = 1600;

/** The selection bar's exit before it unmounts, matching --dur-fast on the exit keyframe. */
const EXIT_MS = 120;

/**
 * The album grid: a wall of fixed-width cards that wraps to the content width, on the bespoke scroll
 * surface. One flex row that wraps, so opening the detail drawer beside the grid drops a column as the
 * space narrows - the cards never resize and each keeps its identity across the reflow, so its cover
 * holds. Covers load lazily and each card is memoized, so an unrelated re-render never touches the whole
 * wall. With no cards it shows the quiet on-ramp pointing at Files; the singles wall reuses this layout.
 * The multi-select and its floating export bar live here - a modified click (ctrl/cmd toggle, shift
 * range) picks cards, and the bar hands the picked ids to the selection export modal. Player mode drops
 * all of it. A hand-off from the Collection lands here by album id: scrolled to the middle, then opened
 * or pre-ticked.
 */
export function AlbumGrid({
  albums,
  selectedAlbumId,
  onOpen,
  onOpenFull,
  emptyTitle,
  emptyLine,
  emptyAction,
}: {
  albums: AlbumRow[];
  selectedAlbumId: number | null;
  onOpen: (albumId: number) => void;
  onOpenFull?: (albumId: number) => void;
  emptyTitle?: string;
  emptyLine?: string;
  emptyAction?: ReactNode;
}) {
  const t = useT();
  const organize = useOrganizeEnabled();

  // The view filter: which stamp to test and the range to keep. Both live here, so the two walls reset
  // them on their own remount, the same way the multi-selection resets. An empty range shows everything.
  const [dateField, setDateField] = useState<"created" | "updated">("updated");
  const [range, setRange] = useState<DateRange>({ from: null, to: null });

  const visible = useMemo(() => {
    if (range.from == null && range.to == null) return albums;
    return albums.filter((album) => {
      const stamp = dateField === "created" ? album.created_at : album.updated_at;
      if (range.from != null && stamp < range.from) return false;
      if (range.to != null && stamp > range.to) return false;
      return true;
    });
  }, [albums, dateField, range]);

  // The add-to-playlist picker is shared by every card here: a card's right-click hands up what to add
  // (the album, or a single's track), which holds while the picker is open so a choose or create lands
  // on it.
  const playlists = usePlaylists();
  const addToPlaylist = usePlaylistAdd();
  const createPlaylist = useCreatePlaylist();
  const [pinOpen, setPinOpen] = useState(false);
  const [playlistTarget, setPlaylistTarget] = useState<PlaylistAdd | null>(null);

  // The ids a selection export is opened over: the whole picked set from the bar, or one album from a
  // card's own Export. Null keeps the modal closed.
  const [exportIds, setExportIds] = useState<number[] | null>(null);

  // Multi-selection keyed by album id, with the anchor held as an index into the current visual order so
  // a shift-range respects the wall as it reads on screen. The two walls remount this grid, so the set
  // resets on its own when the wall changes - no cross-wall bleed to guard.
  const [selected, setSelected] = useState<Set<number>>(() => new Set());
  const anchorRef = useRef<number | null>(null);

  // Player mode has no pick: a set built before the switch goes with it.
  useEffect(() => {
    if (!organize) setSelected((prev) => (prev.size > 0 ? new Set<number>() : prev));
  }, [organize]);

  // A plain open drops the multi-selection: the drawer and the pick are separate gestures. The functional
  // update keeps the same set when it is already empty, so an ordinary open never re-renders the wall.
  const handleOpen = useCallback(
    (albumId: number) => {
      setSelected((prev) => (prev.size > 0 ? new Set<number>() : prev));
      onOpen(albumId);
    },
    [onOpen],
  );

  const handleToggleSelect = useCallback(
    (albumId: number, mods: { meta: boolean; shift: boolean }) => {
      const index = visible.findIndex((a) => a.id === albumId);
      if (mods.shift && anchorRef.current != null) {
        const anchor = anchorRef.current;
        const [lo, hi] = anchor <= index ? [anchor, index] : [index, anchor];
        setSelected((prev) => {
          const next = new Set(prev);
          for (const album of visible.slice(lo, hi + 1)) next.add(album.id);
          return next;
        });
        return;
      }
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(albumId)) next.delete(albumId);
        else next.add(albumId);
        return next;
      });
      anchorRef.current = index;
    },
    [visible],
  );

  // A card's own Export opens the modal over just that album - a one-item run through the same modal the
  // bar opens for the whole set.
  const handleExport = useCallback((albumId: number) => setExportIds([albumId]), []);

  // Select-all works over the visible set, so it honours an active date filter rather than reaching the
  // whole wall. When every visible tile is already picked it flips to a clear, so the one control toggles.
  const allVisibleSelected = visible.length > 0 && visible.every((a) => selected.has(a.id));
  const selectVisible = useCallback(() => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const album of visible) next.add(album.id);
      return next;
    });
  }, [visible]);
  const handleSelectAll = useCallback(() => {
    if (allVisibleSelected) setSelected(new Set());
    else selectVisible();
  }, [allVisibleSelected, selectVisible]);

  // The shell's Ctrl+A only ever adds, so a second press never clears the pick.
  useViewKeys({
    selectAll: organize
      ? () => {
          if (visible.length > 0) selectVisible();
        }
      : undefined,
  });

  // Escape drops the selection. Bound to the wall, so it only fires while the focus sits on a card or a
  // toolbar control here.
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === "Escape" && selected.size > 0) {
        event.preventDefault();
        setSelected(new Set());
      }
    },
    [selected.size],
  );

  // The wall is one tab stop: the active card holds tabIndex 0. A focus anywhere on a card, click
  // included, makes it active; the index clamps when the list shrinks.
  const gridRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const active = Math.min(activeIndex, Math.max(0, visible.length - 1));

  const handleGridFocus = useCallback(
    (event: FocusEvent<HTMLDivElement>) => {
      const id = (event.target as HTMLElement).dataset.albumId;
      if (id == null) return;
      const index = visible.findIndex((a) => a.id === Number(id));
      if (index >= 0) setActiveIndex(index);
    },
    [visible],
  );

  // Arrows, Home and End move between cards; Space picks while organizing and otherwise opens, like
  // Enter. Only the card itself counts, so keys inside its context menu pass through.
  const handleGridKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const grid = gridRef.current;
      const target = event.target as HTMLElement;
      if (!grid || target.dataset.albumId == null) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === " " && organize) {
        event.preventDefault();
        handleToggleSelect(Number(target.dataset.albumId), { meta: false, shift: false });
        return;
      }
      if (event.shiftKey) return;
      const next = nextAlbumIndex(active, visible.length, measureColumns(grid), event.key);
      if (next == null) return;
      event.preventDefault();
      const card = grid.children[next] as HTMLElement | undefined;
      if (!card) return;
      card.focus({ preventScroll: true });
      card.scrollIntoView({ block: "nearest" });
    },
    [active, organize, visible.length, handleToggleSelect],
  );

  // A click is the native activation of Space on keyup; when Space picks, the keyup must not also open.
  const handleGridKeyUp = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === " " && organize && (event.target as HTMLElement).dataset.albumId != null) {
        event.preventDefault();
      }
    },
    [organize],
  );

  // The member track ids behind the current pick, for the bar's add-to-playlist. Read imperatively at
  // click time off the store rather than subscribed, so ordinary membership edits (a drawer rename, a
  // reorder) don't re-render the whole wall when no add-to-playlist is even in flight.
  const gatherSelectedTrackIds = useCallback(
    () =>
      useOrganizeStore
        .getState()
        .org.membership.filter((r) => selected.has(r.album_id))
        .map((r) => r.track_id),
    [selected],
  );

  // The bar is one component across both walls; its delete copy follows the wall kind. A wall holds one
  // kind, so the first row names it.
  const single = albums[0]?.kind === "single";
  // Albums go into a playlist as entries and their delete dissolves entries; singles do neither.
  const addGate = useWriteGate(single ? "playlists" : "both");
  const deleteGate = useWriteGate(single ? "albums" : "both");
  const pinGate = usePinGate();

  // What the bar's add hands the picker: the picked albums as entries in wall order, or a single wall's
  // member tracks.
  const pickedAdd = (): PlaylistAdd | null => {
    if (single) {
      const trackIds = gatherSelectedTrackIds();
      return trackIds.length > 0 ? { kind: "tracks", trackIds } : null;
    }
    const albumIds = pickedAlbumIds(albums, selected);
    return albumIds.length > 0 ? { kind: "albums", albumIds } : null;
  };
  const deleteAlbums = useDeleteAlbums();
  const [confirmBulk, setConfirmBulk] = useState(false);
  // How many picked albums sit in playlists, counted as the confirm opens.
  const [bulkInPlaylists, setBulkInPlaylists] = useState(0);
  const openBulkConfirm = () => {
    setBulkInPlaylists(
      single ? 0 : albumsInPlaylists(usePlaylistsStore.getState().albumEntries, [...selected]),
    );
    setConfirmBulk(true);
  };

  // Hold the bar through its exit after the set empties, keeping the last count so the fade shows the
  // tally it had rather than a bare zero.
  // Names a lone picked album in the toast.
  const pinTitle =
    selected.size === 1
      ? (albums.find((album) => selected.has(album.id))?.title ?? t((d) => d.albums.untitled))
      : "";

  const bar = useMountTransition(selected.size > 0, EXIT_MS);
  const lastCount = useRef(0);
  if (selected.size > 0) lastCount.current = selected.size;

  // A pending hand-off lands once, by album id. It waits when the target is on the other wall, and a date
  // filter hiding the target clears first; the effect then runs again on the widened list.
  const [landedId, setLandedId] = useState<number | null>(null);
  const handoff = useCollectionHandoff();
  const clearHandoff = useClearCollectionHandoff();
  useEffect(() => {
    if (!handoff) return;
    const plan = planLanding(
      handoff,
      new Set(albums.map((a) => a.id)),
      new Set(visible.map((a) => a.id)),
      organize,
    );
    if (plan.kind === "ignore") return;
    if (plan.kind === "clear-filter") {
      setRange({ from: null, to: null });
      return;
    }
    clearHandoff();
    if (plan.how === "select") {
      setSelected(new Set([plan.albumId]));
      anchorRef.current = visible.findIndex((a) => a.id === plan.albumId);
    } else {
      handleOpen(plan.albumId);
    }
    setLandedId(plan.albumId);
  }, [handoff, albums, visible, organize, clearHandoff, handleOpen]);

  // Centers the landed card, and again whenever the cards reflow while it is marked: the drawer mounts a
  // beat after the open and narrows the wall, which changes the grid's height under the first scroll.
  useEffect(() => {
    const grid = gridRef.current;
    if (landedId == null || !grid) return;
    const center = () =>
      grid.querySelector(`[data-album-id="${landedId}"]`)?.scrollIntoView({ block: "center" });
    center();
    const observer = new ResizeObserver(center);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [landedId]);

  useEffect(() => {
    if (landedId == null) return;
    const timer = window.setTimeout(() => setLandedId(null), LAND_MS);
    return () => window.clearTimeout(timer);
  }, [landedId]);

  if (albums.length === 0) {
    return (
      <div className={styles.empty}>
        <EmptyState
          tone="idle"
          title={emptyTitle ?? t((d) => d.albums.emptyTitle)}
          line={emptyLine ?? t((d) => d.albums.emptyLine)}
          action={emptyAction}
        />
      </div>
    );
  }

  return (
    <>
      <div className={styles.wall} onKeyDown={handleKeyDown}>
        <div className={styles.toolbar}>
          <div className={styles.toolbarDates}>
            <SegmentedControl
              segments={[
                { value: "created", label: t((d) => d.albums.dateCreated) },
                { value: "updated", label: t((d) => d.albums.dateUpdated) },
              ]}
              value={dateField}
              onChange={setDateField}
              label={t((d) => d.albums.dateField)}
            />
            <DateRangePicker value={range} onChange={setRange} />
          </div>
          {organize ? (
            <div>
              {single ? null : <SameNamedChip />}
              <QuietButton onClick={handleSelectAll} disabled={visible.length === 0}>
                {allVisibleSelected ? t((d) => d.albums.deselectAll) : t((d) => d.albums.selectAll)}
              </QuietButton>
            </div>
          ) : null}
        </div>

        {visible.length === 0 ? (
          <div className={styles.empty}>
            <EmptyState tone="idle" title={t((d) => d.albums.noDateMatch)} line="" />
          </div>
        ) : (
          <ScrollArea className={styles.scroll} contentClassName={styles.canvas}>
            <div
              className={styles.grid}
              ref={gridRef}
              onFocus={handleGridFocus}
              onKeyDown={handleGridKeyDown}
              onKeyUp={handleGridKeyUp}
            >
              {visible.map((album, index) => (
                <AlbumCard
                  key={album.id}
                  album={album}
                  tabIndex={index === active ? 0 : -1}
                  selected={album.id === selectedAlbumId}
                  checked={selected.has(album.id)}
                  landed={album.id === landedId}
                  selecting={selected.size > 0}
                  onOpen={handleOpen}
                  onOpenFull={onOpenFull}
                  onToggleSelect={handleToggleSelect}
                  onExport={handleExport}
                  onAddToPlaylist={setPlaylistTarget}
                />
              ))}
            </div>
          </ScrollArea>
        )}
      </div>

      {organize && bar.mounted ? (
        <div
          className={styles.bar}
          data-state={bar.state}
          role="toolbar"
          aria-label={t((d) => d.albums.exportSelected)}
        >
          <span className={styles.summary}>
            {t((d) => d.albums.gridSelected, { n: lastCount.current })}
          </span>
          <div className={styles.actions}>
            <PrimaryButton onClick={() => setExportIds([...selected])}>
              {t((d) => d.albums.exportSelected)}
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </PrimaryButton>
            <Tooltip label={addGate.tip}>
              <QuietButton
                disabled={addGate.blocked}
                onClick={() => {
                  const target = pickedAdd();
                  if (target) setPlaylistTarget(target);
                }}
              >
                {single ? t((d) => d.playlists.addTo) : t((d) => d.playlists.addAlbumTo)}
              </QuietButton>
            </Tooltip>
            <Tooltip label={pinGate.tip}>
              <QuietButton disabled={pinGate.blocked} onClick={() => setPinOpen((open) => !open)}>
                {single ? t((d) => d.home.pinned.menuTrack) : t((d) => d.home.pinned.menuAlbum)}
              </QuietButton>
            </Tooltip>
            <MergeAlbumsVerb albumIds={pickedAlbumIds(albums, selected)} single={single} />
            <Tooltip label={deleteGate.tip}>
              <QuietButton onClick={openBulkConfirm} disabled={deleteGate.blocked}>
                {single ? t((d) => d.singles.removeSelected) : t((d) => d.albums.deleteSelected)}
              </QuietButton>
            </Tooltip>
            <QuietButton onClick={() => setSelected(new Set())}>
              {t((d) => d.common.clear)}
            </QuietButton>
          </div>
        </div>
      ) : null}

      {pinOpen ? (
        <PinPicker
          picks={
            single
              ? gatherSelectedTrackIds().map((id) => ({ kind: "track" as const, id }))
              : pickedAlbumIds(albums, selected).map((id) => ({ kind: "album" as const, id }))
          }
          title={pinTitle}
          onClose={() => setPinOpen(false)}
        />
      ) : null}

      {playlistTarget ? (
        <PlaylistPicker
          playlists={playlists}
          onChoose={(playlistId) => {
            void addToPlaylist(playlistId, playlistTarget);
            setPlaylistTarget(null);
          }}
          onCreate={(name) => {
            const target = playlistTarget;
            void (async () => {
              const playlistId = await createPlaylist(name);
              await addToPlaylist(playlistId, target);
            })().catch(reportPlaylistFailure);
            setPlaylistTarget(null);
          }}
          onClose={() => setPlaylistTarget(null)}
        />
      ) : null}

      {exportIds ? (
        <AlbumExportDialog albumIds={exportIds} onClose={() => setExportIds(null)} />
      ) : null}

      <AlbumDeleteConfirm
        open={confirmBulk}
        single={single}
        bulk
        count={selected.size}
        inPlaylists={bulkInPlaylists}
        onConfirm={() => {
          void deleteAlbums([...selected]);
          setSelected(new Set());
        }}
        onClose={() => setConfirmBulk(false)}
      />
    </>
  );
}
