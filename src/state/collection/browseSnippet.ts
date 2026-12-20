/*
 * The Browse snippet's one voice. It lives outside React so it follows the engine rather than a render:
 * it picks a track, asks for an enveloped preview, and reads every player status to know whether the
 * snippet still owns the engine. Only an owned snippet is ever stopped from here; one that a media key,
 * a Play elsewhere or its own end took over clears at once and sends nothing that could cut the
 * newcomer. The preview and every stop carry the start count the request saw, so the engine itself
 * drops one that lost a race with a newer start. A snippet that never sounds (a file that will not
 * open) is dropped in silence; leaving the window or a plugin takeover fades it, and a window in the
 * background never starts one. A paused track stays the engine's current track while the snippet plays,
 * so whether the snippet sounds is read from the status's snippet flag, never from the track.
 */

// -- Library Imports --
import { create } from "zustand";

// -- State Imports --
import { useOrganizeStore } from "../organize/store";
import { usePlayerStore } from "../player/store";
import { appLibraryHold } from "../player/appLibraryHold";

// -- IPC Imports --
import { playerPreview, playerPreviewFade, playerPreviewStop } from "../../lib/ipc";

// -- Utils Imports --
import { compareMemberOrder } from "../../components/albums/albumLayout";
import { LINGER } from "../../components/collection/browse/linger/lingerTiming";
import { pickSnippet } from "../../components/collection/browse/linger/snippetPick";
import { needleMay, snippetMay } from "../../components/collection/browse/linger/silencePolicy";
import { needleSpan } from "../../components/collection/browse/needle/needleMath";
import { snippetOwned } from "../../components/collection/browse/linger/snippetOwned";

// -- Type Imports --
import type { LiveSnippet } from "../../components/collection/browse/linger/decideStart";
import type { SnippetRequest } from "../../components/collection/browse/linger/snippetOwned";
import type { AlbumTrackRow, PlayerStatus } from "../../types";

/** What the listening pill shows while a snippet sounds. */
export interface SnippetView {
  albumId: number;
  token: number;
  title: string;
  /** The track's place on its disc, null for a one-track record. */
  number: number | null;
  startSecs: number;
  lengthSecs: number;
  /** Fading out: the shelf moved, Esc, or the window lost focus. */
  leaving: boolean;
}

interface VoiceState {
  /** A snippet was asked for and has not ended yet, sounding or not. */
  active: boolean;
  /** Set once the snippet is heard. */
  view: SnippetView | null;
}

export const useBrowseSnippetStore = create<VoiceState>(() => ({ active: false, view: null }));

interface Voice extends SnippetRequest {
  albumId: number;
  trackId: number;
  startSecs: number;
  lengthSecs: number;
  view: SnippetView;
  heardAt: number | null;
  /** Past the start of the end tail. */
  tail: boolean;
}

/** The switches the caller reads in React. */
export interface SnippetSwitches {
  slide: boolean;
  snippet: boolean;
  playerEnabled: boolean;
}

// Slack past a fade or the snippet's end before the voice clears without a status saying so.
const SETTLE_MS = 400;

let latest = 0;
let voice: Voice | null = null;
let timers: ReturnType<typeof setTimeout>[] = [];
let unwatch: (() => void) | null = null;
// The last track picked per album, so the next linger on it plays another.
const lastPick = new Map<number, number>();

const later = (ms: number, run: () => void) => {
  timers.push(setTimeout(run, ms));
};

const onBlur = () => fadeBrowseSnippet();
const onVisibility = () => {
  if (document.hidden) fadeBrowseSnippet();
};

// Drops the voice's timers, watch and listeners, leaving the store as it is.
function reset(): void {
  timers.forEach(clearTimeout);
  timers = [];
  unwatch?.();
  unwatch = null;
  if (typeof window !== "undefined") {
    window.removeEventListener("blur", onBlur);
    document.removeEventListener("visibilitychange", onVisibility);
  }
  voice = null;
}

function clear(): void {
  reset();
  useBrowseSnippetStore.setState({ active: false, view: null });
}

function owned(v: Voice, status: PlayerStatus): boolean {
  return snippetOwned(v, v.token, {
    latest,
    startSeq: status.start_seq,
    trackId: status.track_id,
    playing: status.playing,
    stream: status.stream != null,
  });
}

// Stops the snippet on the engine, which ignores it once anything else has started.
function stopOwned(v: Voice): void {
  if (owned(v, usePlayerStore.getState().status)) void playerPreviewStop(v.startSeq).catch(() => {});
}

function heard(v: Voice): void {
  v.heardAt = performance.now();
  useBrowseSnippetStore.setState({ view: v.view });
  const lengthMs = v.lengthSecs * 1000;
  later(Math.max(0, lengthMs - LINGER.tailMs), () => {
    v.tail = true;
  });
  later(lengthMs + SETTLE_MS, () => {
    if (voice === v) clear();
  });
}

function follow(status: PlayerStatus): void {
  const v = voice;
  if (!v) return;
  if (!owned(v, status)) {
    clear();
    return;
  }
  if (v.heardAt == null) {
    if (status.snippet) heard(v);
  } else if (!status.snippet) {
    clear();
    return;
  }
  if (status.output_taken_over) fadeBrowseSnippet();
}

/** The album's tracks in play order. */
function albumTracks(albumId: number): AlbumTrackRow[] {
  return useOrganizeStore
    .getState()
    .org.membership.filter((r) => r.album_id === albumId)
    .sort(compareMemberOrder);
}

