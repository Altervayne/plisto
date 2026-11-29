// -- Test Imports --
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// -- Framework Imports --
import type { ReactNode } from "react";

// -- Unit Imports --
import { lyricsMenuEntry } from "./lyricsMenuEntry";
import { LyricsEditButton } from "../player/lyrics/LyricsEditButton";
import { LyricsEmpty } from "../player/lyrics/LyricsEmpty";
import { TrackDetail } from "../tracks/TrackDetail";
import { useFinderActions } from "../finder/useFinderActions";
import { lyricsTarget, openLyrics } from "../../state/shell/store";
import { useLyricsWorkspace } from "../../state/lyrics/workspace";
import { en } from "../../i18n/en";

// -- Type Imports --
import type { FinderActions } from "../finder/useFinderActions";
import type { FinderEntry } from "../finder/finderIndex";
import type { Translate } from "../../i18n";
import type { TrackRow } from "../../types";

// Every button the doors render, recorded with its handler and its markup so a test can press it.
const h = vi.hoisted(() => ({
  buttons: [] as Array<{ onClick?: () => void; children: unknown }>,
}));

vi.mock("../common/QuietButton", () => ({
  QuietButton: (props: { onClick?: () => void; children: unknown }) => {
    h.buttons.push(props);
    return null;
  },
}));
vi.mock("../common/IconButton", () => ({
  IconButton: (props: { onClick?: () => void; children: unknown }) => {
    h.buttons.push(props);
    return null;
  },
}));
vi.mock("../common/Tooltip", () => ({ Tooltip: ({ children }: { children: ReactNode }) => children }));
vi.mock("../common/Tooltip/Tooltip", () => ({ Tooltip: ({ children }: { children: ReactNode }) => children }));
vi.mock("../common/ScrollArea/ScrollArea", () => ({
  ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("../tracks/TrackDetailCover", () => ({ TrackDetailCover: () => null }));
vi.mock("../tracks/TrackGenres", () => ({ TrackGenres: () => null }));

const t = ((pick: (d: typeof en) => string) => pick(en)) as unknown as Translate;

/** The recorded buttons whose markup holds `label`, pressed in order. */
function press(label: string): void {
  const hit = h.buttons.find((b) => renderToStaticMarkup(<>{b.children as ReactNode}</>).includes(label));
  expect(hit, `a button reading "${label}"`).toBeDefined();
  hit!.onClick?.();
}

/** The target the last door left, or fails when none did. */
function landed(): number {
  const target = lyricsTarget();
  expect(target).not.toBeNull();
  return target!.trackId as number;
}

beforeEach(() => {
  h.buttons.length = 0;
  openLyrics(-1);
});

describe("the doors to the Lyrics workspace", () => {
  it("each request grows the sequence, so the same track lands again", () => {
    openLyrics(4);
    const first = lyricsTarget()!.seq;
    openLyrics(4);
    expect(lyricsTarget()!.seq).toBe(first + 1);
  });

  it("a chip door lands on the chip with no track", () => {
    openLyrics(null, "none");
    expect(lyricsTarget()).toMatchObject({ trackId: null, filter: "none" });
    expect(useLyricsWorkspace.getState()).toMatchObject({ filter: "none", selectedId: null });
  });

  it("the track and album row menus carry Edit lyrics, landing on their track", () => {
    const entry = lyricsMenuEntry(t, 41);
    expect("label" in entry && entry.label).toBe("Edit lyrics...");
    if (!("onSelect" in entry)) throw new Error("a menu item");
    entry.onSelect();
    expect(landed()).toBe(41);
  });

  it("the track detail's Edit lyrics button lands on its track", () => {
    const track = { id: 52, ext: "flac", filename: "a.flac" } as TrackRow;
    renderToStaticMarkup(<TrackDetail track={track} onClose={() => {}} />);
    press("Edit lyrics...");
    expect(landed()).toBe(52);
  });

  it("the finder's action lands on a track entry, and on nothing else", () => {
    let actions: FinderActions | null = null;
    function Probe() {
      actions = useFinderActions({
        go: () => {},
        openAlbum: () => {},
        openSingle: () => {},
        openPlaylist: () => {},
        openPlugin: () => {},
      });
      return null;
    }
    renderToStaticMarkup(<Probe />);
    const track = { kind: "track", id: 63 } as FinderEntry;
    actions!.editLyrics({ kind: "album", id: 9 } as FinderEntry);
    expect(lyricsTarget()!.trackId).toBe(-1);
    actions!.editLyrics(track);
    expect(landed()).toBe(63);
  });

  it("the Player column's pencil lands on the playing track", () => {
    renderToStaticMarkup(<LyricsEditButton trackId={74} />);
    h.buttons[0].onClick?.();
    expect(landed()).toBe(74);
  });

  it("the Player's Add lyrics lands on its track, and a file opened from outside has no door", () => {
    renderToStaticMarkup(<LyricsEmpty trackId={85} />);
    press("Add lyrics");
    expect(landed()).toBe(85);

    h.buttons.length = 0;
    const html = renderToStaticMarkup(<LyricsEmpty trackId={-3} />);
    expect(h.buttons).toHaveLength(0);
    expect(html).toContain("read-only");
  });
});
