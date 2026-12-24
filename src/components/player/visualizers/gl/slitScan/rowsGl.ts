/*
 * Slit-scan's tile on the GPU, in buffers the size of the rows and their wake. The rows are instanced strips painted
 * in order, each with its own edge coverage; the wake's buffer is half size, as it is blurred wide. Each buffer is
 * then cut to the rounded rect and faded out over the room on each side, the art takes its sheen, and both are
 * blurred and laid over the tile's shadow.
 */

// -- Local Imports --
import { STRIP } from "./rows";
import { FS_VS } from "../shaders";

// -- Type Imports --
import type { Strips } from "./rows";
import type { Kit, ProgramSource } from "../kit";
import type { Home } from "../shared/coverPlay";

const STRIP_VS = `#version 300 es
layout(location = 0) in vec4 aRect;
layout(location = 1) in vec4 aSrc;
uniform vec2 uOrigin;
uniform vec2 uSize;
uniform float uDpr;
uniform float uScale;
flat out vec4 vRect;
flat out vec4 vSrc;
void main() {
  vec4 r = (aRect * uDpr - uOrigin.xyxy) * uScale;
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  vec2 at = mix(floor(r.xy), ceil(r.zw), corner);
  vRect = r;
  vSrc = aSrc;
  // The buffers keep the picture's top row first.
  gl_Position = vec4(at / uSize * 2.0 - 1.0, 0.0, 1.0);
}`;

const STRIP_FS = `#version 300 es
precision highp float;
uniform sampler2D uCover;
uniform float uCut;
flat in vec4 vRect;
flat in vec4 vSrc;
out vec4 outColor;
void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 cover = clamp(min(p + 0.5, vRect.zw) - max(p - 0.5, vRect.xy), 0.0, 1.0);
  float a = cover.x * cover.y * vSrc.w;
  if (a <= 0.0) discard;
  vec2 k = clamp((p - vRect.xy) / (vRect.zw - vRect.xy), 0.0, 1.0);
  float size = float(textureSize(uCover, 0).x);
  float row = size / uCut;
  float u = clamp(mix(vSrc.x, vSrc.y, k.x) * size, vSrc.x * size + 0.5, vSrc.y * size - 0.5);
  float v = clamp((vSrc.z + k.y) * row, vSrc.z * row + 0.5, max(vSrc.z * row + 0.5, (vSrc.z + 1.0) * row - 0.5));
  outColor = vec4(texture(uCover, vec2(u, v) / size).rgb * a, a);
}`;

// The share of a buffer's pixel that stays: inside the rounded rect, and before the fade over the room on each side.
const MASK_FS = `#version 300 es
precision highp float;
uniform vec4 uClip;
uniform float uRad;
uniform vec4 uFade;
out vec4 outColor;
void main() {
  vec2 p = gl_FragCoord.xy;
  vec2 half_ = uClip.zw * 0.5;
  vec2 q = abs(p - uClip.xy - half_) - half_ + uRad;
  float keep = clamp(0.5 - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0) + uRad, 0.0, 1.0);
  // uFade holds the tile's left and right edges and the room beyond each.
  if (uFade.w > 0.0) keep *= 1.0 - clamp((p.x - uFade.y - uFade.w * 0.25) / (uFade.w * 0.75), 0.0, 1.0);
  if (uFade.z > 0.0) keep *= 1.0 - clamp((uFade.x - uFade.z * 0.25 - p.x) / (uFade.z * 0.75), 0.0, 1.0);
  outColor = vec4(0.0, 0.0, 0.0, keep);
}`;

// A thin wet sheen lit from above.
const SHEEN_FS = `#version 300 es
precision highp float;
uniform vec2 uSpan;
uniform float uLit;
out vec4 outColor;
void main() {
  float t = (gl_FragCoord.y - uSpan.x) / uSpan.y;
  float a = t < 0.0 || t > 1.0 ? 0.0 : uLit * max(0.0, 1.0 - t / 0.35);
  outColor = vec4(a);
}`;

// One direction of a Gaussian, two texels to a fetch.
const BLUR = `
vec4 blur(sampler2D tex, vec2 at, vec2 dir, float sigma) {
  vec2 px = 1.0 / vec2(textureSize(tex, 0));
  vec4 sum = texture(tex, at * px);
  float total = 1.0;
  int reach = int(ceil(sigma * 3.0));
  for (int i = 1; i <= reach; i += 2) {
    float a = exp(-0.5 * float(i * i) / (sigma * sigma));
    float b = exp(-0.5 * float((i + 1) * (i + 1)) / (sigma * sigma));
    float w = a + b;
    float off = float(i) + b / w;
    sum += w * (texture(tex, (at + dir * off) * px) + texture(tex, (at - dir * off) * px));
    total += 2.0 * w;
  }
  return sum / total;
}`;

