// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { resolveRatingKey, resolveShortcut, resolveTimingKey, resolveTimingKeyUp, resolveWordKey } from "./resolveShortcut";

// -- Type Imports --
import type { ShortcutKey, ShortcutScope } from "./resolveShortcut";

/** A bare keydown: no modifiers, nothing consumed. */
function press(key: string, mods: Partial<ShortcutKey> = {}): ShortcutKey {
  return {
    key,
    code: "",
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    ...mods,
  };
}

/** A library view with a track loaded, focus on nothing, no overlay. */
function scope(over: Partial<ShortcutScope> = {}): ShortcutScope {
  return {
    typing: false,
    overlay: false,
    editorSession: false,
    editorShowing: false,
    lyricsTiming: false,
    focusVisible: false,
    playback: true,
    ratable: true,
    canGoBack: false,
    canSelectAll: true,
    ...over,
  };
}

const ctrl = { ctrlKey: true };
const meta = { metaKey: true };
const shift = { shiftKey: true };

describe("resolveShortcut: the key map", () => {
  it("maps the playback keys", () => {
    expect(resolveShortcut(press(" "), scope())).toBe("togglePlay");
    expect(resolveShortcut(press("ArrowRight", ctrl), scope())).toBe("next");
    expect(resolveShortcut(press("ArrowLeft", ctrl), scope())).toBe("prev");
    expect(resolveShortcut(press("ArrowRight", shift), scope())).toBe("seekForward");
    expect(resolveShortcut(press("ArrowLeft", shift), scope())).toBe("seekBack");
    expect(resolveShortcut(press("ArrowUp", ctrl), scope())).toBe("volumeUp");
    expect(resolveShortcut(press("ArrowDown", ctrl), scope())).toBe("volumeDown");
  });

  it("maps the navigation and editing keys", () => {
    expect(resolveShortcut(press("k", ctrl), scope())).toBe("finder");
    expect(resolveShortcut(press("f", ctrl), scope())).toBe("find");
    expect(resolveShortcut(press("a", ctrl), scope())).toBe("selectAll");
    expect(resolveShortcut(press("Escape"), scope({ canGoBack: true }))).toBe("back");
    expect(resolveShortcut(press("z", ctrl), scope())).toBe("undo");
    expect(resolveShortcut(press("Z", { ctrlKey: true, shiftKey: true }), scope())).toBe("redo");
    expect(resolveShortcut(press("y", ctrl), scope())).toBe("redo");
  });

  it("opens the sheet on ? as it arrives on AZERTY and QWERTY: the glyph with Shift held", () => {
    expect(resolveShortcut(press("?", shift), scope())).toBe("shortcuts");
    expect(resolveShortcut(press("?"), scope())).toBe("shortcuts");
  });

  it("treats Meta exactly like Ctrl", () => {
    expect(resolveShortcut(press("k", meta), scope())).toBe("finder");
    expect(resolveShortcut(press("f", meta), scope())).toBe("find");
    expect(resolveShortcut(press("a", meta), scope())).toBe("selectAll");
    expect(resolveShortcut(press("z", meta), scope())).toBe("undo");
    expect(resolveShortcut(press("y", meta), scope())).toBe("redo");
    expect(resolveShortcut(press("ArrowRight", meta), scope())).toBe("next");
    expect(resolveShortcut(press("ArrowDown", meta), scope())).toBe("volumeDown");
  });

  it("matches a letter whatever its case", () => {
    expect(resolveShortcut(press("K", ctrl), scope())).toBe("finder");
    expect(resolveShortcut(press("A", ctrl), scope())).toBe("selectAll");
  });

  it("leaves unmapped keys and mixed modifiers alone", () => {
    expect(resolveShortcut(press("ArrowRight"), scope())).toBeNull();
    expect(resolveShortcut(press("ArrowUp", shift), scope())).toBeNull();
    expect(resolveShortcut(press("ArrowRight", { ctrlKey: true, shiftKey: true }), scope())).toBeNull();
    expect(resolveShortcut(press(" ", ctrl), scope())).toBeNull();
    expect(resolveShortcut(press("f", { ctrlKey: true, shiftKey: true }), scope())).toBeNull();
    expect(resolveShortcut(press("q"), scope())).toBeNull();
  });

  it("ignores AltGr, which arrives as Ctrl+Alt", () => {
    expect(resolveShortcut(press("ArrowRight", { ctrlKey: true, altKey: true }), scope())).toBeNull();
    expect(resolveShortcut(press("f", { ctrlKey: true, altKey: true }), scope())).toBeNull();
    expect(resolveShortcut(press("a", { ctrlKey: true, altKey: true }), scope())).toBeNull();
  });
});

