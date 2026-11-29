// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { createEditorGuard } from "./editorGuard";

// -- Type Imports --
import type { ToolSession } from "../shell/store";

vi.mock("../player/appLibraryHold", () => ({ appLibraryHold: { busy: () => false } }));
vi.mock("../shell/store", () => ({ applyOpenTool: () => {} }));
vi.mock("./recentsPref", () => ({ rememberOpen: () => {} }));

const A = { kind: "track", trackId: 1 } as const;
const B = { kind: "track", trackId: 2 } as const;
const CUTS = { kind: "cuts", handCuts: 2 } as const;

function setup() {
  let busy = false;
  const applied: Array<ToolSession | null> = [];
  const guard = createEditorGuard({ busy: () => busy, apply: (s) => applied.push(s) });
  const state = () => guard.store.getState();
  const seq = () => state().session?.seq ?? -1;
  return { guard, state, seq, applied, setBusy: (v: boolean) => (busy = v) };
}

describe("editor guard", () => {
  it("applies a clean request at once", () => {
    const { guard, state, applied } = setup();
    guard.openInEditor("split", A);
    guard.openInEditor("trim", B);
    expect(state().session).toMatchObject({ verb: "trim", source: B });
    expect(applied).toHaveLength(2);
    expect(state().pending).toBeNull();
  });

  it("waits on an edit, then confirm applies and cancel keeps the session", () => {
    const { guard, state, seq } = setup();
    guard.openInEditor("split", A);
    guard.publishEdit(seq(), CUTS);
    guard.openInEditor("split", B);
    expect(state().session?.source).toEqual(A);
    expect(state().pending).toMatchObject({ request: { kind: "open", source: B }, edit: CUTS });

    guard.cancelSwitch();
    expect(state().pending).toBeNull();
    expect(state().session?.source).toEqual(A);
    expect(state().edit).toEqual(CUTS);

    guard.openInEditor("split", B);
    guard.confirmSwitch();
    guard.cancelSwitch();
    expect(state().session?.source).toEqual(B);
    expect(state().edit).toBeNull();
    expect(state().pending).toBeNull();
  });

  it("blocks while a library write or a run is in flight, changing nothing", () => {
    const { guard, state, seq, applied, setBusy } = setup();
    guard.openInEditor("trim", A);
    setBusy(true);
    guard.openInEditor("trim", B);
    expect(state().blocked).toEqual({ request: "open", run: null, libraryWrite: true });
    expect(state().session?.source).toEqual(A);

    setBusy(false);
    guard.dismissBlocked();
    guard.publishRunning(seq(), "split");
    guard.openInEditor("split", B);
    expect(state().blocked).toEqual({ request: "open", run: "split", libraryWrite: false });
    expect(state().session?.source).toEqual(A);
    expect(applied).toHaveLength(1);
  });

  it("treats the live source and verb as nothing to switch", () => {
    const { guard, state, seq, applied } = setup();
    guard.openInEditor("split", A);
    const first = seq();
    guard.publishEdit(first, CUTS);
    guard.openInEditor("split", { kind: "track", trackId: 1 });
    expect(seq()).toBe(first);
    expect(state().edit).toEqual(CUTS);
    expect(state().pending).toBeNull();
    expect(applied[applied.length - 1]?.seq).toBe(first);
  });

  it("asks before opening the same file with the other verb", () => {
    const { guard, state, seq } = setup();
    guard.openInEditor("split", A);
    guard.publishEdit(seq(), CUTS);
    guard.openInEditor("trim", A);
    expect(state().pending?.request).toMatchObject({ kind: "open", verb: "trim", source: A });
    expect(state().session?.verb).toBe("split");
  });

  it("keeps the new session's edit when an old one releases late", () => {
    const { guard, state, seq } = setup();
    guard.openInEditor("split", A);
    const old = seq();
    guard.openInEditor("split", B);
    guard.publishEdit(seq(), CUTS);
    guard.publishRunning(seq(), "split");
    guard.release(old);
    guard.publishEdit(old, null);
    guard.publishRunning(old, null);
    expect(state().edit).toEqual(CUTS);
    expect(state().running).toBe("split");
    guard.release(seq());
    expect(state().edit).toBeNull();
    expect(state().running).toBeNull();
  });

  it("asks to close over an edit, and blocks a close while running", () => {
    const { guard, state, seq } = setup();
    guard.openInEditor("trim", A);
    guard.publishEdit(seq(), { kind: "trim", barsMoved: true });
    guard.closeEditor();
    expect(state().pending?.request).toEqual({ kind: "close" });
    guard.confirmSwitch();
    expect(state().session).toBeNull();

    guard.openInEditor("split", A);
    guard.publishRunning(seq(), "split");
    guard.closeEditor();
    expect(state().blocked).toEqual({ request: "close", run: "split", libraryWrite: false });
    expect(state().session).not.toBeNull();
  });

  it("closes a clean session at once", () => {
    const { guard, state, applied } = setup();
    guard.openInEditor("split", A);
    guard.closeEditor();
    expect(state().session).toBeNull();
    expect(applied[applied.length - 1]).toBeNull();
  });

  it("blocks an open with no session while a library write runs", () => {
    const { guard, state, applied, setBusy } = setup();
    setBusy(true);
    guard.openInEditor("split", A);
    expect(state().session).toBeNull();
    expect(state().blocked).toEqual({ request: "open", run: null, libraryWrite: true });
    expect(applied).toHaveLength(0);
  });

  it("reopens the same file and verb as a fresh session after a failed open", () => {
    const { guard, state, seq } = setup();
    guard.openInEditor("split", A);
    const first = seq();
    guard.publishFailed(first);
    guard.openInEditor("split", A);
    expect(seq()).toBeGreaterThan(first);
    expect(state().failed).toBe(false);
  });

  it("takes a lane-focus ask on the live session without a remount", () => {
    const { guard, state, seq, applied } = setup();
    guard.openInEditor("split", A);
    const first = seq();
    guard.openInEditor("split", A, { focusLane: true });
    expect(seq()).toBe(first);
    expect(state().session?.focusLane).toBe(true);
    expect(applied[applied.length - 1]).toMatchObject({ seq: first, focusLane: true });
  });

  it("gives every applied open a larger seq", () => {
    const { guard, seq } = setup();
    const seen: number[] = [];
    guard.openInEditor("split", A);
    seen.push(seq());
    guard.openInEditor("trim", A);
    seen.push(seq());
    guard.closeEditor();
    guard.openInEditor("trim", A);
    seen.push(seq());
    guard.openInEditor("split", B);
    seen.push(seq());
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("reports each applied open, never a close or the live session kept", () => {
    const opened: ToolSession[] = [];
    const guard = createEditorGuard({ busy: () => false, apply: () => {}, opened: (s) => opened.push(s) });
    guard.openInEditor("split", A);
    guard.openInEditor("split", A, { focusLane: true });
    guard.openInEditor("trim", B);
    guard.closeEditor();
    expect(opened.map((s) => [s.verb, s.source])).toEqual([
      ["split", A],
      ["trim", B],
    ]);
  });
});
