// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { STEP_ORDER, addedStack, bloomAlbum, decadeRows, lateShare, quietMonth, storySteps } from "./storySteps";

// -- State Imports --
import { at, noPlays, review } from "../../../state/year/reviewFixtures";

const NOW = at(2027, 12, 10);
const kinds = (r: ReturnType<typeof review>) => storySteps(r, NOW).map((s) => s.kind);
/** A longest night, cut from a session that runs from `from` to `to` when they are given. */
const night = (start: number, end: number, from = start, to = end) => ({
  start_at: start,
  end_at: end,
  tracks: 40,
  album_id: 3,
  estimated: false,
  session_start_at: from,
  session_end_at: to,
  clipped: from < start || to > end,
});
const run = (from: number, to: number) => ({ start_at: from, end_at: to, tracks: 531, album_id: 3, estimated: false });
const nightStep = (r: ReturnType<typeof review>) => storySteps(r, NOW).find((s) => s.kind === "longestNight");
const twoDecades = [
  { decade: 2020, plays: 600 },
  { decade: 2010, plays: 300 },
];

describe("storySteps", () => {
  it("tells every step of a full year, in story order, ending on the library", () => {
    const steps = kinds(review({ decades: twoDecades }));
    expect(steps).toEqual(STEP_ORDER);
    expect(steps[steps.length - 1]).toBe("library");
  });

  it("tells nothing for a year with no plays", () => {
    expect(storySteps(noPlays(), NOW)).toEqual([]);
  });

  it("skips Rediscovered in a first year that has no comeback yet", () => {
    const first = review({ since: { kind: "first", at: at(2027, 9, 12) }, rediscovered: null, decades: twoDecades });
    expect(kinds(first)).not.toContain("rediscovered");
    expect(kinds(first)[0]).toBe("opening");
  });

  it("keeps only what a thin year has enough of", () => {
    const thin = review({
      plays: 12,
      months: Array.from({ length: 12 }, (_, i) => ({ plays: i === 10 ? 12 : 0, album_id: i === 10 ? 1 : null })),
      decades: twoDecades,
      top_album: { album_id: 1, plays: 4, members: 10, members_played: 3, min_member_plays: 0 },
      on_repeat: { track_id: 8, album_id: 1, plays: 2, best_day: { year: 2027, month: 11, day: 20 }, best_day_plays: 2 },
      longest_night: night(at(2027, 11, 20, 22), at(2027, 11, 20, 22, 30)),
      marathon: null,
      hearts: 0,
      stars: [0, 0, 0, 0, 0],
      first_added: null,
      rediscovered: null,
      visualizers: [{ kind: "ridge", plays: 2, secs: 300 }],
      karaoke: { plays: 1, tracks: 1, secs: 100 },
    });
    expect(kinds(thin)).toEqual(["opening", "library"]);
  });

  it("tells a night cut from the marathon as its night shift, right before it", () => {
    const from = at(2027, 12, 5, 7, 22);
    const to = at(2027, 12, 6, 12, 13);
    const r = review({ longest_night: night(at(2027, 12, 5, 18), at(2027, 12, 6, 6), from, to), marathon: run(from, to) });
    const steps = kinds(r);
    expect(steps.indexOf("marathon")).toBe(steps.indexOf("longestNight") + 1);
    const shift = nightStep(r);
    expect(shift?.kind === "longestNight" ? [shift.run, shift.runStartAt, shift.runEndAt] : null).toEqual(["marathon", from, to]);
  });

  it("skips the night when it is the marathon, or most of it", () => {
    const whole = night(at(2027, 3, 13, 21), at(2027, 3, 14, 3));
    const same = kinds(review({ longest_night: whole, marathon: run(whole.start_at, whole.end_at) }));
    expect(same).toContain("marathon");
    expect(same).not.toContain("longestNight");
    const most = night(at(2027, 3, 13, 18), at(2027, 3, 14, 6), at(2027, 3, 13, 14), at(2027, 3, 14, 6));
    expect(kinds(review({ longest_night: most, marathon: run(at(2027, 3, 13, 14), at(2027, 3, 14, 6)) }))).not.toContain("longestNight");
  });

  it("keeps a night of its own beside another day's marathon", () => {
    const step = nightStep(review());
    expect(step?.kind === "longestNight" ? step.run : null).toBe("own");
  });

  it("calls a night cut from a session shorter than a marathon part of a longer run", () => {
    const evening = night(at(2027, 6, 6, 18), at(2027, 6, 6, 19, 30), at(2027, 6, 6, 16, 30), at(2027, 6, 6, 19, 30));
    const r = review({ longest_night: evening, marathon: null });
    expect(kinds(r)).not.toContain("marathon");
    const step = nightStep(r);
    expect(step?.kind === "longestNight" ? step.run : null).toBe("longer");
  });

  it("needs two months with plays for the months step", () => {
    const one = review({ months: Array.from({ length: 12 }, (_, i) => ({ plays: i === 2 ? 40 : 0, album_id: null })) });
    expect(kinds(one)).not.toContain("months");
  });

  it("skips the decades when too few plays carry a year tag, or only one decade shows", () => {
    expect(kinds(review({ decades: twoDecades, untagged_plays: 1000 }))).not.toContain("decades");
    expect(kinds(review({ decades: [{ decade: 2020, plays: 600 }] }))).not.toContain("decades");
    expect(kinds(review({ decades: twoDecades, plays: 19 }))).not.toContain("decades");
  });

  it("skips the clock under its play count", () => {
    expect(kinds(review({ plays: 19 }))).not.toContain("clock");
    expect(kinds(review({ plays: 20 }))).toContain("clock");
  });

  it("tells Hearts and stars from stars alone, and skips it with neither", () => {
    expect(kinds(review({ hearts: 0, stars: [0, 0, 1, 0, 0] }))).toContain("hearts");
    expect(kinds(review({ hearts: 0, stars: [0, 0, 0, 0, 0] }))).not.toContain("hearts");
  });

  it("never names Off as the most watched visualizer", () => {
    const steps = storySteps(review({ visualizers: [{ kind: "off", plays: 90, secs: 9000 }, { kind: "ridge", plays: 6, secs: 60 }] }), NOW);
    const step = steps.find((s) => s.kind === "visualizer");
    expect(step && step.kind === "visualizer" ? step.visualizerKind : null).toBe("ridge");
    expect(kinds(review({ visualizers: [{ kind: "off", plays: 90, secs: 9000 }] }))).not.toContain("visualizer");
  });

  it("ends the opening's span today while the year runs, and on 31 December after it", () => {
    const opening = (now: number) => storySteps(review(), now)[0];
    const running = opening(NOW);
    expect(running.kind === "opening" ? running.to : null).toBe(NOW);
    const after = opening(at(2028, 2, 1));
    expect(after.kind === "opening" ? new Date(after.to * 1000).getMonth() : null).toBe(11);
  });
});

