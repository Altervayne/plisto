/*
 * How a save ends, in words the sheet can show: the folder and name of a saved image, or which of the
 * backend's refusals stopped it. Pure, so the mapping is tested without a save.
 */

// -- Type Imports --
import type { YearSaveError } from "../../../types";

export type SaveErrorCode = YearSaveError["code"];

const CODES: readonly SaveErrorCode[] = ["inside_library", "invalid", "io"];

/** The refusal behind a rejected save. Anything that is not a known YearSaveError reads as a write failure. */
export function saveErrorCode(error: unknown): SaveErrorCode {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code: unknown }).code;
    if (CODES.includes(code as SaveErrorCode)) return code as SaveErrorCode;
  }
  return "io";
}

/** The saved file's folder name and file name, split on either separator. */
export function savedPlace(path: string): { folder: string; name: string } {
  const parts = path.split(/[\\/]+/).filter(Boolean);
  const name = parts.pop() ?? path;
  return { folder: parts.pop() ?? "", name };
}
