// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { exportNoteKey } from "./useMergePreview";

describe("exportNoteKey", () => {
  it("stays the same while the group's albums and keeper do, whatever the twin order", () => {
    expect(exportNoteKey({ keeper_id: 61, twin_ids: [405, 188] })).toBe(exportNoteKey({ keeper_id: 61, twin_ids: [188, 405] }));
  });

  it("changes on a keeper switch or a change of albums", () => {
    const base = exportNoteKey({ keeper_id: 61, twin_ids: [188, 405] });
    expect(exportNoteKey({ keeper_id: 188, twin_ids: [61, 405] })).not.toBe(base);
    expect(exportNoteKey({ keeper_id: 61, twin_ids: [188] })).not.toBe(base);
  });
});
