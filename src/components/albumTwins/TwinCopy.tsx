// -- Component Imports --
import { Cover } from "../common/Cover/Cover";

// -- Hook Imports --
import { useAlbumCover } from "../albums/useAlbumCover";

// -- Type Imports --
import type { TwinFact, TwinFacts } from "./twinFacts";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./TwinCopy.module.css";

/**
 * One album in a same-named group: its cover, facts, tags and first tracks, then the Keep radio. A fact
 * that differs across the group reads in full ink, a shared one stays dim. The kept album is ringed.
 */
export function TwinCopy({
  facts,
  differing,
  showArtist,
  older,
  keeper,
  onKeep,
}: {
  facts: TwinFacts;
  differing: Set<TwinFact>;
  showArtist: boolean;
  older: boolean;
  keeper: boolean;
  onKeep: () => void;
}) {
  const t = useT();
  const cover = useAlbumCover(facts.albumId);
  const line = (fact: TwinFact) => (
    <span className={differing.has(fact) ? `${styles.line} ${styles.differs}` : styles.line}>
      {facts.lines[fact]}
    </span>
  );

  return (
    <div className={keeper ? `${styles.copy} ${styles.keeper}` : styles.copy}>
      <div className={styles.top}>
        <div className={styles.thumb}>
          <Cover src={cover.src} />
        </div>
        <div className={styles.facts}>
          <span className={styles.title}>{facts.title}</span>
          {showArtist ? line("artist") : null}
          {line("tracks")}
          {line("year")}
          {line("genre")}
          {line("cover")}
          <span className={styles.line}>{facts.added}</span>
        </div>
      </div>

      {older || !keeper ? (
        <div className={styles.tags}>
          {older ? <span className={styles.tag}>{t((d) => d.albumTwins.olderAlbum)}</span> : null}
          {keeper ? null : <span className={styles.tag}>{t((d) => d.albumTwins.mergedIn)}</span>}
        </div>
      ) : null}

      {facts.peek.length > 0 ? (
        <div className={styles.tracks}>
          {facts.peek.map((track) => (
            <div key={track.id} className={styles.track}>
              <span className={styles.no}>{track.no}</span>
              <span className={styles.trackTitle}>{track.title}</span>
              <span className={styles.length}>{track.length}</span>
            </div>
          ))}
          {facts.more > 0 ? (
            <div className={styles.more}>{t((d) => d.albumTwins.more, { n: facts.more })}</div>
          ) : null}
        </div>
      ) : null}

      <button
        type="button"
        className={keeper ? `${styles.keep} ${styles.keepOn}` : styles.keep}
        role="radio"
        aria-checked={keeper}
        onClick={onKeep}
      >
        <span className={styles.radio} aria-hidden="true" />
        {keeper ? t((d) => d.albumTwins.kept) : t((d) => d.albumTwins.keep)}
      </button>
    </div>
  );
}
