/*
 * The nudge after a pinned box changes: a module-level emitter holds the notice, its Undo and one dismiss
 * timer, and the pill subscribes through useSyncExternalStore, like the rating toast. Pin edits are not on
 * the organize undo stack, so each notice carries its own Undo, which stays long enough to reach.
 */

// -- Framework Imports --
import { useSyncExternalStore } from "react";

/** How long the pill stays before it fades. */
const VISIBLE_MS = 5000;

/** What the pill says. A `count` names several things at once in place of the title. */
export type PinNotice =
  | { kind: "added"; title: string; box: string; count?: number; skipped?: number }
  | { kind: "already"; title: string; box: string; count?: number }
  | { kind: "removed"; title: string; box: string }
  | { kind: "failed" }
  | { kind: "copied"; count: number; playlist: string }
  | { kind: "addedFrom"; count: number; skipped: number; playlist: string; box: string }
  | { kind: "allPresent"; playlist: string; box: string };

/** What the pill renders: the notice, whether it is showing, and whether it offers Undo. */
export interface PinToast {
  notice: PinNotice;
  visible: boolean;
  undoable: boolean;
}

let notice: PinNotice = { kind: "copied", count: 0, playlist: "" };
let visible = false;
let undo: (() => void) | null = null;
let timer: number | null = null;
let snapshot: PinToast = { notice, visible, undoable: false };
const listeners = new Set<() => void>();

function emit(): void {
  snapshot = { notice, visible, undoable: undo != null };
  listeners.forEach((notify) => notify());
}

/** Hides the pill at once. */
export function dismissPinToast(): void {
  if (timer != null) clearTimeout(timer);
  timer = null;
  visible = false;
  emit();
}

/** Shows a notice; `onUndo` reverses what it announces. A later notice replaces this one and its Undo. */
export function announcePin(next: PinNotice, onUndo: (() => void) | null = null): void {
  notice = next;
  undo = onUndo;
  visible = true;
  if (timer != null) clearTimeout(timer);
  timer = window.setTimeout(dismissPinToast, VISIBLE_MS);
  emit();
}

/** The pill's Undo: runs the reversal the notice carried, once, then hides the pill. */
export function undoPin(): void {
  const run = undo;
  undo = null;
  dismissPinToast();
  run?.();
}

function subscribe(notify: () => void): () => void {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

/** The live toast state for the pill. */
export function usePinToast(): PinToast {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot);
}
