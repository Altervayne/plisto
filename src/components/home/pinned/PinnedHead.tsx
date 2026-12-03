// -- Framework Imports --
import { useRef, useState } from "react";
import type { MouseEvent, Ref } from "react";

// -- Icon Imports --
import { Ellipsis, GripVertical, ListMusic, Pencil, Play, Plus, Shuffle, Trash2 } from "lucide-react";

// -- Component Imports --
import { ContextMenu } from "../../common/ContextMenu";
import { PinRename } from "./PinRename";
import { Tooltip } from "../../common/Tooltip";

// -- Type Imports --
import type { MenuEntry } from "../../common/ContextMenu";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./Pinned.module.css";

/** What the head acts on, each handler taking the control that should get focus back. */
export interface PinnedHeadActions {
  onAdd: (anchor: HTMLElement) => void;
  onAddFromPlaylist: (anchor: HTMLElement) => void;
  onEdit: () => void;
  onRename: () => void;
  onPlayAll: () => void;
  onShuffleAll: () => void;
  onRemove: () => void;
  onDone: () => void;
}

/**
 * A pinned box's head: its name, the count (or how many are gone), Add and the options menu; in Edit
 * items the line that says where a lifted cover is, From a playlist and Done; in rename the name as a
 * field. Add and the menu are hidden in Arrange, where the box is a drag object. Play all and Shuffle
 * all are in the menu only while the player is on.
 */
export function PinnedHead({
  label,
  countText,
  editing,
  renaming,
  note,
  plays,
  empty,
  playable,
  addRef,
  actions,
  onRenamed,
  onRenameEnd,
}: {
  label: string;
  countText: string;
  editing: boolean;
  renaming: boolean;
  note: string | null;
  plays: boolean;
  empty: boolean;
  playable: boolean;
  /** The resting Add button, where a popover whose own anchor has gone hands focus. */
  addRef: Ref<HTMLButtonElement>;
  actions: PinnedHeadActions;
  onRenamed: (name: string) => void;
  onRenameEnd: () => void;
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
    { icon: <Plus size={16} />, label: t((d) => d.home.pinned.menuAdd), onSelect: () => actions.onAdd(trigger) },
    {
      icon: <ListMusic size={16} />,
      label: t((d) => d.home.pinned.menuAddFromPlaylist),
      onSelect: () => actions.onAddFromPlaylist(trigger),
    },
    {
      icon: <GripVertical size={16} />,
      label: t((d) => d.home.pinned.menuEdit),
      disabled: empty,
      onSelect: actions.onEdit,
    },
    { icon: <Pencil size={16} />, label: t((d) => d.home.pinned.menuRename), onSelect: actions.onRename },
    ...(plays
      ? ([
          { separator: true },
          {
            icon: <Play size={16} />,
            label: t((d) => d.home.pinned.playAll),
            disabled: !playable,
            onSelect: actions.onPlayAll,
          },
          {
            icon: <Shuffle size={16} />,
            label: t((d) => d.home.pinned.shuffleAll),
            disabled: !playable,
            onSelect: actions.onShuffleAll,
          },
        ] as MenuEntry[])
      : []),
    { separator: true },
    { icon: <Trash2 size={16} />, label: t((d) => d.home.removeBox), style: "destructive", onSelect: actions.onRemove },
  ];

  const name = renaming ? (
    <PinRename label={label} onCommit={onRenamed} onCancel={onRenameEnd} />
  ) : (
    <span className={styles.name}>
      <span className={styles.nameText}>{label}</span>
    </span>
  );

  if (editing) {
    return (
      <div className={styles.head}>
        {name}
        <div className={styles.acts}>
          <span className={styles.editLine}>
            {note ?? t((d) => d.home.pinned.editHint)}
          </span>
          <button
            type="button"
            className={styles.link}
            onClick={(event) => actions.onAddFromPlaylist(event.currentTarget)}
          >
            <ListMusic size={13} strokeWidth={2} aria-hidden="true" />
            {t((d) => d.home.pinned.fromPlaylist)}
          </button>
          <button type="button" className={`${styles.link} ${styles.done}`} onClick={actions.onDone}>
            {t((d) => d.home.done)}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.head}>
      {name}
      <div className={styles.acts}>
        <span className={styles.count}>{countText}</span>
        <button
          type="button"
          className={styles.link}
          data-arrange-hidden=""
          ref={addRef}
          onClick={(event) => actions.onAdd(event.currentTarget)}
        >
          <Plus size={13} strokeWidth={2} aria-hidden="true" />
          {t((d) => d.home.pinned.add)}
        </button>
        <Tooltip label={t((d) => d.home.pinned.options)}>
          <button
            type="button"
            className={`${styles.link} ${styles.icon}`}
            data-arrange-hidden=""
            aria-haspopup="menu"
            aria-expanded={open}
            onPointerDown={() => {
              pressedOpen.current = open;
            }}
            aria-label={t((d) => d.home.pinned.options)}
            onClick={openMenu}
          >
            <Ellipsis size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        </Tooltip>
      </div>
      <ContextMenu
        open={open}
        x={spot?.x ?? 0}
        y={spot?.y ?? 0}
        onClose={() => setOpen(false)}
        ariaLabel={t((d) => d.home.pinned.options)}
        items={spot ? items(spot.trigger) : []}
        forceFlip={{ x: true }}
      />
    </div>
  );
}
