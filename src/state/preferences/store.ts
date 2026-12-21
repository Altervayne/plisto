/*
 * The preferences store: a thin in-memory cache over the settings kv table, read once on mount and
 * written through as prefs change. A pref write is best-effort - a failed setSetting never surfaces
 * to the UI, and the cache stays authoritative for the session. A consumer reads a key and falls
 * back to its own default when the key is absent.
 */

// -- Library Imports --
import { create } from "zustand";

// -- IPC Imports --
import { getSetting, setSetting } from "../../lib/ipc";
import { withRetry } from "../../lib/withRetry";
import { STAMP_ENABLED } from "../../lib/features";

// -- State Imports --
import {
  normalizeReactivity,
  normalizeSpectrumLayout,
  normalizeVisualizerKind,
  type Reactivity,
  type SpectrumLayout,
  type VisualizerKind,
} from "../player/visualizerKind";
import { catalogOf, serializeCatalog, type Catalog, type CatalogState } from "../player/visualizerCatalog";
import { usePluginsStore } from "../plugins/store";

/** The persisted preference keys, mapped to their kv-table column names. */
export const PREF_KEYS = {
  drawerWidth: "drawer_width",
  bandHeight: "band_height",
  locale: "locale",
  theme: "theme",
  exportFolderPattern: "export_folder_pattern",
  exportFilePattern: "export_file_pattern",
  spliceNamingPattern: "splice_naming_pattern",
  spliceDestination: "splice_destination",
  spliceThresholdDb: "splice_threshold_db",
  splicePaddingMs: "splice_padding_ms",
  playerEnabled: "player_enabled",
  appMode: "app_mode",
  outputDevice: "output_device",
  // The backend reads this same kv key by name to seed its close-behavior mirror, so both sides
  // spell it identically.
  closeToTray: "closeToTray",
  // Read by the backend under this same name to start or stop the background library sync.
  keepLibraryUpToDate: "keepLibraryUpToDate",
  // The Home bento's saved layout per app mode, each a serialized box list. A mode with no saved
  // layout falls back to its seed; the first arrange edit persists the whole layout here.
  homeLayoutPlayer: "home_layout_player",
  homeLayoutOrganizer: "home_layout_organizer",
  homeLayoutBoth: "home_layout_both",
  // The quick finder's last opened entries, a JSON list of kind and id.
  finderRecent: "finder_recent",
  // The Track Editor picker: recent files as a JSON list, and the verb the last open used.
  editorRecent: "editor_recent",
  editorOpenAs: "editor_open_as",
  // The EQ, preamp and levelling blob. The backend parses and applies this same key by name.
  sound: "sound",
  playerVisualizer: "player_visualizer",
  // The visualizer kinds and families turned off, a JSON blob.
  playerVisualizerCatalog: "player_visualizer_catalog",
  playerVisualizerReactivity: "player_visualizer_reactivity",
  // "1" when plugin visualizers that flash are stopped; absent reads off.
  playerVisualizerStopFlashing: "player_visualizer_stop_flashing",
  // Each plugin visualizer kind's setting values, a JSON object keyed by kind id.
  playerVisualizerSettings: "player_visualizer_settings",
  playerSpectrumLayout: "player_spectrum_layout",
  // What the Player's right column shows; absent or unknown reads Up next.
  playerColumn: "player_column",
  // Where the Player's cover and title sit; absent or unknown reads centered.
  playerCoverPosition: "player_cover_position",
  // Where ambient mode's cover and title sit; absent or unknown reads corner.
  ambientCoverPosition: "ambient_cover_position",
  // "1" when the ambient lyric box is in karaoke mode; absent reads off.
  ambientKaraoke: "ambient_karaoke",
  // "0" when the karaoke line shows whole words instead of the sweep; absent reads on.
  ambientKaraokeSweep: "ambient_karaoke_sweep",
  // "1" when the Lyrics workspace's track list is collapsed; absent reads open.
  lyricsListCollapsed: "lyrics_list_collapsed",
  // "1" when the Lyrics line tuner is folded to its bar; absent reads open.
  lyricsTunerFolded: "lyrics_tuner_folded",
  // How Lyrics timing ends a line: "key" (Shift+Enter) or "hold" (Enter released); absent or unknown reads "key".
  lyricsLineEnd: "lyrics_line_end",
  // The resume-on-launch blob: the library queue, current track, position, volume and repeat.
  playerResume: "player_resume",
  // Whether the startup update check runs; only an explicit "0" turns it off.
  updaterAutoCheck: "updater_auto_check",
  // The update version the user skipped; that version no longer prompts on its own.
  updaterSkipped: "updater_skipped",
  // The Collection's last segment; absent or unknown lands on Albums.
  collectionSegment: "collection_segment",
  // "1" once the one-time Browse hint is retired.
  collectionBrowseHint: "collection_browse_hint",
  // Browse's grouping; absent or unknown reads None.
  collectionBrowseGroup: "collection_browse_group",
  // The album id Browse last rested on.
  collectionBrowseFocus: "collection_browse_focus",
  // "0" when Browse's record no longer slides out on a linger; absent reads on.
  browseRecordSlide: "browse_record_slide",
  // "1" when lingering on a Browse record plays a snippet; absent reads off. Kept while the slide is off.
  browseSnippet: "browse_snippet",
  // "1" once the one-time snippet card is answered either way.
  browseListenAsked: "browse_listen_asked",
  // "0" when Browse sleeves no longer gather dust; absent reads on.
  browseDust: "browse_dust",
  // The Export screen's remembered setups: the last one plus one per destination, a JSON blob.
  exportSetups: "export_setups",
  // "1" once the trim-bar drag hint is retired by the first drag.
  trimHintSeen: "trim_hint_seen",
  // "1" once the flashing-visualizer notice is acknowledged; visualizers draw only then.
  visualizerWarningAck: "visualizer_warning_ack",
  // The albums-from-tags proposal keys set aside with "Not now", a JSON list.
  tagAlbumsDismissed: "tag_albums_dismissed",
  // The newest missing_at among the gone tracks when "Not now" was pressed, a number string.
  goneCardDismissed: "gone_card_dismissed",
  // The opt-ins to writing into music folders, and how long a trim keeps its original. The backend reads
  // these same keys by name and refuses a write command while its switch is off.
  stampFiles: "stampFiles",
  trimReplace: "trimReplace",
  trimBackupDays: "trimBackupDays",
  lyricsFiles: "lyricsFiles",
  // Where a lyrics save lands: "sidecar", "tags" or "both"; absent or unknown reads "sidecar". The backend reads this key.
  lyricsTarget: "lyricsTarget",
  // "0" when Year in Plisto is switched off; absent reads on.
  yearInPlisto: "year_in_plisto",
  // Per year: whether the look-back invitation was dismissed, the year opened, the January reminder shown. A JSON blob.
  yearInvite: "year_invite",
  // The years whose story has run once, as a JSON list; a year not in it tells its story when entered.
  yearStorySeen: "year_story_seen",
  // The year image's last choices: layout, picks and shape per layout, and look. A JSON blob.
  yearExport: "year_export",
  // Whether coverless items wear a Plisto cover: absent or "1" on, "0" off.
  coverAuto: "cover_auto",
  // The styles those covers are drawn from, as a JSON list of style ids; absent means every style.
  coverAutoStyles: "cover_auto_styles",
  // "1" when the cover gallery runs after Plisto sits idle; absent reads off.
  coverGallery: "cover_gallery",
  // Minutes of idle before the gallery starts: 2, 5, 10 or 30; absent or unknown reads 5.
  coverGalleryAfter: "cover_gallery_after",
} as const;