describe("resolveShortcut: the finder's own edit-lyrics key", () => {
  it("leaves Ctrl+Shift+Enter to the finder", () => {
    expect(resolveShortcut(press("Enter", { ...ctrl, ...shift }), scope())).toBeNull();
    expect(resolveShortcut(press("Enter", { ...ctrl, ...shift }), scope({ typing: true }))).toBeNull();
  });
});

describe("resolveShortcut: while typing", () => {
  const typing = scope({ typing: true, canGoBack: true });

  it("still opens the finder and the view search", () => {
    expect(resolveShortcut(press("k", ctrl), typing)).toBe("finder");
    expect(resolveShortcut(press("f", ctrl), typing)).toBe("find");
  });

  it("leaves everything else, Escape included, to the field", () => {
    for (const key of [
      press(" "),
      press("?", shift),
      press("Escape"),
      press("a", ctrl),
      press("z", ctrl),
      press("y", ctrl),
      press("ArrowRight", ctrl),
      press("ArrowLeft", shift),
      press("ArrowUp", ctrl),
    ]) {
      expect(resolveShortcut(key, typing)).toBeNull();
    }
  });
});

describe("resolveShortcut: under a modal or a menu", () => {
  const overlay = scope({ overlay: true, canGoBack: true });

  it("swallows Ctrl+K and Ctrl+F so the webview never acts on them", () => {
    expect(resolveShortcut(press("k", ctrl), overlay)).toBe("swallow");
    expect(resolveShortcut(press("f", ctrl), overlay)).toBe("swallow");
  });

  it("keeps undo and redo, as before", () => {
    expect(resolveShortcut(press("z", ctrl), overlay)).toBe("undo");
    expect(resolveShortcut(press("y", ctrl), overlay)).toBe("redo");
  });

  it("leaves every other key to the open surface", () => {
    for (const key of [
      press(" "),
      press("?", shift),
      press("Escape"),
      press("a", ctrl),
      press("ArrowRight", ctrl),
      press("ArrowLeft", shift),
    ]) {
      expect(resolveShortcut(key, overlay)).toBeNull();
    }
  });
});

describe("resolveShortcut: a key a surface already consumed", () => {
  it("never backs out over a drawer, sheet or selection that took Escape", () => {
    expect(
      resolveShortcut(press("Escape", { defaultPrevented: true }), scope({ canGoBack: true })),
    ).toBeNull();
  });

  it("never doubles a step a focused slider already took", () => {
    expect(
      resolveShortcut(press("ArrowUp", { ctrlKey: true, defaultPrevented: true }), scope()),
    ).toBeNull();
  });
});

describe("resolveShortcut: the Track Editor with a session open", () => {
  const editor = scope({ editorSession: true, canGoBack: true });

  it("leaves Space, the arrows and Escape to the workbench", () => {
    expect(resolveShortcut(press(" "), editor)).toBeNull();
    expect(resolveShortcut(press("Escape"), editor)).toBeNull();
    expect(resolveShortcut(press("ArrowRight", ctrl), editor)).toBeNull();
    expect(resolveShortcut(press("ArrowLeft", shift), editor)).toBeNull();
    expect(resolveShortcut(press("ArrowUp", ctrl), editor)).toBeNull();
  });

  it("still opens the finder and the sheet", () => {
    expect(resolveShortcut(press("k", ctrl), editor)).toBe("finder");
    expect(resolveShortcut(press("?", shift), editor)).toBe("shortcuts");
  });
});

describe("resolveShortcut: availability", () => {
  it("does nothing on the playback keys with no track or the player off", () => {
    const idle = scope({ playback: false });
    for (const key of [
      press(" "),
      press("ArrowRight", ctrl),
      press("ArrowLeft", ctrl),
      press("ArrowRight", shift),
      press("ArrowLeft", shift),
      press("ArrowUp", ctrl),
      press("ArrowDown", ctrl),
    ]) {
      expect(resolveShortcut(key, idle)).toBeNull();
    }
  });

  it("lets Space activate an element reached by keyboard", () => {
    expect(resolveShortcut(press(" "), scope({ focusVisible: true }))).toBeNull();
  });

  it("backs out only from an open full pane", () => {
    expect(resolveShortcut(press("Escape"), scope())).toBeNull();
  });

  it("selects all only in a view that registered it", () => {
    expect(resolveShortcut(press("a", ctrl), scope({ canSelectAll: false }))).toBeNull();
  });
});

