/*
 * P4b: whether a heavy plugin visualizer's compiled shader is reused across renderer processes and
 * origins, which decides whether plugin kinds can be warmed. The workload is the train and circuit-board
 * programs plus the shared stage programs, salted per run so only a cache keyed on the same source can
 * answer. Each run is a button on the card and ends in one text block; times run from the start of the
 * compile (or the frame's insertion) to the first drawn frame, with the programs polled to completion.
 */

// -- Local Imports --
import { probeProcesses } from "../ipc";
import { fixed } from "../stats";
import { abortable, exitWait, pidsServing } from "./p03Process";
import { frameRun, mainRun, randomSalt } from "./p04Mount";
import { ageLabel, formatBlock, parseStoredSalt, reuseReading, serializeSalt, STORED_SALT_KEY } from "./p04bReading";
import { programTimings, saltedHeavy } from "./p04bShaders";

// -- Type Imports --
import type { ProgramSource } from "../../../components/player/visualizers/gl/kit";
import type { MountedFrame } from "../frames";
import type { ActionVerdict, CardAction, ProbeContext, ProbeModule, ProbeOutcome } from "../types";
import type { Run } from "./p04Mount";

const VIS_HOST = "probe-vis";

const ms0 = (ms: number) => `${fixed(ms, 0)} ms`;

function runText(r: Run): string {
  return r.failed.length ? `${ms0(r.ms)} (failed: ${r.failed.join(" | ")})` : ms0(r.ms);
}

/** The block of one run; a program that failed to link makes the reading invalid. */
function verdict(title: string, rows: string[], runs: readonly Run[] = []): ActionVerdict {
  const bad = runs.some((r) => r.failed.length > 0);
  return { state: bad ? "invalid" : "measured", line: formatBlock(title, rows) };
}

/** Runs `work` with a list that unmounts every frame put in it, however the work ends. */
async function withFrames<T>(work: (frames: MountedFrame[]) => Promise<T>): Promise<T> {
  const frames: MountedFrame[] = [];
  try {
    return await work(frames);
  } finally {
    for (const f of frames.splice(0)) f.unmount();
  }
}

const visPids = async (signal: AbortSignal) => pidsServing((await abortable(probeProcesses(), signal)).processes, VIS_HOST);

const pidText = (pids: readonly number[]) => (pids.length ? pids.join(",") : "none");

/** One compile in a new frame of `programs`, then the frame is removed. */
async function frameOnce(ctx: ProbeContext, programs: ProgramSource[]): Promise<Run> {
  return withFrames((frames) => frameRun(ctx.stages.subject.slot, programs, ctx.signal, frames));
}

/** A salted compile in a frame with a fresh salt, to read a cached time against. */
async function control(ctx: ProbeContext): Promise<string> {
  return `control, fresh salt: ${runText(await frameOnce(ctx, await saltedHeavy(randomSalt())))}`;
}

// ---- The runs ----

async function mainSalted(ctx: ProbeContext): Promise<ActionVerdict> {
  const timings = await programTimings(await saltedHeavy(randomSalt()), ctx.signal);
  const [warmUp, ...real] = timings;
  const rows = [
    `context warm-up (trivial program): ${ms0(warmUp.ms)}`,
    ...real.map((t) => `${t.name}: ${ms0(t.ms)}${t.linked ? "" : " (failed to link)"}`),
    `sum of the programs: ${ms0(real.reduce((n, t) => n + t.ms, 0))}`,
  ];
  const bad = timings.some((t) => !t.linked);
  return { state: bad ? "invalid" : "measured", line: formatBlock("(a) main page, salted, per program", rows) };
}

async function coldFrame(ctx: ProbeContext): Promise<ActionVerdict> {
  const before = await visPids(ctx.signal);
  const run = await frameOnce(ctx, await saltedHeavy(randomSalt()));
  const rows = [`mount to first drawn frame: ${runText(run)}`];
  if (before.length > 0) rows.push(`a probe-vis process was alive before (pid ${pidText(before)}): not a cold start`);
  return verdict("(b) cold frame, salted", rows, [run]);
}

