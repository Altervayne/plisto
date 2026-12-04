/*
 * The app-wide key map: one keydown plus where focus and the shell stand, resolved to the shortcut it
 * fires, or null to leave the key alone. Keys match on `key`, not `code`, so a shortcut follows the
 * printed key on any layout. The one exception is the rating digits, which match on `code` because
 * Ctrl+digit types a symbol on AZERTY. Meta counts as Ctrl. The two Lyrics timing passes and the rating
 * keys have their own small maps beside it.
 */

/** A shortcut the shell carries out. `swallow` consumes the key and does nothing. */
export type ShortcutAction =
  | "finder"
  | "find"
  | "openFile"
  | "swallow"
  | "undo"
  | "redo"
  | "togglePlay"
  | "next"
  | "prev"
  | "seekForward"
  | "seekBack"
  | "volumeUp"
  | "volumeDown"
  | "selectAll"
  | "back"
  | "shortcuts"
  | "ratePlaying";

/** The keydown fields the map reads. */
export interface ShortcutKey {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  defaultPrevented: boolean;
}

/** Where focus and the shell stand when the key lands. */
export interface ShortcutScope {
  // Focus sits in a text entry.
  typing: boolean;
  // A modal or a popup menu is open.
  overlay: boolean;
  // The Track Editor destination is showing with a session open.
  editorSession: boolean;
  // The Track Editor destination is showing, with or without a session.
  editorShowing: boolean;
  // Focus sits on the Lyrics timing list or its editor ground.
  lyricsTiming: boolean;
  // Focus sits on an element reached by keyboard.
  focusVisible: boolean;
  // The player is on and holds a track.
  playback: boolean;
  // The playing track is a present library track a rating can reach.
  ratable: boolean;
  // An album or playlist full pane is open.
  canGoBack: boolean;
  // The current view registered a select-all.
  canSelectAll: boolean;
}

/**
 * Resolves a key to its shortcut. Ctrl+K and Ctrl+F, and Ctrl+O on the Track Editor destination, reach through a field and are
 * swallowed under an overlay so the webview's own accelerators never fire. Undo and redo yield only to a field and to the
 * Lyrics timing list, which also owns Space and Escape while it has focus. Every other shortcut yields
 * to a field, an overlay, a key a surface already consumed, and Alt (AltGr arrives as Ctrl+Alt). Ctrl
 * with a rating key rates the playing track, and only while that track can be rated. The
 * workbench owns Space, the arrows and Escape while its session shows.
 */
export function resolveShortcut(e: ShortcutKey, scope: ShortcutScope): ShortcutAction | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;

  if (mod && key === "k") return scope.overlay ? "swallow" : "finder";
  if (mod && !e.shiftKey && !e.altKey && key === "f") return scope.overlay ? "swallow" : "find";
  if (mod && !e.shiftKey && !e.altKey && key === "o" && scope.editorShowing) {
    return scope.overlay ? "swallow" : "openFile";
  }
  if (scope.typing) return null;
  if (scope.lyricsTiming && (key === " " || key === "Escape" || (mod && (key === "z" || key === "y")))) {
    return null;
  }
  if (mod && key === "z" && !e.shiftKey) return "undo";
  if (mod && ((key === "z" && e.shiftKey) || key === "y")) return "redo";
  if (scope.overlay || e.defaultPrevented || e.altKey) return null;

  if (!mod && key === "?") return "shortcuts";
  if (mod && !e.shiftKey && key === "a") return scope.canSelectAll ? "selectAll" : null;
  if (scope.editorSession) return null;

  if (mod && scope.ratable && resolveRatingKey(e) != null) return "ratePlaying";
  if (key === "Escape") return !mod && !e.shiftKey && scope.canGoBack ? "back" : null;
  if (!scope.playback) return null;

  if (key === " ") return !mod && !e.shiftKey && !scope.focusVisible ? "togglePlay" : null;
  if (mod && !e.shiftKey) {
    if (key === "ArrowRight") return "next";
    if (key === "ArrowLeft") return "prev";
    if (key === "ArrowUp") return "volumeUp";
    if (key === "ArrowDown") return "volumeDown";
  }
  if (e.shiftKey && !mod) {
    if (key === "ArrowRight") return "seekForward";
    if (key === "ArrowLeft") return "seekBack";
  }
  return null;
}

/** What a rating key does: set stars (0 clears) or toggle the heart. */
export type RatingKey = { kind: "stars"; stars: number } | { kind: "heart" };

/**
 * Resolves a rating key whatever the modifiers: the digits 0-5 by `code` on the number row (Shift
 * ignored) and on the keypad only while it types a digit, L by `key` (the letter, no Shift). A keypad
 * key with NumLock off is a navigation key and never rates. The caller decides which modifiers it accepts.
 */
