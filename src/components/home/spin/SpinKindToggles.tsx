// -- Icon Imports --
import { Check } from "lucide-react";

// -- Component Imports --
import { Tooltip } from "../../common/Tooltip/Tooltip";

// -- Unit Imports --
import { SPIN_KINDS } from "./spinKinds";

// -- Type Imports --
import type { SpinKind, SpinKinds } from "./spinKinds";
import type { Dict } from "../../../i18n/en";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Style Imports --
import styles from "./Spin.module.css";

const NAME: Record<SpinKind, (d: Dict) => string> = {
  album: (d) => d.home.spin.albums,
  single: (d) => d.home.spin.singles,
  playlist: (d) => d.home.spin.playlists,
};

const NONE_YET: Record<SpinKind, (d: Dict) => string> = {
  album: (d) => d.home.spin.noAlbums,
  single: (d) => d.home.spin.noSingles,
  playlist: (d) => d.home.spin.noPlaylists,
};

/**
 * The head's toggles for what takes part. A kind the library has none of stays in the row off and inert,
 * still focusable so its tooltip says why by pointer or keyboard; a click on it does nothing.
 */
export function SpinKindToggles({
  on,
  has,
  onToggle,
}: {
  on: SpinKinds;
  has: SpinKinds;
  onToggle: (kind: SpinKind) => void;
}) {
  const t = useT();
  return (
    <div className={styles.kinds} role="group" aria-label={t((d) => d.home.spin.kindsLabel)}>
      {SPIN_KINDS.map((kind) => {
        const button = (
          <button
            key={kind}
            type="button"
            className={styles.kind}
            aria-pressed={on[kind]}
            aria-disabled={has[kind] ? undefined : true}
            onClick={() => {
              if (has[kind]) onToggle(kind);
            }}
          >
            <span className={styles.check} aria-hidden="true">
              <Check size={12} strokeWidth={2.4} />
            </span>
            {t(NAME[kind])}
          </button>
        );
        return has[kind] ? (
          button
        ) : (
          <Tooltip key={kind} label={t(NONE_YET[kind])} placement="bottom">
            {button}
          </Tooltip>
        );
      })}
    </div>
  );
}
