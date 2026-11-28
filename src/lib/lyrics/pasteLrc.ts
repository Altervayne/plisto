/*
 * Reads pasted text into lyric lines, framework-free. Text copied from an LRC file keeps its timing:
 * leading `[mm:ss.xx]` stamps become the line's stamps instead of literal text, and `[key:value]` tag
 * lines are dropped, since tags are never edited as lyrics. A pasted `[offset:]` is folded into the
 * stamps, so each line shows at the same time under the draft's own offset.
 */

/** One pasted line: its lyric text and stamps in the draft's file time. */
export interface PastedLine {
  text: string;
  stamps: number[];
}

const STAMP = /^\[(\d+):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
// A tag needs its colon, so a section heading such as `[Chorus]` stays a lyric; `[#...]` is a comment.
const TAG = /^\[(?:#[^\]]*|([A-Za-z][\w-]*):([^\]]*))\]\s*$/;

/** The time of one `[mm:ss]`, `[mm:ss.x]`, `[mm:ss.xx]`, `[mm:ss.xxx]` or `[mm:ss:xx]` stamp, in ms. */
function stampMs(minutes: string, seconds: string, fraction: string | undefined): number {
  const frac = fraction ? Number(fraction.padEnd(3, "0")) : 0;
  return Number(minutes) * 60_000 + Number(seconds) * 1000 + frac;
}

/** Leading stamps and the text after them; a line with none comes back as its text. */
export function splitStamps(line: string): PastedLine {
  const stamps: number[] = [];
  let rest = line;
  for (let m = STAMP.exec(rest); m; m = STAMP.exec(rest)) {
    stamps.push(stampMs(m[1], m[2], m[3]));
    rest = rest.slice(m[0].length);
  }
  return { text: rest, stamps };
}

/** Whether pasted text holds LRC markup the editor must read rather than keep as text. */
export function looksLikeLrc(text: string): boolean {
  return text.split(/\r\n|\r|\n/).some((l) => STAMP.test(l.trimStart()) || TAG.test(l.trim()));
}

/**
 * The lines of a paste. Tag lines are dropped; a pasted `[offset:]` moves its lines' stamps so they
 * show at the same time under `draftOffsetMs`. Plain text comes back line for line, untimed.
 */
export function readPaste(text: string, draftOffsetMs: number): PastedLine[] {
  const raw = text.split(/\r\n|\r|\n/);
  let pastedOffset = 0;
  const lines: PastedLine[] = [];
  for (const line of raw) {
    const trimmed = line.trim();
    const tag = STAMP.test(trimmed) ? null : TAG.exec(trimmed);
    if (tag) {
      if (tag[1]?.toLowerCase() === "offset") pastedOffset = Number(tag[2].trim().replace(/^\+/, "")) || 0;      continue;
    }
    lines.push(STAMP.test(line.trimStart()) ? splitStamps(line.trimStart()) : { text: line, stamps: [] });
  }
  const shift = draftOffsetMs - pastedOffset;
  return lines.map((l) => ({ text: l.text, stamps: l.stamps.map((ms) => Math.max(0, ms + shift)) }));
}
