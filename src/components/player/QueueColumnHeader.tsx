// -- Framework Imports --
import type { ReactNode } from "react";

// -- Component Imports --
import { SegmentedControl } from "../common/SegmentedControl";
import { WindDownChip } from "./windDown/WindDownChip";

// -- State Imports --
import {
  useCurrentTrackId,
  useIsStream,
  usePlayerStore,
  useStreamPluginName,
} from "../../state/player/store";
import type { PlayerStore } from "../../state/player/store";
import { usePlayerColumn, useSetPlayerColumn } from "../../state/preferences/store";
import type { PlayerColumn } from "../../state/preferences/store";
import { useLyrics } from "../../state/player/useLyrics";

// -- Local Imports --
import { upNextCount } from "./queueRowState";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./QueueColumnHeader.module.css";

/** The tracks still ahead, a bare number so a position tick leaves it unchanged. */
export const selectUpNextCount = (s: PlayerStore): number =>
  upNextCount(s.queue.length, s.status.queue_index);

/**
 * The Player's right column header: the "Up next | Lyrics" switch, with the wind-down chip and the column's own
 * actions on the trailing edge. Lyrics is dimmed while a stream holds the seat, which keeps the column on Up next without
 * changing the remembered choice, and for a track with no lyrics; it stays live while they load, so the
 * switch does not flicker on a track change. Every read is a narrow selector, so the playhead moving never
 * re-renders it.
 */
export function QueueColumnHeader({ actions }: { actions?: ReactNode }) {
  const t = useT();
  const column = usePlayerColumn();
  const setColumn = useSetPlayerColumn();
  const isStream = useIsStream();
  const pluginName = useStreamPluginName();
  const ahead = usePlayerStore(selectUpNextCount);
  const lyrics = useLyrics(useCurrentTrackId());

  let hint: string | undefined;
  if (isStream) {
    hint = pluginName
      ? t((d) => d.player.lyrics.noLyricsFile, { name: pluginName })
      : t((d) => d.player.lyrics.streamNoLyrics);
  } else if (lyrics.shape === "none") {
    hint = t((d) => d.player.lyrics.noneTitle);
  }

  return (
    <div className={styles.header}>
      <div className={styles.switch}>
        <SegmentedControl<PlayerColumn>
          label={t((d) => d.player.lyrics.switchLabel)}
          value={isStream ? "next" : column}
          onChange={setColumn}
          segments={[
            { value: "next", label: t((d) => d.player.upNext), count: ahead },
            {
              value: "lyrics",
              label: t((d) => d.player.lyrics.tab),
              disabled: isStream || lyrics.shape === "none",
              hint,
            },
          ]}
        />
      </div>
      <div className={styles.actions}>
        <WindDownChip />
        {actions}
      </div>
    </div>
  );
}
