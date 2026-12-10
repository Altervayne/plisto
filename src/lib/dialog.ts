/*
 * The native folder picker. Wraps the dialog plugin so callers get a plain path or null.
 * Outside the desktop shell (a plain browser) the plugin rejects; that is swallowed to null
 * so a preview render never crashes on a click.
 */

// -- Library Imports --
import { join, pictureDir } from "@tauri-apps/api/path";
import { open, save } from "@tauri-apps/plugin-dialog";

/** Opens the folder picker, resolving with the chosen path or null when nothing is picked. */
export async function pickFolder(): Promise<string | null> {
  try {
    const selected = await open({ directory: true, multiple: false });
    return typeof selected === "string" ? selected : null;
  } catch {
    return null;
  }
}

/** Opens the file picker filtered to `.plistoplugin` archives, resolving with the chosen path or null. */
export async function pickPluginFile(): Promise<string | null> {
  try {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Plisto plugin", extensions: ["plistoplugin"] }],
    });
    return typeof selected === "string" ? selected : null;
  } catch {
    return null;
  }
}

/** Opens the image picker filtered to the accepted art formats, resolving with the path or null. */
export async function pickImageFile(): Promise<string | null> {
  try {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp", "gif"] }],
    });
    return typeof selected === "string" ? selected : null;
  } catch {
    return null;
  }
}

/** Opens the file picker filtered to cue sheets, resolving with the chosen path or null. */
export async function pickCueFile(): Promise<string | null> {
  try {
    const selected = await open({
      multiple: false,
      filters: [{ name: "Cue sheet", extensions: ["cue"] }],
    });
    return typeof selected === "string" ? selected : null;
  } catch {
    return null;
  }
}

/**
 * Opens the file picker on audio files, with an all-files filter beside it, resolving with the chosen path
 * or null. `names` are the two filters' localized labels.
 */
export async function pickAudioFile(names: { audio: string; all: string }): Promise<string | null> {
  try {
    const selected = await open({
      multiple: false,
      filters: [
        { name: names.audio, extensions: ["wav", "flac", "mp3", "m4a", "m4b", "opus"] },
        { name: names.all, extensions: ["*"] },
      ],
    });
    return typeof selected === "string" ? selected : null;
  } catch {
    return null;
  }
}

/** Opens the save-file picker for a cover image, seeded with `defaultName`, resolving path or null. */
export async function pickCoverSavePath(defaultName: string): Promise<string | null> {
  try {
    const selected = await save({
      defaultPath: defaultName,
      filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp"] }],
    });
    return typeof selected === "string" ? selected : null;
  } catch {
    return null;
  }
}

/**
 * Opens the save-file picker for a PNG image, seeded with `defaultName` in the Pictures folder (or the
 * picker's own folder when there is none), resolving with the path or null.
 */
export async function pickImageSavePath(defaultName: string): Promise<string | null> {
  let defaultPath = defaultName;
  try {
    defaultPath = await join(await pictureDir(), defaultName);
  } catch {
    // No Pictures folder: the picker opens where it last was.
  }
  try {
    const selected = await save({
      defaultPath,
      filters: [{ name: "PNG", extensions: ["png"] }],
    });
    return typeof selected === "string" ? selected : null;
  } catch {
    return null;
  }
}

/** Opens the save-file picker for a playlist file, seeded with `defaultName`, resolving path or null. */
export async function pickPlaylistSavePath(defaultName: string): Promise<string | null> {
  try {
    const selected = await save({
      defaultPath: defaultName,
      filters: [{ name: "Playlist", extensions: ["m3u", "m3u8"] }],
    });
    return typeof selected === "string" ? selected : null;
  } catch {
    return null;
  }
}
