/*
 * Dead Load: a test hall, drawn with Canvas 2D through the canvas layer. A concrete block the size of a house hangs in a
 * gantry over an anvil. Every beat it drops, lands, throws dust out of the gap and is winched back up as far as the song
 * is loud; a strong beat cracks the anvil and the whole hall jolts. The row of clerestory slots under the roof is the
 * spectrum, low to high. The mids light the work lamp, the highs the dust in the shaft, and a snare-like mid hit drops the
 * second rig where the stage has room for one. A surge drops both blocks and sheds dust from the roof.
 *
 * Every input goes through the shared follower, so under Calm the frames follow the loudness alone. The hall is laid
 * out once per layout and theme; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { CRACK_LIFE, drawCracks, drawRig, drawShaft, drawSlots } from "./deadLoad/draw";
import { buildHall } from "./deadLoad/hall";
import { land } from "./deadLoad/impact";
import { clamp, createFollower, dust, recess, rgb, rng, stageKey, stepFollower } from "./shared/concrete";
import { createDissolve } from "./shared/dissolve";
import { mockStage } from "./shared/mockStage";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { Hall } from "./deadLoad/hall";
import type { Crack } from "./deadLoad/impact";

/** The programs Dead Load compiles, for warming the shader cache ahead of the stage. */
export const DEAD_LOAD_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the hall is laid out on it.
const SETTLE = 3;

export function createDeadLoad(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const S = createFollower();
  const D = dust(layer.scratch, 700);
  const rr = rng(99);

  let hall: Hall | null = null;
  let cracks: Crack[] = [];
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;
  // The second rig's own beat weight, and the seconds since it last fired.
  let hit2 = 0;
  let gap2 = 9;

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      layer.begin();
      const st = mockStage(kit, f);
      const { w: W, h: H, dpr } = st;
      if (W < 2 || H < 2) return;
      const light = st.light === 1;

      // The hall is laid out again when the stage, the theme or a working part moved and has held still for a few
      // frames. A faded control stays a working part, so a control fade never re-lays it.
      const want = `${stageKey(st)};${dpr}`;
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!hall || builtKey !== key) {
        if (hall !== null && !f.still) fade.capture();
        builtKey = key;
        hall = buildHall(st, layer.scratch);
        cracks = [];
      }
      const { G, T, rigs, slots, wall, shaft, floor } = hall;

      const snap = f.still || !S.seeded;
      stepFollower(S, f, 6);
      const g = f.sig;
      const dt = f.dt;
      const on = f.playing && g.drive > 0;
      // The second rig follows the snare, at most four times a second.
      gap2 += dt;
      let fired2 = 0;
      if (on && rigs.length > 1 && g.midHit > 0.55 && gap2 > 0.25 && !S.fired) {
        fired2 = Math.min(1.2, g.midHit);
        gap2 = 0;
      }
      hit2 = Math.max(hit2 * Math.exp(-dt / 0.2), fired2);
      if (S.fired && rigs[0]) land(rigs[0], Math.min(1.2, S.fired), D, cracks, rr);
      if (fired2) land(rigs[1], fired2 * 0.8, D, cracks, rr);
      if (S.fired && g.surge > 0) {
        for (let i = 0; i < 160; i++) D.add(rr() * W, 30 + rr() * 20, (rr() - 0.5) * 30, 40 + rr() * 120, 1.2 + rr() * 1.2, 1 + rr() * 2.5, 0.5);
      }
      D.step(dt, 240);
      D.shun(G.text, 12);
      for (const c of cracks) c.age += dt;
      cracks = cracks.filter((c) => c.age < CRACK_LIFE);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
      ctx.fillStyle = rgb(st.ground);
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.translate(S.sx, S.sy);
      ctx.drawImage(wall, -12, -12, W + 24, H + 24);
      drawSlots(ctx, slots, S.lev, st.palette, T, light);
      drawCracks(ctx, cracks, light);
      const lift = on ? 0.2 + 0.8 * clamp((S.loud - 0.15) / 0.7, 0, 1) : 0.45;
      const lamp = clamp(0.3 + S.mid * 1.2, 0, 1);
      rigs.forEach((rig, i) => drawRig(ctx, rig, Math.min(1, i ? hit2 : S.hit), lift, lamp, dt, snap, light));
      // Dust is pale by day and catches the lamp by night; it is brightest in the shaft.
      D.draw(ctx, T.dust, light ? 0.55 : 0.4);
      drawShaft(ctx, shaft, floor, H, f.t, S.high, light);
      ctx.restore();
      recess(ctx, G.art, st.geo.tileRadius || 16, light, G.center ? 8 : 4);

      fade.draw(dt);
      layer.present();
    },
    dispose() {
      hall = null;
      cracks = [];
      fade.dispose();
      layer.dispose();
    },
  };
}
