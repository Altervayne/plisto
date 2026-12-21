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
import { TimingPass } from "./TimingPass";
import type { TimingPassName } from "./TimingPass";
import { WordKeys } from "./WordKeys";
import { WordTiming } from "./WordTiming";
import { WordTransport } from "./WordTransport";
import { LineTuner } from "./tuner/LineTuner";

// -- Hook Imports --
import { useLyricsTransport } from "./useLyricsTransport";
import { useLineTuner } from "./tuner/useLineTuner";
import { useTimingSession } from "./useTimingSession";
import { useWordSession } from "./useWordSession";

// -- State Imports --
import { useLyricsLineEnd, useLyricsTarget, useSetLyricsFiles } from "../../../state/preferences/store";
import { useLyricsFormats } from "../../../state/fileWrites/formats";
import { useOfflineRoots, useRoots, useTrack } from "../../../state/store";
import {
  convertibleOf,
  sidecarDocOf,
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
import { isSynced, rowLines, stampLabel, unstampedCount } from "../../../lib/lyrics/draftModel";
import { unitsOf } from "../../../lib/lyrics/wordMarks";
import { untimedWords } from "../../../state/lyrics/wordTiming";
import { inLyricsTiming } from "../../../lib/keyScope";
import { reachBlock, rootOfPath } from "../../../lib/trimReplace";
import { holdsLyrics, saveRoute } from "../../../lib/lyrics/saveRoute";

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
 * the list or the editor ground, which takes focus on a click in Timing mode. Timing has two passes:
 * Lines stamps each line, then Words loops one line at a time and stamps its words.
 */
export function LyricsEditor({ entry, focusAsk }: { entry: LyricsEntry; focusAsk: number }) {
  const t = useT();
  const locale = useLocale();
  const track = useTrack(entry.id);
  const roots = useRoots();
  const offlineRootIds = useOfflineRoots();
  const setLyricsFiles = useSetLyricsFiles();
  const lineEnd = useLyricsLineEnd();
  const saveTarget = useLyricsTarget();
  const lyricsFormats = useLyricsFormats();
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
  const [pass, setPass] = useState<TimingPassName>("lines");
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [announcement, setAnnouncement] = useState<{ text: string; seq: number } | null>(null);
  const announce = useCallback(
    (text: string) => setAnnouncement((a) => ({ text, seq: (a?.seq ?? 0) + 1 })),
    [],
  );

  useEffect(() => {
    setMode("text");
    setPass("lines");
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
  const sidecarDoc = sidecarDocOf(view);
  const legacy = sidecarDoc != null && sidecarDoc.encoding.toLowerCase() !== "utf-8";
  const malformed = sidecarDoc?.malformed ?? false;
  const folder = track ? (rootOfPath(track.source_path, roots)?.path ?? null) : null;
  const reach = track ? (reachBlock(track, roots, offlineRootIds)?.kind ?? null) : null;
  const tags = tagsDocOf(view);
  const seed = tags
    ? { lines: tags.lines.filter((l) => l.tag == null).length, synced: tags.kind !== "plain" }
    : null;
  const editable = view?.editable ?? false;
  const convertible = convertibleOf(view);
  const route = saveRoute({
    target: saveTarget,
    hasSidecar: exists,
    canHold: holdsLyrics(lyricsFormats, track?.ext ?? ""),
    // A SYLT frame is read-only, so lyrics read from one go where the target says.
    fromTagField: view?.source?.kind === "tags" && view.source.field != null && view.source.field.key !== "SYLT",
  });
  const musicName = path ? baseName(path) : entry.title;
  const targetLabels = {
    sidecar: t((d) => d.fileWrites.settings.lyricsSidecar),
    tags: t((d) => d.fileWrites.settings.lyricsTags),
    both: t((d) => d.fileWrites.settings.lyricsBoth),
  };
  const canSave =
    phase === "ready" &&
    !busy &&
    editable &&
    !needsReload &&
    reach == null &&
    route.writes !== "none" &&
    (dirty || convertible);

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
    lineEnd,
    labels: {
      line: (n, time) => t((d) => d.lyricsEditor.stampedLine, { n, time }),
      lineWas: (n, time, was) => t((d) => d.lyricsEditor.tuneStampedWas, { n, time, was }),
      endDropped: t((d) => d.lyricsEditor.tuneEndDropped),
      gap: (time) => t((d) => d.lyricsEditor.stampedGap, { time }),
      end: (n, time) => t((d) => d.lyricsEditor.stampedEnd, { n, time }),
      endCleared: (n) => t((d) => d.lyricsEditor.endCleared, { n }),
      offset: (ms) => t((d) => d.lyricsEditor.offsetNow, { value: offsetText(ms, locale) }),
    },
  });

  // A restamp belongs to its track.
  const { clearRestamp } = timing;
  useEffect(() => clearRestamp(), [entry.id, clearRestamp]);

  const words = useWordSession({
    entryId: entry.id,
    model,
    transport,
    patch: editable && !needsReload ? draft.patch : ignoreEdit,
  });

  const timingOn = mode === "timing" && phase === "ready" && model != null && reach == null;
  const wordsOn = timingOn && pass === "words" && words.rows.length > 0;

  // A loop left behind stops with the Words pass.
  const leaveWords = () => {
    if (pass === "words" && words.looping) transport.halt();
  };

  // Entering Timing highlights the first line with no time and puts focus on the list.
  const enterMode = (next: EditorMode) => {
    if (next === mode) return;
    timing.cancelHold();
    leaveWords();
    setMode(next);
    setPass("lines");
    if (next === "timing") timing.restart();
    else setBodyFocus((n) => n + 1);
  };

  // The Words pass opens on the line the Lines pass highlights, or on `row` and `unit` when given.
  const enterPass = (next: TimingPassName, row?: number, unit?: number) => {
    timing.cancelHold();
    timing.clearRestamp();
    if (next === "lines") leaveWords();
    setPass(next);
    if (next === "words") words.open(row ?? timing.rows[timing.at]?.row ?? -1, unit);
    listRef.current?.focus({ preventScroll: true });
  };
  // The lists keep their active line in view themselves, so focusing one never scrolls.
  useEffect(() => {
    if (timingOn) listRef.current?.focus({ preventScroll: true });
  }, [timingOn, wordsOn]);

  const untimed = model ? untimedWords(model) : [];
  const firstUntimed = untimed[0];
  const untimedWord = firstUntimed && model ? unitsOf(rowLines(model)[firstUntimed.row])[firstUntimed.first]?.text : null;
  const timeWords = () => {
    if (!firstUntimed) return;
    if (mode !== "timing") {
      setMode("timing");
      timing.restart();
    }
    enterPass("words", firstUntimed.row, firstUntimed.first);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "s") {
      event.preventDefault();
      requestSave();
      return;
    }
    const dialog = useLyricsDraft.getState().pendingExit != null || confirmMalformed;
    // The Words pass reads Escape first: it closes a split caret before it stops the loop.
    const inScope = timingOn && inLyricsTiming(event.target as Element);
    if (wordsOn && inScope && words.onKey(event)) return;
    // Escape stops a line loop on either source; any other preview stops as before.
    if (event.key === "Escape" && !dialog && ((!wordsOn && tuner.loop.stop()) || transport.stopPreview())) {
      event.preventDefault();
      return;
    }
    if (!wordsOn && inScope && timing.onKey(event)) return;
    if (event.key !== "Escape" || !dirty || dialog) return;
    event.preventDefault();
    draft.requestExit(() => {});
  };

  // A held Enter ends its line only when let go where it went down; anywhere else the hold is dropped.
  const onKeyUp = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!wordsOn && timingOn && inLyricsTiming(event.target as Element)) timing.onKeyUp(event);
    else timing.cancelHold();
  };

  // A pointer seek hands focus back to the timing list, so Enter stamps at once; the keys keep the bar.
  const refocusList = () => {
    if (timingOn) listRef.current?.focus({ preventScroll: true });
  };

  const tuner = useLineTuner({
    on: timingOn,
    inlineRow: wordsOn ? (words.row?.row ?? null) : null,
    carried: words.held,
    model,
    timing,
    transport,
    patch: editable && !needsReload ? draft.patch : ignoreEdit,
    refocus: refocusList,
    announce,
  });

  const keepEditing = () => {
    draft.cancelExit();
    const back = lastFocus.current;
    if (back?.isConnected) back.focus();
    else setBodyFocus((n) => n + 1);
  };

  const passSwitch = (
    <TimingPass pass={wordsOn ? "words" : "lines"} canWords={words.rows.length > 0} onPass={(p) => enterPass(p)} />
  );

  let body;
  if (reach != null) {
    body = null;
  } else if (wordsOn) {
    body = (
      <WordTiming
        session={words}
        transport={transport}
        tuner={tuner}
        track={track}
        offsetMs={model.offsetMs}
        listRef={listRef}
        scrollRef={scrollRef}
        onRefocus={() => listRef.current?.focus({ preventScroll: true })}
      />
    );
  } else if (timingOn) {
    body = (
      <TimingList
        rows={timing.rows}
        at={timing.at}
        offsetMs={model.offsetMs}
        listRef={listRef}
        scrollRef={scrollRef}
        restamp={timing.restamp}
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
        seed={seed}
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
      onKeyUp={onKeyUp}
      onFocus={(event) => {
        // Focus inside the portalled dialogs bubbles here too; only the editor's own counts.
        if (rootRef.current?.contains(event.target)) lastFocus.current = event.target;
      }}
      onBlur={(event) => {
        const to = event.relatedTarget as Element | null;
        if (!to || !inLyricsTiming(to)) timing.cancelHold();
      }}
    >
      <EditorBar
        mode={timingOn ? "timing" : "text"}
        onMode={enterMode}
        loopMark={tuner.loop.mark}
        canTime={phase === "ready" && reach == null && timing.rows.length > 0}
        dirty={dirty}
        transport={transport}
        onResume={() => {
          if (timingOn) listRef.current?.focus({ preventScroll: true });
          else setBodyFocus((n) => n + 1);
        }}
        onPointerSeek={refocusList}
        transportSlot={
          wordsOn ? (
            <WordTransport
              transport={transport}
              loop={words.loop}
              onToggle={() => {
                words.toggleLoop();
                listRef.current?.focus({ preventScroll: true });
              }}
              onPointerSeek={refocusList}
            />
          ) : undefined
        }
      />
      {wordsOn ? <WordKeys lead={passSwitch} status={words.status} /> : null}
      {timingOn && !wordsOn ? (
        <TimingKeys
          lead={passSwitch}
          lineEnd={lineEnd}
          status={announcement}
          was={timing.restamp ? stampLabel(timing.restamp.wasMs) : null}
        />
      ) : null}
      <EditorLines
        outcome={outcome}
        name={name}
        fileName={musicName}
        routeLine={route.line}
        folder={folder}
        encoding={sidecarDoc && (legacy || malformed) ? encodingName(sidecarDoc.encoding) : null}
        malformed={malformed}
        reach={reach === "offline" || reach === "missing" ? reach : null}
        needsReload={needsReload}
        shared={view?.shared_stem ?? false}
        unstamped={model ? unstampedCount(model) : 0}
        untimedWords={firstUntimed && untimedWord ? { count: untimed.reduce((s, u) => s + u.count, 0), word: untimedWord } : null}
        onTimeWords={wordsOn || reach != null || !editable ? null : timeWords}
        busy={busy}
        announce={announcement}
        onTimeThem={timingOn || reach != null ? null : () => enterMode("timing")}
        onUndo={() => draft.requestExit(() => void useLyricsDraft.getState().undoSave())}
        onAllow={() => void draft.allowAndSave(setLyricsFiles)}
        onDismiss={draft.dismissOutcome}
        onReload={() => draft.requestExit(() => void useLyricsDraft.getState().reload())}
      />
      <ScrollArea className={styles.main} contentClassName={styles.scroll} viewportRef={scrollRef}>
        {body}
      </ScrollArea>
      {timingOn && !wordsOn ? <LineTuner tuner={tuner} track={track} /> : null}
      {reach == null ? (
        <EditorFoot
          name={route.writes === "tags" || route.writes === "none" ? musicName : name}
          exists={exists}
          into={route.writes === "tags" || route.writes === "none"}
          target={route.showTarget ? targetLabels[saveTarget] : null}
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
