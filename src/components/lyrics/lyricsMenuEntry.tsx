// -- Icon Imports --
import { MicVocal } from "lucide-react";

// -- State Imports --
import { openLyrics } from "../../state/shell/store";

// -- Type Imports --
import type { MenuEntry } from "../common/ContextMenu/contextMenuTypes";
import type { Translate } from "../../i18n";

/** The "Edit lyrics..." row every track menu carries: it lands on the Lyrics workspace with the track selected. */
export function lyricsMenuEntry(t: Translate, trackId: number): MenuEntry {
  return {
    icon: <MicVocal size={16} strokeWidth={1.8} />,
    label: t((d) => d.lyricsWorkspace.editLyrics),
    onSelect: () => openLyrics(trackId),
  };
}
