// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { SINK, STEPS, createDripper, pourFor } from "./pour";
import { keep } from "../shared/paint";
import { mockStage } from "../shared/mockStage";
import { fitGeometry } from "../renderer";
import { LAB_LAYOUTS, LAB_LAYOUT_IDS, isAmbientLayout, type LabLayoutId } from "../../../../../dev/visualizerLab/labScene";

// -- Type Imports --
import type { Geometry } from "../kit";
import type { PourSignal } from "./pour";
import type { Scratch } from "../shared/paint";

// A 2D context that logs every call and assignment while `rec.on` holds, and draws nothing.
function recordingScratch(): { scratch: Scratch; log: string[]; sets: Map<string, number>; rec: { on: boolean } } {
  const log: string[] = [];
  const rec = { on: true };
  const sets = new Map<string, number>();
  const make = (w: number, h: number) => {
    const ctx: Record<string | symbol, unknown> = {};
    const proxy: object = new Proxy(ctx, {
      get: (t, p) => {
        if (p in t) return t[p];
        return (...a: unknown[]) => {
          if (rec.on) log.push(`${String(p)}(${a.map((v) => (typeof v === "number" ? v.toFixed(3) : String(v))).join(",")})`);
        };
      },
      set: (t, p, v) => {
        t[p] = v;
        if (!rec.on) return true;
        const line = `${String(p)}=${String(v)}`;
        log.push(line);
        sets.set(line, (sets.get(line) ?? 0) + 1);
        return true;
      },
    });
    return { width: w, height: h, getContext: () => proxy } as unknown as OffscreenCanvas;
  };
  return { scratch: make, log, sets, rec };
}

function stageOf(id: LabLayoutId, light = false) {
  const layout = LAB_LAYOUTS[id];
  const size = { w: layout.width, h: layout.height, dpr: 1 };
  const geo: Geometry = { cover: [0, 0, 1, 1], radius: 16, coverShown: true, place: "center", tile: null, mask: null, floor: null, hush: [], controls: [] };
  fitGeometry(geo, layout, size.h, 1);
  const palette = new Float32Array([0.9, 0.5, 0.35, 0.2, 0.4, 0.6, 0.3, 0.3, 0.35]);
  return mockStage({ geo, size }, { light, ambient: isAmbientLayout(id), palette, ground: [0.1, 0.1, 0.12] });
}

const calm = { drive: 0, swell: 0.4, loudness: 0.5 };
const live = { drive: 1, loudness: 0.5, swell: 0.4, bass: 0.7, mid: 0.2, high: 0.9, beat: 1, beatWeight: 0.8, highHit: 1 };

describe("the Drip signal", () => {
  it("keeps the pours even under Calm whatever the bands do", () => {
    const quiet = pourFor({ ...calm, bass: 0, mid: 0, high: 0, beat: 0, beatWeight: 0, highHit: 0 });
    const loud = pourFor({ ...calm, bass: 1, mid: 0.9, high: 1, beat: 1, beatWeight: 1, highHit: 1 });
    expect(loud).toEqual(quiet);
    expect(loud.beat).toBe(0);
    expect(loud.highHit).toBe(0);
  });

  it("follows the loudness and the swell under Calm", () => {
    const base = { bass: 1, mid: 1, high: 1, beat: 0, beatWeight: 0, highHit: 0 };
    const a = pourFor({ ...calm, ...base, loudness: 0.2 });
    const b = pourFor({ ...calm, ...base, loudness: 0.8 });
    expect(b.bass).toBeGreaterThan(a.bass);
    expect(b.mid).toBeGreaterThan(a.mid);
    expect(b.high).toBeGreaterThan(a.high);
    expect(pourFor({ ...calm, ...base, swell: 0.9 }).swell).toBe(0.9);
  });

  it("passes the bands through when the reactivity is live", () => {
    expect(pourFor(live)).toMatchObject({ bass: 0.7, mid: 0.2, high: 0.9, beat: 1, highHit: 1 });
  });
});

describe("the Drip pourers", () => {
  const run = (id: LabLayoutId, bands: Pick<PourSignal, "bass" | "mid" | "high">, drive: number, frames = 45) => {
    const { scratch, log, rec } = recordingScratch();
    const D = createDripper(scratch);
    const st = stageOf(id);
    const rects = keep(st);
    rec.on = false;
    D.restart(st, { cover: null, trackSeq: 4 }, rects);
    rec.on = true;
    for (let i = 0; i < frames; i++) {
      const s = { drive, swell: 0.4, loudness: 0.5, beat: i % 20 === 0 ? 1 : 0, beatWeight: 0.6, highHit: i % 13 === 0 ? 1 : 0, ...bands };
      D.step(1 / 60, pourFor(s), rects);
    }
    return log.join("\n");
  };

  it("paints the same frames under Calm whatever the bands do, in every layout", () => {
    for (const id of LAB_LAYOUT_IDS) {
      expect(run(id, { bass: 0, mid: 0, high: 0 }, 0)).toBe(run(id, { bass: 1, mid: 0.8, high: 1 }, 0));
    }
  });

  it("paints differently once the reactivity is live", () => {
    expect(run("player", { bass: 0, mid: 0, high: 0 }, 1)).not.toBe(run("player", { bass: 1, mid: 0.8, high: 1 }, 1));
  });

  it("repeats a picture for the same track and starts another for the next", () => {
    const build = (trackSeq: number) => {
      const { scratch, log } = recordingScratch();
      const D = createDripper(scratch);
      const st = stageOf("player");
      D.restart(st, { cover: null, trackSeq }, keep(st));
      return log.join("\n");
    };
    expect(build(2)).toBe(build(2));
    expect(build(3)).not.toBe(build(2));
  });

  it("sinks the layers in STEPS small veils a SINK apart, never two in a frame", () => {
    const { scratch, sets } = recordingScratch();
    const D = createDripper(scratch);
    const st = stageOf("player");
    const rects = keep(st);
    D.restart(st, { cover: null, trackSeq: 0 }, rects);
    const veils = () => sets.get("globalCompositeOperation=source-atop") ?? 0;
    const s = pourFor({ ...calm, bass: 0, mid: 0, high: 0, beat: 0, beatWeight: 0, highHit: 0 });
    const dt = 1 / 10;
    const times: number[] = [];
    let seen = veils();
    for (let i = 1; i <= 10 * 70; i++) {
      D.step(dt, s, rects);
      const n = veils();
      expect(n - seen).toBeLessThanOrEqual(1);
      if (n > seen) times.push(i * dt);
      seen = n;
    }
    const first = times.findIndex((t, i) => i > 0 && t - times[i - 1] > 1);
    const run = times.slice(first);
    expect(run.length).toBeGreaterThanOrEqual(STEPS * 3);
    for (let k = 0; k < 3; k++) {
      const veilRun = run.slice(k * STEPS, (k + 1) * STEPS);
      expect(veilRun[STEPS - 1] - veilRun[0]).toBeLessThan(2.2);
      if (k) expect(veilRun[0] - run[(k - 1) * STEPS]).toBeGreaterThan(SINK - 0.5);
    }
  });
});
