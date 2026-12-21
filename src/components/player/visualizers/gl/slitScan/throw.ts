/*
 * How the film is thrown across the stage: two planes meeting in a vanishing line that runs through the tile. The
 * line follows the words, so the words stand in the far dark where the planes meet, and the film rushes away from
 * them: words over or under the tile give two walls, words beside it a floor and a ceiling.
 */

// -- Type Imports --
import type { Home } from "../shared/coverPlay";
import type { MockGeo } from "../shared/mockStage";

export interface Throw {
  // 0: the film runs left and right, its lanes are cover rows. 1: up and down, its lanes are cover columns.
  axis: 0 | 1;
  // The tile's half size along the film's run, and along the vanishing line.
  run: number;
  line: number;
  // The widest the film gets on the stage, against its width at the tile's edge.
  grow: number;
  // How the cuts bow round the tile: over how many tile halves, then for walls how near the vanishing line the film
  // starts, and for a floor how much film lies between the horizon and the tile's edge.
  bow: [number, number];
  // Lanes across the tile's width of film.
  lanes: number;
}

// Under this share of the stage a tile counts as a small one in the corner.
const SMALL = 0.22;
// A lane's width in css px at the stage's far edge.
const LANE = 6.5;

export function throwFilm(geo: Pick<MockGeo, "hush">, hm: Home, w: number, h: number): Throw {
  let off = 0;
  for (const r of geo.hush) {
    const dx = Math.abs(r[0] + r[2] / 2 - hm.cx) / hm.w;
    const dy = Math.abs(r[1] + r[3] / 2 - hm.cy) / hm.h;
    off += (dx > dy ? 1 : -1) * r[2] * r[3];
  }
  const corner = hm.w < w * SMALL;
  const axis = corner || off > 0 ? 1 : 0;
  const run = (axis ? hm.h : hm.w) / 2;
  const line = (axis ? hm.w : hm.h) / 2;
  const at = axis ? hm.cy : hm.cx;
  const far = Math.max(at, (axis ? h : w) - at);
  const grow = far / run;
  return { axis, run, line, grow, bow: axis ? [corner ? 9 : 3, 0.25] : [2, 0.42], lanes: Math.round((line * 2 * grow) / LANE) };
}
