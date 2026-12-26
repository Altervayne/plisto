/*
 * The registry of every Settings row: a stable id, its section, its label and helper accessors and its
 * per-language synonyms. The page stamps each row with its id (SettingRow), so the registry and the
 * rendered rows are checked against each other. A row that does not always exist carries a `visible`
 * predicate instead of being left out. Plugin hub rows are dynamic: their ids come from `hubSettingId`.
 */

// -- Utils Imports --
import { formatLabel, trimFormatsNow } from "../../state/fileWrites/formats";

// -- Type Imports --
import type { Dict } from "../../i18n/en";
import type { FamilySettingId } from "./settingsTarget";
import type { SettingsSectionId } from "./settingsSections";

export type SettingId =
  | "addFolder"
  | "rescanAll"
  | "keepUpToDate"
  | "addGenre"
  | "stampFiles"
  | "trimReplace"
  | "lyricsFiles"
  | "lyricsLineEnd"
  | "fileBackups"
  | "restorePoints"
  | "outputDevice"
  | "coverPosition"
  | "ambientCoverPosition"
  | "playHistory"
  | "yearInPlisto"
  | "browseRecordSlide"
  | "browseSnippet"
  | "browseDust"
  | "coverGallery"
  | "coverGalleryAfter"
  | "equalizer"
  | "preset"
  | "preamp"
  | "levelLoudness"
  | "levellingMode"
  | "visualizerCatalog"
  | "visualizerStopFlashing"
  | "theme"
  | "language"
  | "autoCovers"
  | "closeBehavior"
  | "defaultApp"
  | "shortcuts"
  | "installFile"
  | "installFolder"
  | "openFolder"
  | "safeMode"
  | "developerMode"
  | "checkForUpdates"
  | "autoCheck";

/** The id of one installed plugin's row in the hub. */
export type HubSettingId = `hub-${string}`;

/** What decides whether a conditional row exists right now. */
export interface SettingsContext {
  windows: boolean;
}

export interface SettingEntry {
  id: SettingId;
  section: SettingsSectionId;
  label: (d: Dict) => string;
  /** The row's helper line, matched as secondary text. */
  sublabel?: (d: Dict) => string;
  /** Alternate words that find the row, in the active language. */
  synonyms: (d: Dict) => string[];
  /** Absent means always present. */
  visible?: (ctx: SettingsContext) => boolean;
}

/** True on Windows, the only platform with a Default apps page to open. */
export function isWindowsPlatform(): boolean {
  return navigator.userAgent.includes("Windows");
}

export function settingsContext(): SettingsContext {
  return { windows: isWindowsPlatform() };
}

