// -- Framework Imports --
import { createContext, useCallback, useContext, useState } from "react";
import type { ReactNode } from "react";

// -- Component Imports --
import { ConfirmDialog } from "../../common/ConfirmDialog/ConfirmDialog";

// -- Unit Imports --
import { removalPlan } from "./pinItems";
import { pinBoxId } from "./reconcile";

// -- State Imports --
import { usePinsStore } from "../../../state/pins/store";

// -- i18n Imports --
import { useT } from "../../../i18n";

/** Asks that a pinned box be removed from Home. A box with no one to answer it (a preview) ignores it. */
export const PinRemovalContext = createContext<(pinId: number) => void>(() => {});

/** The request a pinned box's own menu makes. */
export function useRequestPinRemoval(): (pinId: number) => void {
  return useContext(PinRemovalContext);
}

/**
 * The removal flow for pinned boxes: deleting the box deletes its rows, so a box holding items asks
 * first and an empty one goes at once. On a delete that landed, `dropInstance` takes the box off the
 * layout. Nothing happens before the pins have loaded, since the row cannot be told apart from a gone one.
 */
export function usePinRemoval(dropInstance: (boxId: string) => void): {
  request: (pinId: number) => void;
  dialog: ReactNode;
} {
  const t = useT();
  const [asking, setAsking] = useState<{ pinId: number; name: string; count: number } | null>(null);

  const perform = useCallback(
    async (pinId: number) => {
      try {
        await usePinsStore.getState().remove(pinId);
        dropInstance(pinBoxId(pinId));
      } catch {
        void usePinsStore.getState().load();
      }
    },
    [dropInstance],
  );

  const request = useCallback(
    (pinId: number) => {
      const { pins, items, ready } = usePinsStore.getState();
      const plan = removalPlan(pins, items, ready, pinId);
      if (plan.kind === "now") void perform(pinId);
      else if (plan.kind === "ask") setAsking({ pinId, name: plan.name, count: plan.count });
    },
    [perform],
  );

  const dialog = (
    <ConfirmDialog
      open={asking != null}
      title={t((d) => d.home.pinned.removeTitle, { name: asking?.name ?? "" })}
      prompt={t((d) => d.home.pinned.removeLine, { n: asking?.count ?? 0 })}
      confirmLabel={t((d) => d.home.removeBox)}
      cancelLabel={t((d) => d.common.cancel)}
      destructive
      onConfirm={() => {
        if (asking) void perform(asking.pinId);
      }}
      onClose={() => setAsking(null)}
    />
  );

  return { request, dialog };
}
