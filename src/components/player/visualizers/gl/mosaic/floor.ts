/*
 * Mosaic's floor as the scene holds it: plans, draws the bed and lays the stones whenever the stage, the theme or the
 * cover changes, a few milliseconds a frame, and follows the music between times. A changed stage must hold for a few
 * frames before it is laid afresh, so a resize or a moving tile does not start the work over on every frame.
 */

// -- Local Imports --
import { drawBed } from "./floor/bed";
import { createFloorGl } from "./floor/draw";
import { createMason } from "./floor/mason";
import { pave } from "./floor/pave";
import { planFloor } from "./floor/plan";
import { stoneBox } from "./floor/stones";
import { createTurn, stepTurn } from "./turn";
import { clamp, ease, mix } from "../shared/lines";
import { rng } from "../shared/paint";

// -- Type Imports --
import type { Mason } from "./floor/mason";
import type { FloorPlan } from "./floor/plan";
import type { StoneBox } from "./floor/stones";
import type { Frame, Kit } from "../kit";
import type { CoverGrid } from "../shared/coverPlay";
import type { MockStage } from "../shared/mockStage";

/** The frames a changed stage must hold before it is laid out again. */
const HOLD = 4;
/** The work a frame gives the masons, in ms. */
const SHIFT = 7;

/** How much of the floor lies at a loudness: the first border in a quiet intro, all of it on a loud passage. */
export function laidAt(loudness: number): number {
  const k = clamp((loudness - 0.34) / 0.44, 0, 1);
  return 0.2 + 0.86 * k * k * (3 - 2 * k);
}

export interface Floor {
  // Draws the floor over the bound target. `key` names the stage and theme, `cover` the picture the stones come from.
  draw: (f: Frame, st: MockStage, key: string, cover: object, colours: () => CoverGrid) => void;
  dispose: () => void;
}

/** A floor on the way or in place. */
interface Site {
  key: string;
  cover: object;
  plan: FloorPlan;
  box: StoneBox;
  mason: Mason;
  bed: OffscreenCanvas;
  drawing: Generator<void, void> | null;
  laying: Generator<void, void> | null;
}

export function createFloor(kit: Kit, scratch: (w: number, h: number) => OffscreenCanvas): Floor {
  const gl = createFloorGl(kit);
  const turn = createTurn(8);
  const bands = new Float32Array(24);
  let laid = 0;
  // The floor on show, and the next one while its bed is drawn.
  let site: Site | null = null;
  let next: Site | null = null;
  let seenKey = "";
  let held = 0;

  const open = (st: MockStage, key: string, cover: object, colours: CoverGrid): Site => {
    const plan = planFloor(st);
    const box = stoneBox(colours, st.ground, st.light === 0);
    const bed = scratch(st.w * st.dpr, st.h * st.dpr);
    const c = bed.getContext("2d");
    if (!c) throw new Error("2d context unavailable");
    c.setTransform(st.dpr, 0, 0, st.dpr, 0, 0);
    const mason = createMason(st.w, st.h, plan.u * 0.16, rng(311));
    return { key, cover, plan, box, mason, bed, drawing: drawBed(c, plan, box, rng(1207)), laying: pave(mason, plan, box, rng(733)) };
  };

  /** Works on the next bed, then on the stones of the floor on show, for one shift or to the end. */
  const labour = (all: boolean) => {
    const until = performance.now() + SHIFT;
    const on = () => all || performance.now() < until;
    while (next?.drawing && on()) if (next.drawing.next().done) next.drawing = null;
    if (next && !next.drawing) {
      site = next;
      next = null;
      gl.setBed(site.bed);
      site.bed.width = 1;
      laid = 0;
    }
    if (!site?.laying) return;
    while (site.laying && on()) if (site.laying.next().done) site.laying = null;
    gl.setStones(site.mason.data, site.mason.count);
  };

  return {
    draw(f, st, key, cover, colours) {
      held = key === seenKey ? held + 1 : 0;
      seenKey = key;
      const due = next ?? site;
      if (!due || ((due.key !== key || due.cover !== cover) && (f.still || held >= HOLD))) next = open(st, key, cover, colours());
      labour(f.still);
      if (!site) return;
      const { plan, box } = site;

      const sig = f.sig;
      stepTurn(turn, sig.beat, f.dt);
      const want = f.still ? 0.8 : laidAt(sig.loudness);
      laid = f.still ? want : laid + (want - laid) * ease(f.dt, 0.8);
      for (let i = 0; i < 24; i++) bands[i] += (sig.bands[i] - bands[i]) * ease(f.dt, 0.08);

      const [x, y] = plan.corner ? [plan.cx, plan.cy] : [plan.tile[0] + plan.tile[2] / 2, plan.tile[1] + plan.tile[3] / 2];
      // Round a centred tile the ring goes on at the tile's own pace; from the rosette it crosses the floor in two beats.
      const speed = plan.corner ? st.w * 0.42 : plan.tile[2] * 1.2;
      gl.draw({
        w: st.w,
        h: st.h,
        u: plan.u,
        hub: [x, y],
        speed,
        turn,
        laid,
        bands,
        level: 0.66 + 0.34 * sig.level,
        dark: st.light === 0,
        ground: st.ground,
        grout: box.grout,
        calm: mix(box.grout, box.quiet.front, 0.6),
        hero: st.geo.mask,
      });
    },
    dispose: gl.dispose,
  };
}
