// -- Test Imports --
import { describe, expect, it, vi } from "vitest";
import type { ReactElement, ReactNode } from "react";

// -- Unit Imports --
import { LyricsFoot } from "./LyricsFoot";

// -- Type Imports --
import type { LyricsSourceInfo } from "../../../types";

// The menu is forced open and the component is called as a function, so its element tree can be read.
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  useState: () => [true, vi.fn()],
  useEffect: () => undefined,
  useRef: () => ({ current: null }),
  useId: () => "id",
}));
vi.mock("../../../i18n", () => ({
  useT: () => (pick: (d: unknown) => unknown) => String(pick(new Proxy({}, { get: () => new Proxy({}, { get: (_t, k) => String(k) }) }))),
  useLocale: () => "en",
}));
vi.mock("../../common/QuietButton", () => ({ QuietButton: () => null }));

const SIDECAR: LyricsSourceInfo = { kind: "sidecar", name: "Song.lrc", lyrics: "synced", lang: null };
const TAGS: LyricsSourceInfo = { kind: "tags", name: null, lyrics: "plain", lang: "eng" };

interface Props {
  role?: string;
  children?: ReactNode;
  onClick?: () => void;
  "aria-checked"?: boolean;
  "aria-disabled"?: boolean;
}

function items(node: ReactNode, out: Props[] = []): Props[] {
  if (Array.isArray(node)) node.forEach((n) => items(n, out));
  else if (node && typeof node === "object" && "props" in node) {
    const props = (node as ReactElement<Props>).props;
    if (props.role === "menuitemradio") out.push(props);
    items(props.children, out);
  }
  return out;
}

const foot = (sourceIndex: number, onChoose = vi.fn()) => {
  const others = sourceIndex === 0 ? [TAGS] : [SIDECAR];
  const source = sourceIndex === 0 ? SIDECAR : TAGS;
  return { rows: items(LyricsFoot({ source, others, sourceIndex, onChoose })), onChoose };
};

describe("LyricsFoot menu", () => {
  it("lists the sources in precedence order with the shown one checked", () => {
    expect(foot(0).rows.map((r) => r["aria-checked"])).toEqual([true, false]);
    expect(foot(1).rows.map((r) => r["aria-checked"])).toEqual([false, true]);
  });

  it("keeps every row live", () => {
    for (const row of foot(0).rows) {
      expect(row["aria-disabled"]).toBeUndefined();
      expect(row.onClick).toBeTypeOf("function");
    }
  });

  it("picks the clicked source by its place in the order", () => {
    const { rows, onChoose } = foot(0);
    rows[1].onClick!();
    expect(onChoose).toHaveBeenCalledWith(1);
  });

  it("picks nothing when the shown source is clicked", () => {
    const { rows, onChoose } = foot(1);
    rows[1].onClick!();
    expect(onChoose).not.toHaveBeenCalled();
  });
});
