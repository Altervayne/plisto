// -- Icon Imports --
import { Mic } from "lucide-react";

// -- Component Imports --
import { IconToggle } from "../../common/IconToggle";
import { Tooltip } from "../../common/Tooltip";

// -- State Imports --
import { useSetAmbientKaraoke } from "../../../state/preferences/store";
import { useKaraoke } from "../../../state/player/useKaraoke";

// -- i18n Imports --
import { useT } from "../../../i18n";

/**
 * The karaoke switch in ambient mode's trailing group. With plain lyrics, none or a stream it is dimmed
 * but stays hoverable, so its tooltip says why. `onBeforeChange` runs before the write, so the stage can
 * record where the cover sits when the press moves it.
 */
export function KaraokeToggle({ trackId, onBeforeChange }: { trackId: number; onBeforeChange?: () => void }) {
  const { on, available, active } = useKaraoke(trackId);
  const setOn = useSetAmbientKaraoke();
  const t = useT();
  const button = (
    <IconToggle
      pressed={active}
      aria-label={t((d) => d.player.karaoke.toggle)}
      aria-disabled={available ? undefined : "true"}
      onClick={
        available
          ? () => {
              onBeforeChange?.();
              setOn(!on);
            }
          : undefined
      }
    >
      <Mic size={20} strokeWidth={1.8} />
    </IconToggle>
  );
  if (available) return button;
  return <Tooltip label={t((d) => d.player.karaoke.needsSynced)}>{button}</Tooltip>;
}
