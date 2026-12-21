// -- Library Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Framework Imports --
import { createElement } from "react";

// -- IPC Imports --
import { getSetting, setSetting } from "../../lib/ipc";

// -- State Imports --
import { catalogOf, toggleKind } from "../player/visualizerCatalog";

// -- Unit Imports --
import {
  PREF_KEYS,
  normalizeCoverAuto,
  normalizeCoverAutoStyles,
  normalizeCoverPosition,
  serializeCoverAutoStyles,
  useSetCoverAuto,
  useSetCoverAutoStyles,
  normalizeAmbientCoverPosition,
  normalizeBrowseRecordSlide,
  normalizeGalleryAfter,
  normalizeKaraokeSweep,
  normalizeLyricsLineEnd,
  normalizeLyricsTarget,
  normalizePlayerColumn,
  normalizeTrimBackupDays,
  persistVisualizerCatalog,
  selectCatalogUnreadable,
  usePreferencesStore,
  useSetLyricsListCollapsed,
  useSetLyricsTunerFolded,
} from "./store";

vi.mock("../../lib/ipc", () => ({ getSetting: vi.fn(), setSetting: vi.fn() }));

describe("loadPreferences", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(getSetting).mockReset();
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("retries a read that fails twice and keeps the value", async () => {
    let calls = 0;
    vi.mocked(getSetting).mockImplementation(async (key) => {
      if (key !== PREF_KEYS.exportSetups) return null;
      if (++calls <= 2) throw new Error("not ready");
      return "blob";
    });
    const done = usePreferencesStore.getState().loadPreferences();
    await vi.advanceTimersByTimeAsync(20000);
    await done;
    const s = usePreferencesStore.getState();
    expect(s.values[PREF_KEYS.exportSetups]).toBe("blob");
    expect(s.failedKeys.size).toBe(0);
    expect(s.loaded).toBe(true);
  });

  it("records a key that keeps failing and leaves it out of the values", async () => {
    vi.mocked(getSetting).mockImplementation(async (key) => {
      if (key === PREF_KEYS.exportSetups) throw new Error("down");
      return key === PREF_KEYS.theme ? "dark" : null;
    });
    const done = usePreferencesStore.getState().loadPreferences();
    await vi.advanceTimersByTimeAsync(20000);
    await done;
    const s = usePreferencesStore.getState();
    expect(s.failedKeys.has(PREF_KEYS.exportSetups)).toBe(true);
    expect(PREF_KEYS.exportSetups in s.values).toBe(false);
    expect(s.values[PREF_KEYS.theme]).toBe("dark");
    expect(s.loaded).toBe(true);
  });
});

