/*
 * The film's side of the GPU: the ring of exposed rows and the cover as textures, and the draw. Only the rows
 * exposed since the last frame are uploaded.
 */

// -- Local Imports --
import { BENDS, ROWS, ROW_FLOATS } from "./film";
import { FILM_PROGRAM, REST_SLOTS } from "./filmShader";

// -- Type Imports --
import type { Film } from "./film";
import type { Throw } from "./throw";
import type { Kit } from "../kit";
import type { Home } from "../shared/coverPlay";
import type { MockStage } from "../shared/mockStage";

export interface FilmStage {
  // Puts a cover, top row first, on the film, with the luma range its colours are graded from.
  load: (cover: OffscreenCanvas, tone: [number, number]) => void;
  draw: (film: Film, st: MockStage, hm: Home, t: Throw) => void;
  dispose: () => void;
}

/** The luma that `lo` and `hi` of the pixels stay under, from RGBA bytes. */
export function toneOf(rgba: ArrayLike<number>, lo = 0.04, hi = 0.97): [number, number] {
  const hist = new Uint32Array(256);
  let n = 0;
  for (let i = 0; i + 2 < rgba.length; i += 16) {
    hist[Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2])]++;
    n++;
  }
  const under = (k: number) => {
    let sum = 0;
    for (let v = 0; v < 256; v++) {
      sum += hist[v];
      if (sum >= k * n) return v / 255;
    }
    return 1;
  };
  return [under(lo), under(hi)];
}

export function createFilmStage(kit: Kit): FilmStage {
  const { gl } = kit;
  const make = () => {
    const tex = gl.createTexture();
    if (!tex) throw new Error("texture allocation failed");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    return tex;
  };
  const wrap = (filter: number, s: number, t: number) => {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, s);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, t);
  };
  const WIDE = ROW_FLOATS / 4;
  const rows = make();
  wrap(gl.NEAREST, gl.CLAMP_TO_EDGE, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, WIDE, ROWS, 0, gl.RGBA, gl.FLOAT, null);
  const bend = make();
  wrap(gl.LINEAR, gl.CLAMP_TO_EDGE, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, BENDS, ROWS, 0, gl.RED, gl.FLOAT, null);
  const art = make();
  wrap(gl.LINEAR_MIPMAP_LINEAR, gl.MIRRORED_REPEAT, gl.MIRRORED_REPEAT);

  let sent = 0;
  let last: Film | null = null;
  let tone: [number, number] = [0, 1];
  const rest = new Float32Array(REST_SLOTS * 4);

  const send = (film: Film, from: number, n: number) => {
    gl.bindTexture(gl.TEXTURE_2D, rows);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, WIDE, n, gl.RGBA, gl.FLOAT, film.rows, from * ROW_FLOATS);
    gl.bindTexture(gl.TEXTURE_2D, bend);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, BENDS, n, gl.RED, gl.FLOAT, film.bend, from * BENDS);
  };

  return {
    load(cover, range) {
      tone = range;
      gl.bindTexture(gl.TEXTURE_2D, art);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cover);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    draw(film, st, hm, t) {
      const p = kit.program(FILM_PROGRAM);
      gl.activeTexture(gl.TEXTURE0);
      if (film !== last) {
        last = film;
        sent = 0;
      }
      const fresh = Math.min(ROWS, film.count - sent);
      if (fresh > 0) {
        const from = (film.count - fresh) % ROWS;
        const first = Math.min(fresh, ROWS - from);
        send(film, from, first);
        if (fresh > first) send(film, 0, fresh - first);
        sent = film.count;
      }
      gl.useProgram(p.handle);
      kit.bindTex(p, "uArt", 0, art);
      kit.bindTex(p, "uRows", 1, rows);
      kit.bindTex(p, "uBend", 2, bend);
      kit.set2(p, "uSize", st.w, st.h);
      kit.set1(p, "uDpr", st.dpr);
      kit.set2(p, "uCentre", hm.cx, hm.cy);
      kit.set2(p, "uHalf", hm.w / 2, hm.h / 2);
      kit.set1(p, "uAxis", t.axis);
      kit.set1(p, "uGrow", t.grow);
      kit.set2(p, "uBow", t.bow[0], t.bow[1]);
      kit.set1(p, "uLanes", t.lanes);
      // Taken inside the ring so the shader's floats keep their fraction however long the music has played.
      kit.set1(p, "uHead", ((film.count - 1) % ROWS) + film.part + ROWS);
      kit.set1(p, "uFloor", st.geo.floor ?? st.h + 200);
      kit.set1(p, "uLight", st.light);
      kit.set2(p, "uTone", tone[0], tone[1]);
      const lg = kit.uniform(p, "uGround");
      if (lg) gl.uniform3f(lg, st.ground[0] / 255, st.ground[1] / 255, st.ground[2] / 255);
      rest.fill(0);
      [...st.geo.hush, ...st.geo.controls.map((c) => c.rect)].slice(0, REST_SLOTS).forEach((r, i) => rest.set(r, i * 4));
      const lr = kit.uniform(p, "uRest");
      if (lr) gl.uniform4fv(lr, rest);
      kit.drawQuad();
    },
    dispose() {
      for (const x of [rows, bend, art]) gl.deleteTexture(x);
    },
  };
}
