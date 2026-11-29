import { describe, expect, it } from "vitest";
import { coverTint } from "./coverTint";

describe("coverTint", () => {
  it("gives the same track the same tint", () => {
    expect(coverTint(7)).toBe(coverTint(7));
  });

  it("gives different tracks different tints", () => {
    const tints = new Set([1, 2, 3, 4, 5, 6, 7, 8].map(coverTint));
    expect(tints.size).toBeGreaterThan(4);
  });

  it("is a gradient of three stops", () => {
    expect(coverTint(3).match(/color-mix/g)).toHaveLength(3);
  });
});