describe("retryPreference", () => {
  const key = PREF_KEYS.playerVisualizerCatalog;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(getSetting).mockReset();
    usePreferencesStore.setState({ values: { theme: "dark" }, failedKeys: new Set([key, "other"]), loaded: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("clears the key from failedKeys and fills its value on success", async () => {
    vi.mocked(getSetting).mockResolvedValue('{"v":1,"kinds":["ink"],"groups":[]}');
    await usePreferencesStore.getState().retryPreference(key);
    const s = usePreferencesStore.getState();
    expect(s.failedKeys.has(key)).toBe(false);
    expect(s.failedKeys.has("other")).toBe(true);
    expect(s.values[key]).toBe('{"v":1,"kinds":["ink"],"groups":[]}');
    expect(s.values.theme).toBe("dark");
    expect(getSetting).toHaveBeenCalledWith(key);
  });

  it("keeps a newer value that landed while the retry was in flight", async () => {
    let resolve: (value: string | null) => void = () => {};
    vi.mocked(getSetting).mockReturnValue(new Promise((r) => (resolve = r)));
    const done = usePreferencesStore.getState().retryPreference(key);
    usePreferencesStore.setState({ values: { [key]: "newer" }, failedKeys: new Set(["other"]) });
    resolve("older");
    await done;
    expect(usePreferencesStore.getState().values[key]).toBe("newer");
  });

  it("leaves the key failed when the read keeps failing", async () => {
    vi.mocked(getSetting).mockRejectedValue(new Error("down"));
    const done = usePreferencesStore.getState().retryPreference(key);
    await vi.advanceTimersByTimeAsync(20000);
    await done;
    const s = usePreferencesStore.getState();
    expect(s.failedKeys.has(key)).toBe(true);
    expect(key in s.values).toBe(false);
  });
});

describe("visualizer catalog preference", () => {
  const key = PREF_KEYS.playerVisualizerCatalog;

  beforeEach(() => {
    vi.mocked(setSetting).mockReset();
    vi.mocked(setSetting).mockResolvedValue(undefined as never);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: true });
  });

  it("is stored under its own key", () => {
    expect(key).toBe("player_visualizer_catalog");
  });

  it("reads unreadable before the load and after a failed read, readable otherwise", () => {
    expect(selectCatalogUnreadable({ loaded: false, failedKeys: new Set() })).toBe(true);
    expect(selectCatalogUnreadable({ loaded: true, failedKeys: new Set([key]) })).toBe(true);
    expect(selectCatalogUnreadable({ loaded: true, failedKeys: new Set(["theme"]) })).toBe(false);
  });

  it("writes a serialized next state and skips a refused toggle", () => {
    persistVisualizerCatalog(toggleKind(catalogOf(undefined, false), "ink"));
    expect(setSetting).toHaveBeenCalledWith(key, '{"v":1,"kinds":["ink"],"groups":[]}');
    expect(usePreferencesStore.getState().values[key]).toBe('{"v":1,"kinds":["ink"],"groups":[]}');
    persistVisualizerCatalog(toggleKind(catalogOf(undefined, true), "ink"));
    expect(setSetting).toHaveBeenCalledTimes(1);
  });

  it("does not re-render a reader on an unrelated pref write", () => {
    // A component re-renders only when one of its selector results changes identity.
    const selectors = [
      (s: ReturnType<typeof usePreferencesStore.getState>) => s.values[key],
      selectCatalogUnreadable,
    ];
    const read = () => selectors.map((sel) => sel(usePreferencesStore.getState()));
    let last = read();
    let renders = 0;
    const unsubscribe = usePreferencesStore.subscribe(() => {
      const next = read();
      if (next.some((v, i) => !Object.is(v, last[i]))) renders++;
      last = next;
    });
    usePreferencesStore.getState().setPreference(key, '{"v":1,"kinds":["ink"],"groups":[]}');
    const first = catalogOf(last[0] as string, last[1] as boolean);
    usePreferencesStore.getState().setPreference(PREF_KEYS.theme, "light");
    usePreferencesStore.getState().setPreference(PREF_KEYS.locale, "fr");
    unsubscribe();
    expect(renders).toBe(1);
    expect(catalogOf(last[0] as string, last[1] as boolean)).toBe(first);
  });
});

describe("music file write preferences", () => {
  it("are stored under the names the backend reads", () => {
    expect(PREF_KEYS.stampFiles).toBe("stampFiles");
    expect(PREF_KEYS.trimReplace).toBe("trimReplace");
    expect(PREF_KEYS.trimBackupDays).toBe("trimBackupDays");
    expect(PREF_KEYS.lyricsFiles).toBe("lyricsFiles");
  });

  it("reads an absent or unknown backup limit as 30 days and keeps the three it offers", () => {
    expect(normalizeTrimBackupDays(undefined)).toBe("30");
    expect(normalizeTrimBackupDays("14")).toBe("30");
    expect(normalizeTrimBackupDays("7")).toBe("7");
    expect(normalizeTrimBackupDays("30")).toBe("30");
    expect(normalizeTrimBackupDays("never")).toBe("never");
  });
});

describe("player column preference", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(getSetting).mockReset();
    vi.mocked(setSetting).mockReset();
    vi.mocked(setSetting).mockResolvedValue(undefined);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads an absent or unknown value as Up next", () => {
    expect(normalizePlayerColumn(undefined)).toBe("next");
    expect(normalizePlayerColumn("queue")).toBe("next");
    expect(normalizePlayerColumn("next")).toBe("next");
    expect(normalizePlayerColumn("lyrics")).toBe("lyrics");
  });

  it("persists the choice and reads it back at the next launch", async () => {
    usePreferencesStore.getState().setPreference(PREF_KEYS.playerColumn, "lyrics");
    expect(setSetting).toHaveBeenCalledWith("player_column", "lyrics");

    const stored: Record<string, string> = { player_column: "lyrics" };
    vi.mocked(getSetting).mockImplementation(async (key) => stored[key] ?? null);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
    const done = usePreferencesStore.getState().loadPreferences();
    await vi.advanceTimersByTimeAsync(20000);
    await done;
    expect(normalizePlayerColumn(usePreferencesStore.getState().values[PREF_KEYS.playerColumn])).toBe("lyrics");
  });
});

describe("player cover position preference", () => {
  beforeEach(() => {
    vi.mocked(setSetting).mockReset();
    vi.mocked(setSetting).mockResolvedValue(undefined);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
  });

  it("reads an absent or unknown value as centered", () => {
    expect(normalizeCoverPosition(undefined)).toBe("centered");
    expect(normalizeCoverPosition("diagonal")).toBe("centered");
    expect(normalizeCoverPosition("centered")).toBe("centered");
    expect(normalizeCoverPosition("corner")).toBe("corner");
  });

  it("writes the choice through under its key", () => {
    usePreferencesStore.getState().setPreference(PREF_KEYS.playerCoverPosition, "corner");
    expect(setSetting).toHaveBeenCalledWith("player_cover_position", "corner");
    expect(usePreferencesStore.getState().values[PREF_KEYS.playerCoverPosition]).toBe("corner");
  });
});

