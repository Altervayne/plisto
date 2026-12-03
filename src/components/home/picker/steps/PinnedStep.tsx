// -- Framework Imports --
import { useMemo, useState } from "react";

// -- Library Imports --
import { useShallow } from "zustand/react/shallow";

// -- Icon Imports --
import { ChevronLeft, Search } from "lucide-react";

// -- Component Imports --
import { PrimaryButton } from "../../../common/PrimaryButton";
import { QuietButton } from "../../../common/QuietButton";
import { Tooltip } from "../../../common/Tooltip";
import { PIN_NAME_MAX } from "../../pinned/PinRename";
import { PlaylistThumb } from "../../pinned/PlaylistThumb";

// -- Unit Imports --
import { capName, playlistEntryCounts } from "../../pinned/pinItems";
import { entriesLine } from "../../pinned/playlistLine";
import { pinBoxId } from "../../pinned/reconcile";
import { searchFold } from "../../../../lib/fold";

// -- State Imports --
import { announceCopied } from "../../../../state/pins/actions";
import { usePinsStore } from "../../../../state/pins/store";
import { usePlaylists, usePlaylistsStore } from "../../../../state/playlists/store";
import { useAppMode } from "../../../../state/player/store";

// -- Type Imports --
import type { PickerStepProps } from "../pickerSteps";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./PinnedStep.module.css";
import list from "../../pinned/PinList.module.css";

/**
 * Pinned's second step: a name and how the box starts, empty or copied once from a playlist. The name
 * is capped and must not be empty; from a playlist it defaults to the playlist's own until typed over.
 * An empty playlist is listed and cannot be picked. Add box creates the row, then lands the instance.
 */
export function PinnedStep({ onBack, onAdd }: PickerStepProps) {
  const t = useT();
  const mode = useAppMode();
  const playlists = usePlaylists();
  const slots = usePlaylistsStore(useShallow((s) => s.tracks));
  const entries = usePlaylistsStore(useShallow((s) => s.albumEntries));
  const [from, setFrom] = useState<"empty" | "playlist">("empty");
  const [typed, setTyped] = useState<string | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);

  const untitled = t((d) => d.playlists.untitled);
  const nameOf = (id: number) => playlists.find((p) => p.id === id)?.name ?? untitled;
  const playlistName = from === "playlist" && picked != null ? nameOf(picked) : "";
  const name = capName(typed ?? playlistName, PIN_NAME_MAX);
  const pickedCounts = picked != null ? playlistEntryCounts(picked, slots, entries) : null;
  const ready = name.trim() !== "" && (from === "empty" || picked != null);

  const q = searchFold(filter);
  const shown = useMemo(
    () => playlists.filter((p) => !q || searchFold(p.name ?? untitled).includes(q)),
    [playlists, q, untitled],
  );

  const create = async () => {
    if (!ready || busy) return;
    setBusy(true);
    try {
      const store = usePinsStore.getState();
      const label = name.trim();
      const row =
        from === "playlist" && picked != null
          ? await store.createFromPlaylist(label, mode, picked)
          : await store.create(label, mode);
      // The count is what the table holds after the copy: repeats in the playlist were skipped.
      if (from === "playlist" && picked != null) {
        const copied = usePinsStore.getState().items.filter((item) => item.pin_id === row.id).length;
        announceCopied(copied, nameOf(picked));
      }
      onAdd({ id: pinBoxId(row.id) });
    } catch {
      setBusy(false);
    }
  };

  const choice = (kind: "empty" | "playlist", title: string, line: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={from === kind}
      className={`${styles.choice} ${from === kind ? styles.on : ""}`}
      onClick={() => setFrom(kind)}
    >
      <span className={`${styles.radio} ${from === kind ? styles.radioOn : ""}`} aria-hidden="true" />
      <span className={styles.choiceText}>
        <b>{title}</b>
        <span>{line}</span>
      </span>
    </button>
  );

  return (
    <div className={styles.form}>
      <button type="button" className={styles.back} aria-label={t((d) => d.home.picker.backLabel)} onClick={onBack}>
        <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
        {t((d) => d.home.picker.back)}
      </button>
      <h3 className={styles.heading}>{t((d) => d.home.pinned.newTitle)}</h3>

      <label className={styles.field}>
        {t((d) => d.home.pinned.name)}
        <input
          type="text"
          value={name}
          autoFocus
          placeholder={t((d) =>
            from === "playlist" ? d.home.pinned.namePlaceholderPlaylist : d.home.pinned.namePlaceholder,
          )}
          aria-label={t((d) => d.home.pinned.nameField)}
          onChange={(event) => setTyped(capName(event.target.value, PIN_NAME_MAX))}
          onKeyDown={(event) => {
            if (event.key === "Enter") void create();
          }}
        />
      </label>

      <div className={styles.choices} role="radiogroup" aria-label={t((d) => d.home.pinned.startLabel)}>
        {choice("empty", t((d) => d.home.pinned.startEmpty), t((d) => d.home.pinned.startEmptyLine))}
        {choice("playlist", t((d) => d.home.pinned.startPlaylist), t((d) => d.home.pinned.startPlaylistLine))}
      </div>

      {from === "playlist" ? (
        <div className={styles.pick}>
          <label className={list.search}>
            <Search size={15} strokeWidth={2} aria-hidden="true" />
            <input
              type="text"
              value={filter}
              placeholder={t((d) => d.home.pinned.filterPlaylists)}
              aria-label={t((d) => d.home.pinned.filterPlaylists)}
              onChange={(event) => setFilter(event.target.value)}
            />
          </label>
          <div className={styles.playlists} role="radiogroup" aria-label={t((d) => d.home.pinned.playlistLabel)}>
            {shown.map((playlist) => {
              const counts = playlistEntryCounts(playlist.id, slots, entries);
              const empty = counts.items === 0;
              const on = picked === playlist.id;
              const label = playlist.name ?? untitled;
              const row = (
                <button
                  type="button"
                  role="radio"
                  aria-checked={on}
                  aria-disabled={empty ? true : undefined}
                  className={`${styles.prow} ${on ? styles.on : ""}`}
                  data-empty={empty ? "" : undefined}
                  onClick={() => {
                    if (!empty) setPicked(playlist.id);
                  }}
                >
                  <PlaylistThumb playlistId={playlist.id} />
                  <span className={styles.ptext}>
                    <span className={list.name}>{label}</span>
                    <span className={list.meta}>{entriesLine(counts, t)}</span>
                  </span>
                  {empty ? (
                    <span className={list.tag}>{t((d) => d.home.pinned.playlistEmpty)}</span>
                  ) : (
                    <span className={`${styles.radio} ${on ? styles.radioOn : ""}`} aria-hidden="true" />
                  )}
                </button>
              );
              return empty ? (
                <Tooltip key={playlist.id} label={t((d) => d.home.pinned.playlistEmptyTip, { playlist: label })}>
                  {row}
                </Tooltip>
              ) : (
                <div key={playlist.id}>{row}</div>
              );
            })}
          </div>
          {pickedCounts && picked != null ? (
            <p className={styles.note}>
              {t((d) => d.home.pinned.copyNote, {
                n: pickedCounts.items,
                entries: entriesLine(pickedCounts, t),
                playlist: nameOf(picked),
              })}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className={styles.buttons}>
        <QuietButton onClick={onBack}>{t((d) => d.common.cancel)}</QuietButton>
        <PrimaryButton disabled={!ready || busy} onClick={() => void create()}>
          {t((d) => d.home.addBox)}
        </PrimaryButton>
      </div>
    </div>
  );
}
