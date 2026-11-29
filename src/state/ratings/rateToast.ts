/*
 * The nudge after a rating or heart over several tracks: a module-level emitter holds the notice and one
 * dismiss timer, and the pill subscribes through useSyncExternalStore, like the queue toast. It stays
 * long enough to reach the Undo it carries.
 */

// -- Framework Imports --
import { useSyncExternalStore } from "react";

// -- State Imports --
import { useOrganizeStore } from "../organize/store";

/** How long the pill stays before it fades. */
const VISIBLE_MS = 5000;

/** What the pill says: the tracks written and what was done to them. */
export type RateNotice =
  | { kind: "rated"; count: number; stars: number }
  | { kind: "cleared"; count: number }
  | { kind: "favourited"; count: number }
  | { kind: "unfavourited"; count: number };

/** What the pill renders: the notice and whether it is showing. */
export interface RateToast {
  notice: RateNotice;
  visible: boolean;
}

let notice: RateNotice = { kind: "cleared", count: 0 };
let visible = false;
let timer: number | null = null;
// The undo entry the showing pill announced; Undo acts only while it is still the latest step.
let entry: unknown = null;
let snapshot: RateToast = { notice, visible };
const listeners = new Set<() => void>();

function emit(): void {
  snapshot = { notice, visible };
  listeners.forEach((notify) => notify());
}

/** Hides the pill at once. */
export function dismissRateToast(): void {
  if (timer != null) clearTimeout(timer);
  timer = null;
  visible = false;
  emit();
}

function show(next: RateNotice): void {
  const { past } = useOrganizeStore.getState();
  entry = past[past.length - 1] ?? null;
  notice = next;
  visible = true;
  if (timer != null) clearTimeout(timer);
  timer = window.setTimeout(dismissRateToast, VISIBLE_MS);
  emit();
}

/** Announces a rate over `count` tracks; zero stars reads as a cleared rating. A non-positive count is a no-op. */
export function announceRated(count: number, stars: number): void {
  if (count <= 0) return;
  show(stars > 0 ? { kind: "rated", count, stars } : { kind: "cleared", count });
}

/** Announces a heart or un-heart over `count` tracks. A non-positive count is a no-op. */
export function announceHearted(count: number, on: boolean): void {
  if (count <= 0) return;
  show({ kind: on ? "favourited" : "unfavourited", count });
}

/** The pill's Undo: undoes only the step the pill announced, while it is still the latest, then hides the pill. */
export function undoRated(): void {
  const { past, undo } = useOrganizeStore.getState();
  if (entry != null && past[past.length - 1] === entry) undo();
  dismissRateToast();
}

// Any other move on the undo stack (Ctrl+Z, redo, a new step) retires the pill.
useOrganizeStore.subscribe((s) => {
  if (visible && s.past[s.past.length - 1] !== entry) dismissRateToast();
});

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** The live toast state for the pill. */
export function useRateToast(): RateToast {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}
