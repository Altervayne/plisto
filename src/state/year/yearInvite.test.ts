// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { doorDot, parseInvites, withOpened } from "./yearInvite";

describe("doorDot", () => {
  it("shows once the invitation was dismissed and the year not opened", () => {
    expect(doorDot({ "2026": { dismissed: true } }, 2026)).toBe(true);
  });

  it("clears when the year is opened", () => {
    expect(doorDot({ "2026": { dismissed: true, opened: true } }, 2026)).toBe(false);
  });

  it("stays off for a year that was never dismissed or never recorded", () => {
    expect(doorDot({ "2026": { opened: false } }, 2026)).toBe(false);
    expect(doorDot({}, 2026)).toBe(false);
  });

  it("reads each year on its own", () => {
    const invites = { "2026": { dismissed: true }, "2027": { dismissed: true, opened: true } };
    expect(doorDot(invites, 2026)).toBe(true);
    expect(doorDot(invites, 2027)).toBe(false);
  });
});

describe("parseInvites", () => {
  it("reads stored records", () => {
    expect(parseInvites('{"2026":{"dismissed":true,"januaryShown":true}}')).toEqual({
      "2026": { dismissed: true, opened: false, januaryShown: true },
    });
  });

  it("reads anything malformed as no records", () => {
    expect(parseInvites(undefined)).toEqual({});
    expect(parseInvites("not json")).toEqual({});
    expect(parseInvites("[1,2]")).toEqual({});
    expect(parseInvites('{"2026":3}')).toEqual({});
  });
});

describe("withOpened", () => {
  it("marks a year opened and keeps its other fields", () => {
    expect(withOpened({ "2026": { dismissed: true } }, 2026)).toEqual({ "2026": { dismissed: true, opened: true } });
  });

  it("is null when the year was already opened", () => {
    expect(withOpened({ "2026": { opened: true } }, 2026)).toBeNull();
  });

  it("starts a record for a year with none", () => {
    expect(withOpened({}, 2027)).toEqual({ "2027": { opened: true } });
  });
});
