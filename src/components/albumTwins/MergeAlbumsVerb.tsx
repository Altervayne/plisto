// -- Icon Imports --
import { Merge } from "lucide-react";

// -- Component Imports --
import { QuietButton } from "../common/QuietButton";
import { Tooltip } from "../common/Tooltip";

// -- Hook Imports --
import { useMergeGate } from "./useMergeGate";

// -- State Imports --
import { useOpenAlbumMerge } from "../../state/shell/store";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./MergeAlbumsVerb.module.css";

/**
 * The selection bar's manual merge over the picked albums. Hidden with fewer than two picks and on the
 * singles wall; disabled with its reason while the library loads or a scan runs.
 */
export function MergeAlbumsVerb({ albumIds, single }: { albumIds: number[]; single: boolean }) {
  const t = useT();
  const gate = useMergeGate();
  const openAlbumMerge = useOpenAlbumMerge();

  if (single || albumIds.length < 2) return null;

  const verb = (
    <QuietButton disabled={gate.blocked} onClick={() => openAlbumMerge(albumIds)}>
      <Merge size={15} strokeWidth={1.8} aria-hidden="true" />
      {t((d) => d.albumTwins.verb)}
    </QuietButton>
  );

  if (!gate.blocked) return verb;
  return (
    <Tooltip label={gate.tip}>
      <span className={styles.tipWrap} tabIndex={0}>
        {verb}
      </span>
    </Tooltip>
  );
}
