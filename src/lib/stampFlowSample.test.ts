import { describe, expect, it } from "vitest";

import { canWrite, canWriteRest, flowReducer, initialFlow, runPlan, sampleOf, stoppedAt, writeMode } from "./stampFlow";
import type { FlowAction, FlowState } from "./stampFlow";
import { writtenOf } from "./stampShape";
import type { StampFilePlan, StampPreview, StampSummary, TrackRef } from "../types";

const ref = (id: number): TrackRef => ({ trackId: id, title: `T${id}`, relPath: `a/${id}.mp3`, rootLabel: null });
const plan = (id: number): StampFilePlan => ({
  trackId: id,
  title: `T${id}`,
  relPath: `a/${id}.mp3`,
  changes: [{ field: "album", from: null, to: "X" }],
  genresKept: false,
});

function preview(over: Partial<StampPreview> = {}): StampPreview {
  return {
    previewId: "p1",
    files: [plan(1), plan(2), plan(3)],
    skips: [{ reason: "unchanged", tracks: [ref(9)] }],
    exportRunning: false,
    exportsAffected: 0,
    sampleTrackId: 2,
    backupBytes: 3000,
    spaceShort: [],
    ...over,
  };
}

const reduce = (actions: FlowAction[], from: FlowState = initialFlow) => actions.reduce(flowReducer, from);
const ready = (p = preview()) => reduce([{ type: "previewLoaded", preview: p }]);
const summary = (groups: StampSummary["groups"], over: Partial<StampSummary> = {}): StampSummary => ({
  batchId: 7,
  cancelled: false,
  stoppedForFailures: false,
  pointSaved: true,
  groups,
  ...over,
});

describe("the sample step", () => {
  it("is offered for a named sample among several files, and only then", () => {
    expect(sampleOf(preview())?.trackId).toBe(2);
    expect(sampleOf(preview({ sampleTrackId: null }))).toBeNull();
    expect(sampleOf(preview({ files: [plan(2)] }))).toBeNull();
    expect(sampleOf(preview({ sampleTrackId: 99 }))).toBeNull();
  });

  it("asks the backend for the sample, or for everything", () => {
    expect(writeMode(preview())).toEqual({ kind: "sample", trackId: 2 });
    expect(writeMode(preview({ sampleTrackId: null }))).toEqual({ kind: "all" });
  });

  it("splits the plan into the sample and the rest", () => {
    expect(runPlan(preview(), "sample").map((f) => f.trackId)).toEqual([2]);
    expect(runPlan(preview(), "rest").map((f) => f.trackId)).toEqual([1, 3]);
    expect(runPlan(preview(), "stamp")).toHaveLength(3);
    expect(runPlan(preview(), "undo")).toEqual([]);
  });

  it("runs one file first and pauses on it", () => {
    const running = reduce([{ type: "runRequested", runId: 1 }], ready());
    expect(running.run?.mode).toBe("sample");
    expect(running.run?.total).toBe(1);
    const paused = reduce(
      [{ type: "event", runId: 1, event: { kind: "finished", summary: summary([{ outcome: "written", tracks: [ref(2)] }]) } }],
      running,
    );
    expect(paused.phase).toBe("sampled");
    expect(paused.batchKnown).toBe(true);
    expect(canWriteRest(paused)).toBe(true);
  });

  it("goes to the results when the sample was not written", () => {
    const running = reduce([{ type: "runRequested", runId: 1 }], ready());
    const next = reduce(
      [{ type: "event", runId: 1, event: { kind: "finished", summary: summary([{ outcome: "inUse", tracks: [ref(2)] }]) } }],
      running,
    );
    expect(next.phase).toBe("results");
    expect(canWriteRest(next)).toBe(false);
  });

  it("writes the rest into the same batch and folds the summaries", () => {
    const sampled = reduce([
      { type: "previewLoaded", preview: preview() },
      { type: "runRequested", runId: 1 },
      { type: "event", runId: 1, event: { kind: "finished", summary: summary([{ outcome: "written", tracks: [ref(2)] }]) } },
    ]);
    const running = reduce([{ type: "restRequested", runId: 2 }], sampled);
    expect(running.phase).toBe("running");
    expect(running.run).toMatchObject({ mode: "rest", total: 2, skipped: 1 });
    const done = reduce(
      [
        {
          type: "event",
          runId: 2,
          event: { kind: "finished", summary: summary([{ outcome: "written", tracks: [ref(1), ref(3)] }]) },
        },
      ],
      running,
    );
    expect(done.phase).toBe("results");
    expect(writtenOf(done.summary).map((t) => t.trackId).sort()).toEqual([1, 2, 3]);
  });

  it("falls back to the pause when the rest could not start", () => {
    const sampled = reduce([
      { type: "previewLoaded", preview: preview() },
      { type: "runRequested", runId: 1 },
      { type: "event", runId: 1, event: { kind: "finished", summary: summary([{ outcome: "written", tracks: [ref(2)] }]) } },
      { type: "restRequested", runId: 2 },
      { type: "callFailed", runId: 2, error: "busy" },
    ]);
    expect(sampled.phase).toBe("sampled");
    expect(sampled.error).toBe("busy");
  });

  it("settles a sample call that sent no finished event on the pause", () => {
    const running = reduce([{ type: "runRequested", runId: 1 }], ready());
    const next = reduce(
      [{ type: "settled", runId: 1, events: [{ kind: "file", index: 0, trackId: 2, outcome: "written" }], batchId: 5 }],
      running,
    );
    expect(next.phase).toBe("sampled");
    expect(next.summary?.batchId).toBe(5);
  });

  it("can be undone from the pause", () => {
    const sampled = reduce([
      { type: "previewLoaded", preview: preview() },
      { type: "runRequested", runId: 1 },
      { type: "event", runId: 1, event: { kind: "finished", summary: summary([{ outcome: "written", tracks: [ref(2)] }]) } },
      { type: "undoAsked" },
      { type: "undoRequested", runId: 3 },
    ]);
    expect(sampled.phase).toBe("undoing");
  });
});

