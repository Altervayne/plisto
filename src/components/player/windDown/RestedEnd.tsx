// -- State Imports --
import { useAlbumIndex } from "../../../state/organize/store";
import {
  usePlayerActions,
  usePlayerQueue,
  usePlayerQueueIndex,
} from "../../../state/player/store";
import { runStart } from "../../../state/player/windDownModel";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./WindDown.module.css";

/**
 * The end of a wind-down, in the hero's identity: "All done" and one quiet button that replays the run
 * from its first row.
 */
export function RestedEnd() {
  const t = useT();
  const actions = usePlayerActions();
  const queue = usePlayerQueue();
  const albums = useAlbumIndex();
  const rest = usePlayerQueueIndex();

  const playAgain = () => {
    const ids = queue.map((id) => albums.get(id)?.id ?? null);
    actions.jump(runStart(ids, rest));
  };

  return (
    <div className={styles.end}>
      <h2 className={styles.endTitle}>
        {t((d) => d.comfort.windDown.allDone)}
      </h2>
      <button type="button" className={styles.endAgain} onClick={playAgain}>
        {t((d) => d.comfort.windDown.playAgain)}
      </button>
    </div>
  );
}
