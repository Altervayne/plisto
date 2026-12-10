// -- Framework Imports --
import { useMemo, useState } from "react";

// -- Component Imports --
import { Bento } from "./Bento";
import { ScrollArea } from "../common/ScrollArea/ScrollArea";
import { QuietButton } from "../common/QuietButton";
import { PrimaryButton } from "../common/PrimaryButton";
import { ConfirmDialog } from "../common/ConfirmDialog/ConfirmDialog";
import { PinRemovalContext, usePinRemoval } from "./pinned/pinRemoval";

// -- Hook Imports --
import { useHomeLayout } from "./useHomeLayout";

// -- Unit Imports --
import { pinIdOf } from "./pinned/reconcile";
import { visibleLayout } from "./boxCatalog";

// -- State Imports --
import { useAppMode } from "../../state/player/store";
import { useYearEnabled } from "../../state/year/yearPrefs";

// -- Type Imports --
import type { NavTarget } from "../shell/navVisibility";

// -- i18n Imports --
import { useT } from "../../i18n";

// -- Style Imports --
import styles from "./HomeView.module.css";

/**
 * Home: the landing for every mode. It reads the app mode to load that mode's saved layout, falling
 * back to the mode's default seed on first visit, and lays it on the bento. At rest the boxes are live -
 * covers play, stats route. An explicit arrange mode is the only time the boxes become movable objects;
 * every edit persists to that mode's layout, so each mode keeps its own arrangement.
 */
export function HomeView({ onNavigate }: { onNavigate: (target: NavTarget) => void }) {
  const t = useT();
  const appMode = useAppMode();
  const { layout: saved, reorder, resize, cycle, remove, switchLayout, add, configure, reset } = useHomeLayout(appMode);
  // With the year look-back off its box leaves the grid and Arrange; the saved layout keeps it.
  const yearOn = useYearEnabled();
  const layout = useMemo(() => visibleLayout(saved, yearOn), [saved, yearOn]);
  const [arranging, setArranging] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  // Removing a pinned box deletes its rows, so it asks first when the box holds items.
  const pinRemoval = usePinRemoval(remove);
  const removeBox = (id: string) => {
    const pinId = pinIdOf(id);
    if (pinId != null) pinRemoval.request(pinId);
    else remove(id);
  };

  return (
    <PinRemovalContext.Provider value={pinRemoval.request}>
      <div className={styles.view}>
        <div className={styles.header}>
          <h1 className={styles.title}>{t((d) => d.home.title)}</h1>
          <div className={styles.actions}>
            {arranging ? (
              <>
                <QuietButton onClick={() => setResetOpen(true)}>
                  {t((d) => d.home.reset)}
                </QuietButton>
                <PrimaryButton onClick={() => setArranging(false)}>
                  {t((d) => d.home.done)}
                </PrimaryButton>
              </>
            ) : (
              <QuietButton onClick={() => setArranging(true)}>
                {t((d) => d.home.arrange)}
              </QuietButton>
            )}
          </div>
        </div>
        <ScrollArea className={styles.scroll} contentClassName={styles.body}>
          <Bento
            layout={layout}
            arranging={arranging}
            onNavigate={onNavigate}
            reorder={reorder}
            resize={resize}
            cycle={cycle}
            remove={removeBox}
            switchLayout={switchLayout}
            add={add}
            configure={configure}
          />
        </ScrollArea>

        <ConfirmDialog
          open={resetOpen}
          prompt={t((d) => d.home.resetPrompt)}
          confirmLabel={t((d) => d.home.reset)}
          cancelLabel={t((d) => d.common.cancel)}
          onConfirm={reset}
          onClose={() => setResetOpen(false)}
        />
        {pinRemoval.dialog}
      </div>
    </PinRemovalContext.Provider>
  );
}