interface PreferencesStore {
  values: Record<string, string>;
  /** Keys whose boot read failed even after retries. */
  failedKeys: ReadonlySet<string>;
  loaded: boolean;

  loadPreferences: () => Promise<void>;
  /** Re-reads one key. Success clears it from `failedKeys`; failure leaves it failed. */
  retryPreference: (key: string) => Promise<void>;
  getPreference: (key: string) => string | undefined;
  setPreference: (key: string, value: string) => void;
}

// The order of `setPreference` calls, so a load can tell which keys were written after it began.
let writeCount = 0;
const lastWrite = new Map<string, number>();

export const usePreferencesStore = create<PreferencesStore>((set, get) => ({
  values: {},
  failedKeys: new Set<string>(),
  loaded: false,

  loadPreferences: async () => {
    const started = writeCount;
    const reads = await Promise.all(
      Object.values(PREF_KEYS).map(async (key) => {
        // A read that still fails after the retries leaves the key absent and is recorded, so a
        // consumer that must not overwrite stored data can tell a failed read from an empty one.
        try {
          return [key, await withRetry(() => getSetting(key)), true] as const;
        } catch {
          return [key, null, false] as const;
        }
      }),
    );
    const values: Record<string, string> = {};
    const failedKeys = new Set<string>();
    for (const [key, value, ok] of reads) {
      if (!ok) failedKeys.add(key);
      else if (value != null) values[key] = value;
    }
    // A key written after this load began holds a newer value than the read: it stays as written and is
    // not a failed read.
    const current = get().values;
    for (const [key, at] of lastWrite) {
      if (at <= started) continue;
      values[key] = current[key]!;
      failedKeys.delete(key);
    }
    set({ values, failedKeys, loaded: true });
  },

  retryPreference: async (key) => {
    let value: string | null;
    try {
      value = await withRetry(() => getSetting(key));
    } catch {
      return;
    }
    set((s) => {
      // A key that left failedKeys meanwhile holds a newer value than this read.
      if (!s.failedKeys.has(key)) return s;
      const failedKeys = new Set(s.failedKeys);
      failedKeys.delete(key);
      const values = { ...s.values };
      if (value != null) values[key] = value;
      else delete values[key];
      return { values, failedKeys };
    });
  },

  getPreference: (key) => get().values[key],

  setPreference: (key, value) => {
    lastWrite.set(key, ++writeCount);
    set((s) => ({ values: { ...s.values, [key]: value } }));
    // Best-effort persist: a failed pref write is non-fatal, so it never throws into the UI.
    void setSetting(key, value).catch(() => {});
  },
}));

