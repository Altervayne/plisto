// -- Framework Imports --
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";

// -- Component Imports --
import { PrimaryButton } from "../../common/PrimaryButton";
import { QuietButton } from "../../common/QuietButton";
import { Tooltip } from "../../common/Tooltip";

// -- Hook Imports --
import { useWriteGate } from "../../organize/useWriteGate";

// -- i18n Imports --
import { useT } from "../../../i18n";

// -- Type Imports --
import type { GenreRow } from "../../../types";
import type { GenreChangeFlow } from "./useGenreChange";

// -- Style Imports --
import styles from "./GenrePanels.module.css";

/** The counted sentence of a merge, its two names in bold. */
export function MergeSentence({ from, into, tracks }: { from: GenreRow; into: GenreRow; tracks: number }) {
  const t = useT();
  // The name slots are left unfilled so each can be set as an element.
  const parts = t((d) => d.genres.confirmMerge, { n: tracks }).split(/(\{name\}|\{old\})/);
  const names: Record<string, string> = { "{name}": into.name, "{old}": from.name };
  return parts.map((part, i) => (part in names ? <b key={i}>{names[part]}</b> : part));
}

/**
 * The foot of every change: what it does, the restore point line when one is saved, why it was refused,
 * and the buttons. The write waits until the change is counted.
 */
export function ChangeConfirm({
  flow,
  sentence,
  destructive = false,
  focusConfirm = false,
  onChange,
}: {
  flow: GenreChangeFlow;
  sentence: ReactNode;
  destructive?: boolean;
  /** Puts the focus on the confirm once it is ready, for a target picked from the keyboard. */
  focusConfirm?: boolean;
  /** Goes back to the target list. */
  onChange?: () => void;
}) {
  const gate = useWriteGate("albums");
  const t = useT();
  const actsRef = useRef<HTMLDivElement | null>(null);
  const ready = flow.impact !== null && !flow.pending && !gate.blocked;

  // A refused write disabled the button it was asked from, which dropped the focus.
  const takeFocus = focusConfirm || flow.failure !== null;
  useEffect(() => {
    if (ready && takeFocus) actsRef.current?.querySelector<HTMLElement>("[data-confirm]")?.focus();
  }, [ready, takeFocus]);

  return (
    <>
      <p className={styles.sentence}>{sentence}</p>
      {flow.impact?.takes_point ? <p className={styles.safe}>{t((d) => d.genres.safe)}</p> : null}
      {flow.failure ? (
        <p className={styles.failure} role="alert">
          {flow.failure === "noPoint" ? t((d) => d.genres.noPoint) : t((d) => d.genres.failed)}
        </p>
      ) : null}
      <div className={styles.acts} ref={actsRef}>
        {onChange ? (
          <QuietButton onClick={onChange} disabled={flow.pending}>
            {t((d) => d.genres.change)}
          </QuietButton>
        ) : null}
        <span className={styles.grow} />
        <QuietButton data-cancel="" onClick={flow.close} disabled={flow.pending}>
          {t((d) => d.common.cancel)}
        </QuietButton>
        <Tooltip label={gate.tip}>
          {destructive ? (
            <button type="button" className={styles.danger} data-confirm="" onClick={flow.confirm} disabled={!ready}>
              {t((d) => d.genres.remove)}
            </button>
          ) : (
            <PrimaryButton data-confirm="" onClick={flow.confirm} disabled={!ready}>
              {t((d) => d.settings.mergeAction)}
            </PrimaryButton>
          )}
        </Tooltip>
      </div>
    </>
  );
}
