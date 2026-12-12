/*
 * The parts the dot-lattice Classic scenes add to the line scenes' kit: the cover colours with their hues kept, the
 * solid things a scene's dots treat as objects, and the two keys of a scene that builds up. `layoutKey` changes when
 * the scene must start a new picture; `solidsKey` changes when only the solid things moved, as on a new title, so
 * the scene moves them in place and carries on. A new picture dissolves in over the old one for `GHOST_SECS`, through
 * the shared dissolve.
 */

// -- Local Imports --
import { clamp, grow } from "./lines";

// -- Type Imports --
import type { Room } from "./lines";
import type { MockRgb, MockStage } from "./mockStage";
import type { VisRect } from "../../../../../visRuntime/protocol";

/** Seconds the last picture of a scene that starts over takes to fade out over the new one. */
export const GHOST_SECS = 0.7;

/**
 * The three cover colours with their hues kept: each scaled to a brightness that burns on the dark ground or prints
 * on the light one, where `inks` lifts toward white.
 */
export function hues(palette: readonly MockRgb[], light: boolean, dark = 170, lit = 92, sat = 1.4): MockRgb[] {
  return palette.map((c) => {
    const l = Math.max(1, c[0] * 0.3 + c[1] * 0.59 + c[2] * 0.11);
    const k = (light ? Math.min(l, lit) : Math.max(l, dark)) / l;
    const s = c.map((v) => clamp((l + (v - l) * sat) * k, 0, 255));
    return [s[0], s[1], s[2]];
  });
}

/**
 * The rects a scene treats as solid objects: the centered cover, the corner tile and every block of words, each
 * grown by a margin so nothing touches the letters.
 */
export function solids(L: Room, mx = 10, my = 7): VisRect[] {
  const out: VisRect[] = [];
  if (L.center) out.push(grow([L.cover.x, L.cover.y, L.cover.w, L.cover.h], 3));
  else out.push(grow(L.tile, 5));
  for (const r of L.hush) out.push(grow(r, mx, my));
  return out;
}

const rectKey = (a: VisRect | null) => (a ? a.map(Math.round).join(",") : "-");

/**
 * What a scene that builds up is laid out on: the stage, the place and how many blocks of words there are. Where the
 * cover and the words sit is left out, so a new title is not a new layout.
 */
export function layoutKey(st: MockStage): string {
  const g = st.geo;
  return [st.w, st.h, st.dpr, st.layout, g.place, g.floor == null ? "-" : Math.round(g.floor), rectKey(g.mask), g.hush.length].join("|");
}

/** Where the solid things sit: the cover, the tile and each block of words. */
export function solidsKey(st: MockStage): string {
  const g = st.geo;
  return [rectKey(g.cover), rectKey(g.tile), g.hush.map(rectKey).join(";")].join("|");
}
