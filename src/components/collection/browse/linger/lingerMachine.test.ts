import { describe, expect, it } from "vitest";
import { LINGER_IDLE, lingerStep, nextDue } from "./lingerMachine";
import type { LingerConfig, LingerEvent, LingerState } from "./lingerMachine";

const full: LingerConfig = { slide: true, sound: true, motion: true };
const recordOnly: LingerConfig = { slide: true, sound: false, motion: true };

function run(state: LingerState, events: LingerEvent[], cfg = full) {
  const effects: string[] = [];
  for (const e of events) {
    const r = lingerStep(state, e, cfg);
    state = r.state;
    effects.push(...r.effects);
  }
  return { state, effects };
}

describe("lingerStep", () => {
  it("slides the record at 600 ms and starts the sound at 1000 ms", () => {
    const armed = run(LINGER_IDLE, [{ type: "stir", now: 0 }]).state;
    expect(armed.phase).toBe("arming");
    expect(run(armed, [{ type: "tick", now: 599 }]).effects).toEqual([]);
    const out = run(armed, [{ type: "tick", now: 600 }]);
    expect(out.state.phase).toBe("out");
    expect(out.effects).toEqual(["slideOut"]);
    expect(run(out.state, [{ type: "tick", now: 999 }]).effects).toEqual([]);
    const sound = run(out.state, [{ type: "tick", now: 1000 }]);
    expect(sound.state.phase).toBe("sounding");
    expect(sound.effects).toEqual(["startSound"]);
  });

  it("runs both stages when a late tick spans them", () => {
    const r = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 5000 }]);
    expect(r.effects).toEqual(["slideOut", "startSound"]);
  });

  it("stops at the record with the sound off", () => {
    const r = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 5000 }], recordOnly);
    expect(r.state.phase).toBe("out");
    expect(r.effects).toEqual(["slideOut"]);
  });

  it("re-arms on any stir, the same index included, and takes the record and sound back", () => {
    const r = run(LINGER_IDLE, [
      { type: "stir", now: 0 },
      { type: "tick", now: 1000 },
      { type: "stir", now: 1200 },
    ]);
    expect(r.state).toEqual({ phase: "arming", since: 1200 });
    expect(r.effects).toEqual(["slideOut", "startSound", "fadeSound", "slideBack"]);
  });

  it("re-arming before the record is out has nothing to take back", () => {
    const r = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 300 }, { type: "stir", now: 300 }]);
    expect(r.effects).toEqual([]);
    expect(run(r.state, [{ type: "tick", now: 899 }]).state.phase).toBe("arming");
    expect(run(r.state, [{ type: "tick", now: 900 }]).state.phase).toBe("out");
  });

  it("never arms with the slide off", () => {
    const r = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 5000 }], { slide: false, sound: true, motion: true });
    expect(r.state.phase).toBe("idle");
    expect(r.effects).toEqual([]);
  });

  it("a stop leaves the record out and the sound off until the next stir", () => {
    const sounding = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 1000 }]).state;
    const faded = run(sounding, [{ type: "stop", kind: "fade" }]);
    expect(faded.effects).toEqual(["fadeSound"]);
    expect(faded.state.phase).toBe("stopped");
    expect(run(faded.state, [{ type: "tick", now: 9000 }]).effects).toEqual([]);
    expect(run(sounding, [{ type: "stop", kind: "instant" }]).effects).toEqual(["cutSound"]);
    const next = run(faded.state, [{ type: "stir", now: 9000 }]);
    expect(next.effects).toEqual(["slideBack"]);
    expect(next.state.phase).toBe("arming");
  });

  it("a stop before the sound starts keeps it from ever starting", () => {
    const out = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 700 }]).state;
    const r = run(out, [{ type: "stop", kind: "fade" }, { type: "tick", now: 2000 }]);
    expect(r.effects).toEqual([]);
    expect(r.state.phase).toBe("stopped");
  });

  it("a stop while arming cancels the linger until the next stir", () => {
    const armed = run(LINGER_IDLE, [{ type: "stir", now: 0 }]).state;
    const r = run(armed, [{ type: "stop", kind: "instant" }, { type: "tick", now: 5000 }]);
    expect(r.state.phase).toBe("stopped");
    expect(r.effects).toEqual([]);
    expect(run(LINGER_IDLE, [{ type: "stop", kind: "fade" }]).state.phase).toBe("idle");
  });

  it("reduced motion keeps the timing and the sound but drops the record effects", () => {
    const cfg = { slide: true, sound: true, motion: false };
    const r = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 600 }], cfg);
    expect(r.state.phase).toBe("out");
    expect(r.effects).toEqual([]);
    const s = run(r.state, [{ type: "tick", now: 999 }, { type: "tick", now: 1000 }], cfg);
    expect(s.effects).toEqual(["startSound"]);
    expect(run(s.state, [{ type: "stir", now: 1500 }], cfg).effects).toEqual(["fadeSound"]);
  });

  it("the natural end stops quietly", () => {
    const sounding = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 1000 }]).state;
    const r = run(sounding, [{ type: "ended" }]);
    expect(r.state.phase).toBe("stopped");
    expect(r.effects).toEqual([]);
  });

  it("decide disarms and leaves the sound to the decision; leave cuts it", () => {
    const sounding = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 1000 }]).state;
    expect(run(sounding, [{ type: "decide" }])).toEqual({ state: { phase: "idle", since: 0 }, effects: [] });
    expect(run(sounding, [{ type: "leave" }]).effects).toEqual(["cutSound"]);
    const out = run(LINGER_IDLE, [{ type: "stir", now: 0 }, { type: "tick", now: 700 }]).state;
    expect(run(out, [{ type: "leave" }]).effects).toEqual([]);
  });
});

describe("nextDue", () => {
  it("names the next stage and nothing once settled", () => {
    const armed = run(LINGER_IDLE, [{ type: "stir", now: 100 }]).state;
    expect(nextDue(armed, full)).toBe(700);
    const out = run(armed, [{ type: "tick", now: 700 }]).state;
    expect(nextDue(out, full)).toBe(1100);
    expect(nextDue(out, recordOnly)).toBeNull();
    expect(nextDue(LINGER_IDLE, full)).toBeNull();
  });
});