describe("resolveShortcut: the Lyrics timing scope", () => {
  const timing = scope({ lyricsTiming: true, canGoBack: true });

  it("leaves undo, redo, Space and Escape to the timing list", () => {
    for (const key of [press("z", ctrl), press("z", { ctrlKey: true, shiftKey: true }), press("y", ctrl), press(" "), press("Escape")]) {
      expect(resolveShortcut(key, timing)).toBeNull();
    }
  });

  it("keeps the volume, seek and skip keys working", () => {
    expect(resolveShortcut(press("ArrowUp", ctrl), timing)).toBe("volumeUp");
    expect(resolveShortcut(press("ArrowDown", ctrl), timing)).toBe("volumeDown");
    expect(resolveShortcut(press("ArrowRight", shift), timing)).toBe("seekForward");
    expect(resolveShortcut(press("ArrowLeft", shift), timing)).toBe("seekBack");
    expect(resolveShortcut(press("k", ctrl), timing)).toBe("finder");
  });
});

describe("resolveTimingKey", () => {
  it("maps the stamping keys", () => {
    expect(resolveTimingKey(press("Enter"))).toBe("stamp");
    expect(resolveTimingKey(press("Enter", shift))).toBe("end");
    expect(resolveTimingKey(press("Delete"))).toBe("clearEnd");
    expect(resolveTimingKey(press("Backspace"))).toBe("back");
    expect(resolveTimingKey(press(" "))).toBe("toggle");
    expect(resolveTimingKey(press("ArrowUp", { altKey: true }))).toBe("earlier");
    expect(resolveTimingKey(press("ArrowDown", { altKey: true }))).toBe("later");
    expect(resolveTimingKey(press("ArrowUp"))).toBe("up");
    expect(resolveTimingKey(press("ArrowDown"))).toBe("down");
    expect(resolveTimingKey(press("ArrowLeft"))).toBe("seekBack");
    expect(resolveTimingKey(press("ArrowRight"))).toBe("seekForward");
    expect(resolveTimingKey(press("z", ctrl))).toBe("undo");
    expect(resolveTimingKey(press("Z", { ctrlKey: true, shiftKey: true }))).toBe("redo");
    expect(resolveTimingKey(press("y", meta))).toBe("redo");
  });

  it("folds the tuner on a bare T only", () => {
    expect(resolveTimingKey(press("t"))).toBe("tune");
    expect(resolveTimingKey(press("T", shift))).toBeNull();
    expect(resolveTimingKey(press("t", ctrl))).toBeNull();
    expect(resolveTimingKey(press("t", { altKey: true }))).toBeNull();
  });

  it("leaves the shell's arrows and every other key alone", () => {
    for (const key of [
      press("ArrowUp", ctrl),
      press("ArrowDown", ctrl),
      press("ArrowLeft", shift),
      press("ArrowRight", shift),
      press("ArrowLeft", ctrl),
      press("ArrowRight", { altKey: true }),
      press("ArrowUp", shift),
      press("ArrowUp", { ctrlKey: true, altKey: true }),
      press("Backspace", shift),
      press("Delete", shift),
      press("ArrowLeft", { altKey: true, shiftKey: true }),
      press("Escape"),
      press("a"),
    ]) {
      expect(resolveTimingKey(key)).toBeNull();
    }
  });
});

describe("resolveTimingKey line ends", () => {
  it("nudges the end with Alt+Shift+Up and Alt+Shift+Down, the line with Alt alone", () => {
    expect(resolveTimingKey(press("ArrowUp", { altKey: true, shiftKey: true }))).toBe("endEarlier");
    expect(resolveTimingKey(press("ArrowDown", { altKey: true, shiftKey: true }))).toBe("endLater");
    expect(resolveTimingKey(press("ArrowUp", { altKey: true }))).toBe("earlier");
    expect(resolveTimingKey(press("ArrowDown", { altKey: true }))).toBe("later");
  });

  it("reads a let-go Enter as the release, and no other key-up", () => {
    expect(resolveTimingKeyUp({ key: "Enter" })).toBe("release");
    expect(resolveTimingKeyUp({ key: " " })).toBeNull();
    expect(resolveTimingKeyUp({ key: "Shift" })).toBeNull();
  });
});

