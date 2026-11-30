// -- Icon Imports --
import { Merge } from "lucide-react";

// -- State Imports --
import { useTwinCount } from "../../state/albumTwins/store";
import { useOpenAlbumTwins } from "../../state/shell/store";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./SameNamedChip.module.css";

/**
 * The albums wall's count of open same-named sets; it opens the review sheet. Absent until the count is
 * known and while none are open.
 */
export function SameNamedChip() {
  const t = useT();
  const count = useTwinCount();
  const openAlbumTwins = useOpenAlbumTwins();

  if (count == null || count === 0) return null;

  return (
    <button type="button" className={styles.chip} onClick={openAlbumTwins}>
      <Merge size={14} strokeWidth={2} aria-hidden="true" />
      {t((d) => d.albumTwins.chip, { n: count })}
    </button>
  );
}
