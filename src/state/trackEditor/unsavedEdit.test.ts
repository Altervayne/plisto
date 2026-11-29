// -- Test Imports --
import { describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { createEditorGuard } from "./editorGuard";
import { mirrorUnsavedEdit } from "./unsavedEdit";

vi.mock("../../lib/ipc", () => ({ setUnsavedEdit: () => Promise.resolve() }));
vi.mock("../player/appLibraryHold", () => ({ appLibraryHold: { busy: () => false } }));
vi.mock("../shell/store", () => ({ applyOpenTool: () => {} }));

const A = { kind: "track", trackId: 1 } as const;
const B = { kind: "track", trackId: 2 } as const;

function setup() {
  const guard = createEditorGuard({ busy: () => false, apply: () => {} });
  const sent: Array<string | null> = [];
  mirrorUnsavedEdit(guard.store, (edit) => sent.push(edit));
  const seq = () => guard.store.getState().session?.seq ?? -1;
  return { guard, sent, seq };
}

describe("unsaved edit mirror", () => {
  it("sends the edit kind when it arms and null when it clears, once per change", () => {
    const { guard, sent, seq } = setup();
    guard.openInEditor("split", A);
    guard.publishEdit(seq(), { kind: "cuts", handCuts: 1 });
    guard.publishEdit(seq(), { kind: "cuts", handCuts: 2 });
    guard.publishEdit(seq(), null);
    expect(sent).toEqual(["cuts", null]);
  });

  it("names a trim edit as trim", () => {
    const { guard, sent, seq } = setup();
    guard.openInEditor("trim", A);
    guard.publishEdit(seq(), { kind: "trim", barsMoved: true });
    expect(sent).toEqual(["trim"]);
  });

  it("does not count an edit while a write runs", () => {
    const { guard, sent, seq } = setup();
    guard.openInEditor("split", A);
    guard.publishEdit(seq(), { kind: "cuts", handCuts: 1 });
    guard.publishRunning(seq(), "split");
    guard.publishRunning(seq(), null);
    expect(sent).toEqual(["cuts", null, "cuts"]);
  });

  it("clears when the session is discarded for another file or closed", () => {
    const { guard, sent, seq } = setup();
    guard.openInEditor("split", A);
    guard.publishEdit(seq(), { kind: "cuts", handCuts: 1 });
    guard.openInEditor("split", B);
    guard.confirmSwitch();
    expect(sent).toEqual(["cuts", null]);
    guard.publishEdit(seq(), { kind: "cuts", handCuts: 1 });
    guard.closeEditor();
    guard.confirmSwitch();
    expect(sent).toEqual(["cuts", null, "cuts", null]);
  });
});