// -- Selectors (narrow: each returns one primitive or one action reference) --

export const usePreferencesLoaded = (): boolean => usePreferencesStore((s) => s.loaded);
export const usePreference = (key: string): string | undefined =>
  usePreferencesStore((s) => s.values[key]);

export const useLoadPreferences = () => usePreferencesStore((s) => s.loadPreferences);
export const useSetPreference = () => usePreferencesStore((s) => s.setPreference);
export const useRetryPreference = () => usePreferencesStore((s) => s.retryPreference);

/** Whether the stored value turns automatic covers on. On by default: only an explicit "0" turns them off. */
export const normalizeCoverAuto = (raw: string | undefined): boolean => raw !== "0";

/** Whether coverless items wear a Plisto cover. */
export const useCoverAuto = (): boolean => normalizeCoverAuto(usePreference(PREF_KEYS.coverAuto));

/** Persists the automatic covers switch. Best-effort like every other pref. */
export const useSetCoverAuto = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.coverAuto, on ? "1" : "0");
};

/**
 * The chosen automatic cover styles, in the order of `known`, or null for every style. An absent,
 * malformed or empty value, or one naming no known style, reads as every style, as the backend does.
 */
export function normalizeCoverAutoStyles(raw: string | undefined, known: readonly string[]): string[] | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const chosen = known.filter((id) => parsed.includes(id));
  return chosen.length > 0 ? chosen : null;
}

/** The stored form of a style choice: a JSON list, or an empty value for every style. */
export const serializeCoverAutoStyles = (styles: readonly string[] | null): string =>
  styles ? JSON.stringify(styles) : "";

/** Persists the chosen automatic cover styles; null goes back to every style. */
export const useSetCoverAutoStyles = (): ((styles: readonly string[] | null) => void) => {
  const setPreference = useSetPreference();
  return (styles) => setPreference(PREF_KEYS.coverAutoStyles, serializeCoverAutoStyles(styles));
};

/** Whether the cover gallery runs when Plisto sits idle. Off by default: only an explicit "1" turns it on. */
export const useCoverGallery = (): boolean => usePreference(PREF_KEYS.coverGallery) === "1";

/** Persists the cover gallery switch. Best-effort like every other pref. */
export const useSetCoverGallery = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.coverGallery, on ? "1" : "0");
};

/** The idle waits the gallery offers, in minutes and in the order Settings shows them. */
export const GALLERY_AFTER_MINUTES = [2, 5, 10, 30] as const;

