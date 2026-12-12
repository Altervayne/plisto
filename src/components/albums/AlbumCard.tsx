// -- Framework Imports --
import { memo, useState } from "react";
import type { MouseEvent } from "react";

// -- Icon Imports --
import { Check, Download, Info, ListEnd, ListPlus, ListStart, Maximize2, Pencil, Play, Trash2 } from "lucide-react";

// -- Component Imports --
import { Cover } from "../common/Cover/Cover";
import { CoverBadge } from "../common/CoverBadge/CoverBadge";
import { StaffSpinner } from "../scan/StaffSpinner";
import { CardMeta } from "./CardMeta";
import { ContextMenu, useContextMenu } from "../common/ContextMenu";
import { AlbumDeleteConfirm } from "./AlbumDeleteConfirm";

// -- Hook Imports --
import { useAlbumCover } from "./useAlbumCover";
import { useWriteGate } from "../organize/useWriteGate";
import { usePinMenuEntry } from "../home/pinned/pinMenuEntry";

// -- State Imports --
import { useAlbumTracks, useDeleteAlbum } from "../../state/organize/store";
import { useOrganizeEnabled, usePlayerActions, usePlayerEnabled } from "../../state/player/store";
import { usePlaylistsStore } from "../../state/playlists/store";
import { announceAfterBlock } from "../../state/player/queueToast";
import { useOpenGone } from "../../state/shell/store";
import { useAlbumGoneCount } from "../../state/gone/goneIn";
import { openStampSheet } from "../../state/fileWrites/store";
import { useStampFiles } from "../../state/preferences/store";

// -- Utils Imports --
import { sourceForContainer } from "./playbackSource";
import { playlistsHoldingAlbum } from "./albumPlaylists";
import { albumsStampScope } from "../../lib/stampScope";
import { visualizerMenuItem } from "../player/visualizers/contextPicker/visualizerMenuItem";
import { coverMenuItem } from "../covers/coverMenuItem";
import { albumPickerTarget } from "../covers/coverTargets";

// -- Type Imports --
import type { MenuEntry } from "../common/ContextMenu";
import type { PlaylistAdd } from "../playlists/usePlaylistAdd";
import type { PinPick } from "../../state/pins/pinPicks";
import type { AlbumRow } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./AlbumCard.module.css";

/** The sub line: the lead phrase (track count for an album, "Single" for a single), plus its year. */
function subLine(album: AlbumRow, lead: string): string {
  return album.year != null ? `${lead} - ${album.year}` : lead;
}

/**
 * One album tile: the cover as the object, an optional warn badge when a member file is gone, and the
 * meta block below. The cover lifts to the pop shadow on hover and carries the accent ring when selected,
 * through the --cover-shadow hook the Cover atom reads. A single click opens the drawer; a double-click
 * opens the full-pane view. The first click reflows the grid, so the last click is recorded at module
 * scope (not per card) to catch a double across the shift, and onOpenFull carries the first-clicked id.
 */
const DOUBLE_CLICK_MS = 300;

// The last opening click across every card, so a double-click is recognized even when the first click
// reflowed the grid and the second landed on a different tile.
let lastClick: { id: number; t: number } | null = null;

