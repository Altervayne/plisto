/*
 * Mosaic (Classic): the stage is a Roman pavement and the cover is the picture set in it. The tile is a mosaic of the
 * cover: hand-cut tesserae that follow the contours of the art, smaller at its edges, set in grout, with lettering set
 * as an inscription. Every tessera has the cover's colour on one face and the same tone in the nearest of the cover's
 * three colours on the other; each beat sends a narrow ring out from the centre that turns them over.
 *
 * Round the tile the floor is laid in stone cut from the cover's colours: a twist, a wheel of triangles, a running
 * scroll, fish scales, and plain fields where words stand. Loudness lays it outward over a painted setting-out, a
 * quiet passage lifts it again, and the ring that turns the tile goes on across it. The bands light single stones;
 * the beat only turns them.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM, createCanvasLayer } from "./canvasLayer";
import { drawTile } from "./mosaic/draw";
import { createFloor } from "./mosaic/floor";
import { BED_PROGRAM, STONE_PROGRAM } from "./mosaic/floor/draw";
import { acrossFor, layTile } from "./mosaic/lay";
import { createTurn, stepTurn } from "./mosaic/turn";
import { coverSource, grid, home, letters } from "./shared/coverPlay";
import { ease, lineKey } from "./shared/lines";
import { mockStage } from "./shared/mockStage";
import { readCover, rng } from "./shared/paint";

// -- Type Imports --
import type { Tessera } from "./mosaic/lay";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

/** The programs Mosaic compiles, for warming the shader cache ahead of the stage. */
export const MOSAIC_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM, BED_PROGRAM, STONE_PROGRAM];

export function createMosaic(kit: Kit): Candidate {
  const { gl } = kit;
  const layer = createCanvasLayer(kit);
  const ctx = layer.ctx;
  const floor = createFloor(kit, layer.scratch);

  const turn = createTurn();
  const bands = new Float32Array(24);

  // The cover key while the track has no art, so its stand-in colours are laid once.
  const none = {};
  let coverKey: object | null = null;
  let coverTag = "";
  let tiles = new Map<number, Tessera[]>();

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
      const sig = f.sig;
      const dt = f.dt;

      stepTurn(turn, sig.beat, dt);
      for (let i = 0; i < 24; i++) bands[i] += (sig.bands[i] - bands[i]) * ease(dt, 0.08);

      const hm = home(st.geo);
      const N = acrossFor(hm.w);
      const src = coverSource(f.cover, none, st.palette, (n) => readCover(layer.scratch, f.cover, n, st.palette));
      if (src.key !== coverKey || src.tag !== coverTag) {
        coverKey = src.key;
        coverTag = src.tag;
        tiles = new Map();
      }
      let list = tiles.get(N);
      if (!list) {
        list = layTile({ g64: grid(src, 64, 64), g128: grid(src, 128, 128), g256: grid(src, 256, 256), text: letters(src) }, st.palette, N, rng(4127));
        tiles.set(N, list);
      }

      floor.draw(f, st, `${lineKey(st)}|${src.tag}`, src.key, () => grid(src, 64, 64));

      ctx.clearRect(0, 0, st.w, st.h);
      drawTile(ctx, { hm, N, turn, bands, dark: st.light === 0 }, list);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      layer.present();
      gl.disable(gl.BLEND);
    },
    dispose() {
      tiles = new Map();
      floor.dispose();
      layer.dispose();
    },
  };
}