export type GalleryAfter = (typeof GALLERY_AFTER_MINUTES)[number];

/** The stored wait; an absent or unknown value reads 5 minutes. */
export function normalizeGalleryAfter(raw: string | undefined): GalleryAfter {
  return GALLERY_AFTER_MINUTES.find((minutes) => String(minutes) === raw) ?? 5;
}

/** The remembered idle wait before the gallery starts. */
export const useCoverGalleryAfter = (): GalleryAfter =>
  normalizeGalleryAfter(usePreference(PREF_KEYS.coverGalleryAfter));

/** Persists the idle wait. Best-effort like every other pref. */
export const useSetCoverGalleryAfter = (): ((minutes: GalleryAfter) => void) => {
  const setPreference = useSetPreference();
  return (minutes) => setPreference(PREF_KEYS.coverGalleryAfter, String(minutes));
};

/** Whether the trim-bar hint is still due: prefs have loaded and no drag has retired it. */
export const useTrimHintDue = (): boolean => {
  const loaded = usePreferencesLoaded();
  const seen = usePreference(PREF_KEYS.trimHintSeen);
  return loaded && seen !== "1";
};

/** Retires the trim-bar hint for good. A no-op once retired, so a drag does not rewrite the pref per step. */
export const useRetireTrimHint = (): (() => void) => {
  const due = useTrimHintDue();
  const setPreference = useSetPreference();
  return () => {
    if (due) setPreference(PREF_KEYS.trimHintSeen, "1");
  };
};

/**
 * Whether closing the window keeps Plisto alive in the tray. Persisted, default off: an absent pref
 * reads off, so the close quits the app until the user opts into the tray.
 */
export const useCloseToTray = (): boolean => usePreference(PREF_KEYS.closeToTray) === "1";

/** Flips the close-behavior pref. Best-effort persist like every other pref. */
export const useSetCloseToTray = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.closeToTray, on ? "1" : "0");
};

/**
 * Whether the library keeps itself current in the background. Persisted, default on: only an explicit
 * "0" turns it off, matching how the backend reads the same key.
 */
export const useKeepLibraryUpToDate = (): boolean =>
  usePreference(PREF_KEYS.keepLibraryUpToDate) !== "0";

/** Flips the keep-up-to-date pref; the backend hears the write and starts or stops the sync. */
export const useSetKeepLibraryUpToDate = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.keepLibraryUpToDate, on ? "1" : "0");
};

/** Whether Plisto checks for updates after launch. Persisted, default on: only an explicit "0" turns it off. */
export const useUpdaterAutoCheck = (): boolean => usePreference(PREF_KEYS.updaterAutoCheck) !== "0";

/** Flips the startup update check. Best-effort persist like every other pref. */
export const useSetUpdaterAutoCheck = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.updaterAutoCheck, on ? "1" : "0");
};

/** The picked visualizer for the Player and ambient mode. An absent or unknown pref reads Ridge. */
export const usePlayerVisualizer = (): VisualizerKind =>
  normalizeVisualizerKind(usePreference(PREF_KEYS.playerVisualizer));

/** Persists the visualizer pick. Best-effort like every other pref. */
export const useSetPlayerVisualizer = (): ((kind: VisualizerKind) => void) => {
  const setPreference = useSetPreference();
  return (kind) => setPreference(PREF_KEYS.playerVisualizer, kind);
};

/** Whether the catalog key is unreadable: not loaded yet, or its boot read failed. */
export const selectCatalogUnreadable = (s: { loaded: boolean; failedKeys: ReadonlySet<string> }): boolean =>
  !s.loaded || s.failedKeys.has(PREF_KEYS.playerVisualizerCatalog);

/**
 * The visualizer catalog. Before the read lands, and after it failed, every kind is offered and every
 * write is refused, so an unread value is never overwritten.
 */
export const useVisualizerCatalog = (): Catalog => {
  const raw = usePreference(PREF_KEYS.playerVisualizerCatalog);
  const unreadable = usePreferencesStore(selectCatalogUnreadable);
  // Re-renders when the plugin rows change: the plugin table follows them, and catalogOf folds it in.
  usePluginsStore((s) => s.rows);
  return catalogOf(raw, unreadable);
};

