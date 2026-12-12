/*
 * The pill after a cover change: a module-level emitter holds the notice and one dismiss timer, and the
 * pill subscribes through useSyncExternalStore, like the rate toast. Its Undo acts only while the change
 * it announced is still the latest undo step.
 */

// -- Framework Imports --
import { useSyncExternalStore } from "react";

// -- State Imports --
import { useOrganizeStore } from "../organize/store";

/** How long the pill stays before it fades. */
const VISIBLE_MS = 5000;

/** What the pill says. `kept` names the kind of item an automatic cover now belongs to. */
export type CoverNotice =
  | { kind: "fromFile"; file: string }
  | { kind: "picked"; name: string }
  | { kind: "cleared" }
  | { kind: "artBack" }
  | { kind: "kept"; name: string; item: "album" | "single" | "track" };

export interface CoverToast {
  notice: CoverNotice;
  visible: boolean;
}

let notice: CoverNotice = { kind: "cleared" };
let visible = false;
let timer: number | null = null;
let entry: unknown = null;
let snapshot: CoverToast = { notice, visible };
const listeners = new Set<() => void>();

function emit(): void {
  snapshot = { notice, visible };
  listeners.forEach((notify) => notify());
}

/** Hides the pill at once. */
export function dismissCoverToast(): void {
  if (timer != null) clearTimeout(timer);
  timer = null;
  visible = false;
  emit();
}

/** Announces the cover change that is now the latest undo step. */
export function announceCover(next: CoverNotice): void {
  const { past } = useOrganizeStore.getState();
  entry = past[past.length - 1] ?? null;
  notice = next;
  visible = true;
  if (timer != null) clearTimeout(timer);
  timer = window.setTimeout(dismissCoverToast, VISIBLE_MS);
  emit();
}

/** The pill's Undo: undoes only the change it announced, while it is still the latest, then hides the pill. */
export function undoCover(): void {
  const { past, undo } = useOrganizeStore.getState();
  if (entry != null && past[past.length - 1] === entry) void undo();
  dismissCoverToast();
}

// Any other move on the undo stack retires the pill.
useOrganizeStore.subscribe((s) => {
  if (visible && s.past[s.past.length - 1] !== entry) dismissCoverToast();
});

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** The live toast state for the pill. */
export function useCoverToast(): CoverToast {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}
