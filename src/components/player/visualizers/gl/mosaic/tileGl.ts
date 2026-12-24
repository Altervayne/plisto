/*
 * Mosaic's tile on the GPU: the grout bed and the frame's tesserae drawn into a multisampled buffer the size of the
 * tile, then laid on the stage, cut to the tile's rounded rect.
 */

// -- Local Imports --
import { FS_VS } from "../shaders";

// -- Type Imports --
import type { Kit, ProgramSource } from "../kit";
import type { Home } from "../shared/coverPlay";

/** Floats a corner holds: x and y in css px, then its colour. */
const CORNER = 5;

/** The frame's tesserae as triangles, refilled each frame. */
export class Stones {
  data = new Float32Array(1024 * CORNER);
  count = 0;

  /** Adds a quad of one colour (0..255) from its four corners, x then y. */
  quad(q: ArrayLike<number>, col: readonly number[]) {
    if ((this.count + 6) * CORNER > this.data.length) {
      const next = new Float32Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    const r = Math.round(col[0]) / 255;
    const g = Math.round(col[1]) / 255;
    const b = Math.round(col[2]) / 255;
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const at = this.count++ * CORNER;
      this.data[at] = q[i * 2];
      this.data[at + 1] = q[i * 2 + 1];
      this.data[at + 2] = r;
      this.data[at + 3] = g;
      this.data[at + 4] = b;
    }
  }
}

const STONE_VS = `#version 300 es
layout(location = 0) in vec2 aAt;
layout(location = 1) in vec3 aColor;
uniform vec2 uOrigin;
uniform vec2 uSize;
uniform float uDpr;
out vec3 vColor;
void main() {
  vColor = aColor;
  vec2 ndc = (aAt * uDpr - uOrigin) / uSize * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

const STONE_FS = `#version 300 es
precision highp float;
in vec3 vColor;
out vec4 outColor;
void main() { outColor = vec4(vColor, 1.0); }`;

const LAY_FS = `#version 300 es
precision highp float;
uniform sampler2D uTile;
uniform vec2 uStage;
uniform vec2 uCorner;
uniform vec4 uClip;
uniform float uRad;
out vec4 outColor;
void main() {
  vec2 px = vec2(gl_FragCoord.x, uStage.y - gl_FragCoord.y);
  vec2 half_ = uClip.zw * 0.5;
  vec2 q = abs(px - uClip.xy - half_) - half_ + uRad;
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad;
  outColor = texelFetch(uTile, ivec2(gl_FragCoord.xy - uCorner), 0) * clamp(0.5 - sd, 0.0, 1.0);
}`;

const STONE_PROGRAM: ProgramSource = { name: "mosaic-tile-stones", vs: STONE_VS, fs: STONE_FS };
const LAY_PROGRAM: ProgramSource = { name: "mosaic-tile-lay", vs: FS_VS, fs: LAY_FS };

export const TILE_PROGRAMS: readonly ProgramSource[] = [STONE_PROGRAM, LAY_PROGRAM];

export interface TileGl {
  // Draws the frame's stones over `grout` on the tile and lays it on the stage.
  draw: (stones: Stones, hm: Home, grout: readonly number[]) => void;
  dispose: () => void;
}

export function createTileGl(kit: Kit): TileGl {
  const { gl } = kit;
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
  const msaa = gl.createFramebuffer();
  const colour = gl.createRenderbuffer();
  const flat = gl.createFramebuffer();
  const tex = gl.createTexture();
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  let tw = 0;
  let th = 0;

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, CORNER * 4, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, CORNER * 4, 8);
  gl.bindVertexArray(null);

  const resize = (w: number, h: number) => {
    if (w === tw && h === th) return;
    tw = w;
    th = h;
    gl.bindRenderbuffer(gl.RENDERBUFFER, colour);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, msaa);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, flat);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  };

  return {
    draw(stones, hm, grout) {
      const { dpr, w, h } = kit.size;
      // The whole backing pixels round the tile.
      const x0 = Math.floor(hm.x * dpr);
      const y0 = Math.floor(hm.y * dpr);
      const scene = kit.boundTarget();
      resize(Math.max(1, Math.ceil((hm.x + hm.w) * dpr) - x0), Math.max(1, Math.ceil((hm.y + hm.h) * dpr) - y0));
      gl.bindFramebuffer(gl.FRAMEBUFFER, msaa);
      gl.viewport(0, 0, tw, th);
      gl.disable(gl.BLEND);
      gl.clearColor(grout[0] / 255, grout[1] / 255, grout[2] / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const p = kit.program(STONE_PROGRAM);
      gl.useProgram(p.handle);
      kit.set2(p, "uOrigin", x0, y0);
      kit.set2(p, "uSize", tw, th);
      kit.set1(p, "uDpr", dpr);
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, stones.data.subarray(0, stones.count * CORNER), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, stones.count);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msaa);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat);
      gl.blitFramebuffer(0, 0, tw, th, 0, 0, tw, th, gl.COLOR_BUFFER_BIT, gl.NEAREST);

      kit.bindTarget(scene);
      // The viewport puts the buffer's pixels one to one on the stage's.
      gl.viewport(x0, h - y0 - th, tw, th);
      const q = kit.program(LAY_PROGRAM);
      gl.useProgram(q.handle);
      kit.bindTex(q, "uTile", 0, tex);
      kit.set2(q, "uStage", w, h);
      kit.set4(q, "uClip", [hm.x * dpr, hm.y * dpr, hm.w * dpr, hm.h * dpr]);
      kit.set1(q, "uRad", hm.rad * dpr);
      kit.set2(q, "uCorner", x0, h - y0 - th);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      kit.drawQuad();
      gl.disable(gl.BLEND);
      gl.viewport(0, 0, w, h);
    },
    dispose() {
      gl.deleteFramebuffer(msaa);
      gl.deleteFramebuffer(flat);
      gl.deleteRenderbuffer(colour);
      gl.deleteTexture(tex);
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
    },
  };
}