const BLUR_FS = `#version 300 es
precision highp float;
uniform sampler2D uFrom;
uniform vec2 uDir;
uniform float uSigma;
out vec4 outColor;
${BLUR}
void main() { outColor = blur(uFrom, gl_FragCoord.xy, uDir, uSigma); }`;

// The stage: the shadow, the wake over it, and the art with its second blur pass on top.
const LAY_FS = `#version 300 es
precision highp float;
uniform sampler2D uShadow;
uniform sampler2D uWake;
uniform sampler2D uArt;
uniform float uStage;
uniform vec2 uShadowAt;
uniform vec2 uAt;
uniform float uSigma;
out vec4 outColor;
${BLUR}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uStage - gl_FragCoord.y);
  vec4 col = texture(uShadow, (p - uShadowAt) / vec2(textureSize(uShadow, 0)));
  vec2 q = p - uAt;
  vec2 size = vec2(textureSize(uArt, 0));
  if (q.x > 0.0 && q.y > 0.0 && q.x < size.x && q.y < size.y) {
    vec4 wake = texture(uWake, q * 0.5 / vec2(textureSize(uWake, 0)));
    col = wake + col * (1.0 - wake.a);
    vec4 art = blur(uArt, q, vec2(0.0, 1.0), uSigma);
    col = art + col * (1.0 - art.a);
  }
  outColor = col;
}`;

const STRIP_PROGRAM: ProgramSource = { name: "slit-scan-rows", vs: STRIP_VS, fs: STRIP_FS };
const MASK_PROGRAM: ProgramSource = { name: "slit-scan-mask", vs: FS_VS, fs: MASK_FS };
const SHEEN_PROGRAM: ProgramSource = { name: "slit-scan-sheen", vs: FS_VS, fs: SHEEN_FS };
const BLUR_PROGRAM: ProgramSource = { name: "slit-scan-blur", vs: FS_VS, fs: BLUR_FS };
const LAY_PROGRAM: ProgramSource = { name: "slit-scan-lay", vs: FS_VS, fs: LAY_FS };

export const ROW_PROGRAMS: readonly ProgramSource[] = [STRIP_PROGRAM, MASK_PROGRAM, SHEEN_PROGRAM, BLUR_PROGRAM, LAY_PROGRAM];

/** Where this frame's tile goes, in css px, with the canvas' room around it in backing px. */
export interface TileFrame {
  hm: Home;
  room: readonly [number, number];
  // The buffers' corner and size.
  x: number;
  y: number;
  w: number;
  h: number;
  // The rows the tile is cut into.
  rows: number;
  dark: boolean;
  // The region the shadow falls in, css px.
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface RowsGl {
  load: (rgba: Uint8ClampedArray, size: number) => void;
  draw: (art: Strips, wake: Strips, t: TileFrame) => void;
  dispose: () => void;
}

interface Buffer {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

export function createRowsGl(kit: Kit): RowsGl {
  const { gl } = kit;
  const texture = () => {
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  };
  const buffer = (): Buffer => ({ tex: texture(), fbo: gl.createFramebuffer(), w: 0, h: 0 });
  const size = (b: Buffer, w: number, h: number) => {
    if (b.w === w && b.h === h) return;
    b.w = w;
    b.h = h;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, b.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, b.tex, 0);
  };

  const cover = texture();
  const shadow = texture();
  let shadowKey = "";
  // The art and the wake as painted, their blur passes, and the wake fully blurred.
  const art = buffer();
  const artAcross = buffer();
  const wake = buffer();
  const wakeAcross = buffer();
  const wakeSoft = buffer();
  const buffers = [art, artAcross, wake, wakeAcross, wakeSoft];

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  for (let i = 0; i < 2; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIP * 4, i * 16);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.bindVertexArray(null);

