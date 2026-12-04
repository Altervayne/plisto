/*
 * Play line: the bound line from its lead-in to its end (or the next line's start), then the breath, then
 * back to the lead-in, or a stop at the end with the loop off. The audio is asked for to the song's end and
 * the frame tick turns it, so an edge dragged while it loops changes the next pass. A new selection takes
 * the loop from the new line's lead-in; any stop of the audio from elsewhere (Space, the transport) ends it.
 */

// -- Framework Imports --
import { useEffect, useRef, useState } from "react";

// -- Utils Imports --
import { rebindOf } from "../selection";
import { arms, letsGo, loopSpan, loopStep } from "./loopModel";

// -- Type Imports --
import type { Selection } from "../selection";
import type { LyricsTransport } from "../useLyricsTransport";
import type { LeadMs, LoopSpan } from "./loopModel";

// -- i18n Imports --
import { useT } from "../../../../i18n";

const DEFAULT_LEAD: LeadMs = 1000;

export interface LineLoop {
  playing: boolean;
  /** Whether the bound line has a span to play. */
  canPlay: boolean;
  toggle: () => void;
  /** Stops a running loop and its audio; false when none runs. */
  stop: () => boolean;
  leadMs: LeadMs;
  setLead: (ms: LeadMs) => void;
  loop: boolean;
  setLoop: (on: boolean) => void;
  /** The lead-in drawn on the strip, 0 for none. */
  stripLeadMs: number;
  /** The looped span the seek bar shades while it plays, in play time. */
  mark: { fromMs: number; toMs: number } | null;
}

/**
 * The loop over line `n` of the list, spanning `startMs` to `endMs` in play time, read again each render so it
 * stays on the highlighted line through edits. `selection` is the list's selection signal; it alone moves
 * the loop to another line, announced through `say` unless a stamp advanced it.
 */
export function useLineLoop({
  on,
  n,
  startMs,
  endMs,
  selection,
  durationMs,
  transport,
  say,
}: {
  on: boolean;
  n: number;
  startMs: number | null;
  endMs: number | null;
  selection: Selection;
  durationMs: number;
  transport: LyricsTransport;
  say: (text: string) => void;
}): LineLoop {
  const t = useT();
  const [leadMs, setLead] = useState<LeadMs>(DEFAULT_LEAD);
  const [loop, setLoop] = useState(true);
  const [playing, setPlaying] = useState(false);
  const span = loopSpan(startMs, endMs, leadMs, durationMs);
  const moved = (): string => t((d) => d.lyricsEditor.tuneLoopMoved, { n });
  const live = useRef({ transport, span, loop, playing, durationMs, selection, moved, say });
  live.current = { transport, span, loop, playing, durationMs, selection, moved, say };
  // The last start: when it was asked for, the seek mark it left, whether its turn is armed and its audio heard.
  const run = useRef({ at: 0, mark: "", armed: false, heard: false, token: 0 });

  const start = (s: LoopSpan) => {
    const { transport: tr, durationMs: songMs } = live.current;
    const token = tr.playRange(s.fromMs, Math.max(songMs, s.wrapMs));
    run.current = { at: performance.now(), mark: tr.seekMark(), armed: false, heard: false, token };
  };

  // Stops what sounds and takes back the last start, which may not have sounded yet.
  const quit = () => {
    const tr = live.current.transport;
    tr.halt();
    tr.cancelRange(run.current.token);
    setPlaying(false);
  };

  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const { transport: tr, span: s, loop: wraps } = live.current;
      const r = run.current;
      if (!s) {
        quit();
        return;
      }
      // The turn comes first, so audio that ran out at the end still wraps rather than ends the loop.
      const pos = tr.positionMs();
      if (arms(pos, s, wraps)) r.armed = true;
      const step = loopStep(pos, s, wraps, r.armed);
      if (step === "halt") {
        quit();
        return;
      }
      if (step === "wrap") {
        start(s);
        frame = requestAnimationFrame(tick);
        return;
      }
      const sounding = tr.isSounding();
      // Audio counts as heard once the engine reports the start this loop asked for, not the one before.
      if (sounding && tr.seekMark() !== r.mark) r.heard = true;
      if (letsGo(sounding, r.heard, performance.now() - r.at)) {
        // A start that never sounded may still arrive: take it back so it never plays on unlooped.
        if (!r.heard) tr.cancelRange(r.token);
        setPlaying(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  // Only a new selection signal moves the loop: an advance quietly, a pick with a word. Between signals
  // it plays whatever line the highlight holds, so rows renumbered under it never restart it.
  const seenSeq = useRef(selection.seq);
  useEffect(() => {
    const { playing: looping, span: s, selection: now } = live.current;
    const rebind = rebindOf(seenSeq.current, now);
    seenSeq.current = now.seq;
    if (rebind === "keep" || !looping) return;
    if (!s) {
      quit();
      return;
    }
    start(s);
    if (rebind === "announce") live.current.say(live.current.moved());
  }, [selection.seq]);

  // Folding the tuner, or leaving the Lines pass or Timing, stops the loop with its audio.
  useEffect(() => {
    if (on || !live.current.playing) return;
    quit();
  }, [on]);

  const stop = (): boolean => {
    if (!playing) return false;
    quit();
    return true;
  };

  const toggle = () => {
    if (stop()) return;
    if (!span) return;
    setPlaying(true);
    start(span);
  };

  return {
    playing,
    canPlay: span != null,
    toggle,
    stop,
    leadMs,
    setLead,
    loop,
    setLoop,
    stripLeadMs: startMs == null ? 0 : leadMs,
    mark: playing && span ? { fromMs: span.fromMs, toMs: span.endMs } : null,
  };
}
