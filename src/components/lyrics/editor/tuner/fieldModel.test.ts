// -- Test Imports --
import { describe, expect, it } from "vitest";

// -- Unit Imports --
import { arrowStep, fieldKeyAction, fieldText, readTyped, signedSeconds } from "./fieldModel";

const key = (k: string, mods: Partial<Record<"shiftKey" | "ctrlKey" | "metaKey" | "altKey", boolean>> = {}) => ({
  key: k,
  shiftKey: false,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...mods,
});

describe("arrowStep", () => {
  it("steps 10 ms, 100 ms with Shift and 1 s with Ctrl", () => {
    expect(arrowStep(key("ArrowUp"), "vertical")).toBe(10);
    expect(arrowStep(key("ArrowDown"), "vertical")).toBe(-10);
    expect(arrowStep(key("ArrowUp", { shiftKey: true }), "vertical")).toBe(100);
    expect(arrowStep(key("ArrowDown", { ctrlKey: true }), "vertical")).toBe(-1000);
    expect(arrowStep(key("ArrowDown", { metaKey: true }), "vertical")).toBe(-1000);
  });

  it("reads Left and Right on a handle", () => {
    expect(arrowStep(key("ArrowRight"), "horizontal")).toBe(10);
    expect(arrowStep(key("ArrowLeft", { shiftKey: true }), "horizontal")).toBe(-100);
  });

  it("ignores the other axis, other keys and Alt", () => {
    expect(arrowStep(key("ArrowLeft"), "vertical")).toBeNull();
    expect(arrowStep(key("ArrowUp"), "horizontal")).toBeNull();
    expect(arrowStep(key("a"), "vertical")).toBeNull();
    expect(arrowStep(key("ArrowUp", { altKey: true }), "vertical")).toBeNull();
  });
});

describe("fieldText", () => {
  it("shows play time and nothing for no stamp", () => {
    expect(fieldText(43550, 0)).toBe("00:43.55");
    expect(fieldText(43550, 500)).toBe("00:43.05");
    expect(fieldText(null, 0)).toBe("");
  });
});

describe("readTyped", () => {
  it("tells blank, bad and a time apart", () => {
    expect(readTyped("  ")).toEqual({ kind: "blank" });
    expect(readTyped("43,4")).toEqual({ kind: "time", playMs: 43400 });
    expect(readTyped("0:43.55")).toEqual({ kind: "time", playMs: 43550 });
    expect(readTyped("43.4x")).toEqual({ kind: "bad" });
    expect(readTyped("1:75")).toEqual({ kind: "bad" });
  });
});

describe("fieldKeyAction", () => {
  it("applies on Enter, reverts on Escape", () => {
    expect(fieldKeyAction("Enter", false, false)).toBe("apply");
    expect(fieldKeyAction("Escape", false, true)).toBe("revert");
  });

  it("leaves on Tab from the last field only", () => {
    expect(fieldKeyAction("Tab", false, true)).toBe("leave");
    expect(fieldKeyAction("Tab", false, false)).toBeNull();
    expect(fieldKeyAction("Tab", true, true)).toBeNull();
    expect(fieldKeyAction("a", false, true)).toBeNull();
  });
});

describe("signedSeconds", () => {
  it("signs and keeps two decimals", () => {
    expect(signedSeconds(10, "en")).toBe("+0.01 s");
    expect(signedSeconds(-100, "en")).toBe("-0.10 s");
    expect(signedSeconds(1000, "en")).toBe("+1.00 s");
  });
});
