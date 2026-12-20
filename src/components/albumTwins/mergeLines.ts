/*
 * What a merge will do, as sentences. The backend works out every number for the chosen keeper; this only
 * words them, one line per effect, and the export note one line per destination. A run marked <b> in a
 * string reads bold, split out by boldParts so no markup is ever injected.
 */

// -- Type Imports --
import type { Translate } from "../../i18n";
import type { AlbumMergeExportLine, AlbumMergeFieldOutcome, AlbumMergePlanView } from "../../types";

/** The icon a line carries, named for what it is about. */
export type LineIcon = "move" | "renumber" | "info" | "field" | "cover" | "playlist" | "export";

/** One line of the preview: its icon, whether it warns, and its text with <b> runs. */
export interface PreviewLine {
  icon: LineIcon;
  warn: boolean;
  text: string;
}

/** The names a plan view only holds as ids. */
export interface PreviewNames {
  keeperTitle: string;
  albumTitle: (albumId: number) => string;
  playlistName: (playlistId: number) => string;
}

/** Joins words the way a sentence lists them: "A, B and C". */
export function andList(items: string[], t: Translate): string {
  if (items.length < 2) return items.join("");
  return t((d) => d.albumTwins.list, {
    rest: items.slice(0, -1).join(", "),
    last: items[items.length - 1],
  });
}

/** Numbers as a range when they run on past three ("1 to 9"), else as a list ("1, 2, 3"). */
export function numberRange(list: number[], t: Translate): string {
  const runs = list.length > 3 && list.every((v, i) => i === 0 || v === list[i - 1] + 1);
  if (!runs) return list.join(", ");
  return t((d) => d.albumTwins.range, { from: list[0], to: list[list.length - 1] });
}

/** Splits a line's text into plain and bold runs at its <b> marks. */
export function boldParts(text: string): { text: string; bold: boolean }[] {
  return text
    .split(/(<b>.*?<\/b>)/)
    .filter((part) => part !== "")
    .map((part) =>
      part.startsWith("<b>") && part.endsWith("</b>")
        ? { text: part.slice(3, -4), bold: true }
        : { text: part, bold: false },
    );
}

function byDisc<T>(rows: T[], disc: (row: T) => number): [number, T[]][] {
  const out = new Map<number, T[]>();
  for (const row of rows) {
    const list = out.get(disc(row));
    if (list) list.push(row);
    else out.set(disc(row), [row]);
  }
  return [...out].sort((a, b) => a[0] - b[0]);
}

function numberLines(plan: AlbumMergePlanView, title: string, t: Translate): PreviewLine[] {
  const kept = plan.kept_numbers.map((k) => k.no);
  let move = t((d) => d.albumTwins.line.move, { n: plan.moved, title });
  if (plan.renumbered.length === 0 && kept.length > 0) {
    move += ` ${t((d) => d.albumTwins.line.numbersStay, { n: kept.length, numbers: numberRange(kept, t) })}`;
  } else if (kept.length > 0) {
    move += ` ${t((d) => d.albumTwins.line.keepNumbers, { n: kept.length })}`;
  }
  const out: PreviewLine[] = [{ icon: "move", warn: false, text: move }];
  const collided = plan.renumbered.filter((r) => r.from != null);
  for (const [disc, rows] of byDisc(collided, (r) => r.disc)) {
    const text = t((d) => d.albumTwins.line.renumber, {
      n: rows.length,
      disc,
      from: numberRange(rows.map((r) => r.from as number), t),
      to: numberRange(rows.map((r) => r.to), t),
      title,
    });
    out.push({ icon: "renumber", warn: false, text });
  }
  const unset = plan.renumbered.filter((r) => r.from == null);
  for (const [disc, rows] of byDisc(unset, (r) => r.disc)) {
    const to = numberRange(rows.map((r) => r.to), t);
    out.push({ icon: "renumber", warn: false, text: t((d) => d.albumTwins.line.appended, { n: rows.length, disc, to }) });
  }
  return out;
}

const FIELD_LABELS = ["title", "album_artist", "year", "genre", "note"] as const;
type FieldName = (typeof FIELD_LABELS)[number];

function fieldLabel(field: string, t: Translate): string {
  const name = FIELD_LABELS.find((f) => f === field) as FieldName | undefined;
  return name ? t((d) => d.albumTwins.field[name]) : field;
}

/** The longest a note shows in a line before it is cut. */
const NOTE_LINE_MAX = 40;

/** A note body as one short line: its first line, cut with an ellipsis when long. */
export function noteLine(body: string): string {
  const first = (body.split(/\r?\n/).find((line) => line.trim() !== "") ?? "").trim().replace(/\s+/g, " ");
  const chars = Array.from(first);
  const cut = chars.length > NOTE_LINE_MAX || body.trim() !== first;
  return cut ? `${chars.slice(0, NOTE_LINE_MAX).join("").trimEnd()}...` : first;
}

/** A note field shows only when a twin's note is dropped; a note filled in or kept alone needs no line. */
function shownField(f: AlbumMergeFieldOutcome): boolean {
  return f.field !== "note" || f.dropped.length > 0;
}

