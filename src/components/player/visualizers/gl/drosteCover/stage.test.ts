// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { duskFor, farPoint } from "./stage";
import type { VisRect } from "../../../../../visRuntime/protocol";

describe("farPoint", () => {
  it("sits in the free stage beside a small tile, and only there", () => {
    expect(farPoint({ tile: [330, 90, 340, 340], avoid: [] }, 1000, 680)).toBeNull();
    const far = farPoint({ tile: [48, 45, 104, 104], avoid: [] }, 1280, 800);
    if (!far) throw new Error("a small tile has a far point");
    expect(far[0]).toBeGreaterThan(640);
    expect(far[0]).toBeLessThan(1280);
    expect(far[1]).toBeGreaterThan(149);
    expect(far[1]).toBeLessThan(657);
  });

  it("keeps left of a queue on the right, and ignores a band on the left", () => {
    const avoid: VisRect[] = [[0, 0, 160, 680], [840, 0, 160, 680]];
    const far = farPoint({ tile: [184, 48, 96, 96], avoid }, 1000, 680);
    if (!far) throw new Error("a small tile has a far point");
    expect(far[0]).toBeGreaterThan(420);
    expect(far[0]).toBeLessThan(840);
  });
});

describe("duskFor", () => {
  it("has the light down by the first low block and bounds the words beside the tile", () => {
    const d = duskFor([[294, 62, 220, 16], [294, 82, 300, 52], [184, 600, 632, 24], [362, 632, 276, 44]], 680);
    expect(d.to).toBe(600);
    expect(d.from).toBeLessThan(600);
    expect(d.beside).toEqual([294, 62, 300, 72]);
  });

  it("leaves the light alone with nothing to read", () => {
    const d = duskFor([[500, 300, 0, 0]], 800);
    expect(d).toEqual({ from: 800, to: 800, beside: [0, 0, 0, 0] });
  });
});
