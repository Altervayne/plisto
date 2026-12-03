// -- Component Imports --
import { FeatureRow } from "./FeatureRow";

// -- Type Imports --
import type { HomeItem } from "./items/homeItem";

// -- Style Imports --
import home from "./HomeBox.module.css";
import styles from "./SuggestionBox.module.css";

/**
 * A suggestion box: a micro-label over one continuation track, rendered as a wide feature row - the cover
 * leading with a glass play disc on hover, a caption naming the continuation and the length. With no track
 * it shows a one-line invite instead of an empty stage.
 */
export function SuggestionBox({
  label,
  item,
  context,
  invite,
  onActivate,
}: {
  label: string;
  item: HomeItem | null;
  context?: string;
  invite: string;
  onActivate?: (item: HomeItem) => void;
}) {
  return (
    <div className={styles.suggestion}>
      <span className={home.label}>{label}</span>
      {item ? (
        <div className={styles.fill}>
          <FeatureRow item={item} context={context} disc onActivate={onActivate} />
        </div>
      ) : (
        <span className={`${home.invite} ${styles.invite}`}>{invite}</span>
      )}
    </div>
  );
}
