// -- Framework Imports --
import type { ReactNode } from "react";

// -- Icon Imports --
import { Check, Info, Lock, Shield, TriangleAlert, Undo2, Unplug } from "lucide-react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";

// -- Type Imports --
import type { DraftOutcome, LyricsFailure } from "../../../state/lyrics/draft";

// -- i18n Imports --
import { useT } from "../../../i18n";
import type { Translate } from "../../../i18n";

// -- Style Imports --
import styles from "./EditorLines.module.css";

type Tone = "info" | "warn" | "good";

/** One state line: an icon, a bold title, an optional sentence, and its actions on the trailing end. */
function EdLine({
  tone,
  icon,
  title,
  text,
  children,
}: {
  tone: Tone;
  icon: ReactNode;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className={styles.line}>
      <span className={`${styles.glyph} ${styles[tone]}`} aria-hidden="true">
        {icon}
      </span>
      <span className={styles.text}>
        <b className={styles.title}>{title}</b>
        {text ? <span>{text}</span> : null}
      </span>
      {children ? <span className={styles.actions}>{children}</span> : null}
    </div>
  );
}

const ICON = { size: 16, strokeWidth: 1.8 } as const;

/** The title and sentence of a refused save. */
function refusalCopy(
  failure: LyricsFailure,
  t: Translate,
  name: string,
  folder: string | null,
): { title: string; text: string; icon: ReactNode } {
  const alert = <TriangleAlert {...ICON} />;
  switch (failure.kind) {
    case "offline":
      return {
        title: t((d) => d.lyricsEditor.offlineTitle),
        text: folder
          ? t((d) => d.lyricsEditor.offlineText, { folder })
          : t((d) => d.lyricsEditor.offlineTextBare),
        icon: <Unplug {...ICON} />,
      };
    case "denied":
      return {
        title: t((d) => d.lyricsEditor.deniedTitle, { name }),
        text: t((d) => d.lyricsEditor.deniedText),
        icon: <Lock {...ICON} />,
      };
    case "changed":
      return {
        title: t((d) => d.lyricsEditor.changedTitle, { name }),
        text: t((d) => d.lyricsEditor.changedText),
        icon: alert,
      };
    case "missing":
      return { title: t((d) => d.lyricsEditor.missingTitle), text: t((d) => d.lyricsEditor.missingText), icon: alert };
    case "busy":
    case "scan":
    case "fileWrite":
      return { title: t((d) => d.lyricsEditor.busyTitle), text: t((d) => d.lyricsEditor.busyText), icon: alert };
    case "locked":
    case "inUse":
      return { title: t((d) => d.lyricsEditor.lockedTitle), text: t((d) => d.lyricsEditor.lockedText), icon: alert };
    case "space":
      return { title: t((d) => d.lyricsEditor.spaceTitle), text: t((d) => d.lyricsEditor.spaceText), icon: alert };
    case "format":
    case "layout":
      return { title: t((d) => d.lyricsEditor.formatTitle), text: t((d) => d.lyricsEditor.formatText), icon: alert };
    case "refused":
      return { title: t((d) => d.lyricsEditor.refusedTitle), text: t((d) => d.lyricsEditor.refusedText), icon: alert };
    case "unavailable":
    case "off":
      return {
        title: t((d) => d.lyricsEditor.unavailableTitle),
        text: t((d) => d.lyricsEditor.unavailableText),
        icon: alert,
      };
    default:
      return {
        title: t((d) => d.lyricsEditor.otherTitle),
        text: failure.code
          ? t((d) => d.lyricsEditor.otherText, { code: failure.code })
          : t((d) => d.lyricsEditor.otherTextBare),
        icon: alert,
      };
  }
}

/** Why the file cannot be reached, which stands in for the text: an offline folder or a gone file. */
export type ReachLine = "offline" | "missing" | null;

/** What the chosen save target says about this file: it cannot hold lyrics, or only the .lrc is saved. */
export type RouteLine = "format" | "onlyLrc" | null;

