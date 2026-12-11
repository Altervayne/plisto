// -- Library Imports --
import { describe, expect, it } from "vitest";

// -- Local Imports --
import { hash, hue, mix, rng } from "./kit";
import { DRAWN_TYPES } from "./registry";

// -- Type Imports --
import type { Ctx } from "./kit";

/** A 2D context that records every call and property write, with text measured at a fixed advance. */
function recorder(): { ctx: Ctx; log: string[] } {
  const log: string[] = [];
  const gradient = { addColorStop: (o: number, c: string) => log.push(`stop ${o} ${c}`) };
  const target: Record<string, unknown> = {
    measureText: (s: string) => ({ width: s.length * 5 }),
    createLinearGradient: (...a: number[]) => (log.push(`lin ${a}`), gradient),
    createRadialGradient: (...a: number[]) => (log.push(`rad ${a}`), gradient),
  };
  const ctx = new Proxy(target, {
    get(t, key: string) {
      if (key in t) return t[key];
      return (...args: unknown[]) => log.push(`${key} ${JSON.stringify(args)}`);
    },
    set(_t, key: string, value) {
      log.push(`${key}=${typeof value === "object" ? "gradient" : value}`);
      return true;
    },
  });
  return { ctx: ctx as unknown as Ctx, log };
}

describe("cover kit", () => {
  it("keeps the random and colour helpers bit for bit", () => {
    expect(hash("session-spotlight")).toBe(566007058);
    const r = rng(hash("session-spotlight"));
    expect([r(), r()]).toEqual([0.08194192149676383, 0.9943161043338478]);
    expect(hue("#0d2a4f", 7)).toBe("#0d224f");
    expect(mix("#0d2a4f", "#ffffff", 0.3)).toBe("#566a84");
  });

  it("draws every cover the same way twice", () => {
    for (const type of DRAWN_TYPES) {
      for (const cover of type.covers) {
        const a = recorder(), b = recorder();
        cover.draw(a.ctx, 128, { title: "Low Season", seed: "3" });
        cover.draw(b.ctx, 128, { title: "Low Season", seed: "3" });
        expect(a.log.length, cover.id).toBeGreaterThan(5);
        expect(a.log, cover.id).toEqual(b.log);
      }
    }
  });
});
