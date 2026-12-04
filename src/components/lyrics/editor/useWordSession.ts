// -- Framework Imports --
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";

// -- Utils Imports --
import { dropStep, redo, stampLabel, undo } from "../../../lib/lyrics/draftModel";
import { isRtl, unitsOf } from "../../../lib/lyrics/wordMarks";
import { resolveWordKey } from "../../shell/resolveShortcut";
import { fileStamp, playTimeOf } from "../../../state/lyrics/timing";
import { heldAt, heldOffsets, offsetFrom, seedsAt } from "../../../state/lyrics/heldMarks";
import {
  WORD_FINE_MS,
  WORD_NUDGE_MS,
  boundaryAt,
  dropSplitStamp,
  heldSplitsOf,
  pendingMisfit,
  endWordBefore,
  pendingEndBefore,
  keepSeeds,
  loopOf,
  seedsOf,
  setBoundary,
  stampLineEnd,
  stampWord,
  wordRows,
} from "../../../state/lyrics/wordTiming";
import { dragBoundary, wordGrips } from "../../../state/lyrics/wordDrag";
import { frameLatest } from "./tuner/frameLatest";
import { STOP_WHY } from "./tuner/stopWhy";

// -- Type Imports --
import type { DraftModel, UndoStep } from "../../../lib/lyrics/draftModel";
import type { Bound } from "../../../state/lyrics/lineTune";
import type { WordUnit } from "../../../lib/lyrics/wordMarks";
import type { HeldSplits, PendingEnd, WordRow } from "../../../state/lyrics/wordTiming";
import type { LyricsTransport } from "./useLyricsTransport";
import type { StripWordDrag } from "./tuner/StripWordLane";

// -- i18n Imports --
import { useLocale, useT } from "../../../i18n";

/** The status line under the keys, with a sequence so a repeated sentence is read again. */
export interface WordStatus {
  text: string;
  seq: number;
}

/** The Words pass: the open line, its units and cursor, the loop, and what its keys and clicks do. */
export interface WordSession {
  rows: WordRow[];
  at: number;
  row: WordRow | null;
  units: WordUnit[];
  /** The highlighted unit; `units.length` is the "end of line" slot. */
  cur: number;
  /** Each unit's seed, null where it has a stamp or no seed. */
  seeds: (number | null)[];
  /** Units stepped back over: their stamp shows struck until the next one replaces it. */
  stale: ReadonlySet<number>;
  /** The unit that flashes after a refused stamp. */
  flash: number | null;
  /** The words row shows the karaoke sweep, while Preview line plays. */
  sweep: boolean;
  pass: number;
  looping: boolean;
  rtl: boolean;
  /** A word end waiting for the next word's stamp, on the open line. */
  pendingEnd: PendingEnd | null;
  /** The seeds and pending end, as offsets from the open line's start: what a move of the start carries. */
  held: number[];
  /** Where the split caret stands while "/" is open, as an offset in the line's text. */
  splitAt: number | null;
  status: WordStatus | null;
  /** The span the line loops over, in play time. */
  loop: { fromMs: number; toMs: number } | null;
  /** The open line's word boundaries the strip can drag, null with no open line. */
  drag: StripWordDrag | null;
  /** Handles a key on the list or the editor ground; true when it acted. */
  onKey: (event: KeyboardEvent) => boolean;
  pickLine: (index: number) => void;
  pickUnit: (j: number) => void;
  /** Adds or removes a split at a character offset of the open line (Alt+click). */
  toggleSplit: (offset: number) => void;
  toggleLoop: () => void;
  previewLine: () => void;
  keep: () => void;
  /** Opens draft row `row` with unit `unit` highlighted, as "Time it" does. */
  open: (row: number, unit?: number) => void;
}

const FLASH_MS = 600;
// A loop restarts this close to its end, before the engine reports the preview over.
const LOOP_EDGE_MS = 15;
// How long a restarted loop may take to sound before silence counts as the user stopping it.
const START_GRACE_MS = 1500;
// The play head must come back this far inside the span before its end counts again, so a late status
// of the pass that just ended cannot restart the loop twice.
const REARM_MS = 100;

/** The code point offsets strictly inside `from`..`to` of `text`. */
function innerOffsets(text: string, from: number, to: number): number[] {
  const out: number[] = [];
  let at = from;
  for (const ch of text.slice(from, to)) {
    at += ch.length;
    if (at < to) out.push(at);
  }
  return out;
}

