// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { stepTarget } from "./seekStep";

describe("stepTarget", () => {
  it("steps from the play head when nothing is pending", () => {
    const { targetMs, hold } = stepTarget(null, 20_000, 5000, 0, 100);
    expect(targetMs).toBe(25_000);
    expect(hold).toEqual({ secs: 25, since: 100 });
  });

  it("compounds from the pending target while the report is stale", () => {
    const first = stepTarget(null, 20_000, 5000, 0, 100);
    const second = stepTarget(first.hold, 20_000, 5000, 0, 150);
    expect(second.targetMs).toBe(30_000);
  });

  it("drops the pending target once the position lands near it", () => {
    const first = stepTarget(null, 20_000, 5000, 0, 100);
    expect(stepTarget(first.hold, 25_300, 5000, 0, 400).targetMs).toBe(30_300);
  });

  it("drops the pending target after the timeout", () => {
    const first = stepTarget(null, 20_000, 5000, 0, 100);
    expect(stepTarget(first.hold, 20_000, 5000, 0, 2100).targetMs).toBe(25_000);
  });

  it("clamps to the start and, when known, the end", () => {
    expect(stepTarget(null, 2000, -5000, 0, 0).targetMs).toBe(0);
    expect(stepTarget(null, 58_000, 5000, 60_000, 0).targetMs).toBe(60_000);
  });
});
