// -- Test Imports --
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// -- Unit Imports --
import { startBrowseAlbum } from "./browseStart";
import { cutBrowseSnippet, startBrowseSnippet } from "../../../state/collection/browseSnippet";
import { useOrganizeStore } from "../../../state/organize/store";
import { usePlayerStore } from "../../../state/player/store";
import { playerPlayTracks, playerPlayTracksAt, playerPreview, playerPreviewStop } from "../../../lib/ipc";
import { LINGER } from "./linger/lingerTiming";

// -- Type Imports --
import type { AlbumTrackRow, PlaybackSource, PlayerStatus } from "../../../types";

vi.mock("../../../lib/ipc", async (original) => ({
  ...(await original<typeof import("../../../lib/ipc")>()),
  playerPreview: vi.fn(async () => {}),
  playerPreviewFade: vi.fn(async () => {}),
  playerPreviewStop: vi.fn(async () => {}),
  playerPlayTracks: vi.fn(async () => {}),
  playerPlayTracksAt: vi.fn(async () => {}),
}));

const SOURCE = { kind: "album", id: 1, name: "Salt Meridian" } as unknown as PlaybackSource;
const BROWSE = { kind: "browse" };

const row = (album_id: number, track_id: number, track_no: number): AlbumTrackRow => ({
  album_id,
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

/** A snippet of album 1, heard. */
function sounding(): void {
  startBrowseSnippet(1, { slide: true, snippet: true, playerEnabled: true });
  engine({ playing: true, snippet: true });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true }));
  vi.clearAllMocks();
  usePlayerStore.setState({ status: { ...base, playing: false, track_id: null, queue_len: 0, start_seq: 3 } });
  useOrganizeStore.setState((s) => ({
    orgReady: true,
    org: { ...s.org, membership: [row(1, 11, 2), row(1, 10, 1), row(2, 20, 1)] },
  }));
});

afterEach(() => {
  cutBrowseSnippet();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("startBrowseAlbum", () => {
  it("continues an audible snippet of the album at its heard position, with the ramp", () => {
    sounding();
    const path = vi.mocked(playerPreview).mock.calls[0][0];
    const index = path.endsWith("10.flac") ? 0 : 1;
    startBrowseAlbum(1, SOURCE, performance.now() + 2000);
    expect(playerPlayTracksAt).toHaveBeenCalledWith(
      [10, 11],
      index,
      expect.any(Number),
      LINGER.continueRampMs,
      undefined,
      3,
      BROWSE,
    );
    expect(vi.mocked(playerPlayTracksAt).mock.calls[0][2]).toBeCloseTo(70 + 2, 0);
    expect(playerPreviewStop).not.toHaveBeenCalled();
    expect(playerPlayTracks).not.toHaveBeenCalled();
  });

  it("starts from track 1 with no snippet, or one of another album, and cuts the snippet", () => {
    startBrowseAlbum(1, SOURCE, performance.now());
    expect(playerPlayTracks).toHaveBeenLastCalledWith([10, 11], 0, undefined, BROWSE);
    sounding();
    startBrowseAlbum(2, SOURCE, performance.now());
    expect(playerPreviewStop).toHaveBeenCalledWith(3);
    expect(playerPlayTracks).toHaveBeenLastCalledWith([20], 0, undefined, BROWSE);
    expect(playerPlayTracksAt).not.toHaveBeenCalled();
  });

  it("starts from track 1 once the snippet has ended or entered its tail", () => {
    sounding();
    startBrowseAlbum(1, SOURCE, performance.now() + 60_000);
    expect(playerPlayTracksAt).not.toHaveBeenCalled();
    expect(playerPlayTracks).toHaveBeenLastCalledWith([10, 11], 0, undefined, BROWSE);
  });

  it("starts from track 1 when the engine started anything since the snippet, without stopping it", () => {
    sounding();
    engine({ start_seq: 4, track_id: 99 });
    startBrowseAlbum(1, SOURCE, performance.now());
    expect(playerPlayTracksAt).not.toHaveBeenCalled();
    expect(playerPreviewStop).not.toHaveBeenCalled();
    expect(playerPlayTracks).toHaveBeenLastCalledWith([10, 11], 0, undefined, BROWSE);
  });

  it("holds a start until the tracks load, and a cancel drops it", () => {
    useOrganizeStore.setState({ orgReady: false });
    const dropped = startBrowseAlbum(2, SOURCE, performance.now());
    dropped.cancel();
    startBrowseAlbum(1, SOURCE, performance.now());
    expect(playerPlayTracks).not.toHaveBeenCalled();
    useOrganizeStore.setState({ orgReady: true });
    expect(playerPlayTracks).toHaveBeenCalledTimes(1);
    expect(playerPlayTracks).toHaveBeenCalledWith([10, 11], 0, undefined, BROWSE);
  });

  it("drops a waiting start once anything else starts", () => {
    useOrganizeStore.setState({ orgReady: false });
    startBrowseAlbum(1, SOURCE, performance.now());
    engine({ start_seq: 4, track_id: 99 });
    useOrganizeStore.setState({ orgReady: true });
    expect(playerPlayTracks).not.toHaveBeenCalled();
  });

  it("continues a snippet heard beside a paused track, replacing its queue", () => {
    engine({ track_id: 5, position_secs: 42 });
    startBrowseSnippet(1, { slide: true, snippet: true, playerEnabled: true });
    engine({ snippet: true });
    startBrowseAlbum(1, SOURCE, performance.now() + 2000);
    expect(playerPlayTracksAt).toHaveBeenCalledTimes(1);
    expect(playerPreviewStop).not.toHaveBeenCalled();
  });
});
