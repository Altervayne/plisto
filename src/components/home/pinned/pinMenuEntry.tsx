// -- Icon Imports --
import { ChevronRight, Pin } from "lucide-react";

// -- Component Imports --
import { PinMenuPanel } from "./PinMenuPanel";

// -- State Imports --
import { usePinsReady } from "../../../state/pins/store";

// -- Type Imports --
import type { MenuItem } from "../../common/ContextMenu";
import type { WriteGate } from "../../organize/useWriteGate";
import type { PinPick } from "../../../state/pins/pinPicks";

// -- i18n Imports --
import { useT } from "../../../i18n";

/**
 * The "Add to pinned box..." row every add menu carries: it opens the pinned boxes in the menu's side
 * panel. Until the boxes have loaded the row is disabled with the reason, never hidden. A lone album reads
 * "Add album to pinned box..."; everything else reads "Add to pinned box...".
 */
export function pinMenuEntry(
  label: string,
  picks: PinPick[],
  title: string,
  gate: Pick<WriteGate, "blocked" | "tip">,
): MenuItem {
  return {
    icon: <Pin size={16} strokeWidth={1.8} />,
    label,
    hint: <ChevronRight size={14} strokeWidth={1.8} />,
    onSelect: () => {},
    disabled: gate.blocked,
    tooltip: gate.tip,
    panel: (api) => <PinMenuPanel picks={picks} title={title} close={api.close} />,
  };
}

/** The label a set of picks reads under: a lone album says so. */
export function pinMenuLabel(picks: readonly PinPick[], menuTrack: string, menuAlbum: string): string {
  return picks.length === 1 && picks[0].kind === "album" ? menuAlbum : menuTrack;
}

/** Whether pinned boxes can be written to yet, with the reason a control shows while they cannot. */
export function usePinGate(): WriteGate {
  const ready = usePinsReady();
  const t = useT();
  return { blocked: !ready, tip: ready ? undefined : t((d) => d.home.pinned.menuNotReady) };
}

/** A builder for the row, bound to the load gate and the current language. */
export function usePinMenuEntry(): (picks: PinPick[], title: string) => MenuItem {
  const gate = usePinGate();
  const t = useT();
  return (picks, title) =>
    pinMenuEntry(
      pinMenuLabel(picks, t((d) => d.home.pinned.menuTrack), t((d) => d.home.pinned.menuAlbum)),
      picks,
      title,
      gate,
    );
}
