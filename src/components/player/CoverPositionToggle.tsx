// -- Icon Imports --
import { SquareArrowUpLeft } from "lucide-react";

// -- Component Imports --
import { IconToggle } from "../common/IconToggle";
import { Tooltip } from "../common/Tooltip";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Type Imports --
import type { CoverPosition } from "../../state/preferences/store";

/**
 * The quick switch between the centered cover and the corner one, pressed in the corner. The label stays
 * put whatever the state, since `aria-pressed` carries it. `onBeforeChange` runs before the write, so the
 * caller can record where its parts sit and play the move. With `lockedReason` the switch is dimmed and
 * inert but stays hoverable, its tooltip saying why.
 */
export function CoverPositionToggle({
  corner,
  onChange,
  onBeforeChange,
  lockedReason,
}: {
  corner: boolean;
  onChange: (position: CoverPosition) => void;
  onBeforeChange?: () => void;
  lockedReason?: string;
}) {
  const t = useT();
  const locked = lockedReason != null;

  return (
    <Tooltip label={lockedReason ?? t((d) => d.player.coverCorner)}>
      <IconToggle
        pressed={corner}
        aria-label={t((d) => d.player.coverCorner)}
        aria-disabled={locked ? "true" : undefined}
        onClick={
          locked
            ? undefined
            : () => {
                onBeforeChange?.();
                onChange(corner ? "centered" : "corner");
              }
        }
      >
        <SquareArrowUpLeft size={18} strokeWidth={1.8} />
      </IconToggle>
    </Tooltip>
  );
}
