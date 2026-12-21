/*
 * The life of Shatter's broken wall: it builds the wall a few steps a frame behind the one on screen, dissolves the
 * new one in when it is ready, opens it with the music, and sends each blow out from the panel as a shock. A wall is
 * due when the stage, the theme, the working rects, the cover or the track change, and only once they hold still.
 */

// -- Local Imports --
import { openness, runShocks, sendShock, stepSlabs } from "./slabs";
import { buildBroken, drawBroken, rimPoint } from "./wall";
import { offscreen, rng } from "../shared/concrete";

// -- Type Imports --
import type { Shock } from "./slabs";
import type { Wall, WallSpec } from "./wall";
import type { Frame } from "../kit";
import type { Ctx2D, Dust, Follower, Scratch } from "../shared/concrete";
import type { CoverGrid } from "../shared/coverPlay";

// Frames a changed key must hold before a wall is built for it, the build steps a frame takes, and the dissolve in
// seconds. The steps are counted and not timed, so a wall is ready on the same frame on every machine and every run.
const HOLD = 3;
const STEPS = 2;
const FADE = 0.7;

export interface BrokenStage {
  /** Follows the frame: builds, opens and rings the wall. `key` names the wall that is due, `cast` is the bare one. */
  step: (f: Frame, fol: Follower, spec: WallSpec, key: string, cover: object, cells: () => CoverGrid, cast: OffscreenCanvas, dusts: Dust) => void;
  /** A blow of weight `amp` landed at (x, y). */
  blow: (x: number, y: number, amp: number) => void;
  draw: (c: Ctx2D, cast: OffscreenCanvas, w: number, h: number) => void;
  dispose: () => void;
}

export function createBrokenStage(scratch: Scratch, ctx: Ctx2D): BrokenStage {
  let wall: Wall | null = null;
  let job: Generator<void, Wall> | null = null;
  let shownKey = "";
  let shownCover: object | null = null;
  let dueKey = "";
  let dueCover: object | null = null;
  let held = 0;
  let ghost: OffscreenCanvas | null = null;
  let fade = 0;
  let jolts = 0;
  let shocks: Shock[] = [];

  const swap = (next: Wall, cast: OffscreenCanvas, still: boolean) => {
    const same = wall && wall.st.w === next.st.w && wall.st.h === next.st.h;
    if (still || (wall && !same)) fade = 0;
    else {
      const [cv, c] = offscreen(scratch, next.st.w, next.st.h, next.st.dpr);
      if (wall) drawBroken(c, wall);
      else c.drawImage(cast, 0, 0, next.st.w, next.st.h);
      ghost = cv;
      fade = 1;
    }
    wall = next;
    shocks = [];
  };

  return {
    step(f, fol, spec, key, cover, cells, cast, dusts) {
      if (key !== dueKey || cover !== dueCover) {
        dueKey = key;
        dueCover = cover;
        held = 0;
        job = null;
      }
      let snap = f.still;
      if (key !== shownKey || cover !== shownCover) {
        if (!job && (f.still || !wall || held++ >= HOLD)) job = buildBroken(scratch, ctx, spec, cast, cells());
        if (job) {
          let left = STEPS;
          do {
            const q = job.next();
            if (!q.done) continue;
            swap(q.value, cast, f.still);
            job = null;
            shownKey = key;
            shownCover = cover;
            snap = true;
          } while (job && (f.still || --left > 0));
        }
      }
      if (!wall) return;
      fade = Math.max(0, fade - f.dt / FADE);
      if (!fade) ghost = null;
      const s = wall.st.s;
      stepSlabs(wall.slabs, fol, openness(fol.loud, f.progress), f.dt, snap);
      for (const { slab, k } of runShocks(wall.slabs, shocks, f.dt, s)) {
        if (k < 0.12 || slab.held) continue;
        // Dust leaves the seams as the shock passes.
        const r = rng(++jolts * 613 + 7);
        for (let i = 0; i < 2 + 6 * k; i++) {
          const [x, y] = rimPoint(slab, s, r());
          dusts.add(x, y, (r() - 0.5) * 60, -14 - 40 * r(), 0.7 + r() * 0.6, 0.7 + 1.4 * r());
        }
      }
    },
    blow(x, y, amp) {
      sendShock(shocks, x, y, amp);
    },
    draw(c, cast, w, h) {
      if (!wall || wall.st.w !== w || wall.st.h !== h) {
        c.drawImage(cast, 0, 0, w, h);
        return;
      }
      drawBroken(c, wall);
      if (ghost && fade > 0) {
        c.globalAlpha = fade * fade * (3 - 2 * fade);
        c.drawImage(ghost, 0, 0, w, h);
        c.globalAlpha = 1;
      }
    },
    dispose() {
      wall = null;
      ghost = null;
      job = null;
    },
  };
}