/** The line for how the last save or undo went, or null. */
function outcomeLine(
  outcome: DraftOutcome | null,
  props: { name: string; fileName: string; folder: string | null; busy: boolean },
  acts: { onUndo: () => void; onAllow: () => void; onDismiss: () => void; onReload: () => void },
  t: Translate,
): ReactNode[] {
  const { name, fileName, folder, busy } = props;
  if (outcome?.kind === "saved") {
    const tagsOnly = outcome.wrote.length > 0 && !outcome.wrote.includes("sidecar");
    const alsoTags = outcome.wrote.includes("sidecar") && outcome.wrote.includes("tags");
    const savedText = outcome.reencoded
      ? t((d) => d.lyricsEditor.savedReencoded)
      : alsoTags
        ? t((d) => d.lyricsEditor.savedAlso)
        : t((d) => d.lyricsEditor.savedText);
    const lines: ReactNode[] = [
      <EdLine
        key="saved"
        tone="good"
        icon={<Check {...ICON} />}
        title={
          tagsOnly
            ? t((d) => d.lyricsEditor.savedInFile, { name: fileName })
            : t((d) => d.lyricsEditor.savedTitle, { name })
        }
        text={tagsOnly ? undefined : savedText}
      >
        <QuietButton disabled={busy} onClick={acts.onUndo}>
          <Undo2 size={14} strokeWidth={1.8} aria-hidden="true" />
          {t((d) => d.lyricsEditor.undo)}
        </QuietButton>
      </EdLine>,
    ];
    if (outcome.undoFailure) {
      lines.push(
        <EdLine
          key="undoFailure"
          tone="warn"
          icon={<TriangleAlert {...ICON} />}
          title={t((d) => d.lyricsEditor.undoRefusedTitle)}
          text={refusalCopy(outcome.undoFailure, t, name, folder).text}
        />,
      );
    }
    return lines;
  }
  if (outcome?.kind === "undone") {
    return [
      <EdLine
        key="undone"
        tone="good"
        icon={<Check {...ICON} />}
        title={t((d) => d.lyricsEditor.undoneTitle)}
        text={t((d) => d.lyricsEditor.undoneText)}
      />,
    ];
  }
  if (outcome?.kind === "optIn") {
    return [
      <EdLine
        key="optIn"
        tone="info"
        icon={<Shield {...ICON} />}
        title={t((d) => d.lyricsEditor.optInTitle)}
        text={t((d) => d.lyricsEditor.optInText)}
      >
        <QuietButton onClick={acts.onDismiss}>{t((d) => d.lyricsEditor.cancel)}</QuietButton>
        <PrimaryButton disabled={busy} onClick={acts.onAllow}>
          {t((d) => d.lyricsEditor.allowAndSave)}
        </PrimaryButton>
      </EdLine>,
    ];
  }
  if (outcome?.kind === "refused") {
    const copy = refusalCopy(outcome.failure, t, name, folder);
    return [
      <EdLine key="refused" tone="warn" icon={copy.icon} title={copy.title} text={copy.text}>
        {outcome.failure.kind === "changed" ? (
          <QuietButton onClick={acts.onReload}>{t((d) => d.lyricsEditor.reload)}</QuietButton>
        ) : null}
      </EdLine>,
    ];
  }
  if (outcome?.kind === "undoRefused") {
    return [
      <EdLine
        key="undoRefused"
        tone="warn"
        icon={<TriangleAlert {...ICON} />}
        title={t((d) => d.lyricsEditor.undoRefusedTitle)}
        text={t((d) => d.lyricsEditor.undoChangedText, { name })}
      />,
    ];
  }
  return [];
}

/**
 * The lines above the text. First, in a live region, how the last save or undo went: saved with its one
 * Undo, "Allow and save" while the Lyrics files switch is off, each refusal with what to do. Then the
 * standing facts, read as plain text: a file out of reach, a lyrics file the draft cannot hold, a read
 * that failed after a write, the encoding a save converts from or could not read, a lyrics file shared by
 * two music files, the lines of a synced draft that have no time yet, with "Time them" in Text mode, and
 * the words an edit left without a stamp, with "Time it" opening the first of them in the Words pass.
 * `announce` is a timing edit for assistive tech only, read in the same live region.
 */
