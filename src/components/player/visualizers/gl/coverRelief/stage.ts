/*
 * The canyon on the GPU: one distance field per sheet in a texture array, cut once per cover and layout and
 * spread over frames, and the pass that lights them.
 */

// -- Local Imports --
import { FS_VS } from "../shaders";
import { controlRects, coverSource, grid, letterAt, letters } from "../shared/coverPlay";
import { lineKey } from "../shared/lines";
import { readCover, rng } from "../shared/paint";
import { cutSheet, layCanyon, SHEETS } from "./canyon";
import { castCover } from "./cast";
import { createLift, stepLift } from "./lift";
import { masksOf, massesOf } from "./masses";
import { dealInks, huesOf } from "./papers";
import { CANYON_FS } from "./sheetShader";

// -- Type Imports --
import type { Canyon } from "./canyon";
import type { Mass } from "./masses";
import type { Hue } from "./papers";
import type { Frame, Kit, ProgramSource } from "../kit";
import type { Home } from "../shared/coverPlay";
import type { MockStage } from "../shared/mockStage";
import type { Scratch } from "../shared/paint";

export const CANYON_PROGRAM: ProgramSource = { name: "cover-relief-canyon", vs: FS_VS, fs: CANYON_FS };

// Side of the readings the masses are found on, and the css px a cell of a sheet's field covers.
const READ = 160;
const CELL = 4;
// Rows cut between two looks at the clock.
const BLOCK = 24;
// The time one frame may spend cutting, in ms.
const SLICE = 10;

// The lightness each sheet is dealt, floor first.
const TONES = {
  dark: [0.15, 0.24, 0.5, 0.74, 0.42, 0.84, 0.58, 0.46, 0.72, 0.38],
  light: [0.95, 0.91, 0.74, 0.6, 0.84, 0.52, 0.7, 0.88, 0.64, 0.8],
  darkApart: [0.9, 0.72, 0.52, 0.82, 0.46, 0.7, 0.42, 0.6, 0.34, 0.19],
  lightApart: [0.4, 0.55, 0.7, 0.48, 0.78, 0.62, 0.84, 0.72, 0.88, 0.95],
};

/** A canyon cut and ready to light. */
interface Cut {
  tex: WebGLTexture;
  lie: Canyon;
  inks: Float32Array;
}

export function createCanyon(kit: Kit, scratch: Scratch) {
  const { gl } = kit;
  const lift = createLift();
  const none = {};
  let key = "";
  let cover: object | null = null;
  let finds: { masses: Mass[]; hues: Hue[]; of: string; art: object } | null = null;
  let shown: Cut | null = null;
  let work: Generator<void, Cut> | null = null;
  // The texture of the canyon being cut, until it is shown.
  let fresh: WebGLTexture | null = null;

  /** Reads the cover, lays its canyon out and cuts it, yielding wherever a frame may end. */
  function* build(f: Frame, st: MockStage, hm: Home, art: object, tag: string): Generator<void, Cut> {
    if (!finds || finds.art !== art || finds.of !== tag) {
      const src = coverSource(f.cover, none, st.palette, (n) => readCover(scratch, f.cover, n, st.palette));
      const { hgt } = castCover(scratch, readCover(scratch, f.cover, READ, st.palette), READ);
      yield;
      const small = grid(src, READ, READ);
      yield;
      const hues = huesOf(grid(src, 48, 48));
      yield;
      const text = letters(src).zone;
      const words = Float32Array.from({ length: READ * READ }, (_, i) => letterAt(text, ((i % READ) + 0.5) / READ, (Math.floor(i / READ) + 0.5) / READ));
      yield;
      const masks = masksOf(hgt, small, hues.map((h) => h.rgb));
      yield;
      finds = { masses: yield* massesOf(masks, READ, words), hues, of: tag, art };
      yield;
    }
    const lie = layCanyon({ w: st.w, h: st.h, tile: hm.r, words: [...st.geo.hush, ...controlRects(st.geo)] }, finds.masses, rng(911));
    const tones = TONES[`${st.light ? "light" : "dark"}${lie.apart ? "Apart" : ""}`];
    const inks = new Float32Array(dealInks(finds.hues, tones, lie.apart ? [SHEETS] : [0, 1]).flat());
    const tex = gl.createTexture();
    if (!tex) throw new Error("texture allocation failed");
    fresh = tex;
    const cols = Math.ceil(st.w / CELL);
    const rows = Math.ceil(st.h / CELL);
    const cell = new Float32Array(cols * rows);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.R16F, cols, rows, SHEETS, 0, gl.RED, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    for (let i = 0; i < SHEETS; i++) {
      for (let r = 0; r < rows; r += BLOCK) {
        cutSheet(lie, i, cols, rows, cell, r, Math.min(rows, r + BLOCK));
        yield;
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, cols, rows, 1, gl.RED, gl.FLOAT, cell);
      yield;
    }
    return { tex, lie, inks };
  }

  const drop = () => {
    gl.deleteTexture(fresh);
    fresh = null;
    work = null;
  };

  return {
    /** Draws the canyon over the whole stage. Until a new one is cut the last stands, or the bare ground. */
    draw(f: Frame, st: MockStage, hm: Home) {
      const tag = f.cover ? "" : st.palette.join();
      const id = `${lineKey(st)}|${tag}`;
      const art = f.cover ?? none;
      if (id !== key || art !== cover) {
        drop();
        key = id;
        cover = art;
        work = build(f, st, hm, art, tag);
      }
      const from = performance.now();
      // A still has one frame to be whole in.
      while (work && (f.still || performance.now() - from < SLICE)) {
        const step = work.next();
        if (!step.done) continue;
        gl.deleteTexture(shown?.tex ?? null);
        shown = step.value;
        fresh = null;
        work = null;
      }

      stepLift(lift, { dt: f.dt, loudness: f.sig.loudness, bands: f.sig.bands, beat: f.sig.beat, ledge: shown?.lie.apart ?? false });
      const p = kit.program(CANYON_PROGRAM);
      if (!shown) {
        gl.clearColor(st.ground[0] / 255, st.ground[1] / 255, st.ground[2] / 255, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        return;
      }
      const { lie, inks, tex } = shown;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
      gl.useProgram(p.handle);
      kit.seti(p, "uCuts", 0);
      kit.set2(p, "uStage", st.w, st.h);
      kit.set1(p, "uDpr", st.dpr);
      kit.set2(p, "uFocus", lie.focus[0], lie.focus[1]);
      gl.uniform1fv(kit.uniform(p, "uZ"), lift.z);
      gl.uniform1fv(kit.uniform(p, "uSlide"), lift.slide);
      gl.uniform3fv(kit.uniform(p, "uInk"), inks);
      kit.set4(p, "uTile", [hm.x, hm.y, hm.w, hm.h]);
      kit.set1(p, "uTileRad", hm.rad);
      kit.set1(p, "uTileZ", (lie.apart ? lift.z[SHEETS - 1] : lift.z[0]) + hm.w * (0.05 + 0.05 * lift.open));
      kit.set1(p, "uLight", st.light);
      kit.set1(p, "uLevel", f.sig.level);
      kit.drawQuad();
    },
    dispose() {
      drop();
      gl.deleteTexture(shown?.tex ?? null);
      shown = null;
    },
  };
}
