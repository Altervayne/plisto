// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";

// -- Library Imports --
import { useShallow } from "zustand/react/shallow";

// -- Icon Imports --
import { Plus, Search } from "lucide-react";

// -- Component Imports --
import { PinPopover } from "./PinPopover";
import { PlaylistThumb } from "./PlaylistThumb";

// -- Unit Imports --
import { playlistEntryCounts, playlistOverlap } from "./pinItems";
import { entriesLine } from "./playlistLine";
import { searchFold } from "../../../lib/fold";

// -- State Imports --
import { addPlaylistToPin } from "../../../state/pins/actions";
import { usePinItems } from "../../../state/pins/store";
import { usePlaylists, usePlaylistsStore } from "../../../state/playlists/store";

// -- Type Imports --
import type { PinRow } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./PinList.module.css";

const WIDTH = 380;

/**
 * The playlists a box can take in, in Edit items: one row each with an Add, the entries it holds and how
 * many of them the box already has. Add appends the rest at the end in the playlist's order; a playlist
 * with nothing in it lists as Empty and cannot be added.
 */
export function PinFromPlaylist({
  pin,
  anchor,
  fallback,
  onClose,
}: {
  pin: PinRow;
  anchor: HTMLElement;
  fallback: () => HTMLElement | null;
  onClose: () => void;
}) {
  const t = useT();
  const playlists = usePlaylists();
  const slots = usePlaylistsStore(useShallow((s) => s.tracks));
  const entries = usePlaylistsStore(useShallow((s) => s.albumEntries));
  const rows = usePinItems(pin.id);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const field = useRef<HTMLInputElement | null>(null);

  useEffect(() => field.current?.focus(), []);

  const untitled = t((d) => d.playlists.untitled);
  const q = searchFold(filter);
  const shown = useMemo(
    () => playlists.filter((p) => !q || searchFold(p.name ?? untitled).includes(q)),
    [playlists, q, untitled],
  );

  const add = async (playlistId: number, name: string) => {
    if (busy != null) return;
    setBusy(playlistId);
    try {
      await addPlaylistToPin(pin, playlistId, name);
    } finally {
      setBusy(null);
    }
  };

  return (
    <PinPopover
      anchor={anchor}
      fallback={fallback}
      ariaLabel={t((d) => d.home.pinned.fromPlaylist)}
      width={WIDTH}
      onClose={onClose}
    >
      {() => (
        <div className={styles.add}>
          <label className={styles.search}>
            <Search size={15} strokeWidth={2} aria-hidden="true" />
            <input
              ref={field}
              type="text"
              value={filter}
              placeholder={t((d) => d.home.pinned.filterPlaylists)}
              aria-label={t((d) => d.home.pinned.filterPlaylists)}
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
          <div className={styles.body}>
            <div className={styles.list}>
              {shown.map((playlist) => {
                const name = playlist.name ?? untitled;
                const counts = playlistEntryCounts(playlist.id, slots, entries);
                const empty = counts.items === 0;
                const already = playlistOverlap(playlist.id, slots, entries, rows);
                const line = empty
                  ? entriesLine(counts, t)
                  : [
                      entriesLine(counts, t),
                      already > 0 ? t((d) => d.home.pinned.alreadyIn, { n: already, box: pin.label }) : "",
                    ]
                      .filter(Boolean)
                      .join(" \u00b7 ");
                return (
                  <div key={playlist.id} className={styles.row} data-empty={empty ? "" : undefined}>
                    <PlaylistThumb playlistId={playlist.id} />
                    <span className={styles.text}>
                      <span className={styles.name}>{name}</span>
                      <span className={styles.meta}>{line}</span>
                    </span>
                    {empty ? (
                      <span className={styles.tag}>{t((d) => d.home.pinned.playlistEmpty)}</span>
                    ) : (
                      <button
                        type="button"
                        className={styles.toggle}
                        aria-label={t((d) => d.home.pinned.addLabel, { title: name })}
                        onClick={() => void add(playlist.id, name)}
                      >
                        <Plus size={12} strokeWidth={2.4} aria-hidden="true" />
                        {t((d) => d.home.pinned.addItem)}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <div className={styles.foot}>
            <span>{t((d) => d.home.pinned.addFromFoot, { box: pin.label })}</span>
          </div>
        </div>
      )}
    </PinPopover>
  );
}
