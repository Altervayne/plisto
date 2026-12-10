// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { GROUP_BY_LABEL, groupLabelText, monthShort } from "./groupLabelText";
import { createT } from "../../../i18n";

const en = createT("en");
const fr = createT("fr");

describe("month group labels", () => {
  it("names a month short, in the active language", () => {
    expect(groupLabelText({ kind: "month", month: 3 }, en, 2027)).toBe("Mar");
    expect(groupLabelText({ kind: "month", month: 12 }, fr, 2027)).toBe("déc.");
    expect(monthShort(1, en)).toBe("Jan");
  });

  it("names the no-month bucket and the grouping itself", () => {
    expect(groupLabelText({ kind: "noMonth" }, en, 2027)).toBe("No month");
    expect(en(GROUP_BY_LABEL.month)).toBe("Month of most plays");
  });
});