export function EditorLines({
  outcome,
  name,
  fileName,
  routeLine,
  folder,
  encoding,
  malformed,
  reach,
  needsReload,
  shared,
  unstamped,
  untimedWords,
  busy,
  announce,
  onTimeThem,
  onTimeWords,
  onUndo,
  onAllow,
  onDismiss,
  onReload,
}: {
  outcome: DraftOutcome | null;
  /** The lyrics file's name, as the lines quote it. */
  name: string;
  /** The music file's name, for a save that landed in its tags. */
  fileName: string;
  routeLine: RouteLine;
  /** The library folder the track lives under, for the offline lines. */
  folder: string | null;
  /** The encoding to name: a legacy one a save converts from, or one that read with replaced bytes. */
  encoding: string | null;
  malformed: boolean;
  reach: ReachLine;
  needsReload: boolean;
  shared: boolean;
  unstamped: number;
  /** The words of edited lines with no stamp: how many, and the first one's text. */
  untimedWords: { count: number; word: string } | null;
  busy: boolean;
  /** The last timing edit, with a sequence so a repeated sentence is read again. */
  announce: { text: string; seq: number } | null;
  /** Enters Timing mode; null while it shows. */
  onTimeThem: (() => void) | null;
  /** Opens the first untimed word in the Words pass; null while it shows. */
  onTimeWords: (() => void) | null;
  onUndo: () => void;
  onAllow: () => void;
  onDismiss: () => void;
  onReload: () => void;
}) {
  const t = useT();
  const standing: ReactNode[] = [];
  const info = (key: string, title: string, text: string, tone: Tone = "info", icon = <Info {...ICON} />) =>
    standing.push(<EdLine key={key} tone={tone} icon={icon} title={title} text={text} />);

  if (routeLine) {
    const text = routeLine === "format" ? t((d) => d.lyricsEditor.whyFormat) : t((d) => d.lyricsEditor.onlyLrc);
    info(routeLine, text, "", "warn", <TriangleAlert {...ICON} />);
  }
  if (reach === "offline") {
    info(
      "offline",
      t((d) => d.lyricsEditor.offlineReadTitle),
      folder
        ? t((d) => d.lyricsEditor.offlineReadText, { folder })
        : t((d) => d.lyricsEditor.offlineReadTextBare),
      "warn",
      <Unplug {...ICON} />,
    );
  } else if (reach === "missing") {
    info(
      "missing",
      t((d) => d.lyricsEditor.missingReadTitle),
      t((d) => d.lyricsEditor.missingText),
      "warn",
      <TriangleAlert {...ICON} />,
    );
  }
  if (needsReload) {
    standing.push(
      <EdLine
        key="reread"
        tone="warn"
        icon={<TriangleAlert {...ICON} />}
        title={t((d) => d.lyricsEditor.rereadTitle)}
        text={t((d) => d.lyricsEditor.rereadText)}
      >
        <QuietButton disabled={busy} onClick={onReload}>
          {t((d) => d.lyricsEditor.reload)}
        </QuietButton>
      </EdLine>,
    );
  }
  if (encoding) {
    info(
      "encoding",
      t((d) => d.lyricsEditor.encodingTitle, { encoding }),
      malformed ? t((d) => d.lyricsEditor.malformedText, { encoding }) : t((d) => d.lyricsEditor.encodingText),
      malformed ? "warn" : "info",
    );
  }
  if (shared) info("shared", t((d) => d.lyricsEditor.sharedTitle), t((d) => d.lyricsEditor.sharedText));
  if (unstamped > 0) {
    standing.push(
      <EdLine
        key="unstamped"
        tone="warn"
        icon={<TriangleAlert {...ICON} />}
        title={t((d) => d.lyricsEditor.unstamped, { n: unstamped })}
        text={t((d) => d.lyricsEditor.unstampedText)}
      >
        {onTimeThem ? (
          <QuietButton disabled={busy} onClick={onTimeThem}>
            {t((d) => d.lyricsEditor.timeThem)}
          </QuietButton>
        ) : null}
      </EdLine>,
    );
  }

  if (untimedWords) {
    const one = untimedWords.count === 1;
    standing.push(
      <EdLine
        key="untimedWords"
        tone="warn"
        icon={<TriangleAlert {...ICON} />}
        title={t((d) => d.lyricsEditor.untimedWords, { n: untimedWords.count })}
        text={
          one
            ? t((d) => d.lyricsEditor.untimedWordText, { word: untimedWords.word })
            : t((d) => d.lyricsEditor.untimedWordsText)
        }
      >
        {onTimeWords ? (
          <QuietButton disabled={busy} onClick={onTimeWords}>
            {one ? t((d) => d.lyricsEditor.timeIt) : t((d) => d.lyricsEditor.timeThem)}
          </QuietButton>
        ) : null}
      </EdLine>,
    );
  }

  const live = outcomeLine(outcome, { name, fileName, folder, busy }, { onUndo, onAllow, onDismiss, onReload }, t);
  return (
    <div className={styles.lines}>
      <div className={styles.live} role="status">
        {live}
        {announce ? (
          <span key={announce.seq} className={styles.srOnly}>
            {announce.text}
          </span>
        ) : null}
      </div>
      {standing}
    </div>
  );
}
