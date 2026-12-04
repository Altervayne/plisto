/*
 * The docked tuner's session: the line it is bound to (the timing list's highlight), that line's view, the
 * strip window and its zoom, the fold, and the edits. The window re-fits when the bound line changes and
 * when a typed or nudged edge leaves it, never while a handle is dragged. Past the last line the tuner stays
 * on the last one, so it does not vanish when the final Enter lands. In the Words pass it sits inline in the
 * open line's panel, bound to that line, with no loop and no fold: the pass keeps its own loop.
 */

// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";

// -- State Imports --
import { useLyricsTunerFolded, useSetLyricsTunerFolded } from "../../../../state/preferences/store";

// -- Utils Imports --
import { isRtl } from "../../../../lib/lyrics/wordMarks";
import { fitSpanOf, tunerView } from "./tunerView";
import { useLineLoop } from "./useLineLoop";
import { useTunerEdits } from "./useTunerEdits";
import { FIT_WINDOW_MS, MAX_WINDOW_MS, MIN_WINDOW_MS, fitWindow, zoomFactor, zoomWindow } from "./stripModel";

// -- Type Imports --
import type { DraftModel } from "../../../../lib/lyrics/draftModel";
import type { TimingSession } from "../useTimingSession";
import type { LyricsTransport } from "../useLyricsTransport";
import type { ZoomState } from "../../../splice/WaveformLane";
import type { StripWindow } from "./stripModel";
import type { TunerStripProps } from "./TunerStrip";
import type { LineLoop } from "./useLineLoop";
import type { TunerEdits } from "./useTunerEdits";
import type { TunerView } from "./tunerView";

/** How often the window follows the play head on an unstamped line. */
const FOLLOW_MS = 400;

/** The share of the window at either side where the play head triggers a re-centre. */
const FOLLOW_EDGE = 0.1;

const NONE: readonly number[] = [];

/** The line the tuner is bound to. */
export interface TunerLine {
  /** Its place in the timing list, from 1. */
  n: number;
  text: string;
  gap: boolean;
  rtl: boolean;
}

export interface TunerSession {
  folded: boolean;
  /** Inline in the Words pass's open line. */
  inline: boolean;
  toggleFold: () => void;
  /** Null when there is no line to bind. */
  line: TunerLine | null;
  view: TunerView | null;
  offsetMs: number;
  canUndo: boolean;
  canRedo: boolean;
  edits: TunerEdits;
  loop: LineLoop;
  zoom: ZoomState;
  zoomIn: () => void;
  zoomOut: () => void;
  fit: () => void;
  /** Everything the strip takes but the waveform. */
  strip: Omit<TunerStripProps, "peaks">;
  transport: LyricsTransport;
  /** Hands focus back to the timing list. */
  refocus: () => void;
}

/**
 * The tuner for Timing mode. `on` is false outside it, and the hook then does no work. `inlineRow` is the
 * draft row the Words pass has open, null in the Lines pass, and `carried` its seeds and pending end as
 * offsets from the start, which a start move keeps inside the line. Edits go through `patch`; `refocus` puts focus
 * back on the list.
 */