/** The whole word a unit belongs to: from the first unit of its run of splits to the last. */
function wordAround(units: readonly WordUnit[], j: number): { from: number; to: number } {
  let a = j;
  while (a > 0 && units[a].split) a--;
  let b = j;
  while (b + 1 < units.length && units[b + 1].split) b++;
  return { from: units[a].from, to: units[b].to };
}

/**
 * The Words pass session over the draft. Opening a line highlights its first unit with no stamp; a line
 * with no word stamps at all is seeded from the interpolated sweep. Enter stamps at the play head and
 * moves on, so the line is tapped along; Tab and the Alt arrows correct one boundary at a time, and a
 * word's start drags on the tuner strip within the same bounds, one undo step per drag. The loop
 * plays the open line through the editor's transport and restarts at its end. Every result is said on
 * the status line. Seeds and splits without a stamp live here only, until the user keeps or stamps them;
 * a split is held against its line's text, so an edit that moves or changes the line lets it go. Seeds
 * and a pending end are held against the line's start, so they move with it as its word stamps do. The
 * whole session starts afresh when `entryId` changes.
 */
export function useWordSession({
  entryId,
  model,
  transport,
  patch,
}: {
  entryId: number;
  model: DraftModel | null;
  transport: LyricsTransport;
  patch: (edit: (model: DraftModel) => DraftModel) => void;
}): WordSession {
  const t = useT();
  const locale = useLocale();
  const rows = useMemo(() => (model ? wordRows(model) : []), [model]);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [cur, setCur] = useState(0);
  // Each unit's seed, as an offset from the line's start.
  const [seedMap, setSeedMap] = useState<Map<number, number>>(new Map());
  const [stale, setStale] = useState<ReadonlySet<number>>(new Set());
  const [heldSplits, setSplits] = useState<HeldSplits>(new Map());
  const [flash, setFlash] = useState<number | null>(null);
  const [sweep, setSweep] = useState(false);
  const [pass, setPass] = useState(1);
  const [looping, setLooping] = useState(false);
  const [once, setOnce] = useState(false);
  const [splitAt, setSplitAt] = useState<number | null>(null);
  const [status, setStatus] = useState<WordStatus | null>(null);
  // Shift+Enter before an unstamped word: written with that word's stamp, dropped on leaving the line.
  // `lineMs` is the line's start when it was set, so the end follows a moved start.
  const [pending, setPending] = useState<(PendingEnd & { row: number; word: string; lineMs: number }) | null>(null);
  // The bound a running boundary drag is held at, in file time.
  const [dragStop, setDragStop] = useState<Bound | null>(null);
  const gesture = useRef<{
    b: number;
    from: number | null;
    step: UndoStep | null;
    ms: number | null;
    stop: Bound | null;
  } | null>(null);

  useEffect(() => {
    setOpenRow(null);
    setSeedMap(new Map());
    setStale(new Set());
    setSplits(new Map());
    setSweep(false);
    setLooping(false);
    setOnce(false);
    setSplitAt(null);
    setPending(null);
    setStatus(
      pending ? { text: t((d) => d.lyricsEditor.wordEndLeft, { word: pending.word }), seq: (status?.seq ?? 0) + 1 } : null,
    );
  }, [entryId]);

  const splitsOf = (r: WordRow) => heldSplitsOf(heldSplits, r);

  const found = rows.findIndex((r) => r.row === openRow);
  const at = found >= 0 ? found : rows.length > 0 ? 0 : -1;
  const row = at >= 0 ? rows[at] : null;
  const units = useMemo(() => (row ? unitsOf(row.line, splitsOf(row)) : []), [row, heldSplits]);
  const seeds = row ? seedsAt(units, seedMap, row.startMs) : [];
  const pendingHere =
    pending && row && pending.row === row.row
      ? { unit: pending.unit, ms: heldAt(offsetFrom(pending.ms, pending.lineMs), row.startMs), word: pending.word }
      : null;
  const offsetMs = model?.offsetMs ?? 0;
  const span = row ? loopOf(row, units) : null;
  const loop = span ? { fromMs: playTimeOf(span.fromMs, offsetMs), toMs: playTimeOf(span.toMs, offsetMs) } : null;
  const n = units.length;

  const live = useRef({ transport, loop, once, looping });
  live.current = { transport, loop, once, looping };
  const startedAt = useRef(0);
  const armed = useRef(false);

  const say = (text: string) => setStatus((s) => ({ text, seq: (s?.seq ?? 0) + 1 }));
  const shown = (ms: number) => stampLabel(playTimeOf(ms, offsetMs));
  const nameOf = (j: number) => (j < n ? units[j].text : t((d) => d.lyricsEditor.endOfLine));

  // Plays the open line's span from `fromMs`, looping or once.
  const play = (span: { fromMs: number; toMs: number }, fromMs: number, asOnce: boolean) => {
    startedAt.current = performance.now();
    armed.current = false;
    setLooping(!asOnce);
    setOnce(asOnce);
    transport.playRange(fromMs, span.toMs);
  };

  // The loop: restart at the span's end, stop a single play there, and let go once the audio stops.
  useEffect(() => {
    if (!looping && !once) return;
    let frame = 0;
    const tick = () => {
      const { transport: tr, loop: span, once: single } = live.current;
      if (!span) return;
      const now = performance.now();
      const pos = tr.positionMs();
      if (pos < span.toMs - REARM_MS) armed.current = true;
      if (armed.current && pos >= span.toMs - LOOP_EDGE_MS) {
        if (single) {
          if (tr.source === "main") tr.halt();
          setOnce(false);
          return;
        }
        startedAt.current = now;
        armed.current = false;
        setPass((p) => p + 1);
        tr.playRange(span.fromMs, span.toMs);
      } else if (!tr.isSounding() && now - startedAt.current > START_GRACE_MS) {
        setLooping(false);
        setOnce(false);
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [looping, once]);

  // A line the draft can no longer list closes with its session.
  useEffect(() => {
    if (openRow != null && found < 0) setOpenRow(null);
  }, [openRow, found]);

  const edit = (op: (m: DraftModel) => DraftModel | null): boolean | null => {
    let result: boolean | null = null;
    patch((m) => {
      const next = op(m);
      result = next != null;
      return next ?? m;
    });
    return result;
  };

  const refuse = (j: number) => {
    say(t((d) => d.lyricsEditor.wordRefused, { time: stampLabel(transport.positionMs()), word: nameOf(j) }));
    setFlash(j);
    window.setTimeout(() => setFlash((f) => (f === j ? null : f)), FLASH_MS);
  };

  const unstale = (j: number) => {
    if (!stale.has(j)) return;
    const next = new Set(stale);
    next.delete(j);
    setStale(next);
  };

  // Opens list line `index`: highlight on its first unit with no stamp, seeds for a line with none.
  const openLine = (index: number, unit?: number) => {
    const target = rows[index];
    if (!target) return;
    if (pending && pending.row !== target.row) {
      say(t((d) => d.lyricsEditor.wordEndLeft, { word: pending.word }));
      setPending(null);
    }
    const targetUnits = unitsOf(target.line, splitsOf(target));
    const free = targetUnits.findIndex((u) => u.startMs == null);
    const seedsNow = new Map<number, number>();
    if (targetUnits.length > 0 && targetUnits.every((u) => u.startMs == null)) {
      seedsOf(target, targetUnits).forEach((ms, j) => seedsNow.set(targetUnits[j].from, offsetFrom(ms, target.startMs)));
    }
    setOpenRow(target.row);
    setCur(unit ?? (free < 0 ? 0 : free));
    setSeedMap(seedsNow);
    setStale(new Set());
    setSplitAt(null);
    setSweep(false);
    setPass(1);
    const next = loopOf(target, targetUnits);
    const from = playTimeOf(next.fromMs, offsetMs);
    if (looping || once) play({ fromMs: from, toMs: playTimeOf(next.toMs, offsetMs) }, from, false);
    else transport.moveTo(from);
  };

  const moveLine = (d: number) => {
    const next = Math.max(0, Math.min(rows.length - 1, at + d));
    if (next !== at) openLine(next);
  };

  const sayFocus = (j: number) => {
    if (j >= n) {
      const end = units[n - 1]?.endMs;
      say(end != null ? t((d) => d.lyricsEditor.lineEndsAt, { time: shown(end) }) : nameOf(j));
      return;
    }
    const ms = boundaryAt(row as WordRow, units, seeds, j);
    say(
      ms == null
        ? t((d) => d.lyricsEditor.wordUntimed, { word: units[j].text })
        : t((d) => d.lyricsEditor.wordAt, { word: units[j].text, time: shown(ms) }),
    );
  };

  const keep = () => {
    if (!row) return;
    const count = seeds.filter((s) => s != null).length;
    if (count === 0) return;
    if (edit((m) => keepSeeds(m, row, units, seeds))) {
      setSeedMap(new Map());
      say(t((d) => d.lyricsEditor.seedsKept, { n: count }));
    } else {
      say(t((d) => d.lyricsEditor.seedOutside));
    }
  };

  const toggleLoop = () => {
    if (!loop) return;
    setSweep(false);
    if (transport.isSounding()) {
      transport.halt();
      setLooping(false);
      setOnce(false);
      return;
    }
    const head = transport.positionMs();
    const from = head >= loop.fromMs && head < loop.toMs - 10 ? head : loop.fromMs;
    play(loop, from, false);
  };

  const previewLine = () => {
    if (!loop) return;
    setSweep(true);
    play(loop, loop.fromMs, true);
  };

  // Puts a split at `offset`, or takes one away; a split that carries a stamp loses it in one undo step.
  const toggleSplit = (offset: number) => {
    if (!row) return;
    const unit = units.find((u) => u.from === offset && u.split);
    const own = splitsOf(row);
    const next = new Map(heldSplits);
    const text = row.line.text;
    const word = units.find((u) => u.from <= offset && u.to >= offset)?.text ?? "";
    if (unit) {
      next.set(row.row, { text, at: own.filter((o) => o !== offset) });
      if (unit.startMs != null) edit((m) => dropSplitStamp(m, row, offset));
      const whole = wordAround(units, units.indexOf(unit));
      say(t((d) => d.lyricsEditor.splitRemoved, { word: row.line.text.slice(whole.from, whole.to) }));
    } else {
      const inside = units.find((u) => u.from < offset && u.to > offset);
      if (!inside) return;
      next.set(row.row, { text, at: [...own, offset] });
      say(
        t((d) => d.lyricsEditor.splitAdded, {
          word,
          first: row.line.text.slice(inside.from, offset),
          second: row.line.text.slice(offset, inside.to),
        }),
      );
    }
    setSplits(next);
  };

  const onSplitKey = (action: string): boolean => {
    if (splitAt == null || !row) return false;
    const j = Math.min(cur, n - 1);
    const whole = wordAround(units, j);
    const stops = innerOffsets(row.line.text, whole.from, whole.to);
    const i = stops.indexOf(splitAt);
    if (action === "left" || action === "right") {
      // The caret moves the way the arrow points, so in a right-to-left line Left is later.
      const step = (action === "left" ? -1 : 1) * (isRtl(row.line.text) ? -1 : 1);
      setSplitAt(stops[Math.max(0, Math.min(stops.length - 1, i + step))] ?? splitAt);
      return true;
    }
    if (action === "stamp") {
      toggleSplit(splitAt);
      setSplitAt(null);
      return true;
    }
    if (action === "escape" || action === "split") {
      setSplitAt(null);
      return true;
    }
    return false;
  };

  const nudge = (direction: -1 | 1, step: number) => {
    if (!row) return;
    const rtl = isRtl(row.line.text);
    const base = boundaryAt(row, units, seeds, cur) ?? fileStamp(transport.positionMs(), offsetMs);
    // Visual: the boundary moves the way the arrow points, so in a right-to-left line Left is later.
    const ms = base + direction * (rtl ? -1 : 1) * step;
    const done = edit((m) => setBoundary(m, row, units, seeds, cur, ms, null, pendingHere).model);
    if (!done) return;
    if (cur < n) {
      const left = new Map(seedMap);
      left.delete(units[cur].from);
      setSeedMap(left);
      unstale(cur);
    }
    setSweep(false);
    say(
      cur < n
        ? t((d) => d.lyricsEditor.wordAt, { word: units[cur].text, time: shown(Math.max(0, ms)) })
        : t((d) => d.lyricsEditor.lineEndsAt, { time: shown(Math.max(0, ms)) }),
    );
  };

  const stamp = () => {
    if (!row) return;
    const pos = transport.positionMs();
    setSweep(false);
    if (cur >= n) {
      const done = edit((m) => stampLineEnd(m, row, units, pos, stale));
      if (done === false) refuse(n);
      if (!done) return;
      const cut = row.nextMs != null && fileStamp(pos, offsetMs) >= row.nextMs;
      say(cut ? t((d) => d.lyricsEditor.lineEndsCut) : t((d) => d.lyricsEditor.lineEndsAt, { time: stampLabel(pos) }));
      moveLine(1);
      return;
    }
    const waiting = pendingHere && pendingHere.unit === cur - 1 ? pendingHere : null;
    const done = edit((m) => stampWord(m, row, units, cur, pos, stale, waiting));
    if (done === false) refuse(cur);
    if (!done) return;
    unstale(cur);
    const stamped = t((d) => d.lyricsEditor.wordStamped, { word: units[cur].text, time: stampLabel(pos) });
    if (waiting) {
      setPending(null);
      const misfit = pendingMisfit(row, units, waiting);
      const dropped = fileStamp(pos, offsetMs) < waiting.ms;
      const word = waiting.word;
      const note =
        misfit === "outside"
          ? t((d) => d.lyricsEditor.wordEndOutside, { word })
          : misfit
            ? t((d) => d.lyricsEditor.wordEndBeforeStart, { word })
            : dropped
              ? t((d) => d.lyricsEditor.wordEndDropped, { word, next: units[cur].text })
              : null;
      say(note ? `${stamped}. ${note}` : stamped);
    } else {
      say(stamped);
    }
    setCur(cur + 1);
  };

  // One move of a boundary drag, to play time `playMs`; every move after the first folds into its step.
  const dragTo = (b: number, playMs: number) => {
    const g = gesture.current;
    if (!row || !g || g.b !== b) return;
    patch((m) => {
      const r = dragBoundary(m, row, units, seeds, b, fileStamp(playMs, m.offsetMs), g.step, pendingHere);
      if (r.step) g.step = r.step;
      g.stop = r.stop;
      g.ms = r.stop?.ms ?? fileStamp(playMs, m.offsetMs);
      return r.model;
    });
    setDragStop(g.stop);
  };
  const dragRef = useRef(dragTo);
  dragRef.current = dragTo;
  const [frame] = useState(() => frameLatest<{ b: number; ms: number }>((v) => dragRef.current(v.b, v.ms)));
  useEffect(() => frame.cancel, [frame]);

  // The drag's boundary takes the highlight, so the Alt arrows go on from where it was let go.
  const dragStart = (b: number) => {
    gesture.current = { b, from: row ? boundaryAt(row, units, seeds, b) : null, step: null, ms: null, stop: null };
    setCur(b);
    setSplitAt(null);
    setSweep(false);
  };

  const dragEnd = (b: number) => {
    frame.flush();
    const g = gesture.current;
    gesture.current = null;
    setDragStop(null);
    if (!g || g.ms == null || b >= n) return;
    // Let go where it began: no step, and a seed stays a seed.
    if (g.ms === g.from) {
      patch((m) => dropStep(m, g.step));
      return;
    }
    const left = new Map(seedMap);
    left.delete(units[b].from);
    setSeedMap(left);
    unstale(b);
    const time = shown(g.ms);
    const held = g.stop;
    say(
      held
        ? t((d) => d.lyricsEditor.tuneHeld, { time, why: t(STOP_WHY[held.why]).toLocaleLowerCase(locale) })
        : t((d) => d.lyricsEditor.wordAt, { word: units[b].text, time }),
    );
  };

  const onKey = (event: KeyboardEvent): boolean => {
    const action = resolveWordKey(event);
    if (action == null || !row) return false;
    if (onSplitKey(action)) {
      event.preventDefault();
      return true;
    }
    if (action === "next" && cur >= n) return false;
    if (action === "prev" && cur <= 0) return false;
    if (action === "escape" && !transport.isSounding()) return false;
    if (action === "left" || action === "right") return false;
    event.preventDefault();
    // A held key acts once: its repeats would stamp the words after it at the same moment.
    if (event.repeat && (action === "stamp" || action === "endBefore" || action === "back")) return true;
    switch (action) {
      case "stamp":
        stamp();
        break;
      case "endBefore": {
        const pos = transport.positionMs();
        setSweep(false);
        const done = edit((m) => endWordBefore(m, row, units, cur, pos, stale));
        const later = done === false && model ? pendingEndBefore(model, units, cur, pos, stale) : null;
        if (later) {
          const word = units[cur - 1].text;
          setPending({ ...later, row: row.row, word, lineMs: row.startMs });
          say(t((d) => d.lyricsEditor.wordEndPending, { word, time: stampLabel(pos) }));
        } else if (done === false) refuse(Math.max(0, cur - 1));
        else if (done) {
          const word = units[cur - 1].text;
          say(t((d) => d.lyricsEditor.wordEndsAt, { word, time: stampLabel(pos) }));
        }
        break;
      }
      case "keepSeeds":
        keep();
        break;
      case "back": {
        setSweep(false);
        if (cur <= 0) {
          say(t((d) => d.lyricsEditor.wordFirst));
          break;
        }
        const j = cur - 1;
        if (j < n && units[j].startMs != null) setStale(new Set(stale).add(j));
        setCur(j);
        say(t((d) => d.lyricsEditor.wordBack, { word: nameOf(j) }));
        break;
      }
      case "toggle":
        toggleLoop();
        break;
      case "preview":
        previewLine();
        break;
      case "escape":
        transport.halt();
        setLooping(false);
        setOnce(false);
        break;
      case "next":
      case "prev": {
        const j = cur + (action === "next" ? 1 : -1);
        setCur(j);
        sayFocus(j);
        break;
      }
      case "nudgeLeft":
      case "nudgeRight":
        nudge(action === "nudgeLeft" ? -1 : 1, WORD_NUDGE_MS);
        break;
      case "fineLeft":
      case "fineRight":
        nudge(action === "fineLeft" ? -1 : 1, WORD_FINE_MS);
        break;
      case "up":
      case "down":
        moveLine(action === "up" ? -1 : 1);
        break;
      case "lineNudge":
        say(t((d) => d.lyricsEditor.lineNudgeHere));
        break;
      case "split": {
        const j = Math.min(cur, n - 1);
        const whole = wordAround(units, j);
        const stops = innerOffsets(row.line.text, whole.from, whole.to);
        if (stops.length === 0) {
          say(t((d) => d.lyricsEditor.splitNone, { word: units[j].text }));
          break;
        }
        setSplitAt(stops[Math.floor(stops.length / 2)]);
        say(t((d) => d.lyricsEditor.splitCaret, { word: row.line.text.slice(whole.from, whole.to) }));
        break;
      }
      case "undo":
        patch(undo);
        break;
      case "redo":
        patch(redo);
        break;
    }
    return true;
  };

  const pickLine = (index: number) => {
    if (index !== at) openLine(index);
  };

  const pickUnit = (j: number) => {
    setCur(j);
    setSplitAt(null);
    sayFocus(j);
  };

  const open = (draftRow: number, unit?: number) => {
    const index = rows.findIndex((r) => r.row === draftRow);
    openLine(index < 0 ? 0 : index, unit);
  };

  return {
    rows,
    at,
    row,
    units,
    cur: Math.min(cur, n),
    seeds,
    stale,
    flash,
    sweep,
    pass,
    looping: looping || once,
    rtl: row ? isRtl(row.line.text) : false,
    pendingEnd: pendingHere ? { unit: pendingHere.unit, ms: pendingHere.ms } : null,
    held: row ? heldOffsets(seeds, pendingHere?.ms ?? null, row.startMs) : [],
    splitAt,
    status,
    loop,
    drag: row
      ? {
          grips: wordGrips(row, units, seeds, pendingHere).map((g) => ({
            b: g.b,
            ms: playTimeOf(g.ms, offsetMs),
            text: units[g.b].text,
            min: playTimeOf(g.min.ms, offsetMs),
            max: playTimeOf(g.max.ms, offsetMs),
          })),
          stop: dragStop
            ? { ...dragStop, ms: playTimeOf(dragStop.ms, offsetMs), at: playTimeOf(dragStop.at, offsetMs) }
            : null,
          onDragStart: dragStart,
          onDrag: (b, ms) => frame.push({ b, ms }),
          onDragEnd: dragEnd,
        }
      : null,
    onKey,
    pickLine,
    pickUnit,
    toggleSplit,
    toggleLoop,
    previewLine,
    keep,
    open,
  };
}