describe("resolveWordKey", () => {
  it("maps the Words pass keys", () => {
    expect(resolveWordKey(press("Enter"))).toBe("stamp");
    expect(resolveWordKey(press("Enter", shift))).toBe("endBefore");
    expect(resolveWordKey(press("Enter", ctrl))).toBe("keepSeeds");
    expect(resolveWordKey(press("Backspace"))).toBe("back");
    expect(resolveWordKey(press(" "))).toBe("toggle");
    expect(resolveWordKey(press("p"))).toBe("preview");
    expect(resolveWordKey(press("P"))).toBe("preview");
    expect(resolveWordKey(press("Tab"))).toBe("next");
    expect(resolveWordKey(press("Tab", shift))).toBe("prev");
    expect(resolveWordKey(press("ArrowLeft", { altKey: true }))).toBe("nudgeLeft");
    expect(resolveWordKey(press("ArrowRight", { altKey: true, shiftKey: true }))).toBe("fineRight");
    expect(resolveWordKey(press("ArrowUp", { altKey: true }))).toBe("lineNudge");
    expect(resolveWordKey(press("/"))).toBe("split");
    expect(resolveWordKey(press("Escape"))).toBe("escape");
    expect(resolveWordKey(press("ArrowUp"))).toBe("up");
    expect(resolveWordKey(press("ArrowDown"))).toBe("down");
    expect(resolveWordKey(press("z", ctrl))).toBe("undo");
    expect(resolveWordKey(press("y", ctrl))).toBe("redo");
  });

  it("leaves the shell's volume, seek and skip keys alone", () => {
    for (const key of [
      press("ArrowUp", ctrl),
      press("ArrowDown", ctrl),
      press("ArrowLeft", shift),
      press("ArrowRight", shift),
      press("ArrowLeft", ctrl),
      press("ArrowRight", { ctrlKey: true, altKey: true }),
      press("k", ctrl),
      press("a"),
    ]) {
      expect(resolveWordKey(key)).toBeNull();
    }
  });

  it("keeps the global shortcuts working while the Words pass has focus", () => {
    const words = scope({ lyricsTiming: true, canGoBack: true });
    expect(resolveShortcut(press("ArrowUp", ctrl), words)).toBe("volumeUp");
    expect(resolveShortcut(press("ArrowLeft", shift), words)).toBe("seekBack");
    expect(resolveShortcut(press("k", ctrl), words)).toBe("finder");
    expect(resolveShortcut(press("?"), words)).toBe("shortcuts");
    // Alt+Left, the webview's Back, is never a shell shortcut; the Words pass swallows it.
    expect(resolveShortcut(press("ArrowLeft", { altKey: true }), words)).toBeNull();
  });
});

describe("resolveWordKey on AZERTY", () => {
  it("opens a split on '/' typed with Shift", () => {
    expect(resolveWordKey(press("/", shift))).toBe("split");
  });
});