/** Persists a catalog state from `toggleKind` or `toggleGroup`. A null state, a refused toggle, writes nothing. */
export function persistVisualizerCatalog(next: CatalogState | null): void {
  if (next) usePreferencesStore.getState().setPreference(PREF_KEYS.playerVisualizerCatalog, serializeCatalog(next));
}

export const useSetVisualizerCatalog = (): ((next: CatalogState | null) => void) => persistVisualizerCatalog;

/** How hard the visualizers move with the music. An absent or unknown pref reads Balanced. */
export const usePlayerVisualizerReactivity = (): Reactivity =>
  normalizeReactivity(usePreference(PREF_KEYS.playerVisualizerReactivity));

/** Persists the reactivity level. Best-effort like every other pref. */
export const useSetPlayerVisualizerReactivity = (): ((level: Reactivity) => void) => {
  const setPreference = useSetPreference();
  return (level) => setPreference(PREF_KEYS.playerVisualizerReactivity, level);
};

/** Whether plugin visualizers that flash are stopped. Off by default: only an explicit "1" turns it on. */
export const selectStopFlashing = (s: { values: Record<string, string> }): boolean =>
  s.values[PREF_KEYS.playerVisualizerStopFlashing] === "1";

export const usePlayerVisualizerStopFlashing = (): boolean => usePreferencesStore(selectStopFlashing);

/** Flips the stop-flashing pref. Best-effort persist like every other pref. */
export const useSetPlayerVisualizerStopFlashing = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.playerVisualizerStopFlashing, on ? "1" : "0");
};

/** The raw per-kind plugin visualizer settings; parsed where they are read. */
export const usePlayerVisualizerSettings = (): string | undefined =>
  usePreference(PREF_KEYS.playerVisualizerSettings);

/** Persists the per-kind plugin visualizer settings. Best-effort like every other pref. */
export const useSetPlayerVisualizerSettings = (): ((raw: string) => void) => {
  const setPreference = useSetPreference();
  return (raw) => setPreference(PREF_KEYS.playerVisualizerSettings, raw);
};

/** How the dot spectrum lays out its columns. An absent or unknown pref reads bass-left. */
export const usePlayerSpectrumLayout = (): SpectrumLayout =>
  normalizeSpectrumLayout(usePreference(PREF_KEYS.playerSpectrumLayout));

/** Persists the dot spectrum's layout. Best-effort like every other pref. */
export const useSetPlayerSpectrumLayout = (): ((layout: SpectrumLayout) => void) => {
  const setPreference = useSetPreference();
  return (layout) => setPreference(PREF_KEYS.playerSpectrumLayout, layout);
};

/** What the Player's right column shows: the up-next queue or the lyrics. */
export type PlayerColumn = "next" | "lyrics";

/** The stored column; an absent or unknown value reads Up next. */
export function normalizePlayerColumn(raw: string | undefined): PlayerColumn {
  return raw === "lyrics" ? "lyrics" : "next";
}

/** The remembered Player column. */
export const usePlayerColumn = (): PlayerColumn => normalizePlayerColumn(usePreference(PREF_KEYS.playerColumn));

/** Persists the Player column. Best-effort like every other pref. */
export const useSetPlayerColumn = (): ((column: PlayerColumn) => void) => {
  const setPreference = useSetPreference();
  return (column) => setPreference(PREF_KEYS.playerColumn, column);
};

/** Where the Player's cover and title sit: centered over the controls, or in the column's top left. */
export type CoverPosition = "centered" | "corner";

/** The stored position; an absent or unknown value reads centered. */
export function normalizeCoverPosition(raw: string | undefined): CoverPosition {
  return raw === "corner" ? "corner" : "centered";
}

/** The remembered cover position. */
export const usePlayerCoverPosition = (): CoverPosition =>
  normalizeCoverPosition(usePreference(PREF_KEYS.playerCoverPosition));

/** Persists the cover position. Best-effort like every other pref. */
export const useSetPlayerCoverPosition = (): ((position: CoverPosition) => void) => {
  const setPreference = useSetPreference();
  return (position) => setPreference(PREF_KEYS.playerCoverPosition, position);
};

/** The stored ambient position; an absent or unknown value reads corner. */
export function normalizeAmbientCoverPosition(raw: string | undefined): CoverPosition {
  return raw === "centered" ? "centered" : "corner";
}

