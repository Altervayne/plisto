// -- Icon Imports --
import { SquareArrowUpLeft } from "lucide-react";

// -- Component Imports --
import { IconToggle } from "../common/IconToggle";
import { Tooltip } from "../common/Tooltip";

// -- State Imports --
import { usePlayerCoverPosition, useSetPlayerCoverPosition } from "../../state/preferences/store";

// -- i18n Imports --
import { useT } from "../../i18n";

/**
 * The Player's quick switch between the centered cover and the corner one, pressed in the corner. The
 * label stays put whatever the state, since `aria-pressed` carries it. `onBeforeChange` runs before the
 * write, so the hero can record where its parts sit and play the move.
 */
export function CoverPositionToggle({ onBeforeChange }: { onBeforeChange?: () => void }) {
  const position = usePlayerCoverPosition();
  const setPosition = useSetPlayerCoverPosition();
  const t = useT();
  const corner = position === "corner";

  return (
    <Tooltip label={t((d) => d.player.coverCorner)}>
      <IconToggle
        pressed={corner}
        aria-label={t((d) => d.player.coverCorner)}
        onClick={() => {
          onBeforeChange?.();
          setPosition(corner ? "centered" : "corner");
        }}
      >
        <SquareArrowUpLeft size={18} strokeWidth={1.8} />
      </IconToggle>
    </Tooltip>
  );
}