export function useLineTuner({
  on,
  inlineRow,
  carried,
  model,
  timing,
  transport,
  patch,
  refocus,
  announce,
}: {
  on: boolean;
  inlineRow: number | null;
  carried: readonly number[];
  model: DraftModel | null;
  timing: Pick<TimingSession, "rows" | "at" | "restamp" | "selection">;
  transport: LyricsTransport;
  patch: (edit: (model: DraftModel) => DraftModel) => void;
  refocus: () => void;
  /** The editor's status line and screen reader path. */
  announce: (text: string) => void;
}): TunerSession {
  const foldPref = useLyricsTunerFolded();
  const setFolded = useSetLyricsTunerFolded();
  const inline = inlineRow != null;
  const folded = foldPref && !inline;
  const { rows } = timing;
  const index = inline ? rows.findIndex((r) => r.row === inlineRow) : Math.min(timing.at, rows.length - 1);
  const current = on && index >= 0 ? rows[index] : null;
  const row = current?.row ?? null;
  const durationMs = Math.round(transport.durationSecs * 1000);
  const text = current?.line.text ?? "";
  const rtl = isRtl(text);
  const view = useMemo(
    () => (on && model && row != null ? tunerView(model, row, durationMs) : null),
    [on, model, row, durationMs],
  );

  const edits = useTunerEdits({ row, durationMs, carried: inline ? carried : NONE, rtl, patch, transport, refocus });
  const dragging = useRef(false);

  const fitNow = () => fitWindow(view ? fitSpanOf(view) : null, transport.positionMs(), durationMs);
  const [win, setWin] = useState<StripWindow>({ startMs: 0, lenMs: FIT_WINDOW_MS });
  // The effects below run on a few changes only and read the rest of the render through this.
  const live = useRef({ win, fitNow, reset: edits.reset, positionMs: transport.positionMs, owned: edits.owned });
  live.current = { win, fitNow, reset: edits.reset, positionMs: transport.positionMs, owned: edits.owned };

  // A new line frames itself and drops what the last one left in the message row.
  useEffect(() => {
    if (!on) return;
    setWin(live.current.fitNow());
    live.current.reset();
  }, [on, row, durationMs]);

  // An edge moved by a field, a nudge or an undo out of view brings the window back to the line.
  const startMs = view?.startMs ?? null;
  const endMs = view?.endMs ?? null;
  const seen = useRef<{ start: number | null; end: number | null }>({ start: null, end: null });
  useEffect(() => {
    const was = seen.current;
    seen.current = { start: startMs, end: endMs };
    if (dragging.current) return;
    const { win: now, fitNow: fitTo } = live.current;
    const out = (ms: number | null) => ms != null && (ms < now.startMs || ms > now.startMs + now.lenMs);
    if ((startMs !== was.start && out(startMs)) || (endMs !== was.end && out(endMs))) setWin(fitTo());
  }, [startMs, endMs]);

  // An unstamped line has no span to frame, so the window follows the play head while it moves.
  const following = on && !folded && view != null && view.startMs == null && transport.sounding;
  useEffect(() => {
    if (!following) return;
    const id = window.setInterval(() => {
      const head = live.current.positionMs();
      setWin((w) => {
        const edge = w.lenMs * FOLLOW_EDGE;
        return head < w.startMs + edge || head > w.startMs + w.lenMs - edge ? fitWindow(null, head, durationMs) : w;
      });
    }, FOLLOW_MS);
    return () => window.clearInterval(id);
  }, [following, durationMs]);

  // An edit that did not come from the tuner (Alt+Up, a list undo) leaves its stop and message stale.
  useEffect(() => {
    if (model !== live.current.owned.current) live.current.reset();
  }, [model]);

  const n = index + 1;
  const loop = useLineLoop({
    on: on && !folded && !inline,
    n,
    startMs: view?.startMs ?? null,
    endMs: view?.endMs ?? view?.runEndMs ?? null,
    selection: timing.selection,
    durationMs,
    transport,
    say: announce,
  });
  const restamp = timing.restamp;

  const fit = () => setWin(fitNow());
  const zoomBy = (dir: 1 | -1) => {
    const head = transport.positionMs();
    const inside = head >= win.startMs && head <= win.startMs + win.lenMs;
    setWin(zoomWindow(win, zoomFactor(dir), inside ? head : win.startMs + win.lenMs / 2, durationMs));
  };
  const fitLen = fitNow().lenMs;
  const zoom: ZoomState = {
    secondsVisible: win.lenMs / 1000,
    atFit: Math.abs(win.lenMs - fitLen) < 1,
    canIn: win.lenMs > MIN_WINDOW_MS + 0.5,
    canOut: win.lenMs < MAX_WINDOW_MS - 0.5,
  };

  const strip: TunerSession["strip"] = {
    win,
    onWin: setWin,
    startMs: view?.startMs ?? null,
    endMs: view?.endMs ?? null,
    runEndMs: view?.runEndMs ?? null,
    openRun: view?.openRun ?? false,
    ghostStart: view != null && view.startMs == null,
    ghostEnd: view != null && view.startMs != null && view.endMs == null && view.canEnd && view.runEndMs != null,
    marks: view?.marks ?? [],
    bounds: { prev: view?.prev ?? null, nextMs: view?.nextMs ?? null },
    stop: edits.stop?.bound ?? null,
    leadMs: inline ? 0 : loop.stripLeadMs,
    breath: loop.loop && !inline,
    wasMs: !inline && restamp != null && restamp.row === row ? restamp.wasMs : null,
    rtl,
    durationMs,
    positionMs: transport.positionMs,
    sounding: transport.sounding,
    onDragStart: (edge) => {
      dragging.current = true;
      edits.dragStart(edge);
    },
    onDrag: (edge, ms) => edits.drag(edge, ms),
    onDragEnd: () => {
      edits.dragEnd();
      dragging.current = false;
    },
    onGhost: (edge) => (edge === "start" ? edits.stampHere() : edits.addEnd()),
    onSeek: transport.seekTo,
    onHandleKey: edits.onHandleKey,
    onRefocus: refocus,
  };

  return {
    folded,
    inline,
    toggleFold: () => setFolded(!foldPref),
    line: current ? { n, text, gap: view?.gap ?? false, rtl } : null,
    view,
    offsetMs: model?.offsetMs ?? 0,
    canUndo: (model?.past.length ?? 0) > 0,
    canRedo: (model?.future.length ?? 0) > 0,
    edits,
    loop,
    zoom,
    zoomIn: () => zoomBy(1),
    zoomOut: () => zoomBy(-1),
    fit,
    strip,
    transport,
    refocus,
  };
}