  const into = (b: Buffer) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, b.fbo);
    gl.viewport(0, 0, b.w, b.h);
  };

  // Paints the strips into `b` at `scale` of the backing, then cuts it to the tile and the fades.
  const paint = (b: Buffer, strips: Strips, t: TileFrame, scale: number) => {
    const { dpr } = kit.size;
    const { hm, room } = t;
    into(b);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const p = kit.program(STRIP_PROGRAM);
    gl.useProgram(p.handle);
    kit.bindTex(p, "uCover", 0, cover);
    kit.set1(p, "uCut", t.rows);
    kit.set1(p, "uDpr", dpr);
    kit.set1(p, "uScale", scale);
    kit.set2(p, "uOrigin", t.x, t.y);
    kit.set2(p, "uSize", b.w, b.h);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, strips.data.subarray(0, strips.count * STRIP), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, strips.count);

    const m = kit.program(MASK_PROGRAM);
    gl.useProgram(m.handle);
    const at = (v: number, o: number) => (v * dpr - o) * scale;
    kit.set4(m, "uClip", [at(hm.x - room[0], t.x), at(hm.y, t.y), (hm.w + room[0] + room[1]) * dpr * scale, hm.h * dpr * scale]);
    kit.set1(m, "uRad", hm.rad * dpr * scale);
    kit.set4(m, "uFade", [at(hm.x, t.x), at(hm.x + hm.w, t.x), room[0] * dpr * scale, room[1] * dpr * scale]);
    gl.blendFunc(gl.ZERO, gl.SRC_ALPHA);
    kit.drawQuad();
  };

  const blurInto = (to: Buffer, from: Buffer, dx: number, dy: number, sigma: number) => {
    into(to);
    gl.disable(gl.BLEND);
    const p = kit.program(BLUR_PROGRAM);
    gl.useProgram(p.handle);
    kit.bindTex(p, "uFrom", 0, from.tex);
    kit.set2(p, "uDir", dx, dy);
    kit.set1(p, "uSigma", sigma);
    kit.drawQuad();
  };

  // The tile's drop shadow, cast by a shape drawn off the canvas so only the soft shadow lands: a still picture,
  // drawn again only when the tile or the theme changes.
  const castShadow = (t: TileFrame) => {
    const { dpr, w: W } = kit.size;
    const { hm } = t;
    const ox = Math.floor(t.left * dpr);
    const oy = Math.floor(t.top * dpr);
    const w = Math.max(1, Math.ceil(t.right * dpr) - ox);
    const h = Math.max(1, Math.ceil(t.bottom * dpr) - oy);
    const key = `${w}x${h}|${hm.x * dpr - ox},${hm.y * dpr - oy},${hm.w},${hm.h},${hm.rad}|${dpr}|${t.dark}`;
    if (key !== shadowKey) {
      shadowKey = key;
      const cv = new OffscreenCanvas(w, h);
      const c = cv.getContext("2d");
      if (!c) throw new Error("2d context unavailable");
      c.setTransform(dpr, 0, 0, dpr, -ox, -oy);
      const away = W / dpr + 200;
      c.shadowColor = t.dark ? "rgba(0, 0, 0, 0.6)" : "rgba(20, 20, 45, 0.28)";
      c.shadowBlur = 40 * dpr;
      c.shadowOffsetX = away * dpr;
      c.shadowOffsetY = 18 * dpr;
      c.fillStyle = "#000";
      c.beginPath();
      c.roundRect(hm.x + 4 - away, hm.y + 4, hm.w - 8, hm.h - 8, hm.rad);
      c.fill();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, shadow);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    return [ox, oy, w, h] as const;
  };

  return {
    load(rgba, n) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, cover);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.length));
    },
    draw(rows, trail, t) {
      const { dpr, w: W, h: H } = kit.size;
      const scene = kit.boundTarget();
      const hw = Math.ceil(t.w / 2);
      const hh = Math.ceil(t.h / 2);
      size(art, t.w, t.h);
      size(artAcross, t.w, t.h);
      size(wake, hw, hh);
      size(wakeAcross, hw, hh);
      size(wakeSoft, hw, hh);
      const [ox, oy, sw, sh] = castShadow(t);

      paint(wake, trail, t, 0.5);
      paint(art, rows, t, 1);
      const s = kit.program(SHEEN_PROGRAM);
      gl.useProgram(s.handle);
      kit.set2(s, "uSpan", t.hm.y * dpr - t.y, t.hm.h * dpr);
      kit.set1(s, "uLit", t.dark ? 0.1 : 0.16);
      // Only where the art is: the sheen sits atop it.
      gl.blendFunc(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      kit.drawQuad();

      blurInto(wakeAcross, wake, 1, 0, 1.75 * dpr);
      blurInto(wakeSoft, wakeAcross, 0, 1, 1.75 * dpr);
      blurInto(artAcross, art, 1, 0, 0.6 * dpr);

      kit.bindTarget(scene);
      // Only the region the tile and its shadow reach.
      gl.viewport(ox, H - oy - sh, sw, sh);
      const p = kit.program(LAY_PROGRAM);
      gl.useProgram(p.handle);
      kit.bindTex(p, "uShadow", 0, shadow);
      kit.bindTex(p, "uWake", 1, wakeSoft.tex);
      kit.bindTex(p, "uArt", 2, artAcross.tex);
      kit.set1(p, "uStage", H);
      kit.set2(p, "uShadowAt", ox, oy);
      kit.set2(p, "uAt", t.x, t.y);
      kit.set1(p, "uSigma", 0.6 * dpr);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      kit.drawQuad();
      gl.disable(gl.BLEND);
      gl.viewport(0, 0, W, H);
    },
    dispose() {
      for (const b of buffers) {
        gl.deleteTexture(b.tex);
        gl.deleteFramebuffer(b.fbo);
      }
      gl.deleteTexture(cover);
      gl.deleteTexture(shadow);
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
    },
  };
}
