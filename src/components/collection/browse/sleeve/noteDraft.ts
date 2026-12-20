/*
 * The pure side of writing an album note: what a draft saves as, whether it differs from the stored
 * note, and the cap. Length counts characters, as the store does, so one emoji is one.
 */

/** The longest note the store takes. */
export const NOTE_MAX = 500;

/** The text cut to the cap, on whole characters. */
export function clampNote(text: string): string {
  const chars = Array.from(text);
  return chars.length > NOTE_MAX ? chars.slice(0, NOTE_MAX).join("") : text;
}

/** What a draft saves as: trimmed and capped, null when blank (which clears the note). */
export function noteBody(draft: string): string | null {
  const body = clampNote(draft.trim()).trim();
  return body === "" ? null : body;
}

/** Whether saving the draft would change the stored note. */
export function noteDirty(draft: string, stored: string | null): boolean {
  return noteBody(draft) !== (stored ?? null);
}
