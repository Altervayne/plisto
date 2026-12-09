/*
 * A Canvas 2D layer for a candidate that draws with paths and gradients instead of a shader. The scene
 * draws into an OffscreenCanvas at the backing size, in CSS pixels under the pixel-ratio transform, and
 * `present` uploads it and blits it into the bound target. The canvas has a top-left origin, so the blit
 * flips `v` rather than setting UNPACK_FLIP_Y, which would leak into other uploads.
 */

// -- Local Imports --
import { FS_VS } from "./shaders";

// -- Type Imports --
import type { Kit, ProgramSource } from "./kit";

export interface CanvasLayer {
  canvas: OffscreenCanvas;
  ctx: OffscreenCanvasRenderingContext2D;
  // Sizes the canvas to the backing and sets the pixel-ratio transform. The pixels of the last frame stay.
  begin: () => void;
  // Uploads the canvas and draws it over the whole bound target, premultiplied.
  present: () => void;
  // A canvas of w x h pixels for offscreen work: a blur pass, a cached sprite, pixel data.
  scratch: (w: number, h: number) => OffscreenCanvas;
  dispose: () => void;
}

const CANVAS_LAYER_FS = `#version 300 es
precision highp float;
uniform sampler2D uLayer;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec4 c = texture(uLayer, vec2(vUv.x, 1.0 - vUv.y));
  outColor = vec4(c.rgb * c.a, c.a);
}`;

/** The blit a canvas layer draws with, for the candidate's program list. */
export const CANVAS_LAYER_PROGRAM: ProgramSource = { name: "canvas-layer", vs: FS_VS, fs: CANVAS_LAYER_FS };
/** The programs the layer compiles; a kind drawing through it names CANVAS_LAYER_PROGRAM in its own list. */
export const CANVAS_LAYER_PROGRAMS: readonly ProgramSource[] = [CANVAS_LAYER_PROGRAM];

export function createCanvasLayer(kit: Kit): CanvasLayer {
  const { gl } = kit;
  const canvas = new OffscreenCanvas(Math.max(1, kit.size.w), Math.max(1, kit.size.h));
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  const tex = gl.createTexture();
  if (!tex) throw new Error("texture allocation failed");
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // The texture's size, so an unchanged size takes the cheaper sub-image upload.
  let texW = 0;
  let texH = 0;

  const begin = () => {
    const { w, h, dpr } = kit.size;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const present = () => {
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
    kit.drawQuad();
  };

  return {
    canvas,
    ctx,
    begin,
    present,
    scratch: (w, h) => new OffscreenCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h))),
    dispose() {
      gl.deleteTexture(tex);
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}
