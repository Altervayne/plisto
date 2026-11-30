// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Unit Imports --
import { SameNamedChip } from "./SameNamedChip";

const h = vi.hoisted(() => ({ count: null as number | null }));

vi.mock("../../state/albumTwins/store", () => ({ useTwinCount: () => h.count }));

beforeEach(() => {
  h.count = null;
});

describe("SameNamedChip", () => {
  it("is absent while the count is not ready", () => {
    expect(renderToStaticMarkup(<SameNamedChip />)).toBe("");
  });

  it("is absent at zero", () => {
    h.count = 0;
    expect(renderToStaticMarkup(<SameNamedChip />)).toBe("");
  });

  it("counts the open sets", () => {
    h.count = 1;
    expect(renderToStaticMarkup(<SameNamedChip />)).toContain("1 same-named set<");
    h.count = 4;
    expect(renderToStaticMarkup(<SameNamedChip />)).toContain("4 same-named sets<");
  });
});