describe("step helpers", () => {
  it("picks the quietest month with plays, never the busiest", () => {
    expect(quietMonth([0, 5, 30, 2, 0], 2)).toBe(3);
    expect(quietMonth([0, 0, 30, 0], 2)).toBeNull();
  });

  it("counts the late share from 22:00 to 03:59", () => {
    const hours = new Array<number>(24).fill(0);
    hours[23] = 30;
    hours[2] = 10;
    hours[12] = 60;
    expect(lateShare(hours)).toBeCloseTo(0.4);
    expect(lateShare(new Array<number>(24).fill(0))).toBe(0);
  });

  it("keeps the busiest decades newest first and folds the rest", () => {
    const rows = decadeRows([
      { decade: 1970, plays: 5 },
      { decade: 2020, plays: 46 },
      { decade: 1990, plays: 8 },
      { decade: 2010, plays: 31 },
      { decade: 2000, plays: 10 },
    ]);
    expect(rows.map((r) => r.decade)).toEqual([2020, 2010, 2000, 1990, null]);
    expect(rows[0].percent).toBe(46);
    expect(rows[4].plays).toBe(5);
  });

  it("blooms in the step album's colour, the busiest month's for the months", () => {
    const steps = storySteps(review(), NOW);
    const months = steps.find((s) => s.kind === "months");
    expect(months && bloomAlbum(months)).toBe(review().months[11].album_id);
    expect(bloomAlbum(steps[0])).toBeNull();
    const top = steps.find((s) => s.kind === "topAlbum");
    expect(top && bloomAlbum(top)).toBe(1);
  });

  it("stacks the next albums filed in the year behind the first", () => {
    const albums = [
      { id: 1, created_at: at(2026, 12, 30) },
      { id: 4, created_at: at(2027, 1, 4) },
      { id: 6, created_at: at(2027, 3, 1) },
      { id: 5, created_at: at(2027, 2, 1) },
      { id: 7, created_at: at(2027, 5, 1) },
    ];
    expect(addedStack(albums, 4, 2027)).toEqual([6, 5, 4]);
    expect(addedStack([{ id: 4, created_at: at(2027, 1, 4) }], 4, 2027)).toEqual([4]);
  });
});
