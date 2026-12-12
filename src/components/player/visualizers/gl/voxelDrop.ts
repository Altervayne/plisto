/*
 * Voxel Drop: the cover laid flat and rebuilt as an isometric slab of blocks, one block per pixel, taller where the
 * pixel is brighter, drawn with Canvas 2D through the canvas layer. Cubes wait in the air over the blocks they belong
 * to, sinking slowly; a beat slams the lowest one home, the blow dents the slab, a ring climbs out of the dent and
 * runs out through the blocks, and the cube stays stacked on its column until it has sunk in. The bands lift the slab
 * from its left corner (bass) to its right one (highs); the hits drop pebbles in the slab's thirds.
 *
 * Brightness follows the eased level alone; the beat and the bands only move blocks. The slab and the veil are built
 * once per layout, theme and cover; a new layout dissolves in over the last frame of the old one.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { createDissolve } from "./shared/dissolve";
import { begin, lineKey, room, veil } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readVoxelCover } from "./voxelDrop/cover";
import { drawVoxel } from "./voxelDrop/draw";
import { createVoxelMotion, reseedVoxel, restartVoxel, stepVoxel, voxelRnd } from "./voxelDrop/motion";
import { layPlaza } from "./voxelDrop/plaza";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Voxel Drop compiles, for warming the shader cache ahead of the stage. */
export const VOXEL_DROP_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

// Frames a new stage geometry must hold before the slab is laid out on it.
const SETTLE = 3;

export function createVoxelDrop(kit: Kit): Candidate {
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const fade = createDissolve(layer);
  const motion = createVoxelMotion();

  let shade: OffscreenCanvas | null = null;
  let builtCover: ImageBitmap | null = null;
  let key = "";
  let builtKey = "";
  let pending = "";
  let age = 0;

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
      if (st.w < 2 || st.h < 2) return;
      const light = st.light === 1;

      // The slab is laid out again when the stage, the theme or a working part moved and has held still for a few
      // frames, or at once for a new cover. A faded control stays a working part, so a control fade never re-lays it.
      const want = lineKey(st);
      if (want !== key) {
        if (want === pending) age++;
        else {
          pending = want;
          age = 0;
        }
        if (!key || age >= SETTLE) key = want;
      }
      if (!shade || builtKey !== key || builtCover !== f.cover) {
        if (shade !== null && !f.still) fade.capture();
        builtKey = key;
        builtCover = f.cover;
        const L = room(st);
        shade = veil(st, L, layer.scratch, { grow: [14, 9], blur: 11 });
        reseedVoxel(motion);
        const plaza = layPlaza(st, L, (n) => readVoxelCover(layer.scratch, f.cover, n), () => voxelRnd(motion));
        restartVoxel(motion, plaza, L.masked ? 5 : 7);
      }

      const s = f.sig;
      stepVoxel(motion, s, f.dt, f.t, f.playing && s.drive > 0);

      begin(ctx, st);
      drawVoxel(ctx, motion, s.level, light, f.t);
      ctx.drawImage(shade, 0, 0, st.w, st.h);

      fade.draw(f.dt);
      layer.present();
    },
    dispose() {
      shade = null;
      motion.plaza = null;
      fade.dispose();
      layer.dispose();
    },
  };
}
