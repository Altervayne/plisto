// -- Framework Imports --
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ClipboardEvent, FocusEvent, KeyboardEvent } from "react";

// -- Icon Imports --
import { AudioLines } from "lucide-react";

// -- Component Imports --
import { Tooltip } from "../../common/Tooltip";

// -- Utils Imports --
import {
  deleteRows,
  editText,
  joinUp,
  pasteText,
  redo,
  replaceRows,
  rowLines,
  splitRow,
  stampLabel,
  undo,
} from "../../../lib/lyrics/draftModel";
import { looksLikeLrc } from "../../../lib/lyrics/pasteLrc";
import { hasWordStamps, unitsOf } from "../../../lib/lyrics/wordMarks";

// -- Type Imports --
import type { DraftModel } from "../../../lib/lyrics/draftModel";
import type { LyricsLine } from "../../../types";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./TextBody.module.css";

const BLANK: LyricsLine = { raw: "", stamps: [], words: [], text: "", tag: null, edited: false, ending: null };

/** What the file's tags offer as a start, for an empty draft. */
export interface TagsSeed {
  lines: number;
  synced: boolean;
}

/** Whole rows picked with Shift+Up/Down or a second Ctrl+A: from `anchor` to `focus`, either way. */
interface RowRange {
  anchor: number;
  focus: number;
}

/** The gutter of a row: its first stamp as the file shows it, a blank for an untimed blank line. */
function gutterOf(line: LyricsLine, offsetMs: number): { text: string; untimed: boolean } {
  if (line.stamps.length === 0) return { text: line.text.trim() ? "--:--.--" : "", untimed: true };
  const more = line.stamps.length > 1 ? ` +${line.stamps.length - 1}` : "";
  return { text: `[${stampLabel(line.stamps[0] - offsetMs)}]${more}`, untimed: false };
}

/** How many of a line's words carry a stamp, for a line with word timing; null for one without. */
function wordTiming(line: LyricsLine): { done: number; n: number } | null {
  if (!hasWordStamps(line)) return null;
  const units = unitsOf(line);
  return { done: units.filter((u) => u.startMs != null).length, n: units.length };
}

// A field grows to its wrapped text, so a long line wraps instead of scrolling.
function fitHeight(field: HTMLTextAreaElement): void {
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
}

// Whether the caret can leave the field upward or downward: always on a one-line field, else only from
// its first or last character, so the arrows still walk the wrapped lines inside it.
function atEdge(field: HTMLTextAreaElement, up: boolean): boolean {
  const lineHeight = parseFloat(getComputedStyle(field).lineHeight);
  const wrapped = Number.isFinite(lineHeight) && field.scrollHeight > lineHeight * 1.5;
  if (!wrapped) return true;
  return up ? field.selectionStart === 0 : field.selectionEnd === field.value.length;
}

/**
 * The editor's text: one wrapping field per lyric line, so every edit lands on a known line and its
 * stamps go where the draft model says. Enter splits, Backspace at a line's start and Delete at its end
 * join, the arrows walk the lines, pasted text becomes lines with its LRC stamps read, and Ctrl+Z /
 * Ctrl+Y step the draft's own history, text and stamps together. Shift+Up/Down at a line's edge, or a
 * second Ctrl+A, picks whole rows: Delete removes them, and typing or a paste replaces them with new
 * lines. A synced draft shows each line's stamp in a gutter that is out of the tab order and hidden from
 * assistive tech; only the line being edited is a tab stop. Word stamps stay hidden in the text: a mark
 * in the gutter says the line has word timing, warning-coloured once an edit left a word without a stamp,
 * and the field's description says the same. `focusSeq` grows when the body should take focus, at the
 * start of its first line.
 */
