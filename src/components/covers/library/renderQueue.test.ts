// -- Library Imports --
import { describe, expect, it } from "vitest";

// -- Local Imports --
import { RenderQueue } from "./renderQueue";

describe("RenderQueue", () => {
  it("serves interactive requests first, each priority in arrival order", () => {
    const q = new RenderQueue<string>();
    q.push("b1", "background");
    q.push("i1", "interactive");
    q.push("b2", "background");
    q.push("i2", "interactive");
    expect(q.size).toBe(4);
    expect([q.shift(), q.shift(), q.shift()]).toEqual(["i1", "i2", "b1"]);
    q.push("i3", "interactive");
    expect([q.shift(), q.shift(), q.shift()]).toEqual(["i3", "b2", undefined]);
    expect(q.size).toBe(0);
  });
});