describe("ambient cover position preference", () => {
  beforeEach(() => {
    vi.mocked(setSetting).mockReset();
    vi.mocked(setSetting).mockResolvedValue(undefined);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
  });

  it("reads an absent or unknown value as corner", () => {
    expect(normalizeAmbientCoverPosition(undefined)).toBe("corner");
    expect(normalizeAmbientCoverPosition("diagonal")).toBe("corner");
    expect(normalizeAmbientCoverPosition("corner")).toBe("corner");
    expect(normalizeAmbientCoverPosition("centered")).toBe("centered");
  });

  it("writes the choice through under its own key", () => {
    usePreferencesStore.getState().setPreference(PREF_KEYS.ambientCoverPosition, "centered");
    expect(setSetting).toHaveBeenCalledWith("ambient_cover_position", "centered");
    expect(usePreferencesStore.getState().values[PREF_KEYS.ambientCoverPosition]).toBe("centered");
    expect(usePreferencesStore.getState().values[PREF_KEYS.playerCoverPosition]).toBeUndefined();
  });
});

describe("ambient karaoke preference", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(getSetting).mockReset();
    vi.mocked(setSetting).mockReset();
    vi.mocked(setSetting).mockResolvedValue(undefined);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("persists the switch under its own key and reads it back at the next launch", async () => {
    usePreferencesStore.getState().setPreference(PREF_KEYS.ambientKaraoke, "1");
    expect(setSetting).toHaveBeenCalledWith("ambient_karaoke", "1");

    vi.mocked(getSetting).mockImplementation(async (key) => (key === "ambient_karaoke" ? "1" : null));
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
    const done = usePreferencesStore.getState().loadPreferences();
    await vi.advanceTimersByTimeAsync(20000);
    await done;
    expect(usePreferencesStore.getState().values[PREF_KEYS.ambientKaraoke]).toBe("1");
  });
});

describe("ambient karaoke sweep preference", () => {
  it("reads on when absent and off only for an explicit 0", () => {
    expect(normalizeKaraokeSweep(undefined)).toBe(true);
    expect(normalizeKaraokeSweep("1")).toBe(true);
    expect(normalizeKaraokeSweep("0")).toBe(false);
  });
});

describe("browse listening preferences", () => {
  it("reads the slide on when absent and off only for an explicit 0", () => {
    expect(normalizeBrowseRecordSlide(undefined)).toBe(true);
    expect(normalizeBrowseRecordSlide("1")).toBe(true);
    expect(normalizeBrowseRecordSlide("0")).toBe(false);
  });

  it("keeps its keys distinct so turning the slide off leaves the snippet choice alone", () => {
    expect(PREF_KEYS.browseRecordSlide).toBe("browse_record_slide");
    expect(PREF_KEYS.browseSnippet).toBe("browse_snippet");
    expect(PREF_KEYS.browseListenAsked).toBe("browse_listen_asked");
  });
});

describe("lyrics line-end preference", () => {
  it("reads Shift+Enter when absent or unknown, and hold only for an explicit hold", () => {
    expect(normalizeLyricsLineEnd(undefined)).toBe("key");
    expect(normalizeLyricsLineEnd("weird")).toBe("key");
    expect(normalizeLyricsLineEnd("key")).toBe("key");
    expect(normalizeLyricsLineEnd("hold")).toBe("hold");
  });
});

describe("lyrics save target preference", () => {
  it("reads beside the file when absent or unknown, and each known target as stored", () => {
    expect(normalizeLyricsTarget(undefined)).toBe("sidecar");
    expect(normalizeLyricsTarget("weird")).toBe("sidecar");
    expect(normalizeLyricsTarget("sidecar")).toBe("sidecar");
    expect(normalizeLyricsTarget("tags")).toBe("tags");
    expect(normalizeLyricsTarget("both")).toBe("both");
  });

  it("stores under the key the backend reads", () => {
    expect(PREF_KEYS.lyricsTarget).toBe("lyricsTarget");
  });
});

