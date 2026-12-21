/*
 * When Browse may make a sound or move a record. A snippet is only ever a guest: a playing track, a
 * stream, a hold on the engine or a plugin takeover keeps it silent. A paused track does not: the engine
 * keeps it current and paused while the snippet plays. A stopped queue has nothing loaded.
 */

export interface SnippetGate {
  slide: boolean;
  snippet: boolean;
  playerEnabled: boolean;
  /** The Player's seated track, whether it plays, and its stream, as the engine reports them. */
  trackId: number | null;
  playing: boolean;
  stream: boolean;
  /** A hold stands (Lyrics, Track Editor) or its restore is waiting. */
  holding: boolean;
  /** A plugin holds the output takeover, which a snippet would play through. */
  takeover: boolean;
  /** Our own snippet is sounding: the engine's stream flag then belongs to it. */
  ownSounding: boolean;
}

/** Whether a snippet may start now. The snippet toggle only counts while the slide is on. */
export function snippetMay(g: SnippetGate): boolean {
  if (!g.slide || !g.snippet || !g.playerEnabled || g.holding || g.takeover) return false;
  if (g.trackId != null && g.playing) return false;
  return g.ownSounding || !g.stream;
}

/** Whether a needle drop may sound now: the snippet rules without the snippet toggle. */
export function needleMay(g: Omit<SnippetGate, "snippet">): boolean {
  return snippetMay({ ...g, snippet: true });
}

/**
 * Whether the engine is free for a needle drop to be heard: no playing track, stream or takeover.
 * What the needle shows itself for; the drop itself still asks the full rules.
 */
export function needleEngineFree(g: Pick<SnippetGate, "trackId" | "playing" | "stream" | "takeover">): boolean {
  return !(g.trackId != null && g.playing) && !g.stream && !g.takeover;
}

/** Whether the record slides: the toggle is on and motion is not reduced. */
export function slideMay(g: { slide: boolean; reduced: boolean }): boolean {
  return g.slide && !g.reduced;
}
