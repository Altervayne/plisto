// -- Framework Imports --
import { useRef, useState } from "react";
import type { MouseEvent } from "react";

// -- Icon Imports --
import { Ellipsis, Maximize2, Pencil, Play, Shuffle, Trash2 } from "lucide-react";

// -- Component Imports --
import { ContextMenu } from "../../common/ContextMenu";
import { Tooltip } from "../../common/Tooltip";

// -- Type Imports --
import type { MenuEntry } from "../../common/ContextMenu";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import pinned from "../pinned/Pinned.module.css";

/** What the menu acts on. A null `onOpen` leaves the open row out, as for a gone target. */
export interface SpotlightMenuActions {
  onPlay: () => void;
  onShuffle: () => void;
  onOpen: (() => void) | null;
  onChange: (anchor: HTMLElement) => void;
  onRemove: () => void;
}

/**
 * A Spotlight's options: Play and Shuffle when there is something to play with the player on, open the
 * target, change what it shows, and remove the box. Removing never asks: the box holds nothing of its
 * own. The trigger hides in Arrange, where the box is a drag object.
 */
export function SpotlightMenu({
  plays,
  openLabel,
  actions,
}: {
  /** Whether Play and Shuffle are listed: the player is on and the target holds a track. */
  plays: boolean;
  openLabel: string;
  actions: SpotlightMenuActions;
}) {
  const t = useT();
  // The spot the menu hangs from outlives its close, so its items hold through the exit fade.
  const [spot, setSpot] = useState<{ x: number; y: number; trigger: HTMLElement } | null>(null);
  const [open, setOpen] = useState(false);
  // A press on the trigger closes an open menu through its outside-press, so the click must not reopen it.
  const pressedOpen = useRef(false);

  const openMenu = (event: MouseEvent<HTMLButtonElement>) => {
    if (pressedOpen.current) {
      pressedOpen.current = false;
      return;
    }
    const trigger = event.currentTarget;
    const rect = trigger.getBoundingClientRect();
    setSpot({ x: rect.right, y: rect.bottom + 6, trigger });
    setOpen(true);
  };

  const items = (trigger: HTMLElement): MenuEntry[] => [
    ...(plays
      ? ([
          {
            icon: <Play size={16} />,
            label: t((d) => d.home.spotlight.play),
            onSelect: actions.onPlay,
          },
          {
            icon: <Shuffle size={16} />,
            label: t((d) => d.home.spotlight.shuffle),
            onSelect: actions.onShuffle,
          },
          { separator: true },
        ] as MenuEntry[])
      : []),
    ...(actions.onOpen ? [{ icon: <Maximize2 size={16} />, label: openLabel, onSelect: actions.onOpen }] : []),
    { icon: <Pencil size={16} />, label: t((d) => d.home.spotlight.change), onSelect: () => actions.onChange(trigger) },
    { separator: true },
    { icon: <Trash2 size={16} />, label: t((d) => d.home.removeBox), style: "destructive", onSelect: actions.onRemove },
  ];

  return (
    <>
      <Tooltip label={t((d) => d.home.pinned.options)}>
        <button
          type="button"
          className={`${pinned.link} ${pinned.icon}`}
          data-arrange-hidden=""
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t((d) => d.home.pinned.options)}
          onPointerDown={() => {
            pressedOpen.current = open;
          }}
          onClick={openMenu}
        >
          <Ellipsis size={15} strokeWidth={2} aria-hidden="true" />
        </button>
      </Tooltip>
      <ContextMenu
        open={open}
        x={spot?.x ?? 0}
        y={spot?.y ?? 0}
        onClose={() => setOpen(false)}
        ariaLabel={t((d) => d.home.pinned.options)}
        items={spot ? items(spot.trigger) : []}
        forceFlip={{ x: true }}
      />
    </>
  );
}
