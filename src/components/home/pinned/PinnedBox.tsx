// -- Framework Imports --
import { useCallback, useRef, useState } from "react";

// -- Icon Imports --
import { Plus } from "lucide-react";

// -- Component Imports --
import { ItemsBox } from "../items/ItemsBox";
import { PinAddPopover } from "./PinAddPopover";
import { PinEditStrip } from "./PinEditStrip";
import { PinFromPlaylist } from "./PinFromPlaylist";
import { PinnedHead } from "./PinnedHead";

// -- Unit Imports --
import { featureLine } from "../items/homeItem";
import { drawnLayout } from "../items/itemFit";
import { pinCounts, playableTrackIds } from "./pinItems";
import { pinIdOf } from "./reconcile";
import { shuffleStartIndex } from "../../../state/ratings/favourites";

// -- Hook Imports --
import { useRequestPinRemoval } from "./pinRemoval";
import { usePinEntries, usePinLookup } from "./usePinEntries";

// -- State Imports --
import { usePlayerActions, usePlayerEnabled } from "../../../state/player/store";
import { usePin, usePinsStore } from "../../../state/pins/store";

// -- Type Imports --
import type { HomeBoxProps } from "../boxRegistry";
import type { HomeItem } from "../items/homeItem";
import type { PinRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import home from "../HomeBox.module.css";
import styles from "./Pinned.module.css";

/** Which popover hangs from which control. */
interface Hung {
  kind: "add" | "playlist";
  anchor: HTMLElement;
}

/**
 * A user's own box: a name and the tracks, albums and singles they put in it, in their order. The items
 * draw in the shared list layouts and scroll rather than cap by size. The head carries Add and a menu
 * (add, add from a playlist, edit items, rename, play all, shuffle all, remove); Edit items swaps the
 * body for one sortable strip. The picker's stand-in id draws the first existing box, else an empty one.
 */
export function PinnedBox({ onNavigate, box }: HomeBoxProps) {
  const t = useT();
  const standIn = box.id === box.type;
  const firstId = usePinsStore((s) => s.pins[0]?.id ?? null);
  const pinId = pinIdOf(box.id) ?? (standIn ? firstId : null);
  const stored = usePin(pinId);
  const entries = usePinEntries(pinId);
  const plays = usePlayerEnabled();
  const player = usePlayerActions();
  const requestRemoval = useRequestPinRemoval();

  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [hung, setHung] = useState<Hung | null>(null);
  const addRef = useRef<HTMLButtonElement | null>(null);
  const fallback = useCallback(() => addRef.current, []);
  const lookup = usePinLookup();

  const pin: PinRow | null =
    stored ??
    (standIn ? { id: -1, label: t((d) => d.home.pinnedLabel), mode: "both", created_at: 0, updated_at: 0 } : null);
  // A box not loaded yet, or gone, draws nothing; layout reconciliation settles which.
  if (!pin) return null;

  const items = entries.map((entry) => entry.item);
  const { total, gone } = pinCounts(entries);
  const countText =
    total === 0
      ? ""
      : gone === total
        ? t((d) => d.home.pinned.goneCount, { n: gone })
        : t((d) => d.home.pinned.count, { n: total });
  const playable = playableTrackIds(items, lookup);

  const hang = (kind: Hung["kind"], anchor: HTMLElement) =>
    setHung((prev) => (prev?.kind === kind && prev.anchor === anchor ? null : { kind, anchor }));
  const source = { kind: "single" as const, id: playable[0] ?? -1, label: pin.label };
  const from = { kind: "pinned" as const, id: pin.id };

  const head = (
    <PinnedHead
      label={pin.label}
      countText={countText}
      editing={editing}
      renaming={renaming}
      note={note}
      plays={plays}
      empty={total === 0}
      playable={playable.length > 0}
      addRef={addRef}
      actions={{
        onAdd: (anchor) => hang("add", anchor),
        onAddFromPlaylist: (anchor) => hang("playlist", anchor),
        onEdit: () => setEditing(true),
        onRename: () => setRenaming(true),
        onPlayAll: () => player.play(playable, 0, source, undefined, from),
        onShuffleAll: () => {
          player.setShuffle(true);
          player.play(playable, shuffleStartIndex(playable.length), source, undefined, from);
        },
        onRemove: () => requestRemoval(pin.id),
        onDone: () => {
          setEditing(false);
          setNote(null);
          setHung(null);
        },
      }}
      onRenamed={(name) => {
        setRenaming(false);
        void usePinsStore.getState().rename(pin.id, name).catch(() => usePinsStore.getState().load());
      }}
      onRenameEnd={() => setRenaming(false)}
    />
  );

  const popover = hung ? (
    hung.kind === "add" ? (
      <PinAddPopover pin={pin} anchor={hung.anchor} fallback={fallback} onClose={() => setHung(null)} />
    ) : (
      <PinFromPlaylist pin={pin} anchor={hung.anchor} fallback={fallback} onClose={() => setHung(null)} />
    )
  ) : null;

  if (editing && total > 0) {
    return (
      <div className={home.preview}>
        {head}
        <div className={styles.editBody}>
          <PinEditStrip pin={pin} entries={entries} onNote={setNote} />
        </div>
        {popover}
      </div>
    );
  }

  const empty = (
    <div className={styles.empty}>
      <div className={styles.slots} aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <div className={styles.emptyRow}>
        <span className={styles.invite}>{t((d) => d.home.pinned.empty)}</span>
        <button
          type="button"
          className={styles.emptyAdd}
          data-arrange-hidden=""
          onClick={(event) => hang("add", event.currentTarget)}
        >
          <Plus size={14} strokeWidth={2} aria-hidden="true" />
          {t((d) => d.home.pinned.emptyAdd)}
        </button>
      </div>
    </div>
  );

  // A container leads with its kind and size; a track with the album it is from.
  const context = (item: HomeItem) =>
    item.kind === "track" && item.album ? t((d) => d.home.item.fromAlbum, { album: item.album }) : featureLine(item, t);

  return (
    <>
      <ItemsBox
        label={pin.label}
        head={head}
        empty={empty}
        items={items}
        layout={drawnLayout("pinned", box.layout) ?? "feature"}
        size={box.size}
        overflow="scroll"
        invite={t((d) => d.home.pinned.empty)}
        context={context}
        onNavigate={onNavigate}
      />
      {popover}
    </>
  );
}
