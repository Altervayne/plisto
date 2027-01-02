// -- Framework Imports --
import { useEffect, useMemo, useState } from "react";
import type { RefObject } from "react";

// -- Library Imports --
import {
  DndContext,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";

// -- Icon Imports --
import { ListEnd, ListStart, Play, X } from "lucide-react";

// -- Component Imports --
import { PlaylistRows } from "./PlaylistRows";
import { PlaylistTrackRow } from "./PlaylistTrackRow";
import { PlaylistAlbumRow } from "./PlaylistAlbumRow";
import { reportPlaylistFailure } from "./reportPlaylistFailure";

// -- State Imports --
import {
  usePlaylist,
  useRemovePlaylistSlots,
  useReorderPlaylist,
  useSetEntryKeepOrder,
  useUnpackAlbumEntry,
} from "../../state/playlists/store";
import { usePlaylistExpansion } from "../../state/playlists/expansion";
import { usePlayerActions, usePlayerEnabled } from "../../state/player/store";
import { useAlbumIndex } from "../../state/organize/store";
import { announceAfterBlock, unpacked } from "../../state/player/queueToast";

// -- Utils Imports --
import { reorderSlots } from "./playlistOrder";
import { entryQueue } from "./albumEntryPlay";
import { ratingMenuEntries } from "../rating/ratingMenuEntries";
import { visualizerMenuItem } from "../player/visualizers/contextPicker/visualizerMenuItem";
import { usePinMenuEntry } from "../home/pinned/pinMenuEntry";
import { coverMenuItem } from "../covers/coverMenuItem";
import { albumPickerTarget } from "../covers/coverTargets";

// -- Type Imports --
import type { MenuEntry } from "../common/ContextMenu";
import type { PlaybackSource, PlaylistTrackRow as PlaylistSlot } from "../../types";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./PlaylistTrackList.module.css";

// How long a new row stays marked, past its fade-in.
const ARRIVE_MS = 400;

const NONE: ReadonlySet<number> = new Set();

/**
 * The playlist's rows as one flat sortable list, track slots and album entries together, keyed by slot id
 * - a repeated track carries a distinct slot, so each copy reorders and removes on its own, and an album
 * entry drags as one item. One context spans the whole list; a drop resolves against live row geometry,
 * then the store optimistically renumbers positions so the drag never flickers. A play starts at the
 * row's index in the expansion, so an album entry's members are in the queue before and after it. Passing
 * `onOpenSlot` puts the track rows in browse mode: a row click opens the track peek, and `openSlotId`
 * marks the peeked one. An album row unfolds instead; the peek is for tracks only.
 * Only the rows near the view are mounted, so what must outlive a row's scroll (which albums are unfolded,
 * which rows are new) is held here.
 */
export function PlaylistTrackList({
  playlistId,
  scrollRef,
  onOpenSlot,
  openSlotId,
  onOpenAlbum,
}: {
  playlistId: number;
  scrollRef: RefObject<HTMLDivElement | null>;
  onOpenSlot: (slotId: number) => void;
  openSlotId: number | null;
  onOpenAlbum: (albumId: number) => void;
}) {
  const { entries, ids: queueIds, blocks, ready } = usePlaylistExpansion(playlistId);
  const playlist = usePlaylist(playlistId);
  const reorder = useReorderPlaylist();
  const removeSlots = useRemovePlaylistSlots();
  const setKeepOrder = useSetEntryKeepOrder();
  const unpack = useUnpackAlbumEntry();
  const { play, addToQueue, playNext } = usePlayerActions();
  const playerEnabled = usePlayerEnabled();
  const pinEntry = usePinMenuEntry();
  const albumIndex = useAlbumIndex();
  const t = useT();

  // Every play from this list is tagged with the playlist as its source, for the "playing from" line.
  const source: PlaybackSource = {
    kind: "playlist",
    id: playlistId,
    label: playlist?.name ?? t((d) => d.playlists.untitled),
  };

  // A few px of travel arms a drag, so a click that lands on the handle before pressing the row opens
  // the peek rather than jittering into a reorder. Keyboard sensor drives the accessible reorder.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const slotIds = useMemo(() => entries.map((entry) => entry.id), [entries]);

  const [draggedId, setDraggedId] = useState<number | null>(null);
  const [unfolded, setUnfolded] = useState<ReadonlySet<number>>(NONE);
  const toggle = (slotId: number) =>
    setUnfolded((was) => {
      const next = new Set(was);
      if (!next.delete(slotId)) next.add(slotId);
      return next;
    });

  // The slots the last change brought in, every one of them on the first render.
  const [listed, setListed] = useState<{ ids: number[]; arrived: ReadonlySet<number> }>(() => ({
    ids: slotIds,
    arrived: new Set(slotIds),
  }));
  if (listed.ids !== slotIds) {
    const before = new Set(listed.ids);
    setListed({ ids: slotIds, arrived: new Set(slotIds.filter((id) => !before.has(id))) });
  }
  useEffect(() => {
    if (listed.arrived.size === 0) return;
    const timer = window.setTimeout(() => setListed((was) => ({ ...was, arrived: NONE })), ARRIVE_MS);
    return () => window.clearTimeout(timer);
  }, [listed.arrived]);

  if (entries.length === 0) {
    return <p className={styles.empty}>{t((d) => d.playlists.noTracks)}</p>;
  }

  // The row's right-click menu: Play (the keyboard route the hover triangle cannot be) over Remove.
  // A gone source greys Play out with the reason. Play rides only while the player is on; Remove is
  // not a play affordance, so it stays either way and the menu never empties.
  const buildMenu = (slot: PlaylistSlot, first: number): MenuEntry[] => {
    const unplayable = slot.missing_at != null;
    // Its own group after the play rows: Set album cover for a track filed into an album, Visualizer only
    // while the player is on.
    const album = albumIndex.get(slot.track_id);
    const visualizerItem = playerEnabled ? visualizerMenuItem({ track: slot.track_id }, t) : null;
    const visualizerGroup: MenuEntry[] = [
      { separator: true },
      ...(album ? [coverMenuItem(albumPickerTarget(album, t((d) => d.albums.untitled)), t, album.kind === "album")] : []),
      ...(visualizerItem ? [visualizerItem] : []),
      ...(album || visualizerItem ? [{ separator: true as const }] : []),
    ];
    return [
      ...(playerEnabled
        ? [
            {
              icon: <Play size={16} strokeWidth={1.8} />,
              label: t((d) => d.player.play),
              onSelect: () => play(queueIds, first, source, blocks),
              disabled: unplayable || !ready,
              tooltip: unplayable ? t((d) => d.player.fileMissing) : undefined,
            } satisfies MenuEntry,
            {
              icon: <ListStart size={16} strokeWidth={1.8} />,
              label: t((d) => d.player.playNext),
              onSelect: () => announceAfterBlock(playNext([slot.track_id], source)),
              disabled: unplayable,
              tooltip: unplayable ? t((d) => d.player.fileMissing) : undefined,
            } satisfies MenuEntry,
            {
              icon: <ListEnd size={16} strokeWidth={1.8} />,
              label: t((d) => d.player.addToQueue),
              onSelect: () => addToQueue([slot.track_id], source),
              disabled: unplayable,
              tooltip: unplayable ? t((d) => d.player.fileMissing) : undefined,
            } satisfies MenuEntry,
          ]
        : []),
      ...ratingMenuEntries(t, slot.track_id, playerEnabled),
      ...visualizerGroup,
      pinEntry([{ kind: "track", id: slot.track_id }], slot.title ?? slot.filename),
      { separator: true },
      {
        icon: <X size={16} strokeWidth={1.8} />,
        label: t((d) => d.playlists.removeTrack),
        style: "destructive",
        onSelect: () => void removeSlots([slot.id]).catch(reportPlaylistFailure),
      },
    ];
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDraggedId(null);
    // A drop outside any target, or back onto the source, leaves the order untouched.
    if (!over || over.id === active.id) return;
    const movedId = Number(active.id);
    const overId = Number(over.id);
    if (!slotIds.includes(overId)) return;
    reorder(playlistId, reorderSlots(slotIds, movedId, overId));
  };

  return (
    <DndContext
      sensors={sensors}
      // Resolve drops against live row geometry, never a drag-start snapshot: an optimistic reorder
      // renumbers and remounts the rows mid-interaction.
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      onDragStart={({ active }) => setDraggedId(Number(active.id))}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDraggedId(null)}
    >
      <SortableContext items={slotIds} strategy={verticalListSortingStrategy}>
        <PlaylistRows
          entries={entries}
          scrollRef={scrollRef}
          draggedId={draggedId}
          renderRow={(entry, i) =>
            entry.kind === "track" ? (
              <PlaylistTrackRow
                slot={entry.slot}
                displayNo={i + 1}
                peeked={entry.id === openSlotId}
                arriving={listed.arrived.has(entry.id)}
                onOpen={() => onOpenSlot(entry.id)}
                onRemove={() => void removeSlots([entry.id]).catch(reportPlaylistFailure)}
                onPlay={
                  playerEnabled && ready ? () => play(queueIds, entry.first, source, blocks) : undefined
                }
                buildMenu={() => buildMenu(entry.slot, entry.first)}
              />
            ) : (
              <PlaylistAlbumRow
                entry={entry}
                displayNo={i + 1}
                open={unfolded.has(entry.id)}
                onToggle={() => toggle(entry.id)}
                arriving={listed.arrived.has(entry.id)}
                ready={ready}
                playerEnabled={playerEnabled}
                onPlayFrom={(member) => play(queueIds, entry.first + member, source, blocks)}
                onPlayNext={() => {
                  const queue = entryQueue(entry);
                  announceAfterBlock(playNext(queue.ids, source, queue.blocks));
                }}
                onAddToQueue={() => {
                  const queue = entryQueue(entry);
                  addToQueue(queue.ids, source, queue.blocks);
                }}
                onOpenAlbum={() => onOpenAlbum(entry.entry.album_id)}
                onSetKeep={(keep) => void setKeepOrder(entry.id, keep).catch(reportPlaylistFailure)}
                onUnpack={() => {
                  const count = entry.members.length;
                  // The pill only follows a write that went through.
                  void unpack(entry.id)
                    .then(() => {
                      if (count > 0) unpacked(count);
                    })
                    .catch(reportPlaylistFailure);
                }}
                onRemove={() => void removeSlots([entry.id]).catch(reportPlaylistFailure)}
              />
            )
          }
        />
      </SortableContext>
    </DndContext>
  );
}
