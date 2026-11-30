// -- Framework Imports --
import { useRef } from "react";
import type { CSSProperties } from "react";

// -- Component Imports --
import { QuietButton } from "../common/QuietButton";
import { Tooltip } from "../common/Tooltip";
import { ExportNote } from "./ExportNote";
import { PreviewLines } from "./PreviewLines";
import { TwinCopy } from "./TwinCopy";

// -- Icon Imports --
import { Check, Merge } from "lucide-react";

// -- Hook Imports --
import { useSeen } from "./useMergePreview";

// -- Utils Imports --
import { describeTwin, differingFacts } from "./twinFacts";
import { reasonText, refusalReason, requestFor } from "./reviewModel";

// -- Type Imports --
import type { TwinGroup } from "../../state/albumTwins/findAlbumTwins";
import type { WriteGate } from "../organize/useWriteGate";
import type { NoteBatcher } from "./noteBatcher";
import type { AlbumMergeKeeperPreview, AlbumRow, AlbumTrackRow } from "../../types";

// -- i18n Imports --
import { useLocale, useT } from "../../i18n";

// -- Style Imports --
import styles from "./TwinGroupCard.module.css";

const NO_MEMBERS: AlbumTrackRow[] = [];

/**
 * One group of same-named albums: the tick for Merge all, the names and the reason chip, the albums side
 * by side with the keeper pick, what the merge will do, the export note, then Merge into and Not the same
 * album. Picked by hand, the card has no tick, no reason and no dismiss. Merge waits on the gate and on a
 * running merge; the tick, the keeper pick and the dismiss never do.
 */
export function TwinGroupCard({
  group,
  albums,
  members,
  manual,
  keeperId,
  preview,
  playlistName,
  notes,
  ticked,
  gate,
  busy,
  onKeep,
  onTick,
  onMerge,
  onDismiss,
}: {
  group: TwinGroup;
  albums: Map<number, AlbumRow>;
  members: Map<number, AlbumTrackRow[]>;
  manual: boolean;
  keeperId: number;
  preview: AlbumMergeKeeperPreview | null;
  playlistName: (playlistId: number) => string;
  notes: NoteBatcher;
  ticked: boolean;
  gate: WriteGate;
  busy: boolean;
  onKeep: (albumId: number) => void;
  onTick: (on: boolean) => void;
  onMerge: () => void;
  onDismiss: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const untitled = t((d) => d.albums.untitled);
  const rows = group.albumIds.map((id) => albums.get(id)).filter((a): a is AlbumRow => a != null);
  const facts = rows.map((a) => describeTwin(a, members.get(a.id) ?? NO_MEMBERS, untitled, t, locale));
  const differing = differingFacts(facts);
  const keeper = albums.get(keeperId);
  const keeperTitle = keeper?.title ?? untitled;
  const keeperArtist = keeper?.album_artist?.trim() ? keeper.album_artist : null;
  const request = requestFor(group, keeperId);
  const cardRef = useRef<HTMLElement | null>(null);
  const seen = useSeen(cardRef);
  const refusal = preview?.refusal ? refusalReason(preview.refusal, untitled, t) : null;
  const names = {
    keeperTitle,
    albumTitle: (id: number) => albums.get(id)?.title ?? untitled,
    playlistName,
  };

  const label = t((d) => d.albumTwins.mergeInto, { title: keeperTitle });
  const merge = (
    <button type="button" className={styles.merge} disabled={gate.blocked || busy} onClick={onMerge}>
      <Merge size={15} strokeWidth={1.8} aria-hidden="true" />
      {label}
    </button>
  );

  return (
    <section ref={cardRef} className={styles.card} aria-label={keeperTitle}>
      <div className={styles.head}>
        {manual ? null : (
          <button
            type="button"
            className={ticked ? `${styles.tick} ${styles.tickOn}` : styles.tick}
            role="checkbox"
            aria-checked={ticked}
            aria-label={t((d) => d.albumTwins.includeInMergeAll)}
            onClick={() => onTick(!ticked)}
          >
            <Check size={12} strokeWidth={3} aria-hidden="true" />
          </button>
        )}
        <div className={styles.names}>
          <span className={styles.title}>{keeperTitle}</span>
          <span className={keeperArtist ? styles.artist : `${styles.artist} ${styles.noArtist}`}>
            {keeperArtist ?? t((d) => d.albumTwins.noArtist)}
          </span>
        </div>
        {manual ? null : <span className={styles.reason}>{reasonText(group, albums, t)}</span>}
      </div>

      <div className={styles.copies} style={{ "--copy-cols": Math.min(facts.length, 3) } as CSSProperties}>
        {facts.map((f) => (
          <TwinCopy
            key={f.albumId}
            facts={f}
            differing={differing}
            showArtist={manual || differing.has("artist")}
            older={f.albumId === group.albumIds[0]}
            keeper={f.albumId === keeperId}
            onKeep={() => onKeep(f.albumId)}
          />
        ))}
      </div>

      <PreviewLines plan={preview?.plan ?? null} refusal={refusal} names={names} />
      <ExportNote notes={notes} groupKey={group.key} request={request} keeperTitle={keeperTitle} seen={seen} />

      <div className={styles.actions}>
        {gate.tip ? (
          <Tooltip label={gate.tip}>
            <span className={styles.tipWrap} tabIndex={0}>
              {merge}
            </span>
          </Tooltip>
        ) : (
          merge
        )}
        {manual ? null : (
          <QuietButton onClick={onDismiss}>{t((d) => d.albumTwins.notSame)}</QuietButton>
        )}
      </div>
    </section>
  );
}