describe("lyrics list collapse preference", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(getSetting).mockReset();
    vi.mocked(setSetting).mockReset();
    vi.mocked(setSetting).mockResolvedValue(undefined);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("toggles under its own key and reads it back at the next launch", async () => {
    let setCollapsed: (collapsed: boolean) => void = () => {};
    function Probe() {
      setCollapsed = useSetLyricsListCollapsed();
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    setCollapsed(true);
    expect(setSetting).toHaveBeenCalledWith("lyrics_list_collapsed", "1");
    setCollapsed(false);
    expect(setSetting).toHaveBeenLastCalledWith("lyrics_list_collapsed", "0");
    setCollapsed(true);

    vi.mocked(getSetting).mockImplementation(async (key) => (key === "lyrics_list_collapsed" ? "1" : null));
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
    const done = usePreferencesStore.getState().loadPreferences();
    await vi.advanceTimersByTimeAsync(20000);
    await done;
    expect(usePreferencesStore.getState().values[PREF_KEYS.lyricsListCollapsed]).toBe("1");
  });
});

describe("lyrics tuner fold preference", () => {
  beforeEach(() => {
    vi.mocked(setSetting).mockReset();
    vi.mocked(setSetting).mockResolvedValue(undefined);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
  });

  it("persists under its own key, open when absent", () => {
    let setFolded: (folded: boolean) => void = () => {};
    function Probe() {
      setFolded = useSetLyricsTunerFolded();
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    expect(usePreferencesStore.getState().values[PREF_KEYS.lyricsTunerFolded]).toBeUndefined();
    setFolded(true);
    expect(setSetting).toHaveBeenCalledWith("lyrics_tuner_folded", "1");
    setFolded(false);
    expect(setSetting).toHaveBeenLastCalledWith("lyrics_tuner_folded", "0");
  });
});

describe("automatic cover preferences", () => {
  const known = ["session", "quiet", "riso"];

  beforeEach(() => {
    vi.mocked(setSetting).mockReset();
    vi.mocked(setSetting).mockResolvedValue(undefined);
    usePreferencesStore.setState({ values: {}, failedKeys: new Set(), loaded: false });
  });

  it("keys sit beside the other prefs and read on when absent", () => {
    expect(PREF_KEYS.coverAuto).toBe("cover_auto");
    expect(PREF_KEYS.coverAutoStyles).toBe("cover_auto_styles");
    expect(normalizeCoverAuto(undefined)).toBe(true);
    expect(normalizeCoverAuto("1")).toBe(true);
    expect(normalizeCoverAuto("0")).toBe(false);
  });

  it("reads styles in catalog order and drops unknown ones", () => {
    expect(normalizeCoverAutoStyles(JSON.stringify(["riso", "ghost", "session"]), known)).toEqual(["session", "riso"]);
  });

  it("reads every style for an absent, empty, malformed or unknown choice", () => {
    expect(normalizeCoverAutoStyles(undefined, known)).toBeNull();
    expect(normalizeCoverAutoStyles("", known)).toBeNull();
    expect(normalizeCoverAutoStyles("{not json", known)).toBeNull();
    expect(normalizeCoverAutoStyles("\"riso\"", known)).toBeNull();
    expect(normalizeCoverAutoStyles("[]", known)).toBeNull();
    expect(normalizeCoverAutoStyles(JSON.stringify(["ghost"]), known)).toBeNull();
  });

  it("serializes a choice to a list and every style to an empty value", () => {
    expect(serializeCoverAutoStyles(["quiet"])).toBe("[\"quiet\"]");
    expect(serializeCoverAutoStyles(null)).toBe("");
  });

  it("persists the switch and the styles under their own keys", () => {
    let setOn: (on: boolean) => void = () => {};
    let setStyles: (styles: readonly string[] | null) => void = () => {};
    function Probe() {
      setOn = useSetCoverAuto();
      setStyles = useSetCoverAutoStyles();
      return null;
    }
    renderToStaticMarkup(createElement(Probe));
    setOn(false);
    expect(setSetting).toHaveBeenCalledWith("cover_auto", "0");
    setStyles(["riso"]);
    expect(setSetting).toHaveBeenCalledWith("cover_auto_styles", "[\"riso\"]");
    setStyles(null);
    expect(setSetting).toHaveBeenLastCalledWith("cover_auto_styles", "");
  });
});

describe("cover gallery preferences", () => {
  it("reads the wait as 5 minutes unless it is one of the offered four", () => {
    expect(normalizeGalleryAfter(undefined)).toBe(5);
    expect(normalizeGalleryAfter("7")).toBe(5);
    expect(normalizeGalleryAfter("")).toBe(5);
    expect(normalizeGalleryAfter("2")).toBe(2);
    expect(normalizeGalleryAfter("10")).toBe(10);
    expect(normalizeGalleryAfter("30")).toBe(30);
  });

  it("keeps its own keys", () => {
    expect(PREF_KEYS.coverGallery).toBe("cover_gallery");
    expect(PREF_KEYS.coverGalleryAfter).toBe("cover_gallery_after");
  });
});
