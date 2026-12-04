/*
 * When Browse may make a sound or move a record. A snippet is only ever a guest: anything loaded in the
 * Player, paused included, or a hold on the engine keeps it silent.
 */

export interface SnippetGate {
  slide: boolean;
  snippet: boolean;
  playerEnabled: boolean;
  /** The Player's loaded track, queue length and stream, as the engine reports them. */
  trackId: number | null;
  queueLen: number;
  stream: boolean;
  /** A hold stands (Lyrics, Track Editor) or its restore is waiting. */
  holding: boolean;
  /** Our own snippet is sounding: the engine's stream flag then belongs to it. */
  ownSounding: boolean;
}

/** Whether a snippet may start now. The snippet toggle only counts while the slide is on. */
export function snippetMay(g: SnippetGate): boolean {
  if (!g.slide || !g.snippet || !g.playerEnabled || g.holding) return false;
  if (g.trackId != null || g.queueLen > 0) return false;
  return g.ownSounding || !g.stream;
}

/** Whether the record slides: the toggle is on and motion is not reduced. */
export function slideMay(g: { slide: boolean; reduced: boolean }): boolean {
  return g.slide && !g.reduced;
}
