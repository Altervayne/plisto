/*
 * The image files a cover can be set from: the same extensions the image dialog offers, so a dropped
 * file and a chosen one are held to one rule.
 */

/** The accepted extensions, dotless and lowercase, matched case-insensitively. */
const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp", "gif"]);

/** Whether a path names an image a cover can be set from. */
export function isCoverImage(path: string): boolean {
  const leaf = path.split(/[\\/]/).pop() ?? path;
  const dot = leaf.lastIndexOf(".");
  return dot > 0 && IMAGE_EXTS.has(leaf.slice(dot + 1).toLowerCase());
}

/** Keeps only the image paths from a drop, dropping folders and other files. */
export function keepImageFiles(paths: string[]): string[] {
  return paths.filter(isCoverImage);
}