describe("a failed rest and a retried sample", () => {
  const written = [{ outcome: "written" as const, tracks: [ref(2)] }];
  const sampled = reduce([
    { type: "previewLoaded", preview: preview() },
    { type: "runRequested", runId: 1 },
    { type: "event", runId: 1, event: { kind: "finished", summary: summary(written) } },
  ]);

  it("lets the rest be tried again after it failed, with its own error", () => {
    const failed = reduce([{ type: "restRequested", runId: 2 }, { type: "callFailed", runId: 2, error: "failed" }], sampled);
    expect(failed.error).toBe("restFailed");
    expect(canWriteRest(failed)).toBe(true);
    const again = reduce([{ type: "restRequested", runId: 3 }], failed);
    expect(again.phase).toBe("running");
    expect(again.error).toBeNull();
  });

  const failedSample = reduce(
    [
      { type: "runRequested", runId: 1 },
      {
        type: "event",
        runId: 1,
        event: { kind: "finished", summary: summary([{ outcome: "failed", tracks: [ref(2)] }]) },
      },
    ],
    ready(),
  );

  it("shows the results, marked as sample only, when the sample failed", () => {
    expect(failedSample.phase).toBe("results");
    expect(failedSample.sampleOnly).toBe(true);
  });

  it("returns to the pause when a retry writes the sample", () => {
    const retrying = reduce([{ type: "retryRequested", trackIds: [2], runId: 2 }], failedSample);
    const back = reduce(
      [{ type: "event", runId: 2, event: { kind: "finished", summary: summary(written) } }],
      retrying,
    );
    expect(back.phase).toBe("sampled");
    expect(canWriteRest(back)).toBe(true);
  });

  it("stays on the results when the retry fails again", () => {
    const retrying = reduce([{ type: "retryRequested", trackIds: [2], runId: 2 }], failedSample);
    const still = reduce(
      [
        {
          type: "event",
          runId: 2,
          event: { kind: "finished", summary: summary([{ outcome: "failed", tracks: [ref(2)] }]) },
        },
      ],
      retrying,
    );
    expect(still.phase).toBe("results");
  });

  it("counts a stop in the rest from the whole preview, sample included", () => {
    const running = reduce([{ type: "restRequested", runId: 2 }], sampled);
    const stopped = reduce(
      [{ type: "event", runId: 2, event: { kind: "file", index: 0, trackId: 1, outcome: "written" } }],
      running,
    );
    expect(stoppedAt(stopped)).toEqual({ i: 2, n: 3 });
    expect(stoppedAt(initialFlow)).toEqual({ i: 0, n: 0 });
  });
});

describe("room for the copies", () => {
  it("blocks the write while a drive is short", () => {
    expect(canWrite(ready())).toBe(true);
    expect(canWrite(ready(preview({ spaceShort: [{ drive: "D:", needed: 10, free: 4 }] })))).toBe(false);
  });
});
