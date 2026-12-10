// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { gapMonths, hasPlays, listenedOf, notesOf, pageState, playTheYear, reviewPage, sinceLine } from "./reviewModel";
import { at, noPlays, review } from "./reviewFixtures";

const NOW = at(2027, 12, 10);
const kinds = (r: ReturnType<typeof review>) => notesOf(r, pageState(r), NOW).map((n) => n.kind);

describe("pageState", () => {
  it("is none for a year with no plays, even after a reset", () => {
    expect(pageState(noPlays())).toBe("none");
    expect(pageState({ ...noPlays(), since: { kind: "reset", at: at(2027, 3, 3) } })).toBe("none");
  });

  it("is full for a whole year of plays", () => {
    expect(pageState(review())).toBe("full");
  });

  it("is first when the log began inside the year", () => {
    expect(pageState(review({ since: { kind: "first", at: at(2027, 9, 12) } }))).toBe("first");
  });

  it("is reset after a whole-log reset, which outranks a first year", () => {
    expect(pageState(review({ since: { kind: "reset", at: at(2027, 3, 3) } }))).toBe("reset");
  });

  it("is thin below the thin cut-off in a year that is otherwise whole", () => {
    expect(pageState(review({ plays: 37 }))).toBe("thin");
    expect(pageState(review({ plays: 100 }))).toBe("full");
  });

  it("lets a first year stay first however few plays it has", () => {
    expect(pageState(review({ plays: 37, since: { kind: "first", at: at(2027, 11, 18) } }))).toBe("first");
  });
});

describe("sinceLine", () => {
  it("is absent when the count starts with the year", () => {
    expect(sinceLine(review())).toBeNull();
  });

  it("names the first play for a first year and the reset for a reset one", () => {
    expect(sinceLine(review({ since: { kind: "first", at: 5 } }))).toEqual({ kind: "first", at: 5 });
    expect(sinceLine(review({ since: { kind: "reset", at: 9 } }))).toEqual({ kind: "reset", at: 9 });
  });

  it("is absent with no plays, whatever the log says", () => {
    expect(sinceLine({ ...noPlays(), since: { kind: "first", at: 5 } })).toBeNull();
  });
});

describe("listenedOf", () => {
  it("rounds to hours from an hour up and minutes under it", () => {
    expect(listenedOf(review({ listened_secs: 71 * 3600 + 600 }))).toEqual({ unit: "hours", n: 71, exact: false });
    expect(listenedOf(review({ listened_secs: 40 * 60, listened_exact: true }))).toEqual({
      unit: "minutes",
      n: 40,
      exact: true,
    });
  });

  it("is null when nothing was heard", () => {
    expect(listenedOf(noPlays())).toBeNull();
  });
});

describe("notesOf", () => {
  it("lists every note of a full year in order", () => {
    expect(kinds(review())).toEqual([
      "topAlbum",
      "onRepeat",
      "longestNight",
      "marathon",
      "firstAdded",
      "rediscovered",
      "visualizer",
      "karaoke",
    ]);
  });

  it("adds the first play and the waiting Rediscovered row to a first year", () => {
    const first = review({ since: { kind: "first", at: at(2027, 9, 12) }, rediscovered: null });
    const list = notesOf(first, "first", NOW);
    expect(list[0]?.kind).toBe("firstPlay");
    expect(list.map((n) => n.kind)).toContain("rediscoveredLater");
    expect(list.map((n) => n.kind)).not.toContain("rediscovered");
  });

  it("states how long Plisto has known the plays in the waiting row", () => {
    const first = review({ since: { kind: "first", at: at(2027, 9, 12) }, rediscovered: null });
    const later = notesOf(first, "first", NOW).find((n) => n.kind === "rediscoveredLater");
    expect(later).toEqual({ kind: "rediscoveredLater", knownMonths: 3 });
  });

  it("skips Rediscovered quietly in a year that is not a first one", () => {
    expect(kinds(review({ rediscovered: null }))).not.toContain("rediscoveredLater");
  });

  it("skips a note whose data is empty or below its cut-off", () => {
    const thin = review({
      top_album: { album_id: 1, plays: 4, members: 9, members_played: 3, min_member_plays: 0 },
      on_repeat: { track_id: 8, album_id: 2, plays: 3, best_day: { year: 2027, month: 4, day: 3 }, best_day_plays: 2 },
      longest_night: {
        start_at: at(2027, 3, 13, 22),
        end_at: at(2027, 3, 13, 22, 30),
        tracks: 8,
        album_id: 3,
        estimated: true,
        session_start_at: at(2027, 3, 13, 22),
        session_end_at: at(2027, 3, 13, 22, 30),
        clipped: false,
      },
      marathon: null,
      first_added: null,
      rediscovered: null,
      visualizers: [{ kind: "ridge", plays: 2, secs: 100 }],
      karaoke: { plays: 1, tracks: 1, secs: 100 },
    });
    expect(kinds(thin)).toEqual([]);
  });

  it("leaves a year with no plays with no notes", () => {
    expect(kinds(noPlays())).toEqual([]);
  });

  it("names the most watched visualizer by time and drops a stored Off", () => {
    const seen = review({
      visualizers: [
        { kind: "off", plays: 90, secs: 90000 },
        { kind: "ridge", plays: 12, secs: 600 },
      ],
    });
    const note = notesOf(seen, "full", NOW).find((n) => n.kind === "visualizer");
    expect(note).toMatchObject({ visualizerKind: "ridge", plays: 12 });
  });

  it("carries the karaoke figure", () => {
    const note = notesOf(review(), "full", NOW).find((n) => n.kind === "karaoke");
    expect(note).toEqual({ kind: "karaoke", plays: 12, tracks: 9, secs: 2000 });
  });
});

describe("gapMonths", () => {
  it("rounds to whole months and never reads under one", () => {
    expect(gapMonths(at(2026, 6, 2), at(2027, 8, 2))).toBe(14);
    expect(gapMonths(at(2027, 1, 1), at(2027, 1, 3))).toBe(1);
  });
});

describe("reviewPage", () => {
  it("gathers state, since, months and notes", () => {
    const page = reviewPage(review({ since: { kind: "reset", at: at(2027, 3, 3) } }), NOW);
    expect(page.state).toBe("reset");
    expect(page.since?.kind).toBe("reset");
    expect(page.months).toHaveLength(12);
    expect(page.notes.length).toBeGreaterThan(0);
    expect(hasPlays(page)).toBe(true);
  });

  it("has live buttons only with plays", () => {
    expect(hasPlays(reviewPage(noPlays(), NOW))).toBe(false);
  });
});

describe("playTheYear", () => {
  it("queues the most played tracks in order", () => {
    expect(playTheYear(review())).toEqual([8, 9]);
  });
});
