/*
 * A canvas layer over one part of the stage, for a scene that paints only there: the canvas covers the whole
 * backing pixels round a region and is drawn in stage coordinates, so only that part is filtered and uploaded.
 * The pixels match a stage-sized canvas layer, which the plugin surface keeps as it is.
 */

// -- Local Imports --
import { CANVAS_LAYER_PROGRAM } from "../canvasLayer";

// -- Type Imports --
import type { Kit } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

export interface RegionLayer {
  ctx: OffscreenCanvasRenderingContext2D;
  // Sizes the canvas round `region` (css px) and sets the transform to stage coordinates.
  begin: (region: VisRect) => void;
  // Where the canvas sits on the stage, in backing pixels from the top left.
  origin: () => readonly [number, number];
  // Uploads the canvas and draws it over its place on the bound stage, premultiplied.
  present: () => void;
  // A canvas of w x h pixels for offscreen work.
  scratch: (w: number, h: number) => OffscreenCanvas;
  dispose: () => void;
}

export function createRegionLayer(kit: Kit): RegionLayer {
  const { gl } = kit;
  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  const tex = gl.createTexture();
  if (!tex) throw new Error("texture allocation failed");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  let texW = 0;
  let texH = 0;
  let x0 = 0;
  let y0 = 0;

  return {
    ctx,
    begin([x, y, w, h]) {
      const { size } = kit;
      x0 = Math.max(0, Math.min(size.w - 1, Math.floor(x * size.dpr)));
      y0 = Math.max(0, Math.min(size.h - 1, Math.floor(y * size.dpr)));
      const cw = Math.max(1, Math.min(size.w, Math.ceil((x + w) * size.dpr)) - x0);
      const ch = Math.max(1, Math.min(size.h, Math.ceil((y + h) * size.dpr)) - y0);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }
      ctx.setTransform(size.dpr, 0, 0, size.dpr, -x0, -y0);
    },
    origin: () => [x0, y0],
    present() {
      const p = kit.program(CANVAS_LAYER_PROGRAM);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      if (canvas.width === texW && canvas.height === texH) {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
      } else {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
        texW = canvas.width;
        texH = canvas.height;
      }
      gl.useProgram(p.handle);
      kit.bindTex(p, "uLayer", 0, tex);
      const { w, h } = kit.size;
      gl.viewport(x0, h - y0 - canvas.height, canvas.width, canvas.height);
      kit.drawQuad();
      gl.viewport(0, 0, w, h);
    },
    scratch: (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))),
    dispose() {
      gl.deleteTexture(tex);
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}
