/*
 * Reads a time typed into a stamp field. The fields show `mm:ss.xx` like the gutter, and take what a
 * person types: `43.55`, `0:43.55`, `00:43.55`, a decimal comma in place of the dot, and seconds alone
 * past a minute (`125.5`). A third decimal digit rounds to the hundredth the file writes.
 */

const TYPED = /^(?:(\d{1,3}):)?(\d{1,3})(?:\.(\d{1,3}))?$/;

/** The time `text` names in ms, a multiple of 10, or null when it is not a time (`1:75`, `5:5`, `abc`, blank). */
export function parseStamp(text: string): number | null {
  const m = TYPED.exec(text.trim().replace(",", "."));
  if (!m) return null;
  const sec = Number(m[2]);
  // After minutes, seconds name a place in the minute, in two digits.
  if (m[1] != null && (m[2].length !== 2 || sec > 59)) return null;
  const ms = (Number(m[1] ?? 0) * 60 + sec) * 1000 + Number((m[3] ?? "").padEnd(3, "0"));
  return Math.round(ms / 10) * 10;
}