export function TextBody({
  model,
  offsetMs,
  synced,
  readOnly,
  focusSeq,
  seed,
  onSeed,
  onPatch,
}: {
  model: DraftModel;
  offsetMs: number;
  synced: boolean;
  readOnly: boolean;
  focusSeq: number;
  seed: TagsSeed | null;
  onSeed: () => void;
  onPatch: (edit: (model: DraftModel) => DraftModel) => void;
}) {
  const t = useT();
  const descBase = useId();
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const fields = useRef<Array<HTMLTextAreaElement | null>>([]);
  const [active, setActive] = useState(0);
  const [range, setRange] = useState<RowRange | null>(null);
  const lines = rowLines(model);
  const empty = lines.length === 0;
  const shown = empty ? [BLANK] : lines;
  const last = shown.length - 1;
  const lo = range ? Math.min(range.anchor, range.focus, last) : -1;
  const hi = range ? Math.min(Math.max(range.anchor, range.focus), last) : -1;

  useLayoutEffect(() => {
    for (const field of fields.current) if (field) fitHeight(field);
  });

  // A narrower pane wraps more, so the fields fit again when the body resizes.
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      for (const field of fields.current) if (field) fitHeight(field);
    });
    observer.observe(body);
    return () => observer.disconnect();
  }, []);

  // An edit that moves the caret (a split, a join, an undo) puts it on its row.
  useEffect(() => {
    const caret = model.caret;
    if (model.caretSeq === 0 || !caret) return;
    const field = fields.current[Math.min(caret.row, last)];
    field?.focus();
    field?.setSelectionRange(caret.at, caret.at);
  }, [model.caretSeq]);

  useEffect(() => {
    if (focusSeq === 0) return;
    const field = fields.current[0];
    field?.focus();
    field?.setSelectionRange(0, 0);
  }, [focusSeq]);

  const moveTo = (row: number, at: number) => {
    const field = fields.current[row];
    if (!field) return;
    field.focus();
    const to = Math.min(at, field.value.length);
    field.setSelectionRange(to, to);
  };

  const pick = (next: RowRange) => {
    setRange(next);
    moveTo(next.focus, 0);
  };

  const onRangeKey = (event: KeyboardEvent<HTMLTextAreaElement>, picked: RowRange) => {
    const mod = event.ctrlKey || event.metaKey;
    if (event.shiftKey && !mod && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      event.preventDefault();
      const step = event.key === "ArrowUp" ? -1 : 1;
      pick({ ...picked, focus: Math.min(Math.max(picked.focus + step, 0), last) });
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setRange(null);
      return;
    }
    if (mod || event.altKey) return;
    if (readOnly) {
      setRange(null);
      return;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      event.preventDefault();
      setRange(null);
      onPatch((m) => deleteRows(m, lo, hi));
    } else if (event.key === "Enter" || event.key.length === 1) {
      event.preventDefault();
      setRange(null);
      const text = event.key === "Enter" ? "" : event.key;
      onPatch((m) => replaceRows(m, lo, hi, text));
    } else if (event.key !== "Shift") {
      setRange(null);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>, row: number) => {
    // An IME composing a character owns Enter and the arrows until it commits.
    if (event.nativeEvent.isComposing) return;
    const field = event.currentTarget;
    const from = field.selectionStart;
    const to = field.selectionEnd;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    if (mod && !event.altKey && (key === "z" || key === "y")) {
      // The field's own undo would bring text back without its stamps.
      event.preventDefault();
      setRange(null);
      onPatch(key === "y" || event.shiftKey ? redo : undo);
      return;
    }
    if (mod && !event.altKey && key === "a") {
      // The first Ctrl+A selects the line, the second every line.
      if (range || (from === 0 && to === field.value.length)) {
        event.preventDefault();
        setRange({ anchor: 0, focus: last });
      }
      return;
    }
    if (range) {
      onRangeKey(event, range);
      return;
    }
    if (mod || event.altKey) return;
    const collapsed = from === to;
    if (event.shiftKey && event.key === "ArrowUp" && from === 0 && row > 0) {
      event.preventDefault();
      pick({ anchor: row, focus: row - 1 });
    } else if (event.shiftKey && event.key === "ArrowDown" && to === field.value.length && row < last) {
      event.preventDefault();
      pick({ anchor: row, focus: row + 1 });
    } else if (event.shiftKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
      return;
    } else if (readOnly) {
      return;
    } else if (event.key === "Enter") {
      event.preventDefault();
      onPatch((m) => splitRow(m, row, from, to));
    } else if (event.key === "Backspace" && collapsed && from === 0 && row > 0) {
      event.preventDefault();
      onPatch((m) => joinUp(m, row));
    } else if (event.key === "Delete" && collapsed && from === field.value.length && row < last) {
      event.preventDefault();
      onPatch((m) => joinUp(m, row + 1));
    } else if (event.key === "ArrowUp" && row > 0 && atEdge(field, true)) {
      event.preventDefault();
      moveTo(row - 1, from);
    } else if (event.key === "ArrowDown" && row < last && atEdge(field, false)) {
      event.preventDefault();
      moveTo(row + 1, from);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>, row: number) => {
    if (readOnly) return;
    const text = event.clipboardData.getData("text/plain");
    if (range) {
      event.preventDefault();
      setRange(null);
      onPatch((m) => replaceRows(m, lo, hi, text));
      return;
    }
    if (!/[\r\n]/.test(text) && !looksLikeLrc(text)) return;
    event.preventDefault();
    const field = event.currentTarget;
    const { selectionStart: from, selectionEnd: to } = field;
    onPatch((m) => pasteText(m, row, from, to, text));
  };

  const onCopy = (event: ClipboardEvent<HTMLTextAreaElement>, cut: boolean) => {
    if (!range) return;
    event.preventDefault();
    event.clipboardData.setData("text/plain", shown.slice(lo, hi + 1).map((l) => l.text).join("\n"));
    if (cut && !readOnly) {
      setRange(null);
      onPatch((m) => deleteRows(m, lo, hi));
    }
  };

  // Picked rows let go when focus leaves the text.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!bodyRef.current?.contains(event.relatedTarget as Node | null)) setRange(null);
  };

  const bodyClass = [styles.body, synced ? styles.synced : "", range ? styles.ranged : ""].join(" ");
  return (
    <div ref={bodyRef} className={bodyClass} onBlur={onBlur}>
      <div role="group" aria-label={t((d) => d.lyricsEditor.bodyLabel)}>
        {shown.map((line, row) => {
          const gap = line.stamps.length > 0 && line.text === "";
          const gutter = synced ? gutterOf(line, offsetMs) : null;
          const picked = row >= lo && row <= hi;
          const words = synced ? wordTiming(line) : null;
          let wordsLabel: string | null = null;
          if (words && words.done < words.n) {
            wordsLabel = t((d) => d.lyricsEditor.wordTimingPart, { n: words.n, done: words.done });
          } else if (words) {
            wordsLabel = t((d) => d.lyricsEditor.wordTimingMark, { n: words.n });
          }
          let placeholder: string | undefined;
          if (gap) placeholder = t((d) => d.lyricsEditor.gap);
          else if (empty) placeholder = t((d) => d.lyricsEditor.placeholder);
          return (
            <div key={row} className={picked ? `${styles.row} ${styles.picked}` : styles.row}>
              {gutter ? (
                <span
                  className={gutter.untimed && gutter.text ? `${styles.gutter} ${styles.untimed}` : styles.gutter}
                  aria-hidden="true"
                >
                  {gutter.text}
                  {words && wordsLabel ? (
                    <Tooltip label={wordsLabel}>
                      <span className={words.done < words.n ? `${styles.wordMark} ${styles.part}` : styles.wordMark}>
                        <AudioLines size={12} strokeWidth={1.8} />
                      </span>
                    </Tooltip>
                  ) : null}
                </span>
              ) : null}
              {wordsLabel ? (
                <span id={`${descBase}-${row}`} className={styles.srOnly}>
                  {wordsLabel}
                </span>
              ) : null}
              <textarea
                ref={(el) => {
                  fields.current[row] = el;
                }}
                className={gap ? `${styles.text} ${styles.gap}` : styles.text}
                rows={1}
                value={line.text}
                placeholder={placeholder}
                aria-label={t((d) => d.lyricsEditor.lineLabel, { n: row + 1 })}
                aria-describedby={wordsLabel ? `${descBase}-${row}` : undefined}
                dir="auto"
                spellCheck={false}
                autoComplete="off"
                readOnly={readOnly}
                tabIndex={row === Math.min(active, last) ? 0 : -1}
                onFocus={() => setActive(row)}
                onMouseDown={() => setRange(null)}
                onChange={(e) => {
                  // A line holds no line break: Enter splits, and a paste becomes lines.
                  const value = e.currentTarget.value.replace(/[\r\n]+/g, " ");
                  const at = e.currentTarget.selectionStart;
                  onPatch((m) => editText(m, row, value, at));
                }}
                onKeyDown={(e) => onKeyDown(e, row)}
                onPaste={(e) => onPaste(e, row)}
                onCopy={(e) => onCopy(e, false)}
                onCut={(e) => onCopy(e, true)}
              />
            </div>
          );
        })}
      </div>
      {empty && seed ? (
        <p className={styles.seed}>
          {seed.synced
            ? t((d) => d.lyricsEditor.tagsSynced, { n: seed.lines })
            : t((d) => d.lyricsEditor.tagsPlain, { n: seed.lines })}
          <button type="button" className={styles.textLink} onClick={onSeed}>
            {t((d) => d.lyricsEditor.startFromTags)}
          </button>
        </p>
      ) : null}
    </div>
  );
}