/** The track's place on its disc, as the track list numbers it. */
function discPosition(tracks: readonly AlbumTrackRow[], index: number): number {
  const disc = tracks[index].disc_no;
  return tracks.slice(0, index).filter((t) => t.disc_no === disc).length + 1;
}

/** The silence rules' view of the engine now. */
function engineGate(status: PlayerStatus) {
  return {
    trackId: status.track_id,
    playing: status.playing,
    stream: status.stream != null,
    holding: appLibraryHold.holding(),
    takeover: status.output_taken_over,
    ownSounding: voice != null,
  };
}

/** Asks the engine for a snippet of the album's track at `index`, replacing any voice still here. */
function begin(
  albumId: number,
  tracks: readonly AlbumTrackRow[],
  index: number,
  startSecs: number,
  lengthSecs: number,
  status: PlayerStatus,
): void {
  // A voice still here is replaced: the engine's new preview takes its place.
  reset();
  const row = tracks[index];
  const token = ++latest;
  const v: Voice = {
    token,
    startSeq: status.start_seq,
    albumId,
    trackId: row.track_id,
    startSecs,
    lengthSecs,
    heardAt: null,
    tail: false,
    view: {
      albumId,
      token,
      title: row.title_override ?? row.raw_title ?? row.filename,
      number: tracks.length > 1 ? discPosition(tracks, index) : null,
      startSecs,
      lengthSecs,
      leaving: false,
    },
  };
  voice = v;
  useBrowseSnippetStore.setState({ active: true, view: null });
  unwatch = usePlayerStore.subscribe((s) => follow(s.status));
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisibility);
  later(LINGER.decodeFailMs, () => {
    if (voice !== v || v.heardAt != null) return;
    stopOwned(v);
    clear();
  });
  const envelope = { level: LINGER.level, fadeInMs: LINGER.fadeInMs, tailMs: LINGER.tailMs };
  void playerPreview(row.source_path, startSecs, startSecs + lengthSecs, envelope, status.start_seq).catch(() => {
    if (voice === v) clear();
  });
}

/**
 * Starts a snippet of `albumId` when the silence rules allow one and a track can play. Returns false
 * when nothing was asked of the engine.
 */
export function startBrowseSnippet(albumId: number, switches: SnippetSwitches): boolean {
  if (document.hidden || !document.hasFocus()) return false;
  const { status } = usePlayerStore.getState();
  if (!snippetMay({ ...switches, ...engineGate(status) })) return false;
  const tracks = albumTracks(albumId);
  const pick = pickSnippet(tracks, lastPick.get(albumId) ?? null, Math.random);
  if (!pick) return false;
  lastPick.set(albumId, pick.trackId);
  begin(albumId, tracks, pick.index, pick.startSecs, pick.lengthSecs, status);
  return true;
}

/**
 * Starts a snippet of one track of `albumId` from `startSecs`: the needle drop. The snippet toggle does
 * not count; every other silence rule does. Returns false when nothing was asked of the engine.
 */
export function startBrowseSnippetAt(
  albumId: number,
  trackId: number,
  startSecs: number,
  switches: Omit<SnippetSwitches, "snippet">,
): boolean {
  if (document.hidden || !document.hasFocus()) return false;
  const { status } = usePlayerStore.getState();
  if (!needleMay({ ...switches, ...engineGate(status) })) return false;
  const tracks = albumTracks(albumId);
  const index = tracks.findIndex((t) => t.track_id === trackId);
  if (index < 0 || tracks[index].missing_at != null || tracks[index].source_path === "") return false;
  const span = needleSpan(startSecs, tracks[index].duration_secs, Math.random);
  begin(albumId, tracks, index, span.startSecs, span.lengthSecs, status);
  return true;
}

/** Fades the snippet out. The engine's fade leaves anything but a snippet alone. */
export function fadeBrowseSnippet(): void {
  const v = voice;
  if (!v || v.view.leaving) return;
  v.view = { ...v.view, leaving: true };
  if (v.heardAt != null) useBrowseSnippetStore.setState({ view: v.view });
  void playerPreviewFade(LINGER.leaveFadeMs).catch(() => {});
  later(LINGER.leaveFadeMs + SETTLE_MS, () => {
    if (voice === v) clear();
  });
}

/** Stops the snippet at once, sending a stop only while it still owns the engine. */
export function cutBrowseSnippet(): void {
  const v = voice;
  if (!v) return;
  stopOwned(v);
  clear();
}

/** Whether a snippet is heard and not already fading: what Esc stops. */
export function browseSnippetSounding(): boolean {
  return voice != null && voice.heardAt != null && !voice.view.leaving;
}

/**
 * The heard snippet, for a Play that continues it; null before it sounds, once it is gone, or once the
 * engine has started anything since its request, so a continue never resumes a snippet the engine dropped.
 */
export function liveBrowseSnippet(): (LiveSnippet & { startSeq: number }) | null {
  const v = voice;
  if (!v || v.heardAt == null || !owned(v, usePlayerStore.getState().status)) return null;
  return {
    albumId: v.albumId,
    trackId: v.trackId,
    startSecs: v.startSecs,
    startedAt: v.heardAt,
    startSeq: v.startSeq,
    lengthSecs: v.lengthSecs,
    fadingOut: v.tail || v.view.leaving,
  };
}
