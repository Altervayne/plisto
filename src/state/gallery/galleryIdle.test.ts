// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { createGalleryWatch, galleryDelayMs, mayStartGallery, type GalleryContext } from "./galleryIdle";

// -- Type Imports --
import type { Timers } from "../../components/player/ambient/idleTimer";

const READY: GalleryContext = {
  enabled: true,
  playing: false,
  snippet: false,
  stream: false,
  libraryHold: false,
  visible: true,
  focused: true,
  ambient: false,
  yearStory: false,
  modal: false,
  textFieldFocused: false,
};

/** Timers a test advances by hand. */
function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const timers: Timers = {
    set: (fn, ms) => {
      const id = nextId++;
      pending.set(id, { at: now + ms, fn });
      return id;
    },
    clear: (id) => void pending.delete(id),
  };
  const advance = (ms: number) => {
    now += ms;
    for (const [id, entry] of [...pending]) {
      if (entry.at <= now) {
        pending.delete(id);
        entry.fn();
      }
    }
  };
  return { timers, advance, count: () => pending.size };
}

describe("mayStartGallery", () => {
  it("allows a focused, visible, silent window with the switch on", () => {
    expect(mayStartGallery(READY)).toBe(true);
  });

  it.each([
    ["the switch is off", { enabled: false }],
    ["music is playing", { playing: true }],
    ["a snippet holds the sound", { snippet: true }],
    ["a stream is seated", { stream: true }],
    ["the library is held", { libraryHold: true }],
    ["the window is hidden", { visible: false }],
    ["the window is not focused", { focused: false }],
    ["ambient mode is open", { ambient: true }],
    ["the Year story runs", { yearStory: true }],
    ["a modal is open", { modal: true }],
    ["a text field has the focus", { textFieldFocused: true }],
  ] as const)("refuses when %s", (_name, patch) => {
    expect(mayStartGallery({ ...READY, ...patch })).toBe(false);
  });
});

describe("galleryDelayMs", () => {
  it("turns minutes into milliseconds", () => {
    expect(galleryDelayMs(2)).toBe(120_000);
    expect(galleryDelayMs(30)).toBe(1_800_000);
  });
});

describe("createGalleryWatch", () => {
  const MIN = 60_000;

  it("starts the gallery once the wait passes with nothing in the way", () => {
    const { timers, advance } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update(READY, 2 * MIN);
    advance(2 * MIN - 1);
    expect(seen).toEqual([]);
    advance(1);
    expect(seen).toEqual([true]);
  });

  it("counts nothing while the gallery may not run", () => {
    const { timers, advance, count } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update({ ...READY, playing: true }, 2 * MIN);
    expect(count()).toBe(0);
    advance(10 * MIN);
    expect(seen).toEqual([]);
  });

  it("restarts the count when music stops, not from an earlier idle", () => {
    const { timers, advance } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update(READY, 2 * MIN);
    advance(MIN);
    watch.update({ ...READY, playing: true }, 2 * MIN);
    advance(5 * MIN);
    watch.update(READY, 2 * MIN);
    advance(2 * MIN - 1);
    expect(seen).toEqual([]);
    advance(1);
    expect(seen).toEqual([true]);
  });

  it("ends a running gallery when music starts", () => {
    const { timers, advance } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update(READY, MIN);
    advance(MIN);
    watch.update({ ...READY, playing: true }, MIN);
    expect(seen).toEqual([true, false]);
  });

  it("keeps the count running when an update changes nothing", () => {
    const { timers, advance } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update(READY, 2 * MIN);
    advance(MIN);
    watch.update({ ...READY }, 2 * MIN);
    advance(MIN);
    expect(seen).toEqual([true]);
  });

  it("wakes a running gallery and counts again from the wake", () => {
    const { timers, advance } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update(READY, MIN);
    advance(MIN);
    watch.wake();
    expect(seen).toEqual([true, false]);
    advance(MIN);
    expect(seen).toEqual([true, false, true]);
  });

  it("restarts the count on activity before the gallery starts", () => {
    const { timers, advance } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update(READY, 2 * MIN);
    advance(MIN);
    watch.wake();
    advance(MIN + 1);
    expect(seen).toEqual([]);
    advance(MIN);
    expect(seen).toEqual([true]);
  });

  it("restarts the count when the wait changes", () => {
    const { timers, advance } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update(READY, 2 * MIN);
    advance(MIN);
    watch.update(READY, 10 * MIN);
    advance(9 * MIN);
    expect(seen).toEqual([]);
    advance(MIN);
    expect(seen).toEqual([true]);
  });

  it("ignores a wake while it may not run, and a dispose ends a running gallery", () => {
    const { timers, advance, count } = fakeTimers();
    const seen: boolean[] = [];
    const watch = createGalleryWatch((running) => seen.push(running), timers);
    watch.update({ ...READY, enabled: false }, MIN);
    watch.wake();
    expect(count()).toBe(0);
    watch.update(READY, MIN);
    advance(MIN);
    watch.dispose();
    expect(seen).toEqual([true, false]);
    expect(count()).toBe(0);
  });
});
