// -- State Imports --
import { useT } from "../../../i18n";

// -- Hook Imports --
import { STAGE_CUE_MS, useLoadingCue } from "./useLoadingCue";

// -- Local Imports --
import { kindName } from "./kindName";

// -- Type Imports --
import type { VisualizerKind } from "../../../state/player/visualizerKind";

// -- Style Imports --
import styles from "./StageLoading.module.css";

/** The notice over a stage that has waited a moment for `loading`, whichever kind it is and whatever chose it. */
export function StageLoading({ loading }: { loading: VisualizerKind | null }) {
  const t = useT();
  if (!useLoadingCue(loading, STAGE_CUE_MS) || loading == null) return null;
  return (
    <div className={styles.notice} role="status">
      <span className={styles.ring} aria-hidden="true" />
      <span>{t((d) => d.player.visualizerToastLoading, { name: kindName(loading, t) })}</span>
    </div>
  );
}
