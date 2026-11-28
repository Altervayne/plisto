// -- Framework Imports --
import { useCallback, useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Component Imports --
import { ConfirmDialog } from "../../common/ConfirmDialog/ConfirmDialog";
import { QuietButton } from "../../common/QuietButton";
import { ScrollArea } from "../../common/ScrollArea/ScrollArea";
import { DiscardDialog } from "./DiscardDialog";
import { EditorBar } from "./EditorBar";
import type { EditorMode } from "./EditorBar";
import { EditorFoot, encodingName } from "./EditorFoot";
import { EditorLines } from "./EditorLines";
import { OffsetControl, offsetText } from "./OffsetControl";
import { TextBody } from "./TextBody";
import { TimingKeys } from "./TimingKeys";
import { TimingList } from "./TimingList";

// -- Hook Imports --
import { useLyricsTransport } from "./useLyricsTransport";
import { useTimingSession } from "./useTimingSession";

// -- State Imports --
import { useSetLyricsFiles } from "../../../state/preferences/store";
import { useOfflineRoots, useRoots, useTrack } from "../../../state/store";
import {
  hiddenSidecar,
  tagsDocOf,
  useDraftBusy,
  useDraftDirty,
  useDraftExitPending,
  useDraftModel,
  useDraftNeedsReload,
  useDraftOutcome,
  useDraftPhase,
  useDraftView,
  useLyricsDraft,
} from "../../../state/lyrics/draft";

// -- Utils Imports --
import { isSynced, unstampedCount } from "../../../lib/lyrics/draftModel";
import { inLyricsTiming } from "../../../lib/keyScope";
import { reachBlock, rootOfPath } from "../../../lib/trimReplace";

// -- Type Imports --
import type { LyricsEntry } from "../../../state/lyrics/listModel";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

// -- Style Imports --
import styles from "./LyricsEditor.module.css";

/** The `.lrc` path beside a music file: its path with the extension swapped. */
function sidecarPathOf(path: string): string {
  return `${path.replace(/\.[^.\\/]*$/, "")}.lrc`;
}

const ignoreEdit = (): void => {};

/** The last segment of a path. */
function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/**
 * The Lyrics workspace's editor for the selected track: the text with its stamps, the save, its one undo
 * and every refusal. It starts a draft whenever the track changes and drops it when it unmounts. Escape
 * stops a sounding preview, else asks to discard a dirty draft; Ctrl+S saves, and a file read with
 * unreadable bytes saves only after a confirm. `focusAsk` grows when a selection should put the caret in
 * the text. Timing mode lists the lines to stamp along with the transport; its keys act while focus is on
 * the list or the editor ground, which takes focus on a click in Timing mode.
 */
export function LyricsEditor({ entry, focusAsk }: { entry: LyricsEntry; focusAsk: number }) {
  const t = useT();
  const locale = useLocale();
  const track = useTrack(entry.id);
  const roots = useRoots();
  const offlineRootIds = useOfflineRoots();
  const setLyricsFiles = useSetLyricsFiles();
  const phase = useDraftPhase();
  const model = useDraftModel();
  const view = useDraftView();
  const outcome = useDraftOutcome();
  const busy = useDraftBusy();
  const dirty = useDraftDirty();
  const needsReload = useDraftNeedsReload();
  const exitPending = useDraftExitPending();
  const draft = useLyricsDraft.getState();
  const rootRef = useRef<HTMLDivElement | null>(null);
  // The last element focused inside the editor, where "Keep editing" hands focus back.
  const lastFocus = useRef<HTMLElement | null>(null);
  const [confirmMalformed, setConfirmMalformed] = useState(false);
  const [mode, setMode] = useState<EditorMode>("text");
  const listRef = useRef<HTMLDivElement | null>(null);
  const [announcement, setAnnouncement] = useState<{ text: string; seq: number } | null>(null);
  const announce = useCallback(
    (text: string) => setAnnouncement((a) => ({ text, seq: (a?.seq ?? 0) + 1 })),
    [],
  );

  useEffect(() => {
    setMode("text");
    setAnnouncement(null);
    void useLyricsDraft.getState().begin(entry.id);
  }, [entry.id]);

  useEffect(() => () => useLyricsDraft.getState().reset(), []);

  // A focus asked for while the lyrics load lands once they show.
  const [bodyFocus, setBodyFocus] = useState(0);
  const askedFocus = useRef(0);
  useEffect(() => {
    if (phase !== "ready" || focusAsk <= askedFocus.current) return;
    askedFocus.current = focusAsk;
    setBodyFocus((n) => n + 1);
  }, [phase, focusAsk]);

  // The shown path keeps the file's own case; the stored source path is folded.
  const path = track ? (track.display_path ?? track.source_path) : null;
  const sidecarFile = view?.source?.kind === "sidecar" ? view.source.name : null;
  const revealPath = path ? sidecarPathOf(path) : null;
  const name = sidecarFile ?? (revealPath ? baseName(revealPath) : `${entry.title}.lrc`);
  const exists = view?.sidecar_hash != null;
  const sidecarDoc = view?.source?.kind === "sidecar" ? view.doc : null;
  const legacy = sidecarDoc != null && sidecarDoc.encoding.toLowerCase() !== "utf-8";
  const malformed = sidecarDoc?.malformed ?? false;
  const folder = track ? (rootOfPath(track.source_path, roots)?.path ?? null) : null;
  const reach = track ? (reachBlock(track, roots, offlineRootIds)?.kind ?? null) : null;
  const hidden = hiddenSidecar(view);
  const tags = tagsDocOf(view);
  const seed = tags
    ? { lines: tags.lines.filter((l) => l.tag == null).length, synced: tags.kind !== "plain" }
    : null;
  const editable = view?.editable ?? false;
  // A legacy or re-picked encoding can be saved unchanged, which converts the file to UTF-8.
  const convertible = sidecarDoc != null && (legacy || sidecarDoc.encoding_origin === "forced");
  const canSave =
    phase === "ready" && !busy && editable && !needsReload && !hidden && reach == null && (dirty || convertible);

  const requestSave = () => {
    if (!canSave) return;
    if (malformed) setConfirmMalformed(true);
    else void draft.save();
  };

  const transport = useLyricsTransport(entry.id, track?.source_path ?? null, track?.duration_secs ?? 0);
  const timing = useTimingSession({
    model,
    transport,
    // A file that cannot be saved takes no timing edits; Space still plays.
    patch: editable && !needsReload ? draft.patch : ignoreEdit,
    announce,
    labels: {
      line: (n, time) => t((d) => d.lyricsEditor.stampedLine, { n, time }),
      gap: (time) => t((d) => d.lyricsEditor.stampedGap, { time }),
      offset: (ms) => t((d) => d.lyricsEditor.offsetNow, { value: offsetText(ms, locale) }),
    },
  });

  const timingOn = mode === "timing" && phase === "ready" && model != null && reach == null;

  // Entering Timing highlights the first line with no time and puts focus on the list.
  const enterMode = (next: EditorMode) => {
    if (next === mode) return;
    setMode(next);
    if (next === "timing") timing.restart();
    else setBodyFocus((n) => n + 1);
  };
  useEffect(() => {
    if (timingOn) listRef.current?.focus();
  }, [timingOn]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      requestSave();
      return;
    }
    const dialog = useLyricsDraft.getState().pendingExit != null || confirmMalformed;
    if (event.key === "Escape" && !dialog && transport.stopPreview()) {
      event.preventDefault();
      return;
    }
    if (timingOn && inLyricsTiming(event.target as Element) && timing.onKey(event)) return;
    if (event.key !== "Escape" || !dirty || dialog) return;
    event.preventDefault();
    draft.requestExit(() => {});
  };

  const keepEditing = () => {
    draft.cancelExit();
    const back = lastFocus.current;
    if (back?.isConnected) back.focus();
    else setBodyFocus((n) => n + 1);
  };

  let body;
  if (reach != null) {
    body = null;
  } else if (timingOn) {
    body = (
      <TimingList
        rows={timing.rows}
        at={timing.at}
        offsetMs={model.offsetMs}
        listRef={listRef}
        onPick={timing.pick}
      />
    );
  } else if (phase === "ready" && model) {
    body = (
      <TextBody
        model={model}
        offsetMs={model.offsetMs}
        synced={isSynced(model)}
        readOnly={busy || !editable || needsReload}
        focusSeq={bodyFocus}
        seed={hidden ? null : seed}
        onSeed={draft.startFromTags}
        onPatch={draft.patch}
      />
    );
  } else if (phase === "failed") {
    body = (
      <div className={styles.note}>
        <span>{t((d) => d.lyricsEditor.loadFailed)}</span>
        <QuietButton onClick={() => void draft.begin(entry.id)}>{t((d) => d.lyricsEditor.retry)}</QuietButton>
      </div>
    );
  } else {
    body = <div className={styles.note}>{t((d) => d.lyricsEditor.loading)}</div>;
  }

  return (
    <div
      ref={rootRef}
      className={styles.editor}
      tabIndex={timingOn ? -1 : undefined}
      data-timing-scope={timingOn ? "" : undefined}
      onKeyDown={onKeyDown}
      onFocus={(event) => {
        // Focus inside the portalled dialogs bubbles here too; only the editor's own counts.
        if (rootRef.current?.contains(event.target)) lastFocus.current = event.target;
      }}
    >
      <EditorBar
        mode={timingOn ? "timing" : "text"}
        onMode={enterMode}
        canTime={phase === "ready" && reach == null && timing.rows.length > 0}
        dirty={dirty}
        transport={transport}
        title={entry.title}
        onResume={() => {
          if (timingOn) listRef.current?.focus();
          else setBodyFocus((n) => n + 1);
        }}
      />
      {timingOn ? <TimingKeys /> : null}
      <EditorLines
        outcome={outcome}
        name={name}
        folder={folder}
        encoding={sidecarDoc && (legacy || malformed) ? encodingName(sidecarDoc.encoding) : null}
        malformed={malformed}
        reach={reach === "offline" || reach === "missing" ? reach : null}
        hidden={hidden}
        needsReload={needsReload}
        shared={view?.shared_stem ?? false}
        unstamped={model ? unstampedCount(model) : 0}
        busy={busy}
        announce={announcement}
        onTimeThem={timingOn || reach != null ? null : () => enterMode("timing")}
        onUndo={() => draft.requestExit(() => void useLyricsDraft.getState().undoSave())}
        onAllow={() => void draft.allowAndSave(setLyricsFiles)}
        onDismiss={draft.dismissOutcome}
        onReload={() => draft.requestExit(() => void useLyricsDraft.getState().reload())}
      />
      <ScrollArea className={styles.main}>{body}</ScrollArea>
      {reach == null ? (
        <EditorFoot
          name={name}
          exists={exists}
          revealPath={revealPath}
          encoding={sidecarDoc ? sidecarDoc.encoding : null}
          detected={sidecarDoc != null && sidecarDoc.encoding_origin !== "forced"}
          saveShown={outcome?.kind !== "optIn"}
          canSave={canSave}
          onSave={requestSave}
          onPickEncoding={(label) =>
            draft.requestExit(() => void useLyricsDraft.getState().begin(entry.id, label))
          }
          extra={
            timingOn ? (
              <OffsetControl offsetMs={model.offsetMs} disabled={busy || !editable} onStep={timing.stepOffset} />
            ) : null
          }
        />
      ) : null}
      <DiscardDialog open={exitPending} title={entry.title} onDiscard={draft.confirmExit} onKeep={keepEditing} />
      <ConfirmDialog
        open={confirmMalformed}
        title={t((d) => d.lyricsEditor.malformedConfirmTitle)}
        prompt={t((d) => d.lyricsEditor.malformedConfirmText, {
          name,
          encoding: sidecarDoc ? encodingName(sidecarDoc.encoding) : "",
        })}
        confirmLabel={t((d) => d.lyricsEditor.saveAnyway)}
        cancelLabel={t((d) => d.lyricsEditor.cancel)}
        onConfirm={() => void draft.save()}
        onClose={() => setConfirmMalformed(false)}
      />
    </div>
  );
}
