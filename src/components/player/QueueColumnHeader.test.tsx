// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import type { ReactNode } from "react";

// -- Unit Imports --
import { QueueColumnHeader } from "./QueueColumnHeader";

// -- Type Imports --
import type { LyricsShape } from "../../state/player/useLyrics";

const h = vi.hoisted(() => ({
  column: "next" as "next" | "lyrics",
  isStream: false,
  pluginName: null as string | null,
  shape: "synced" as LyricsShape,
  queue: [11, 12, 13, 14],
  queueIndex: 1,
}));

vi.mock("../../state/player/store", () => ({
  useCurrentTrackId: () => 12,
  useIsStream: () => h.isStream,
  useStreamPluginName: () => h.pluginName,
  usePlayerStore: (select: (s: unknown) => unknown) =>
    select({ queue: h.queue, status: { queue_index: h.queueIndex } }),
}));
vi.mock("../../state/preferences/store", async (orig) => ({
  ...(await orig<typeof import("../../state/preferences/store")>()),
  usePlayerColumn: () => h.column,
  useSetPlayerColumn: () => () => {},
}));
vi.mock("../../state/player/useLyrics", () => ({
  useLyrics: () => ({ shape: h.shape, view: null, doc: null }),
}));
// Exposes the label in the markup, which the real bubble only mounts on hover.
vi.mock("../common/Tooltip", () => ({
  Tooltip: ({ label, children }: { label?: string; children: ReactNode }) => (
    <span data-tip={label}>{children}</span>
  ),
}));

const render = (actions?: ReactNode) => renderToStaticMarkup(<QueueColumnHeader actions={actions} />);

/** The markup of the chip whose text starts with `label`. */
const chip = (html: string, label: string) => {
  const at = html.indexOf(`>${label}`);
  return html.slice(html.lastIndexOf("<button", at), at);
};

beforeEach(() => {
  h.column = "next";
  h.isStream = false;
  h.pluginName = null;
  h.shape = "synced";
});

describe("QueueColumnHeader", () => {
  it("shows the remembered choice with the up-next count and the column's actions", () => {
    const html = render(<button type="button">Save as playlist</button>);
    expect(chip(html, "Up next")).toContain('aria-pressed="true"');
    expect(html).toContain(">2<");
    expect(html).toContain("Save as playlist");
    h.column = "lyrics";
    expect(chip(render(), "Lyrics")).toContain('aria-pressed="true"');
  });

  it("dims Lyrics for a track with none, and keeps it live while lyrics load", () => {
    h.shape = "none";
    const html = render();
    expect(chip(html, "Lyrics")).toContain('aria-disabled="true"');
    expect(html).toContain('data-tip="No lyrics for this track"');
    h.shape = "loading";
    expect(chip(render(), "Lyrics")).not.toContain("aria-disabled");
    expect(render()).not.toContain("data-tip");
  });

  it("holds a stream on Up next with Lyrics dimmed and its reason, whatever is remembered", () => {
    h.column = "lyrics";
    h.isStream = true;
    h.pluginName = "Night Radio";
    const html = render();
    expect(chip(html, "Up next")).toContain('aria-pressed="true"');
    expect(chip(html, "Lyrics")).toContain('aria-disabled="true"');
    expect(html).toContain('data-tip="Night Radio has no lyrics file"');
    h.pluginName = "";
    expect(render()).toContain('data-tip="A stream has no lyrics file"');
  });
});
