// -- Library Imports --
import { describe, expect, it } from "vitest";

// -- Local Imports --
import { AutoCoverQueue } from "./autoCoverQueue";

// -- Type Imports --
import type { AutoCoverRequest } from "../../../types";

const req = (key: string, edge = 128): AutoCoverRequest => ({
  key,
  edge,
  library_id: "sprites-01",
  version: 1,
  seed: `album:${key}`,
  title: null,
});

function drain(q: AutoCoverQueue): string[] {
  const out: string[] = [];
  for (let r = q.next(); r; r = q.next()) out.push(`${r.key}:${r.edge}`);
  return out;
}

describe("AutoCoverQueue", () => {
  it("keeps a take in its order and puts a newer take ahead of what still waits", () => {
    const q = new AutoCoverQueue();
    expect(q.add([req("a"), req("b")])).toBe(2);
    expect(q.next()?.key).toBe("a");
    q.add([req("c"), req("d")]);
    expect(drain(q)).toEqual(["c:128", "d:128", "b:128"]);
  });

  it("queues a render waiting or drawing once, and the same key at another edge apart", () => {
    const q = new AutoCoverQueue();
    q.add([req("a"), req("a"), req("b")]);
    const drawing = q.next()!;
    expect(q.add([req("a"), req("b"), req("a", 256)])).toBe(1);
    expect(drain(q)).toEqual(["a:256", "b:128"]);
    q.finish(drawing);
    expect(q.add([req("a")])).toBe(1);
  });

  it("never queues again a render that failed to draw", () => {
    const q = new AutoCoverQueue();
    q.add([req("a")]);
    q.finish(q.next()!, true);
    expect(q.add([req("a")])).toBe(0);
    expect(q.size).toBe(0);
  });

  it("clears what waits and lets it be queued again, while a drawing render stays held", () => {
    const q = new AutoCoverQueue();
    q.add([req("a"), req("b")]);
    q.next();
    q.clear();
    expect(q.size).toBe(0);
    expect(q.add([req("a"), req("b")])).toBe(1);
    expect(drain(q)).toEqual(["b:128"]);
  });
});
