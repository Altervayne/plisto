// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import {
  browseSnippetSounding,
  cutBrowseSnippet,
  fadeBrowseSnippet,
  liveBrowseSnippet,
  startBrowseSnippet,
  useBrowseSnippetStore,
} from "./browseSnippet";
import { useOrganizeStore } from "../organize/store";
import { usePlayerStore } from "../player/store";
import { appLibraryHold } from "../player/appLibraryHold";
import { playerPreview, playerPreviewFade, playerPreviewStop } from "../../lib/ipc";
import { LINGER } from "../../components/collection/browse/linger/lingerTiming";
import type { AlbumTrackRow, PlayerStatus } from "../../types";

vi.mock("../../lib/ipc", async (original) => ({
  ...(await original<typeof import("../../lib/ipc")>()),
  playerPreview: vi.fn(async () => {}),
  playerPreviewFade: vi.fn(async () => {}),
  playerPreviewStop: vi.fn(async () => {}),
}));

const SWITCHES = { slide: true, snippet: true, playerEnabled: true };

const row = (track_id: number, track_no: number): AlbumTrackRow => ({
  album_id: 1,
  track_id,
  source_path: `C:/m/${track_id}.flac`,
  filename: `${track_id}.flac`,
  duration_secs: 200,
  track_no,
  disc_no: 1,
  raw_title: `Track ${track_id}`,
  raw_artist: null,
  title_override: null,
  artist_override: null,
  has_embedded_cover: null,
  missing_at: null,
  keep_own_cover: false,
  genre_ids: [],
});

const base = usePlayerStore.getState().status;

function engine(patch: Partial<PlayerStatus>): void {
  usePlayerStore.setState((s) => ({ status: { ...s.status, ...patch } }));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }));
  vi.clearAllMocks();
  usePlayerStore.setState({ status: { ...base, playing: false, track_id: null, queue_len: 0, start_seq: 3 } });
  useOrganizeStore.setState((s) => ({ org: { ...s.org, membership: [row(10, 1), row(11, 2)] } }));
});

