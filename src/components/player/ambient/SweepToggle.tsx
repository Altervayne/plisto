// -- Icon Imports --
import { Highlighter } from "lucide-react";

// -- Component Imports --
import { IconToggle } from "../../common/IconToggle";
import { Tooltip } from "../../common/Tooltip";

// -- State Imports --
import { useAmbientKaraokeSweep, useSetAmbientKaraokeSweep } from "../../../state/preferences/store";
import { useKaraoke } from "../../../state/player/useKaraoke";

// -- i18n Imports --
import { useT } from "../../../i18n";

/**
 * The word-sweep switch beside the karaoke switch. Off, the karaoke line shows its words whole. Without
 * karaoke there is nothing to sweep, so it is dimmed but stays hoverable, its tooltip saying why.
 */
export function SweepToggle({ trackId }: { trackId: number }) {
  const { active } = useKaraoke(trackId);
  const sweep = useAmbientKaraokeSweep();
  const setSweep = useSetAmbientKaraokeSweep();
  const t = useT();
  const button = (
    <IconToggle
      pressed={active && sweep}
      aria-label={t((d) => d.player.karaoke.sweepToggle)}
      aria-disabled={active ? undefined : "true"}
      onClick={active ? () => setSweep(!sweep) : undefined}
    >
      <Highlighter size={20} strokeWidth={1.8} />
    </IconToggle>
  );
  if (active) return button;
  return <Tooltip label={t((d) => d.player.karaoke.sweepNeedsKaraoke)}>{button}</Tooltip>;
}