export const AlbumCard = memo(function AlbumCard({
  album,
  selected,
  checked,
  landed,
  selecting,
  tabIndex = 0,
  onOpen,
  onOpenFull,
  onToggleSelect,
  onExport,
  onAddToPlaylist,
}: {
  album: AlbumRow;
  selected: boolean;
  checked: boolean;
  // A hand-off just landed here: the cover plays its short lift so the eye finds it.
  landed: boolean;
  // A selection is live somewhere on the wall: every tile shows its ring, so picking more is a plain
  // click rather than a hover hunt - the discoverable multi-pick mode once the first card is in.
  selecting: boolean;
  // Roving tab stop: 0 on the wall's active card, -1 on the rest.
  tabIndex?: 0 | -1;
  onOpen: (albumId: number) => void;
  onOpenFull?: (albumId: number) => void;
  onToggleSelect: (albumId: number, mods: { meta: boolean; shift: boolean }) => void;
  onExport: (albumId: number) => void;
  onAddToPlaylist?: (add: PlaylistAdd) => void;
}) {
  const deleteAlbum = useDeleteAlbum();
  const { play, addToQueue, playNext } = usePlayerActions();
  const playerEnabled = usePlayerEnabled();
  const organize = useOrganizeEnabled();
  const stampFiles = useStampFiles();
  const menu = useContextMenu();
  // Album deletion clears the undo history, so a one-click menu delete is guarded by a confirm. The
  // playlists holding the album are counted as the confirm opens, so the line is read once, not tracked.
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [inPlaylists, setInPlaylists] = useState(0);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    // A modified click drives multi-select rather than opening: ctrl/cmd toggles this card, shift
    // extends the range from the anchor. It never opens the drawer nor joins a double-click.
    if (organize && (event.ctrlKey || event.metaKey || event.shiftKey)) {
      onToggleSelect(album.id, { meta: event.ctrlKey || event.metaKey, shift: event.shiftKey });
      return;
    }
    // Keyboard activation (detail 0, no double-click concept) and singles (no full pane) act at once
    // and never join a double-click.
    if (event.detail === 0 || !onOpenFull) {
      onOpen(album.id);
      return;
    }
    const now = Date.now();
    // A second click inside the window opens the full pane for the album the first click hit, which the
    // shared record still holds even if the reflow moved this tile.
    if (lastClick && now - lastClick.t < DOUBLE_CLICK_MS) {
      const firstId = lastClick.id;
      lastClick = null;
      onOpenFull(firstId);
      return;
    }
    lastClick = { id: album.id, t: now };
    onOpen(album.id);
  };

  // The 256px grid tier is sharp for a 168px tile up to 1.5x; above that the 512 detail tier keeps it crisp.
  const { src, loading } = useAlbumCover(album.id, window.devicePixelRatio <= 1.5 ? "grid" : "detail");
  const tracks = useAlbumTracks(album.id);
  const missing = tracks.filter((track) => track.missing_at != null).length;
  const openGone = useOpenGone();
  // The badge counts every flagged member; only members on a reachable root lead into the sheet.
  const listedGone = useAlbumGoneCount(album.id);
  const t = useT();
  const source = sourceForContainer(album, t((d) => d.albums.untitled));
  // Play the album: its members in order, cursor on the first. Shared by the cover button and the menu item.
  const playAlbum = () => play(tracks.map((track) => track.track_id), 0, source);
  const single = album.kind === "single";
  // An album goes into a playlist as an entry and its delete dissolves entries; a single does neither.
  const addGate = useWriteGate(single ? "playlists" : "both");
  const pinEntry = usePinMenuEntry();
  const deleteGate = useWriteGate(single ? "albums" : "both");
  const lead = single
    ? t((d) => d.singles.marker)
    : t((d) => d.albums.trackCount, { n: album.track_count });

  // The card's right-click menu, split by kind: an album offers Open (the full pane) and Delete; a single
  // has neither, only its details, an add-to-playlist, and the remove that returns its lone track to
  // unsorted. Both delete through the same album removal, styled destructive.
  const buildMenu = (): MenuEntry[] => {
    const items: MenuEntry[] = [];
    // Play leads only while the player is on; off, the whole scattered play surface goes quiet.
    if (playerEnabled) {
      items.push(
        {
          icon: <Play size={16} strokeWidth={1.8} />,
          label: t((d) => d.player.play),
          onSelect: playAlbum,
        },
        {
          icon: <ListStart size={16} strokeWidth={1.8} />,
          label: t((d) => d.player.playNext),
          onSelect: () => announceAfterBlock(playNext(tracks.map((track) => track.track_id), source)),
        },
        {
          icon: <ListEnd size={16} strokeWidth={1.8} />,
          label: t((d) => d.player.addToQueue),
          onSelect: () => addToQueue(tracks.map((track) => track.track_id), source),
        },
      );
    }
    if (!single && onOpenFull) {
      items.push({
        icon: <Maximize2 size={16} strokeWidth={1.8} />,
        label: t((d) => d.albums.open),
        onSelect: () => onOpenFull(album.id),
      });
    }
    items.push({
      icon: <Info size={16} strokeWidth={1.8} />,
      label: single ? t((d) => d.singles.details) : t((d) => d.albums.details),
      onSelect: () => onOpen(album.id),
    });
    if (organize) {
      items.push({
        icon: <Check size={16} strokeWidth={1.8} />,
        label: checked ? t((d) => d.common.deselect) : t((d) => d.common.select),
        onSelect: () => onToggleSelect(album.id, { meta: false, shift: false }),
      });
    }
    items.push({
      icon: <Download size={16} strokeWidth={1.8} />,
      label: single ? t((d) => d.singles.exportItem) : t((d) => d.albums.exportItem),
      onSelect: () => onExport(album.id),
    });
    if (stampFiles && tracks.length > 0) {
      items.push({
        icon: <Pencil size={16} strokeWidth={1.8} />,
        label: t((d) => d.fileWrites.entry.menuItem, { n: tracks.length }),
        onSelect: () => openStampSheet(albumsStampScope([album.id])),
      });
    }
    if (onAddToPlaylist) {
      items.push(
        { separator: true },
        {
          icon: <ListPlus size={16} strokeWidth={1.8} />,
          label: single ? t((d) => d.playlists.addTo) : t((d) => d.playlists.addAlbumTo),
          disabled: addGate.blocked,
          tooltip: addGate.tip,
          // An album goes in as one entry; a single stays a track.
          onSelect: () =>
            onAddToPlaylist(
              single
                ? { kind: "tracks", trackIds: tracks.map((track) => track.track_id) }
                : { kind: "albums", albumIds: [album.id] },
            ),
        },
      );
    }
    // An album is one item; a single is its member track. A single with no member has nothing to pin.
    const pinPicks: PinPick[] = single
      ? tracks.slice(0, 1).map((track) => ({ kind: "track", id: track.track_id }))
      : [{ kind: "album", id: album.id }];
    if (pinPicks.length > 0) {
      if (!onAddToPlaylist) items.push({ separator: true });
      items.push(pinEntry(pinPicks, album.title ?? t((d) => d.albums.untitled)));
    }
    items.push({ separator: true }, coverMenuItem(albumPickerTarget(album, t((d) => d.albums.untitled)), t));
    const visualizer = playerEnabled ? visualizerMenuItem({ album: album.id }, t) : null;
    if (visualizer) items.push(visualizer);
    items.push(
      { separator: true },
      {
        icon: <Trash2 size={16} strokeWidth={1.8} />,
        label: single ? t((d) => d.singles.remove) : t((d) => d.albums.delete),
        style: "destructive",
        disabled: deleteGate.blocked,
        tooltip: deleteGate.tip,
        onSelect: () => {
          setInPlaylists(
            single ? 0 : playlistsHoldingAlbum(usePlaylistsStore.getState().albumEntries, album.id),
          );
          setConfirmDelete(true);
        },
      },
    );
    return items;
  };

  return (
    <button
      type="button"
      className={`${styles.card} ${selected ? styles.selected : ""} ${checked ? styles.checked : ""} ${selecting ? styles.picking : ""} ${landed ? styles.landed : ""}`}
      data-album-id={album.id}
      tabIndex={tabIndex}
      aria-pressed={checked || selected}
      onClick={handleClick}
      onContextMenu={menu.onContextMenu}
    >
      <div className={styles.frame}>
        <Cover src={src} interactive alt="" />
        {src == null && loading ? (
          <span className={styles.loading} aria-hidden="true">
            <StaffSpinner />
          </span>
        ) : null}
        {missing > 0 ? (
          <CoverBadge
            tone="warn"
            label={t((d) => d.albums.tracksMissing, { n: missing })}
            onClick={listedGone > 0 ? () => openGone({ kind: "album", albumId: album.id }) : undefined}
          />
        ) : null}
        {/* The play affordance: a disc centered on the cover, fading in on hover. Its own click target -
         * it plays the album and stops the card's open underneath. The context-menu Play is the
         * accessible route, so this stays mouse-only. Gone while the player is off. */}
        {playerEnabled ? (
          <span
            className={styles.play}
            aria-hidden="true"
            onClick={(event) => {
              event.stopPropagation();
              playAlbum();
            }}
          >
            <Play size={20} strokeWidth={2} fill="currentColor" />
          </span>
        ) : null}
        {/* The select affordance: an empty ring that fades in on hover, filling to the accent check once
         * picked. Its own click target - a plain click toggles this tile, stopping the card's open. */}
        {organize ? (
          <span
            className={styles.pick}
            aria-hidden="true"
            onClick={(event) => {
              event.stopPropagation();
              onToggleSelect(album.id, { meta: false, shift: false });
            }}
          >
            {checked ? <Check size={14} strokeWidth={3} /> : null}
          </span>
        ) : null}
      </div>
      <CardMeta
        title={album.title ?? t((d) => d.albums.untitled)}
        secondary={album.album_artist ?? ""}
        sub={subLine(album, lead)}
      />

      <ContextMenu
        open={menu.open}
        x={menu.x}
        y={menu.y}
        onClose={menu.close}
        items={buildMenu()}
        ariaLabel={album.title ?? t((d) => d.albums.untitled)}
      />

      <AlbumDeleteConfirm
        open={confirmDelete}
        single={single}
        bulk={false}
        count={1}
        inPlaylists={inPlaylists}
        onConfirm={() => void deleteAlbum(album.id)}
        onClose={() => setConfirmDelete(false)}
      />
    </button>
  );
});
