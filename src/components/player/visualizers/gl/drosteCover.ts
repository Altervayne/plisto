/*
 * Droste Cover (Liminal): the cover holds itself. The cover hangs in a gilded frame, and inside it hangs the same
 * framed cover, smaller, and so on inward; outward the same levels fill the stage, so the tile is one level of a
 * continuous picture and nothing marks its place. The inner copy hangs where the cover is emptiest, read on the CPU
 * once per cover, so a centred subject stays in view. The frames are stained and gilded in the cover's own colours.
 *
 * One fragment shader maps the recursion through a complex log: flat (the cover in the cover) or wound into Escher's
 * Print Gallery spiral, one turn per level. While the music plays the picture goes deeper without end, each beat a
 * push along it. Loud music opens a frame out of the vanishing point with the spiral hanging in it, and the frame
 * sinks back when the music lets go. Beside a small tile the levels run on into a second vanishing point in the free
 * part of the stage, so they swell out of the tile, cross the stage and drain there. The light of the room falls
 * away where the words sit. Every reaction is gated on playing with a gain above 0, so a Calm frame is the flat
 * cover on a whole level.
 */

// -- Local Imports --
import { createCoverTexture } from "./coverTexture";
import { finishFor } from "./drosteCover/finish";
import { HOLE_GRID, holeFor } from "./drosteCover/hole";
import { DROSTE_FS } from "./drosteCover/shader";
import { duskFor, farPoint } from "./drosteCover/stage";
import { createDrosteState, stepDroste } from "./drosteCover/wind";
import { FS_VS } from "./shaders";
import { controlRects, coverSource, grid, home, letters } from "./shared/coverPlay";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";

// -- Type Imports --
import type { Finish } from "./drosteCover/finish";
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

const DROSTE_PROGRAM: ProgramSource = { name: "droste-cover", vs: FS_VS, fs: DROSTE_FS };
/** The programs Droste Cover compiles, for warming the shader cache ahead of the stage. */
export const DROSTE_COVER_PROGRAMS: readonly ProgramSource[] = [DROSTE_PROGRAM];

export function createDrosteCover(kit: Kit): Candidate {
  const { gl } = kit;
  const art = createCoverTexture(gl);
  const st = createDrosteState();
  const perCover = new WeakMap<object, Finish & { hole: [number, number] }>();
  const none = {};
  const scratch = (w: number, h: number) => new OffscreenCanvas(w, h);

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      const cover = f.cover;
      if (!cover) return;
      art.sync(cover);
      const stage = mockStage(kit, f);
      const s = f.sig;

      let own = perCover.get(cover);
      if (!own) {
        const src = coverSource(cover, none, stage.palette, (n) => readCover(scratch, cover, n, stage.palette));
        const cells = grid(src, HOLE_GRID, HOLE_GRID);
        own = { ...finishFor(cells), hole: holeFor(cells, letters(src)) };
        perCover.set(cover, own);
      }

      stepDroste(st, {
        dt: f.dt,
        on: f.playing && s.drive > 0,
        beat: s.beat,
        beatWeight: s.beatWeight,
        level: s.level,
        loudness: s.loudness,
        surge: s.surge,
        cut: s.cut,
      });

      const h = home(stage.geo);
      const far = farPoint(stage.geo, stage.w, stage.h);
      const dusk = duskFor([...stage.geo.hush, ...controlRects(stage.geo)], stage.h);

      const p = kit.program(DROSTE_PROGRAM);
      const set3 = (name: string, v: readonly [number, number, number]) => gl.uniform3f(kit.uniform(p, name), ...v);
      kit.setCommon(p, f);
      kit.bindTex(p, "uArt", 0, art.tex);
      kit.set4(p, "uTile", [h.x, h.y, h.w, h.h]);
      kit.set2(p, "uHole", own.hole[0], own.hole[1]);
      set3("uFar", far ? [far[0], far[1], 1] : [0, 0, 0]);
      set3("uStain", own.stain);
      set3("uLeaf", own.leaf);
      kit.set2(p, "uDusk", dusk.from, dusk.to);
      kit.set4(p, "uBeside", dusk.beside);
      kit.set1(p, "uFlow", st.flat);
      kit.set1(p, "uWind", st.wind);
      kit.set1(p, "uLight", f.light ? 1 : 0);
      kit.set1(p, "uWarm", st.warm);
      kit.set1(p, "uLevel", s.level);
      kit.drawQuad();
    },
    dispose() {
      art.dispose();
    },
  };
}
