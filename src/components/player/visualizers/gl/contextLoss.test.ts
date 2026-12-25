// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { LOSS_LIMIT, LOSS_WINDOW_MS, createLossBudget, whenContextOpens } from "./contextLoss";

describe("createLossBudget", () => {
  it("lets a kind come back until it has lost its context too often in a row", () => {
    const budget = createLossBudget();
    for (let i = 0; i < LOSS_LIMIT; i++) expect(budget.note("train", i)).toBe(true);
    expect(budget.note("train", LOSS_LIMIT)).toBe(false);
    expect(budget.note("lake", LOSS_LIMIT)).toBe(true);
  });

  it("knows which kind lost a context lately", () => {
    const budget = createLossBudget();
    expect(budget.recent("train", 0)).toBe(false);
    budget.note("train", 0);
    expect(budget.recent("train", 1)).toBe(true);
    expect(budget.recent("lake", 1)).toBe(false);
    expect(budget.recent("train", LOSS_WINDOW_MS)).toBe(false);
  });

  it("forgets old losses", () => {
    const budget = createLossBudget();
    for (let i = 0; i <= LOSS_LIMIT; i++) budget.note("train", i);
    expect(budget.note("train", LOSS_WINDOW_MS + LOSS_LIMIT + 1)).toBe(true);
  });
});

describe("whenContextOpens", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("keeps asking until a context opens, then reports once", () => {
    let open = false;
    const opens = vi.fn(() => open);
    const back = vi.fn();
    whenContextOpens(back, 0, opens);
    vi.advanceTimersByTime(60_000);
    expect(opens.mock.calls.length).toBeGreaterThan(2);
    expect(back).not.toHaveBeenCalled();
    open = true;
    vi.advanceTimersByTime(120_000);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("rests before the first question", () => {
    const back = vi.fn();
    whenContextOpens(back, LOSS_WINDOW_MS, () => true);
    vi.advanceTimersByTime(LOSS_WINDOW_MS);
    expect(back).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("stops asking once cancelled", () => {
    const back = vi.fn();
    whenContextOpens(back, 0, () => true)();
    vi.advanceTimersByTime(60_000);
    expect(back).not.toHaveBeenCalled();
  });
});
