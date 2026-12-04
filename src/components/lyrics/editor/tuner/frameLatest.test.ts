// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { frameLatest } from "./frameLatest";

function scheduler() {
  const queue = new Map<number, () => void>();
  let next = 1;
  return {
    request: (cb: () => void) => {
      queue.set(next, cb);
      return next++;
    },
    cancel: (id: number) => void queue.delete(id),
    tick: () => {
      const all = [...queue.values()];
      queue.clear();
      all.forEach((cb) => cb());
    },
    size: () => queue.size,
  };
}

describe("frameLatest", () => {
  it("runs only the newest value once per frame", () => {
    const s = scheduler();
    const seen: number[] = [];
    const gate = frameLatest<number>((v) => seen.push(v), s.request, s.cancel);
    gate.push(1);
    gate.push(2);
    gate.push(3);
    expect(s.size()).toBe(1);
    s.tick();
    expect(seen).toEqual([3]);
    gate.push(4);
    s.tick();
    expect(seen).toEqual([3, 4]);
  });

  it("flush runs the pending value at once and leaves nothing for the frame", () => {
    const s = scheduler();
    const seen: number[] = [];
    const gate = frameLatest<number>((v) => seen.push(v), s.request, s.cancel);
    gate.push(7);
    gate.flush();
    expect(seen).toEqual([7]);
    s.tick();
    expect(seen).toEqual([7]);
    gate.flush();
    expect(seen).toEqual([7]);
  });

  it("cancel drops the pending value", () => {
    const s = scheduler();
    const seen: number[] = [];
    const gate = frameLatest<number>((v) => seen.push(v), s.request, s.cancel);
    gate.push(1);
    gate.cancel();
    s.tick();
    expect(seen).toEqual([]);
    gate.push(2);
    s.tick();
    expect(seen).toEqual([2]);
  });
});