/** In page order. */
export const SETTINGS_REGISTRY: readonly SettingEntry[] = [
  {
    id: "addFolder",
    section: "folders",
    label: (d) => d.settings.addFolder,
    synonyms: (d) => d.settingsIndex.addFolder,
  },
  {
    id: "rescanAll",
    section: "folders",
    label: (d) => d.settings.rescanAll,
    synonyms: (d) => d.settingsIndex.rescanAll,
  },
  {
    id: "keepUpToDate",
    section: "folders",
    label: (d) => d.settings.keepUpToDate,
    sublabel: (d) => d.settings.keepUpToDateHelper,
    synonyms: (d) => d.settingsIndex.keepUpToDate,
  },
  {
    id: "addGenre",
    section: "genres",
    label: (d) => d.settings.addGenre,
    synonyms: (d) => d.settingsIndex.addGenre,
  },
  {
    id: "stampFiles",
    section: "musicFiles",
    label: (d) => d.fileWrites.settings.stampLabel,
    sublabel: (d) => d.fileWrites.settings.stampHelper,
    synonyms: (d) => d.settingsIndex.stampFiles,
  },
  {
    id: "trimReplace",
    section: "musicFiles",
    label: (d) => d.fileWrites.settings.trimLabel,
    sublabel: (d) => d.fileWrites.settings.trimHelper.replace("{formats}", trimFormatsNow().map(formatLabel).join(", ")),
    synonyms: (d) => d.settingsIndex.trimReplace,
  },
  {
    id: "lyricsFiles",
    section: "lyrics",
    label: (d) => d.fileWrites.settings.lyricsLabel,
    sublabel: (d) => d.fileWrites.settings.lyricsNote,
    synonyms: (d) => d.settingsIndex.lyricsFiles,
  },
  {
    id: "lyricsLineEnd",
    section: "lyrics",
    label: (d) => d.fileWrites.settings.lineEndLabel,
    sublabel: (d) => d.fileWrites.settings.lineEndHelper,
    synonyms: (d) => d.settingsIndex.lyricsLineEnd,
  },
  {
    id: "fileBackups",
    section: "dataBackups",
    label: (d) => d.fileWrites.settings.backupsTitle,
    sublabel: (d) => d.fileWrites.settings.keepHelper,
    synonyms: (d) => d.settingsIndex.fileBackups,
  },
  {
    id: "restorePoints",
    section: "dataBackups",
    label: (d) => d.restorePoints.section,
    sublabel: (d) => d.restorePoints.helper,
    synonyms: (d) => d.settingsIndex.restorePoints,
  },
  {
    id: "outputDevice",
    section: "playback",
    label: (d) => d.settings.outputDevice,
    synonyms: (d) => d.settingsIndex.outputDevice,
  },
  {
    id: "coverPosition",
    section: "playback",
    label: (d) => d.settings.coverPosition,
    sublabel: (d) => d.settings.coverPositionHelper,
    synonyms: (d) => d.settingsIndex.coverPosition,
  },
  {
    id: "ambientCoverPosition",
    section: "playback",
    label: (d) => d.settings.ambientCoverPosition,
    sublabel: (d) => d.settings.ambientCoverPositionHelper,
    synonyms: (d) => d.settingsIndex.ambientCoverPosition,
  },
  {
    id: "playHistory",
    section: "playback",
    label: (d) => d.settings.playHistory,
    sublabel: (d) => d.settings.playHistoryHelper,
    synonyms: (d) => d.settingsIndex.playHistory,
  },
  {
    id: "yearInPlisto",
    section: "playback",
    label: (d) => d.year.settings.label,
    sublabel: (d) => d.year.settings.helperOn,
    synonyms: (d) => d.year.settingsIndex.yearInPlisto,
  },
  {
    id: "browseRecordSlide",
    section: "playback",
    label: (d) => d.settings.browseRecordSlide,
    sublabel: (d) => d.settings.browseRecordSlideHelper,
    synonyms: (d) => d.settingsIndex.browseRecordSlide,
  },
  {
    id: "browseSnippet",
    section: "playback",
    label: (d) => d.settings.browseSnippet,
    sublabel: (d) => d.settings.browseSnippetHelper,
    synonyms: (d) => d.settingsIndex.browseSnippet,
  },
  {
    id: "browseDust",
    section: "playback",
    label: (d) => d.settings.browseDust,
    sublabel: (d) => d.settings.browseDustHelper,
    synonyms: (d) => d.settingsIndex.browseDust,
  },
  {
    id: "coverGallery",
    section: "playback",
    label: (d) => d.comfort.gallery.title,
    sublabel: (d) => d.comfort.gallery.helper,
    synonyms: (d) => d.comfort.gallery.words,
  },
  {
    id: "coverGalleryAfter",
    section: "playback",
    label: (d) => d.comfort.gallery.startAfter,
    sublabel: (d) => d.comfort.gallery.startAfterHelper,
    synonyms: (d) => d.comfort.gallery.afterWords,
  },
  {
    id: "equalizer",
    section: "sound",
    label: (d) => d.sound.equalizer,
    synonyms: (d) => d.settingsIndex.equalizer,
  },
  {
    id: "preset",
    section: "sound",
    label: (d) => d.sound.preset,
    synonyms: (d) => d.settingsIndex.preset,
  },
  {
    id: "preamp",
    section: "sound",
    label: (d) => d.sound.preamp,
    sublabel: (d) => d.sound.headroomNone,
    synonyms: (d) => d.settingsIndex.preamp,
  },
  {
    id: "levelLoudness",
    section: "sound",
    label: (d) => d.sound.levelLoudness,
    sublabel: (d) => d.sound.levellingHelper,
    synonyms: (d) => d.settingsIndex.levelLoudness,
  },
  {
    id: "levellingMode",
    section: "sound",
    label: (d) => d.sound.levellingMode,
    sublabel: (d) => d.sound.levellingSmartHelper,
    synonyms: (d) => d.settingsIndex.levellingMode,
  },
  {
    id: "visualizerCatalog",
    section: "visualizers",
    label: (d) => d.settings.visualizerCatalog,
    sublabel: (d) => d.settings.visualizersHelper,
    synonyms: (d) => d.settingsIndex.visualizerCatalog,
  },
  {
    id: "visualizerStopFlashing",
    section: "visualizers",
    label: (d) => d.settings.visualizersStopFlashing,
    sublabel: (d) => d.settings.visualizersStopFlashingHint,
    synonyms: (d) => d.settingsIndex.visualizerStopFlashing,
  },
  {
    id: "theme",
    section: "appearance",
    label: (d) => d.settings.theme,
    synonyms: (d) => d.settingsIndex.theme,
  },
  {
    id: "language",
    section: "appearance",
    label: (d) => d.settings.language,
    synonyms: (d) => d.settingsIndex.language,
  },
  {
    id: "autoCovers",
    section: "appearance",
    label: (d) => d.coverLibrary.settings.autoLabel,
    sublabel: (d) => d.coverLibrary.settings.autoHelper,
    synonyms: (d) => d.coverLibrary.settingsIndex.autoCovers,
  },
  {
    id: "closeBehavior",
    section: "system",
    label: (d) => d.settings.closeBehavior,
    sublabel: (d) => d.settings.closeHelper,
    synonyms: (d) => d.settingsIndex.closeBehavior,
  },
  {
    id: "defaultApp",
    section: "system",
    label: (d) => d.settings.defaultApp,
    sublabel: (d) => d.settings.makeDefaultHelper,
    synonyms: (d) => d.settingsIndex.defaultApp,
    visible: (ctx) => ctx.windows,
  },
  {
    id: "shortcuts",
    section: "system",
    label: (d) => d.shortcuts.title,
    synonyms: (d) => d.settingsIndex.shortcuts,
  },
  {
    id: "installFile",
    section: "plugins",
    label: (d) => d.plugins.installFile,
    synonyms: (d) => d.settingsIndex.installFile,
  },
  {
    id: "installFolder",
    section: "plugins",
    label: (d) => d.plugins.installFolder,
    synonyms: (d) => d.settingsIndex.installFolder,
  },
  {
    id: "openFolder",
    section: "plugins",
    label: (d) => d.plugins.openFolder,
    synonyms: (d) => d.settingsIndex.openFolder,
  },
  {
    id: "safeMode",
    section: "plugins",
    label: (d) => d.plugins.safeEntry.label,
    sublabel: (d) => d.plugins.safeEntry.helperRunning,
    synonyms: (d) => d.settingsIndex.safeMode,
  },
  {
    id: "developerMode",
    section: "plugins",
    label: (d) => d.plugins.devMode.label,
    sublabel: (d) => d.plugins.devMode.helper,
    synonyms: (d) => d.settingsIndex.developerMode,
  },
  {
    id: "checkForUpdates",
    section: "updates",
    label: (d) => d.updater.check,
    synonyms: (d) => d.settingsIndex.checkForUpdates,
  },
  {
    id: "autoCheck",
    section: "updates",
    label: (d) => d.updater.autoCheck,
    sublabel: (d) => d.updater.autoCheckHint,
    synonyms: (d) => d.settingsIndex.autoCheck,
  },
];

/** The entries that exist right now, in page order. */
export function visibleSettings(ctx: SettingsContext): SettingEntry[] {
  return SETTINGS_REGISTRY.filter((entry) => !entry.visible || entry.visible(ctx));
}

/** The registry entry for an id, or undefined for a hub id or an unknown one. */
export function settingEntry(id: string): SettingEntry | undefined {
  return SETTINGS_REGISTRY.find((entry) => entry.id === id);
}

/** The id of one installed plugin's hub row. */
export function hubSettingId(pluginId: string): HubSettingId {
  return `hub-${pluginId}`;
}

/** The DOM id a row carries, usable as a scroll anchor. */
export function settingAnchorId(id: SettingId | HubSettingId | FamilySettingId): string {
  return `setting-${id}`;
}