/** The remembered ambient cover position, before karaoke claims the corner. */
export const useAmbientCoverPosition = (): CoverPosition =>
  normalizeAmbientCoverPosition(usePreference(PREF_KEYS.ambientCoverPosition));

/** Persists the ambient cover position. Best-effort like every other pref. */
export const useSetAmbientCoverPosition = (): ((position: CoverPosition) => void) => {
  const setPreference = useSetPreference();
  return (position) => setPreference(PREF_KEYS.ambientCoverPosition, position);
};

/** Whether ambient mode shows lyrics as karaoke. Off by default: only an explicit "1" turns it on. */
export const useAmbientKaraoke = (): boolean => usePreference(PREF_KEYS.ambientKaraoke) === "1";

/** Persists the karaoke mode. Best-effort like every other pref. */
export const useSetAmbientKaraoke = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.ambientKaraoke, on ? "1" : "0");
};

/** Whether the stored value turns the karaoke sweep on. On by default: only an explicit "0" turns it off. */
export const normalizeKaraokeSweep = (raw: string | undefined): boolean => raw !== "0";

/** Whether the karaoke line sweeps. */
export const useAmbientKaraokeSweep = (): boolean => normalizeKaraokeSweep(usePreference(PREF_KEYS.ambientKaraokeSweep));

/** Persists the karaoke sweep. Best-effort like every other pref. */
export const useSetAmbientKaraokeSweep = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.ambientKaraokeSweep, on ? "1" : "0");
};

/** Whether the stored value turns the Browse record slide on. On by default: only an explicit "0" turns it off. */
export const normalizeBrowseRecordSlide = (raw: string | undefined): boolean => raw !== "0";

/** Whether a linger slides the Browse record out. */
export const useBrowseRecordSlide = (): boolean =>
  normalizeBrowseRecordSlide(usePreference(PREF_KEYS.browseRecordSlide));

/** Persists the record slide. Best-effort like every other pref. */
export const useSetBrowseRecordSlide = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.browseRecordSlide, on ? "1" : "0");
};

/** Whether a linger plays a snippet. Off by default: only an explicit "1" turns it on. */
export const useBrowseSnippet = (): boolean => usePreference(PREF_KEYS.browseSnippet) === "1";

/** Persists the snippet choice. Best-effort like every other pref. */
export const useSetBrowseSnippet = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.browseSnippet, on ? "1" : "0");
};

/** Whether Browse sleeves gather dust. On by default: only an explicit "0" turns it off. */
export const useBrowseDust = (): boolean => usePreference(PREF_KEYS.browseDust) !== "0";

/** Persists the dust switch. Best-effort like every other pref. */
export const useSetBrowseDust = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.browseDust, on ? "1" : "0");
};

/** Whether the one-time snippet card has been answered. */
export const useBrowseListenAsked = (): boolean => usePreference(PREF_KEYS.browseListenAsked) === "1";

/** Marks the snippet card answered. Best-effort like every other pref. */
export const useSetBrowseListenAsked = (): (() => void) => {
  const setPreference = useSetPreference();
  return () => setPreference(PREF_KEYS.browseListenAsked, "1");
};

/** Whether the Lyrics workspace's track list is collapsed. Open by default: only an explicit "1" collapses it. */
export const useLyricsListCollapsed = (): boolean => usePreference(PREF_KEYS.lyricsListCollapsed) === "1";

/** Persists the track list's collapse. Best-effort like every other pref. */
export const useSetLyricsListCollapsed = (): ((collapsed: boolean) => void) => {
  const setPreference = useSetPreference();
  return (collapsed) => setPreference(PREF_KEYS.lyricsListCollapsed, collapsed ? "1" : "0");
};

/** Whether the line tuner is folded to its bar. Open by default: only an explicit "1" folds it. */
export const useLyricsTunerFolded = (): boolean => usePreference(PREF_KEYS.lyricsTunerFolded) === "1";

/** Persists the line tuner's fold. Best-effort like every other pref. */
export const useSetLyricsTunerFolded = (): ((folded: boolean) => void) => {
  const setPreference = useSetPreference();
  return (folded) => setPreference(PREF_KEYS.lyricsTunerFolded, folded ? "1" : "0");
};

