/*
 * The write-format table the backend holds: which formats each kind of file write handles. Loaded once at
 * boot with the boot-read retry, so a cold-start rejection never reads as an empty table. Until it lands
 * the offers stay as they were before the table existed: Opus trims only, no tag or lyrics writes.
 */

// -- Library Imports --
import { create } from "zustand";

// -- IPC Imports --
import { writeFormats } from "../../lib/ipc";
import { withRetry } from "../../lib/withRetry";
import type { RetryRun } from "../../lib/withRetry";

// -- Type Imports --
import type { WriteFormatId, WriteFormats } from "../../types";

/** What the offers read before the table loads. */
const DEFAULT_TRIM: readonly WriteFormatId[] = ["opus"];
const NO_FORMATS: readonly string[] = [];

/** The names shown to the user; each is a proper noun and reads the same in every language. */
const LABELS: Record<WriteFormatId, string> = {
  opus: "Opus",
  wav: "WAV",
  flac: "FLAC",
  mp3: "MP3",
  m4a: "M4A",
};

interface WriteFormatsStore {
  /** Null until the backend answers. */
  table: WriteFormats | null;
  land: (table: WriteFormats) => void;
}

export const useWriteFormatsStore = create<WriteFormatsStore>((set) => ({
  table: null,
  land: (table) => set({ table }),
}));

/** The display name of a format id; an id the front end does not know shows upper-cased. */
export function formatLabel(id: string): string {
  return LABELS[id as WriteFormatId] ?? id.toUpperCase();
}

/** Whether `format` is in a trim table; an unknown or absent format is not. */
export function trimsFormat(trim: readonly string[], format: string | null): boolean {
  return format != null && trim.includes(format);
}

let started: RetryRun | null = null;

/**
 * Starts the one boot read of the table. It retries until the backend answers, and a second call while
 * a run exists changes nothing.
 */
export function loadWriteFormats(): void {
  if (started) return;
  let seq = 0;
  started = withRetry(writeFormats, {
    nextSeq: () => ++seq,
    // A throw counts as a failed attempt, so a malformed answer is retried, never taken as empty.
    onAnswer: (table) => {
      if (!table || !Array.isArray(table.trim)) throw new Error("write_formats: malformed table");
      useWriteFormatsStore.getState().land(table);
    },
  });
}

// -- Selectors (narrow: one slice each) --

/** The same list read once, outside React (the Finder's settings rows). */
export const trimFormatsNow = (): readonly string[] => useWriteFormatsStore.getState().table?.trim ?? DEFAULT_TRIM;

/** The formats a trim may replace in place. Stable between renders. */
export const useTrimFormats = (): readonly string[] =>
  useWriteFormatsStore((s) => s.table?.trim ?? DEFAULT_TRIM);

/** The formats whose tags can hold lyrics; none until the table loads. Stable between renders. */
export const useLyricsFormats = (): readonly string[] =>
  useWriteFormatsStore((s) => s.table?.lyrics ?? NO_FORMATS);