async function newProcess(ctx: ProbeContext): Promise<ActionVerdict> {
  const programs = await saltedHeavy(randomSalt());
  const slot = ctx.stages.subject.slot;
  const rows: string[] = [];
  const a = await withFrames(async (frames) => {
    const run = await frameRun(slot, programs, ctx.signal, frames);
    return { run, pids: await visPids(ctx.signal) };
  });
  rows.push(`frame A: ${runText(a.run)}, process ${pidText(a.pids)}`);
  const exit = await exitWait(a.pids, ctx.signal);
  rows.push(
    exit.exitedMs === null
      ? `process ${pidText(exit.left)} still listed after the wait: frame B is not a new process`
      : `process left the list after ${ms0(exit.exitedMs)}`,
  );
  const b = await withFrames(async (frames) => {
    const run = await frameRun(slot, programs, ctx.signal, frames);
    return { run, pids: await visPids(ctx.signal) };
  });
  const fresh = b.pids.length > 0 && b.pids.every((p) => !a.pids.includes(p));
  rows.push(`frame B, same salt: ${runText(b.run)}, process ${pidText(b.pids)}`);
  const invalid = a.pids.length === 0 || exit.exitedMs === null || !fresh;
  if (!invalid) rows.push(`reading: ${reuseReading(b.run.ms)}`);
  else if (!fresh) rows.push("frame B ran in a process that frame A used or that cannot be told apart: no reading");
  const out = verdict("(c) new process, same salt", rows, [a.run, b.run]);
  return invalid ? { ...out, state: "invalid" } : out;
}

async function crossOrigin(ctx: ProbeContext): Promise<ActionVerdict> {
  const programs = await saltedHeavy(randomSalt());
  const page = await mainRun(programs, ctx.signal);
  const frame = await frameOnce(ctx, programs);
  const rows = [
    `page, salt S: ${runText(page)}`,
    `frame on ${VIS_HOST}, salt S: ${runText(frame)}`,
    await control(ctx),
    `reading: ${reuseReading(frame.ms)}`,
  ];
  return verdict("(d) cross-origin, same salt", rows, [page, frame]);
}

async function storeSalt(ctx: ProbeContext): Promise<ActionVerdict> {
  const salt = randomSalt();
  try {
    localStorage.setItem(STORED_SALT_KEY, serializeSalt({ salt, at: Date.now() }));
  } catch (e) {
    return { state: "invalid", line: `(e) store salt: localStorage refused the write: ${e instanceof Error ? e.message : String(e)}` };
  }
  const run = await frameOnce(ctx, await saltedHeavy(salt));
  const rows = [`compiled once in a frame: ${runText(run)}`, "restart the app, open this page, press Run, then Run stored salt"];
  return verdict("(e) store salt", rows, [run]);
}

async function runStored(ctx: ProbeContext): Promise<ActionVerdict> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORED_SALT_KEY);
  } catch {
    // Read as nothing stored.
  }
  const stored = parseStoredSalt(raw);
  if (!stored) return { state: "invalid", line: "(e) run stored salt: no salt is stored: press Store salt first" };
  const run = await frameOnce(ctx, await saltedHeavy(stored.salt));
  const rows = [
    `salt stored ${ageLabel(stored.at, Date.now())}`,
    `frame, stored salt: ${runText(run)}`,
    await control(ctx),
    `reading: ${reuseReading(run.ms)}`,
  ];
  return verdict("(e) run stored salt, after a restart", rows, [run]);
}

const ACTIONS: CardAction[] = [
  { id: "main-salted", label: "(a) Main page, salted", run: mainSalted },
  { id: "cold-frame", label: "(b) Cold frame, salted", run: coldFrame },
  { id: "new-process", label: "(c) New process, same salt", run: newProcess },
  { id: "cross-origin", label: "(d) Cross-origin, same salt", run: crossOrigin },
  { id: "store-salt", label: "(e) Store salt", run: storeSalt },
  { id: "run-stored", label: "(e) Run stored salt", run: runStored },
];

async function run(ctx: ProbeContext): Promise<ProbeOutcome> {
  ctx.stages.subject.setBlend("normal");
  ctx.stages.subject.setDip(1);
  ctx.offerActions(ACTIONS);
  return {
    state: "measured",
    lines: [
      "press the runs below in order (a) to (e); each button runs once per press of Run",
      "(e) spans a restart: Store salt, restart the app, open this page, press Run, then Run stored salt",
    ],
  };
}

export const probe: ProbeModule = { id: "P4b", run, timeoutMs: 30_000 };