/** How Lyrics timing ends a line: Shift+Enter only, or also by releasing a held Enter. */
export type LyricsLineEnd = "key" | "hold";

/** The stored gesture; an absent or unknown value reads "key". */
export function normalizeLyricsLineEnd(raw: string | undefined): LyricsLineEnd {
  return raw === "hold" ? "hold" : "key";
}

/** The remembered line-end gesture. */
export const useLyricsLineEnd = (): LyricsLineEnd => normalizeLyricsLineEnd(usePreference(PREF_KEYS.lyricsLineEnd));

/** Persists the line-end gesture. Best-effort like every other pref. */
export const useSetLyricsLineEnd = (): ((mode: LyricsLineEnd) => void) => {
  const setPreference = useSetPreference();
  return (mode) => setPreference(PREF_KEYS.lyricsLineEnd, mode);
};

/** How long a trim in place keeps the original: 7 or 30 days, or until the user discards it. */
export type TrimBackupDays = "7" | "30" | "never";

/** The limits in the order Settings offers them. */
export const TRIM_BACKUP_DAYS: readonly TrimBackupDays[] = ["7", "30", "never"];

/** The stored limit; an absent or unknown value reads 30 days. */
export function normalizeTrimBackupDays(raw: string | undefined): TrimBackupDays {
  return TRIM_BACKUP_DAYS.find((days) => days === raw) ?? "30";
}

/**
 * Whether Plisto may write tags into music files. Persisted, default off: only an explicit "1" turns it on.
 * Always false while the feature switch is off, whatever is stored.
 */
export const useStampFiles = (): boolean => {
  const stored = usePreference(PREF_KEYS.stampFiles) === "1";
  return STAMP_ENABLED && stored;
};

/** Flips the tag-writing opt-in. Best-effort persist like every other pref. */
export const useSetStampFiles = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.stampFiles, on ? "1" : "0");
};

/** Whether Plisto may replace an Opus file when trimming it. Persisted, default off. */
export const useTrimReplace = (): boolean => usePreference(PREF_KEYS.trimReplace) === "1";

/** Flips the replace-the-original opt-in. Best-effort persist like every other pref. */
export const useSetTrimReplace = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.trimReplace, on ? "1" : "0");
};

/** Whether Plisto may write a track's .lrc lyrics file beside it. Persisted, default off. */
export const useLyricsFiles = (): boolean => usePreference(PREF_KEYS.lyricsFiles) === "1";

/** Flips the lyrics-file opt-in. Best-effort persist like every other pref. */
export const useSetLyricsFiles = (): ((on: boolean) => void) => {
  const setPreference = useSetPreference();
  return (on) => setPreference(PREF_KEYS.lyricsFiles, on ? "1" : "0");
};

/** Where a lyrics save lands: a .lrc beside the music file, the file's own tags, or both. */
export type LyricsTarget = "sidecar" | "tags" | "both";

/** The targets in the order Settings offers them. */
export const LYRICS_TARGETS: readonly LyricsTarget[] = ["sidecar", "tags", "both"];

/** The stored target; an absent or unknown value reads "sidecar". */
export function normalizeLyricsTarget(raw: string | undefined): LyricsTarget {
  return LYRICS_TARGETS.find((target) => target === raw) ?? "sidecar";
}

/** Where lyrics are saved. */
export const useLyricsTarget = (): LyricsTarget => normalizeLyricsTarget(usePreference(PREF_KEYS.lyricsTarget));

/** Persists the lyrics target. Best-effort like every other pref. */
export const useSetLyricsTarget = (): ((target: LyricsTarget) => void) => {
  const setPreference = useSetPreference();
  return (target) => setPreference(PREF_KEYS.lyricsTarget, target);
};

/** How long a replaced file's original is kept. An absent or unknown pref reads 30 days. */
export const useTrimBackupDays = (): TrimBackupDays =>
  normalizeTrimBackupDays(usePreference(PREF_KEYS.trimBackupDays));

/** Persists the backup limit. Best-effort like every other pref. */
export const useSetTrimBackupDays = (): ((days: TrimBackupDays) => void) => {
  const setPreference = useSetPreference();
  return (days) => setPreference(PREF_KEYS.trimBackupDays, days);
};
