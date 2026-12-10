// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { boxSeason, cardSeason, inviteToShow, withDismissed, withJanuaryShown } from "./inviteMachine";
import { doorDot } from "./yearInvite";

// -- Type Imports --
import type { InviteInput } from "./inviteMachine";

const LIST = [
  { year: 2026, plays: 486 },
  { year: 2027, plays: 0 },
];

/** A card decision on `now` with the quiet defaults: switch on, 486 plays in 2026, nothing recorded. */
const decide = (now: Date, over: Partial<InviteInput> = {}) =>
  inviteToShow({ now, enabled: true, invites: {}, list: LIST, blocked: false, held: null, ...over });

describe("the December card", () => {
  it("is not there on 20 December", () => {
    expect(decide(new Date(2026, 11, 20, 23, 59))).toBeNull();
  });

  it("shows from the first moment of 21 December with December copy", () => {
    expect(decide(new Date(2026, 11, 21, 0, 0))).toEqual({ year: 2026, copy: "december" });
  });

  it("keeps showing at every launch to 31 December while nothing was pressed", () => {
    expect(decide(new Date(2026, 11, 27))).toEqual({ year: 2026, copy: "december" });
    expect(decide(new Date(2026, 11, 31, 23, 59))).toEqual({ year: 2026, copy: "december" });
  });

  it("is gone once dismissed or once the year was opened", () => {
    const now = new Date(2026, 11, 22);
    expect(decide(now, { invites: withDismissed({}, 2026) })).toBeNull();
    expect(decide(now, { invites: { "2026": { opened: true } } })).toBeNull();
  });

  it("needs at least 20 plays in the year", () => {
    const now = new Date(2026, 11, 22);
    expect(decide(now, { list: [{ year: 2026, plays: 19 }] })).toBeNull();
    expect(decide(now, { list: [{ year: 2026, plays: 20 }] })).toEqual({ year: 2026, copy: "december" });
    expect(decide(now, { list: [] })).toBeNull();
  });
});

describe("the January card", () => {
  it("shows the year just ended once, with January copy", () => {
    expect(decide(new Date(2027, 0, 3))).toEqual({ year: 2026, copy: "january" });
  });

  it("shows even when December had no launch", () => {
    expect(decide(new Date(2027, 0, 1), { invites: {} })).toEqual({ year: 2026, copy: "january" });
  });

  it("is gone once it was shown in January", () => {
    const invites = withJanuaryShown({}, 2026)!;
    expect(decide(new Date(2027, 0, 20), { invites })).toBeNull();
  });

  it("is gone after a dismissal or an opening in December", () => {
    expect(decide(new Date(2027, 0, 3), { invites: withDismissed({}, 2026) })).toBeNull();
    expect(decide(new Date(2027, 0, 3), { invites: { "2026": { opened: true } } })).toBeNull();
  });

  it("reads the year just ended, not the new one", () => {
    expect(decide(new Date(2027, 0, 3), { list: [{ year: 2027, plays: 400 }] })).toBeNull();
  });
});

describe("outside the season", () => {
  it("never shows from February to 20 December", () => {
    for (const [month, day] of [[1, 1], [5, 15], [10, 30], [11, 1], [11, 20]]) {
      expect(decide(new Date(2026, month!, day!))).toBeNull();
    }
    expect(decide(new Date(2027, 1, 1))).toBeNull();
  });
});

describe("blockers and the switch", () => {
  const now = new Date(2026, 11, 24);

  it("hides while the story, a sheet or the Player shows", () => {
    expect(decide(now, { blocked: true })).toBeNull();
  });

  it("is off with the switch", () => {
    expect(decide(now, { enabled: false })).toBeNull();
  });

  it("comes back when the blocker clears", () => {
    expect(decide(now, { blocked: false })).toEqual({ year: 2026, copy: "december" });
  });
});

describe("a card already on screen", () => {
  it("stays through the January stamp it wrote itself", () => {
    const held = { year: 2026, copy: "january" as const };
    const invites = withJanuaryShown({}, 2026)!;
    expect(decide(new Date(2027, 0, 3), { invites, held })).toEqual(held);
  });

  it("leaves once answered", () => {
    const held = { year: 2026, copy: "december" as const };
    expect(decide(new Date(2026, 11, 24), { held, invites: withDismissed({}, 2026) })).toBeNull();
  });

  it("still hides while blocked and obeys the switch", () => {
    const held = { year: 2026, copy: "december" as const };
    expect(decide(new Date(2026, 11, 24), { held, blocked: true })).toBeNull();
    expect(decide(new Date(2026, 11, 24), { held, enabled: false })).toBeNull();
  });
});

describe("seasons", () => {
  it("offers the box from 1 December to 31 January", () => {
    expect(boxSeason(new Date(2026, 10, 30))).toBe(false);
    expect(boxSeason(new Date(2026, 11, 1))).toBe(true);
    expect(boxSeason(new Date(2027, 0, 31))).toBe(true);
    expect(boxSeason(new Date(2027, 1, 1))).toBe(false);
  });

  it("runs the card from 21 December to 31 January", () => {
    expect(cardSeason(new Date(2026, 11, 20))).toBe(false);
    expect(cardSeason(new Date(2026, 11, 21))).toBe(true);
    expect(cardSeason(new Date(2027, 0, 31))).toBe(true);
    expect(cardSeason(new Date(2027, 1, 1))).toBe(false);
  });
});

describe("records", () => {
  it("a dismissal leaves the door dot until the year is opened", () => {
    expect(doorDot(withDismissed({}, 2026), 2026)).toBe(true);
    expect(doorDot({ "2026": { dismissed: true, opened: true } }, 2026)).toBe(false);
  });

  it("keeps the other fields when it adds one", () => {
    const next = withDismissed({ "2026": { januaryShown: true } }, 2026);
    expect(next["2026"]).toEqual({ januaryShown: true, dismissed: true });
  });

  it("stamps January once", () => {
    expect(withJanuaryShown({ "2026": { januaryShown: true } }, 2026)).toBeNull();
  });
});
