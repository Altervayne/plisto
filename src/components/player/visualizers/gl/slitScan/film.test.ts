// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { BENDS, PER_UNIT, ROWS, ROW_FLOATS, createFilm, lineWorth, pickLine, slitAt, stepFilm } from "./film";
import { restSignal } from "../../../../../state/player/visualSignal";

// -- Type Imports --
import type { VisualSignal } from "../../../../../state/player/visualSignal";

const DT = 1 / 60;
const EVEN = new Float32Array(64).fill(1 / 64);

const song = (loudness: number, beat = 0): VisualSignal => ({
  ...restSignal(),
  bands: new Float32Array(24).fill(loudness * 0.7),
  level: loudness,
  loudness,
  beat,
  beatWeight: beat * 0.8,
  drive: 1,
});

const newest = (f: ReturnType<typeof createFilm>, back = 0) => ((f.count - 1 - back + ROWS) % ROWS) * ROW_FLOATS;

function play(f: ReturnType<typeof createFilm>, sig: VisualSignal, seconds: number) {
  const from = f.count;
  for (let i = 0; i < seconds / DT; i++) stepFilm(f, sig, true, DT);
  return f.count - from;
}

describe("the film", () => {
  it("starts exposed over its whole ring, the same way each time", () => {
    const a = createFilm(EVEN);
    expect(a.count).toBeGreaterThanOrEqual(ROWS);
    expect(a.rows).toEqual(createFilm(EVEN).rows);
    for (let i = 0; i < ROWS; i++) expect(a.rows[i * ROW_FLOATS + 2]).toBeGreaterThan(0);
  });

  it("stops where it is when paused", () => {
    const f = createFilm(EVEN);
    const { count, part } = f;
    for (let i = 0; i < 60; i++) stepFilm(f, song(0.9, 1), false, DT);
    expect([f.count, f.part]).toEqual([count, part]);
  });

  it("runs faster the louder the music", () => {
    const quiet = createFilm(EVEN);
    const loud = createFilm(EVEN);
    play(quiet, song(0.2), 3);
    play(loud, song(0.9), 3);
    expect(play(loud, song(0.9), 2)).toBeGreaterThan(play(quiet, song(0.2), 2) * 2.5);
  });

  it("cuts to another line on a beat and lets the cut run off with the film", () => {
    const f = createFilm(EVEN);
    play(f, song(0.8), 1);
    const shot = f.rows[newest(f) + 1];
    const line = f.rows[newest(f)];
    stepFilm(f, song(0.8, 1), true, DT);
    const rows = Math.round(f.since * PER_UNIT);
    expect(f.rows[newest(f) + 1]).not.toBe(shot);
    expect(Math.abs(f.rows[newest(f)] - line)).toBeGreaterThan(0.05);
    expect(f.rows[newest(f, rows) + 1]).toBe(shot);
    play(f, song(0.8), 0.5);
    expect(f.since * PER_UNIT).toBeGreaterThan(rows + 200);
  });

  it("never brightens on a beat", () => {
    const a = createFilm(EVEN);
    const b = createFilm(EVEN);
    play(a, song(0.8), 1);
    play(b, song(0.8), 1);
    stepFilm(a, song(0.8, 1), true, DT);
    stepFilm(b, song(0.8), true, DT);
    expect(a.rows[newest(a) + 2]).toBeCloseTo(b.rows[newest(b) + 2], 3);
  });

  it("runs straight and uncut under Calm", () => {
    const f = createFilm(EVEN);
    const calm = { ...song(0.8, 1), drive: 0 };
    play(f, calm, 6);
    const { shot } = f;
    play(f, calm, 1);
    expect(f.shot).toBe(shot);
    const at = ((f.count - 1) % ROWS) * BENDS;
    for (let i = 0; i < BENDS; i++) expect(Math.abs(f.bend[at + i])).toBeLessThan(0.001);
  });
});

describe("the slit", () => {
  it("turns back at the cover's edges", () => {
    expect(slitAt(0.3)).toBeCloseTo(0.3);
    expect(slitAt(1.3)).toBeCloseTo(0.7);
    expect(slitAt(2.3)).toBeCloseTo(0.3);
  });

  it("prefers the lines that carry something", () => {
    const n = 64;
    const px = new Uint8ClampedArray(n * n * 4).fill(10);
    for (let y = 0; y < n; y += 2) for (let c = 0; c < 3; c++) px[(y * n + 40) * 4 + c] = c ? 40 : 250;
    const cols = lineWorth(px, n, 0);
    expect(cols.indexOf(Math.max(...cols))).toBe(40);
    expect(cols.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 4);
  });

  it("steps away from the line it stands on", () => {
    for (let r = 0.01; r < 1; r += 0.07) expect(Math.abs(pickLine(EVEN, 0.5, r) - 0.5)).toBeGreaterThanOrEqual(0.09);
  });
});