afterEach(() => {
  cutBrowseSnippet();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("browseSnippet", () => {
  it("asks for an enveloped preview and shows the pill once it sounds", () => {
    expect(startBrowseSnippet(1, SWITCHES)).toBe(true);
    expect(playerPreview).toHaveBeenCalledWith(
      expect.any(String),
      70,
      expect.any(Number),
      { level: LINGER.level, fadeInMs: LINGER.fadeInMs, tailMs: LINGER.tailMs },
      3,
    );
    expect(useBrowseSnippetStore.getState()).toMatchObject({ active: true, view: null });
    engine({ playing: true, snippet: true });
    expect(useBrowseSnippetStore.getState().view?.title).toMatch(/^Track 1[01]$/);
    expect(liveBrowseSnippet()?.albumId).toBe(1);
  });

  it("never plays the album's last pick twice in a row", () => {
    const picked: string[] = [];
    for (let i = 0; i < 6; i++) {
      startBrowseSnippet(1, SWITCHES);
      picked.push(vi.mocked(playerPreview).mock.calls[i][0]);
      cutBrowseSnippet();
    }
    picked.slice(1).forEach((path, i) => expect(path).not.toBe(picked[i]));
  });

  it("stays silent with a playing track, a hold or a plugin takeover", () => {
    engine({ track_id: 5, playing: true });
    expect(startBrowseSnippet(1, SWITCHES)).toBe(false);
    engine({ track_id: null, playing: false, output_taken_over: true });
    expect(startBrowseSnippet(1, SWITCHES)).toBe(false);
    engine({ output_taken_over: false });
    appLibraryHold.enter("lyrics");
    expect(startBrowseSnippet(1, SWITCHES)).toBe(false);
    appLibraryHold.leave("lyrics");
    expect(playerPreview).not.toHaveBeenCalled();
  });

  it("clears at once and sends nothing when another start takes the engine", () => {
    startBrowseSnippet(1, SWITCHES);
    engine({ playing: true, snippet: true });
    engine({ track_id: 42, start_seq: 4 });
    expect(useBrowseSnippetStore.getState()).toMatchObject({ active: false, view: null });
    cutBrowseSnippet();
    expect(playerPreviewStop).not.toHaveBeenCalled();
  });

  it("stops an owned snippet on a cut", () => {
    startBrowseSnippet(1, SWITCHES);
    engine({ playing: true, snippet: true });
    cutBrowseSnippet();
    expect(playerPreviewStop).toHaveBeenCalledWith(3);
    expect(useBrowseSnippetStore.getState().active).toBe(false);
  });

  it("drops a snippet that never sounds, showing nothing", () => {
    startBrowseSnippet(1, SWITCHES);
    vi.advanceTimersByTime(LINGER.decodeFailMs);
    expect(useBrowseSnippetStore.getState()).toMatchObject({ active: false, view: null });
  });

  it("fades on Esc or blur and clears once the engine reports it stopped", () => {
    startBrowseSnippet(1, SWITCHES);
    engine({ playing: true, snippet: true });
    window.dispatchEvent(new Event("blur"));
    expect(playerPreviewFade).toHaveBeenCalledWith(LINGER.leaveFadeMs);
    expect(useBrowseSnippetStore.getState().view?.leaving).toBe(true);
    expect(browseSnippetSounding()).toBe(false);
    fadeBrowseSnippet();
    expect(playerPreviewFade).toHaveBeenCalledTimes(1);
    engine({ playing: false, snippet: false });
    expect(useBrowseSnippetStore.getState().active).toBe(false);
  });

  it("marks the snippet fading out from its end tail", () => {
    startBrowseSnippet(1, SWITCHES);
    engine({ playing: true, snippet: true });
    const length = vi.mocked(playerPreview).mock.calls[0][2] - 70;
    vi.advanceTimersByTime(length * 1000 - LINGER.tailMs - 1);
    expect(liveBrowseSnippet()?.fadingOut).toBe(false);
    vi.advanceTimersByTime(1);
    expect(liveBrowseSnippet()?.fadingOut).toBe(true);
  });

  it("never starts in a window in the background", () => {
    vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false, hasFocus: () => false }));
    expect(startBrowseSnippet(1, SWITCHES)).toBe(false);
    vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: true, hasFocus: () => true }));
    expect(startBrowseSnippet(1, SWITCHES)).toBe(false);
    expect(playerPreview).not.toHaveBeenCalled();
  });

  it("is not ours once a stream seats, and sends nothing", () => {
    startBrowseSnippet(1, SWITCHES);
    engine({ playing: true, snippet: true });
    engine({ stream: { phase: "connecting" } as PlayerStatus["stream"] });
    expect(useBrowseSnippetStore.getState().active).toBe(false);
    expect(playerPreviewStop).not.toHaveBeenCalled();
  });

  it("fades when a plugin takeover begins mid-snippet", () => {
    startBrowseSnippet(1, SWITCHES);
    engine({ playing: true, snippet: true });
    engine({ output_taken_over: true });
    expect(playerPreviewFade).toHaveBeenCalledWith(LINGER.leaveFadeMs);
    expect(useBrowseSnippetStore.getState().view?.leaving).toBe(true);
  });

  it("lets Esc take a snippet only once it is heard", () => {
    startBrowseSnippet(1, SWITCHES);
    expect(browseSnippetSounding()).toBe(false);
    engine({ playing: true, snippet: true });
    expect(browseSnippetSounding()).toBe(true);
  });

  it("plays beside a paused track, which stays current", () => {
    engine({ track_id: 5, position_secs: 42 });
    expect(startBrowseSnippet(1, SWITCHES)).toBe(true);
    engine({ snippet: true });
    expect(useBrowseSnippetStore.getState().view).not.toBeNull();
    expect(liveBrowseSnippet()?.albumId).toBe(1);
    engine({ snippet: false });
    expect(useBrowseSnippetStore.getState().active).toBe(false);
  });

  it("clears and sends nothing when a media key resumes the paused track", () => {
    engine({ track_id: 5 });
    startBrowseSnippet(1, SWITCHES);
    engine({ snippet: true });
    engine({ snippet: false, playing: true });
    expect(useBrowseSnippetStore.getState().active).toBe(false);
    cutBrowseSnippet();
    expect(playerPreviewStop).not.toHaveBeenCalled();
  });
});