function fieldLines(plan: AlbumMergePlanView, t: Translate): PreviewLine[] {
  return plan.fields.filter(shownField).map((raw) => {
    const f = raw.field === "note" ? cutNotes(raw) : raw;
    const field = fieldLabel(f.field, t);
    const dropped = andList(f.dropped, t);
    if (f.filled != null) {
      let text = t((d) => d.albumTwins.line.fieldFilled, { field, value: f.filled });
      if (f.dropped.length > 0) text += ` ${t((d) => d.albumTwins.line.fieldDropped, { n: f.dropped.length, dropped })}`;
      return { icon: "field", warn: false, text };
    }
    // Dropping a different album artist merges two artists' records, so it warns.
    const warn = f.field === "album_artist" && f.dropped.length > 0;
    return { icon: "field", warn, text: t((d) => d.albumTwins.line.fieldKept, { n: f.dropped.length, field, kept: f.kept ?? "", dropped }) };
  });
}

/** A note outcome with every body cut to one line, for the line it words. */
function cutNotes(f: AlbumMergeFieldOutcome): AlbumMergeFieldOutcome {
  return {
    ...f,
    kept: f.kept == null ? null : noteLine(f.kept),
    filled: f.filled == null ? null : noteLine(f.filled),
    dropped: f.dropped.map(noteLine),
  };
}

function playlistLines(plan: AlbumMergePlanView, names: PreviewNames, t: Translate): PreviewLine[] {
  const keeper = new Set(plan.keeper_playlists);
  const twins = new Set(plan.entries.map((e) => e.playlist_id));
  const all = [...new Set([...plan.keeper_playlists, ...plan.entries.map((e) => e.playlist_id)])];
  const both = all.filter((id) => keeper.has(id) && twins.has(id));
  const once = all.filter((id) => !(keeper.has(id) && twins.has(id)));
  const total = plan.total_tracks;
  const out: PreviewLine[] = [];
  if (once.length > 0) {
    const list = andList(once.map(names.playlistName), t);
    out.push({ icon: "playlist", warn: false, text: t((d) => d.albumTwins.line.playlistsPlay, { n: once.length, names: list, total }) });
  }
  if (both.length > 0) {
    const list = andList(both.map(names.playlistName), t);
    const text = t((d) => d.albumTwins.line.playlistTwice, { n: both.length, names: list, title: names.keeperTitle, total });
    out.push({ icon: "playlist", warn: true, text });
  }
  return out;
}

/** Every line the card lists for merging into the plan's keeper, in reading order. */
export function previewLines(plan: AlbumMergePlanView, names: PreviewNames, t: Translate): PreviewLine[] {
  const out = numberLines(plan, names.keeperTitle, t);
  if (plan.shared_titles > 0) {
    out.push({ icon: "info", warn: true, text: t((d) => d.albumTwins.line.sharedTitles, { n: plan.shared_titles }) });
  }
  out.push(...fieldLines(plan, t));
  if (plan.cover.kind === "filled" && plan.cover.from_album_id != null) {
    const title = names.albumTitle(plan.cover.from_album_id);
    out.push({ icon: "cover", warn: false, text: t((d) => d.albumTwins.line.coverFrom, { title }) });
  } else if (plan.cover.kind === "keeperOverOther") {
    out.push({ icon: "cover", warn: false, text: t((d) => d.albumTwins.line.coverKept) });
  }
  out.push(...playlistLines(plan, names, t));
  out.push({ icon: "info", warn: false, text: t((d) => d.albumTwins.line.staysWithTrack) });
  return out;
}

/** The folder a destination path ends in, which is what tells same-named folders apart. */
function folderOf(dir: string): string {
  const parts = dir.split(/[\\/]+/).filter((p) => p !== "");
  return parts.length > 0 ? parts[parts.length - 1] : dir;
}

/** Why the kept album exports again, as its own sentence for each reason. */
function keeperLine(reason: AlbumMergeExportLine["keeper_reason"], title: string, t: Translate): string {
  const fills = (what: string) => t((d) => d.albumTwins.export.keeper, { title, what });
  switch (reason) {
    case "cover":
      return fills(t((d) => d.albumTwins.export.keeperCover));
    case "artistOrYear":
      return fills(t((d) => d.albumTwins.export.keeperFields));
    case "title":
      return fills(t((d) => d.albumTwins.export.keeperTitle));
    case "folder":
      return t((d) => d.albumTwins.export.keeperFolder, { title });
    default:
      return t((d) => d.albumTwins.export.keeperOther, { title });
  }
}

/** One warn line per destination the merge touches: folders left behind, re-exports, shifted folders. */
export function exportLines(lines: AlbumMergeExportLine[], keeperTitle: string, t: Translate): PreviewLine[] {
  const out: PreviewLine[] = [];
  for (const line of lines) {
    const dest = line.destination;
    const parts: string[] = [];
    if (line.moved_exported) {
      parts.push(t((d) => d.albumTwins.export.moved, { n: line.moved, dest, title: keeperTitle }));
      if (line.leftover_dirs.length > 0) {
        const dirs = andList(line.leftover_dirs.map(folderOf), t);
        parts.push(t((d) => d.albumTwins.export.left, { n: line.leftover_dirs.length, dirs, dest }));
      }
    }
    if (line.keeper_reexports) {
      if (parts.length === 0) parts.push(t((d) => d.albumTwins.export.keeperIntro, { dest }));
      parts.push(keeperLine(line.keeper_reason, keeperTitle, t));
    }
    for (const shift of line.shifted) {
      parts.push(t((d) => d.albumTwins.export.shift, { from: folderOf(shift.from_dir), to: folderOf(shift.to_dir) }));
    }
    if (parts.length > 0) out.push({ icon: "export", warn: true, text: parts.join(" ") });
  }
  return out;
}