describe("resolveShortcut: the rating keys", () => {
  // A French layout: the unshifted number row types a symbol, and Shift gives the digit.
  const digit = (n: number, mods: Partial<ShortcutKey> = {}, key = String(n)) =>
    press(key, { code: `Digit${n}`, ...mods });

  it("resolves Ctrl+digit by code, whatever the character typed", () => {
    expect(resolveShortcut(digit(1, ctrl, "&"), scope())).toBe("ratePlaying");
    expect(resolveShortcut(digit(0, ctrl, "à"), scope())).toBe("ratePlaying");
    expect(resolveShortcut(digit(5, meta, "("), scope())).toBe("ratePlaying");
  });

  it("resolves the keypad digits while NumLock types them", () => {
    expect(resolveShortcut(press("3", { ...ctrl, code: "Numpad3" }), scope())).toBe("ratePlaying");
    expect(resolveShortcut(press("0", { ...ctrl, code: "Numpad0" }), scope())).toBe("ratePlaying");
  });

  it("leaves the keypad to navigation with NumLock off", () => {
    expect(resolveShortcut(press("Insert", { ...ctrl, code: "Numpad0" }), scope())).toBeNull();
    expect(resolveShortcut(press("ArrowLeft", { ...ctrl, code: "Numpad4" }), scope())).toBe("prev");
    expect(resolveShortcut(press("End", { ...ctrl, code: "Numpad1" }), scope())).toBeNull();
    expect(resolveRatingKey({ key: "ArrowDown", code: "Numpad2", shiftKey: false })).toBeNull();
  });

  it("resolves Ctrl+L by the letter, in either case", () => {
    expect(resolveShortcut(press("l", { ...ctrl, code: "KeyL" }), scope())).toBe("ratePlaying");
    expect(resolveShortcut(press("L", { ...ctrl, code: "KeyL" }), scope())).toBe("ratePlaying");
    expect(resolveShortcut(press("l", { ...ctrl, code: "KeyM" }), scope())).toBe("ratePlaying");
    expect(resolveShortcut(press("m", { ...ctrl, code: "KeyL" }), scope())).toBeNull();
    expect(resolveShortcut(press("L", { ...ctrl, ...shift, code: "KeyL" }), scope())).toBeNull();
  });

  it("ignores Shift on the digits", () => {
    expect(resolveShortcut(digit(2, { ...ctrl, ...shift }), scope())).toBe("ratePlaying");
  });

  it("ignores digits 6-9 and a bare digit", () => {
    expect(resolveShortcut(digit(6, ctrl), scope())).toBeNull();
    expect(resolveShortcut(digit(9, ctrl), scope())).toBeNull();
    expect(resolveShortcut(digit(1), scope())).toBeNull();
    expect(resolveShortcut(press("l", { code: "KeyL" }), scope())).toBeNull();
  });

  it("ignores AltGr, which arrives as Ctrl+Alt", () => {
    expect(resolveShortcut(digit(1, { ...ctrl, altKey: true }), scope())).toBeNull();
    expect(resolveShortcut(press("l", { ...ctrl, altKey: true, code: "KeyL" }), scope())).toBeNull();
  });

  it("yields to typing, overlays and a consumed key", () => {
    expect(resolveShortcut(digit(1, ctrl), scope({ typing: true }))).toBeNull();
    expect(resolveShortcut(digit(1, ctrl), scope({ overlay: true }))).toBeNull();
    expect(resolveShortcut(digit(1, { ...ctrl, defaultPrevented: true }), scope())).toBeNull();
  });

  it("does nothing while the playing track cannot be rated", () => {
    expect(resolveShortcut(digit(1, ctrl), scope({ ratable: false }))).toBeNull();
    expect(resolveShortcut(press("l", { ...ctrl, code: "KeyL" }), scope({ ratable: false }))).toBeNull();
  });

  it("resolves a rating key to its meaning", () => {
    expect(resolveRatingKey({ key: "&", code: "Digit1", shiftKey: false })).toEqual({ kind: "stars", stars: 1 });
    expect(resolveRatingKey({ key: "0", code: "Numpad0", shiftKey: false })).toEqual({ kind: "stars", stars: 0 });
    expect(resolveRatingKey({ key: "L", code: "KeyL", shiftKey: false })).toEqual({ kind: "heart" });
    expect(resolveRatingKey({ key: "l", code: "KeyL", shiftKey: true })).toBeNull();
    expect(resolveRatingKey({ key: "7", code: "Digit7", shiftKey: false })).toBeNull();
  });
});

describe("resolveShortcut: Ctrl+O opens the editor's file picker", () => {
  const showing = scope({ editorShowing: true });

  it("opens with and without a session", () => {
    expect(resolveShortcut(press("o", ctrl), showing)).toBe("openFile");
    expect(resolveShortcut(press("O", meta), showing)).toBe("openFile");
    expect(resolveShortcut(press("o", ctrl), scope({ editorShowing: true, editorSession: true }))).toBe("openFile");
    expect(resolveShortcut(press("o", ctrl), scope({ editorShowing: true, editorSession: false }))).toBe("openFile");
  });

  it("reaches through a text field", () => {
    expect(resolveShortcut(press("o", ctrl), scope({ editorShowing: true, typing: true }))).toBe("openFile");
  });

  it("is swallowed under an overlay", () => {
    expect(resolveShortcut(press("o", ctrl), scope({ editorShowing: true, overlay: true }))).toBe("swallow");
  });

  it("is left alone off the Editor destination", () => {
    expect(resolveShortcut(press("o", ctrl), scope())).toBeNull();
    expect(resolveShortcut(press("o", ctrl), scope({ typing: true }))).toBeNull();
    expect(resolveShortcut(press("o", ctrl), scope({ overlay: true }))).toBeNull();
  });

  it("leaves the Shift and Alt variants alone", () => {
    expect(resolveShortcut(press("O", { ctrlKey: true, shiftKey: true }), showing)).toBeNull();
    expect(resolveShortcut(press("o", { ctrlKey: true, altKey: true }), showing)).toBeNull();
    expect(resolveShortcut(press("o"), showing)).toBeNull();
  });
});
