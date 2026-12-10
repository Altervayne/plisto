// -- Test Imports --
import { beforeEach, describe, expect, it } from "vitest";

// -- Unit Imports --
import { useYearExportStore } from "./yearExport";

beforeEach(() => {
  useYearExportStore.setState({ year: null });
});

describe("useYearExportStore", () => {
  it("starts closed", () => {
    expect(useYearExportStore.getState().year).toBeNull();
  });

  it("opens the sheet for one year and closes it", () => {
    const { open, close } = useYearExportStore.getState();
    open(2027);
    expect(useYearExportStore.getState().year).toBe(2027);
    close();
    expect(useYearExportStore.getState().year).toBeNull();
  });

  it("holds one year at a time, the last asked for", () => {
    const { open } = useYearExportStore.getState();
    open(2026);
    open(2027);
    expect(useYearExportStore.getState().year).toBe(2027);
  });
});
