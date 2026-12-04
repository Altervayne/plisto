// -- Icon Imports --
import { Play, Square } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../../../common/QuietButton";
import { SegmentedControl } from "../../../common/SegmentedControl";
import { Switch } from "../../../common/Switch/Switch";

// -- Utils Imports --
import { LEAD_CHOICES } from "./loopModel";

// -- Type Imports --
import type { LeadMs } from "./loopModel";
import type { LineLoop } from "./useLineLoop";

// -- i18n Imports --
import { useT } from "../../../../i18n";

// -- Style Imports --
import styles from "./LineTuner.module.css";

const ICON = { size: 14, strokeWidth: 1.8, "aria-hidden": true } as const;

/**
 * Play line, the lead-in choice and the Loop switch, at the end of the tuner's controls. Play line waits
 * for a stamp. The dock keeps focus on the list through every press, so Enter goes on stamping.
 */
export function LoopControls({ loop }: { loop: LineLoop }) {
  const t = useT();
  return (
    <span className={styles.loop}>
      <QuietButton
        tabIndex={-1}
        data-sounding={loop.playing ? "" : undefined}
        disabled={!loop.canPlay && !loop.playing}
        onClick={loop.toggle}
      >
        {loop.playing ? <Square {...ICON} /> : <Play {...ICON} />}
        <span>{loop.playing ? t((d) => d.lyricsEditor.stop) : t((d) => d.lyricsEditor.tunePlayLine)}</span>
      </QuietButton>
      <span className={styles.lead}>
        {t((d) => d.lyricsEditor.tuneLead)}
        <SegmentedControl<`${LeadMs}`>
          small
          tabIndex={-1}
          label={t((d) => d.lyricsEditor.tuneLead)}
          value={`${loop.leadMs}`}
          onChange={(v) => loop.setLead(Number(v) as LeadMs)}
          segments={LEAD_CHOICES.map((ms) => ({
            value: `${ms}` as const,
            label: ms === 0 ? t((d) => d.lyricsEditor.tuneLeadOff) : `${ms / 1000} s`,
          }))}
        />
      </span>
      <span className={styles.loopSwitch}>
        <Switch tabIndex={-1} checked={loop.loop} onChange={loop.setLoop} label={t((d) => d.lyricsEditor.tuneLoop)} />
        {t((d) => d.lyricsEditor.tuneLoop)}
      </span>
    </span>
  );
}