export function resolveRatingKey(e: Pick<ShortcutKey, "key" | "code" | "shiftKey">): RatingKey | null {
  const row = /^Digit([0-5])$/.exec(e.code);
  if (row) return { kind: "stars", stars: Number(row[1]) };
  const pad = /^Numpad([0-5])$/.exec(e.code);
  if (pad && e.key === pad[1]) return { kind: "stars", stars: Number(pad[1]) };
  return !e.shiftKey && e.key.toLowerCase() === "l" ? { kind: "heart" } : null;
}

/** A key the Lyrics timing list acts on. */
export type TimingKey =
  | "stamp"
  | "end"
  | "clearEnd"
  | "back"
  | "toggle"
  | "earlier"
  | "later"
  | "endEarlier"
  | "endLater"
  | "up"
  | "down"
  | "seekBack"
  | "seekForward"
  | "undo"
  | "redo"
  | "tune";

/**
 * Resolves a key on the Lyrics timing list. Enter stamps, Shift+Enter ends the sounding line, Delete
 * clears the line's end, Backspace steps back, Space plays or stops, Alt+Up and Alt+Down nudge the line
 * earlier or later and Alt+Shift+Up and Alt+Shift+Down its end, Up and Down move the highlight, Left and
 * Right seek, T folds the line tuner, and Ctrl+Z / Ctrl+Y step the draft's history. Ctrl+arrow and
 * Shift+arrow stay the shell's.
 */
export function resolveTimingKey(e: ShortcutKey): TimingKey | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey) {
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    return key === "y" ? "redo" : null;
  }
  if (mod) return null;
  if (e.altKey) {
    if (key === "ArrowUp") return e.shiftKey ? "endEarlier" : "earlier";
    if (key === "ArrowDown") return e.shiftKey ? "endLater" : "later";
    return null;
  }
  if (key === "Enter") return e.shiftKey ? "end" : "stamp";
  if (e.shiftKey) return null;
  if (key === "t") return "tune";
  if (key === "Delete") return "clearEnd";
  if (key === "Backspace") return "back";
  if (key === " ") return "toggle";
  if (key === "ArrowUp") return "up";
  if (key === "ArrowLeft") return "seekBack";
  if (key === "ArrowRight") return "seekForward";
  return key === "ArrowDown" ? "down" : null;
}

/** Resolves a key-up on the Lyrics timing list: letting go of Enter, which a held Enter ends the line on. */
export function resolveTimingKeyUp(e: Pick<ShortcutKey, "key">): "release" | null {
  return e.key === "Enter" ? "release" : null;
}

/** A key the Words pass of Lyrics timing acts on. */
export type WordKey =
  | "stamp"
  | "endBefore"
  | "keepSeeds"
  | "back"
  | "toggle"
  | "preview"
  | "next"
  | "prev"
  | "nudgeLeft"
  | "nudgeRight"
  | "fineLeft"
  | "fineRight"
  | "up"
  | "down"
  | "lineNudge"
  | "split"
  | "left"
  | "right"
  | "escape"
  | "undo"
  | "redo";

/**
 * Resolves a key on the Words pass. Enter stamps the highlighted word, Shift+Enter ends the word before
 * it, Ctrl+Enter keeps the seeds, Backspace steps back, Space loops or stops, P previews the line, Tab
 * and Shift+Tab walk the boundaries, Alt+Left and Alt+Right move one (finer with Shift), Up and Down
 * change line, "/" opens a split inside the word, and Ctrl+Z / Ctrl+Y step the draft's history. Alt+Up
 * and Alt+Down, the Lines pass's nudge, are caught so the status line can say where they work. Ctrl+arrow
 * and Shift+arrow stay the shell's.
 */
export function resolveWordKey(e: ShortcutKey): WordKey | null {
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (mod && !e.altKey) {
    if (key === "Enter" && !e.shiftKey) return "keepSeeds";
    if (key === "z") return e.shiftKey ? "redo" : "undo";
    return key === "y" ? "redo" : null;
  }
  if (mod) return null;
  if (e.altKey) {
    if (key === "ArrowLeft") return e.shiftKey ? "fineLeft" : "nudgeLeft";
    if (key === "ArrowRight") return e.shiftKey ? "fineRight" : "nudgeRight";
    return !e.shiftKey && (key === "ArrowUp" || key === "ArrowDown") ? "lineNudge" : null;
  }
  if (key === "Enter") return e.shiftKey ? "endBefore" : "stamp";
  if (key === "Tab") return e.shiftKey ? "prev" : "next";
  // "/" takes Shift on some layouts (AZERTY), so it matches with or without it.
  if (key === "/") return "split";
  if (e.shiftKey) return null;
  if (key === "Backspace") return "back";
  if (key === " ") return "toggle";
  if (key === "p") return "preview";
  if (key === "Escape") return "escape";
  if (key === "ArrowUp") return "up";
  if (key === "ArrowDown") return "down";
  if (key === "ArrowLeft") return "left";
  return key === "ArrowRight" ? "right" : null;
}
