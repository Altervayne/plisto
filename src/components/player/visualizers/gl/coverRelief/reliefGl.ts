/*
 * The relief drawn on the GPU as Terrain draws land, one ridge per pixel row of the cast: a pixel shows the front
 * row (the lowest in the picture) whose ridge reaches it, so each front row hides what is behind it. With every
 * row's lift at 0 each row sits in its own pixel row and the picture is the cover, pixel for pixel.
 *
 * A pixel searches only the rows the highest lift could bring to it, sixteen at a time: a block whose tallest point
 * cannot reach the pixel is passed over in two reads.
 */

// -- Local Imports --
import { FS_VS } from "../shaders";
import { crownOf } from "./relief";

// -- Type Imports --
import type { Cast } from "./cast";
import type { ReliefLook } from "./relief";
import type { Kit, ProgramSource } from "../kit";
import type { VisRect } from "../../../../../visRuntime/protocol";

// Rows to a block of the search.
const BLOCK = 16;

const ROWS_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uArt;
uniform sampler2D uHeight;
uniform sampler2D uTall;
uniform sampler2D uAmp;
uniform int uN;
uniform int uUp;
uniform int uReach;
uniform int uStep;
uniform float uLit;
uniform float uFoot;
uniform vec4 uLine;
uniform float uRad;
uniform ivec2 uCrown;
out vec4 outColor;

float height(int x, int j) { return texelFetch(uHeight, ivec2(x, j), 0).r; }

// The buffer row where row j's ridge stands in column x.
int topOf(int x, int j) {
  return max(0, int(floor(float(uUp + j) - height(x, j) * texelFetch(uAmp, ivec2(j, 0), 0).r + 0.5)));
}

// The share a corner keeps of a pixel dx in from its side and dy in from its edge.
float corner(int dx, int dy) {
  return clamp(uRad - length(vec2(uRad - float(dx) - 0.5, uRad - float(dy) - 0.5)) + 0.5, 0.0, 1.0);
}

void main() {
  int x = int(gl_FragCoord.x);
  int p = int(gl_FragCoord.y);
  int n = uN;
  // Every row at or above p - up stands low enough to cover p, so the search ends there at the latest.
  int hi = clamp(p - uUp + uReach, 0, n - 1);
  int j = -1;
  int top = 0;
  for (int b = hi / ${BLOCK}; b >= 0 && j < 0; b--) {
    int first = b * ${BLOCK};
    float most = texelFetch(uTall, ivec2(x, b), 0).r * texelFetch(uAmp, ivec2(b, 1), 0).r;
    if (int(floor(float(uUp + first) - most + 0.5)) > p) continue;
    for (int r = min(first + ${BLOCK - 1}, hi); r >= first; r--) {
      int t = topOf(x, r);
      if (t <= p) {
        j = r;
        top = t;
        break;
      }
    }
  }
  if (j < 0) discard;

  // Slope light from the upper left: the face toward the light brightens, the far face falls into shade.
  int xl = x > 1 ? x - 2 : 0;
  int xr = x < n - 2 ? x + 2 : n - 1;
  float slope = (height(xr, min(n - 1, j + 2)) - height(xl, max(0, j - 2))) * 0.5 + (height(xr, j) - height(xl, j)) * 0.5;
  float lit = clamp(1.0 + slope * uLit * 2.2, 0.42, 1.5);
  vec3 col = min(texelFetch(uArt, ivec2(x, j), 0).rgb * lit, 1.0);
  // A tall face darkens toward its foot, where the row in front shadows it, and takes the light the land at its foot
  // throws back, so a dark form's side is a shaded wall, not a smear of its top.
  if (p - top >= 3) {
    float u = min(1.0, float(p - top) / uFoot);
    vec3 under = texelFetch(uArt, ivec2(x, clamp(p - uUp, 0, n - 1)), 0).rgb;
    col = (col + (under * 0.8 - col) * 0.55 * u) * (1.0 - 0.4 * u);
  }
  if (uStep > 0 && p == top && j % uStep == 0) col = mix(col, uLine.rgb, uLine.a);

  // The tile corners: the bottom ones sit on the tile, a top one on the land as it stands, at its crown.
  float alpha = 1.0;
  int reach = min(n / 2, int(ceil(uRad)));
  int dx = x < reach ? x : n - 1 - x;
  if (dx < reach) {
    int ref = x < reach ? uCrown.x : uCrown.y;
    if (p < ref) alpha = 0.0;
    else if (p - ref < reach) alpha *= corner(dx, p - ref);
    int low = uUp + n - 1 - p;
    if (low < reach) alpha *= corner(dx, low);
  }
  outColor = vec4(col * alpha, alpha);
}`;

// The buffer laid on the tile, cut to the rounded rect from the room above it to its foot, in backing pixels.
const LAY_FS = `#version 300 es
precision highp float;
uniform sampler2D uRelief;
uniform vec2 uStage;
uniform vec4 uAt;
uniform vec4 uClip;
uniform float uRad;
out vec4 outColor;
void main() {
  vec2 px = vec2(gl_FragCoord.x, uStage.y - gl_FragCoord.y);
  vec2 half_ = uClip.zw * 0.5;
  vec2 q = abs(px - uClip.xy - half_) - half_ + uRad;
  float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uRad;
  vec2 uv = (px - uAt.xy) / uAt.zw;
  vec2 inside = clamp(min(px - uAt.xy, uAt.xy + uAt.zw - px) + 0.5, 0.0, 1.0);
  outColor = texture(uRelief, uv) * clamp(0.5 - sd, 0.0, 1.0) * inside.x * inside.y;
}`;

const ROWS_PROGRAM: ProgramSource = { name: "cover-relief-rows", vs: FS_VS, fs: ROWS_FS };
const LAY_PROGRAM: ProgramSource = { name: "cover-relief-lay", vs: FS_VS, fs: LAY_FS };

export const RELIEF_PROGRAMS: readonly ProgramSource[] = [ROWS_PROGRAM, LAY_PROGRAM];

export interface ReliefGl {
  // Draws the cast over the tile `tile` (css px), risen into `room` px above it, each row lifted by `amp`.
  draw: (cs: Cast, amp: Float32Array, look: ReliefLook, tile: VisRect, room: number, radius: number) => void;
  dispose: () => void;
}

export function createReliefGl(kit: Kit): ReliefGl {
  const { gl } = kit;
  const make = (filter: number = gl.NEAREST) => {
    const tex = gl.createTexture();
    if (!tex) throw new Error("texture allocation failed");
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  };
  const art = make();
  const heights = make();
  const tall = make();
  const lifts = make();
  const buffer = make(gl.LINEAR);
  const fbo = gl.createFramebuffer();
  let cast: Cast | null = null;
  let bh = 0;
  let amps = new Float32Array(0);

  const load = (cs: Cast) => {
    const { n, hgt } = cs;
    const blocks = Math.ceil(n / BLOCK);
    const most = new Float32Array(n * blocks);
    for (let i = 0; i < n * n; i++) {
      const at = Math.floor(i / n / BLOCK) * n + (i % n);
      most[at] = Math.max(most[at], hgt[i]);
    }
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_2D, art);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(cs.rgb.buffer, cs.rgb.byteOffset, cs.rgb.length));
    gl.bindTexture(gl.TEXTURE_2D, heights);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, n, n, 0, gl.RED, gl.FLOAT, hgt);
    gl.bindTexture(gl.TEXTURE_2D, tall);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, n, blocks, 0, gl.RED, gl.FLOAT, most);
    gl.bindTexture(gl.TEXTURE_2D, lifts);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, n, 2, 0, gl.RED, gl.FLOAT, null);
    amps = new Float32Array(n * 2);
    cast = cs;
    bh = 0;
  };

  return {
    draw(cs, amp, look, tile, room, radius) {
      const { n } = cs;
      const { up } = look;
      const BH = n + up;
      gl.activeTexture(gl.TEXTURE0);
      if (cs !== cast) load(cs);
      if (BH !== bh) {
        bh = BH;
        gl.bindTexture(gl.TEXTURE_2D, buffer);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, BH, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, buffer, 0);
        kit.bindTarget(kit.boundTarget());
      }
      // The rows' lifts, and the highest of each block beside them.
      amps.fill(0);
      let most = 0;
      for (let j = 0; j < n; j++) {
        amps[j] = amp[j];
        const b = n + Math.floor(j / BLOCK);
        amps[b] = Math.max(amps[b], amp[j]);
        most = Math.max(most, amp[j]);
      }
      gl.bindTexture(gl.TEXTURE_2D, lifts);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, n, 2, gl.RED, gl.FLOAT, amps);

      const scene = kit.boundTarget();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.viewport(0, 0, n, BH);
      gl.disable(gl.BLEND);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const p = kit.program(ROWS_PROGRAM);
      gl.useProgram(p.handle);
      kit.bindTex(p, "uArt", 0, art);
      kit.bindTex(p, "uHeight", 1, heights);
      kit.bindTex(p, "uTall", 2, tall);
      kit.bindTex(p, "uAmp", 3, lifts);
      kit.seti(p, "uN", n);
      kit.seti(p, "uUp", up);
      kit.seti(p, "uReach", Math.ceil(most) + 1);
      kit.seti(p, "uStep", look.step);
      kit.set1(p, "uLit", look.kLit);
      kit.set1(p, "uFoot", look.foot);
      kit.set1(p, "uRad", look.rad);
      kit.set4(p, "uLine", [look.line[0] / 255, look.line[1] / 255, look.line[2] / 255, look.lineA]);
      const R = Math.min(Math.floor(n / 2), Math.ceil(look.rad));
      gl.uniform2i(kit.uniform(p, "uCrown"), crownOf(cs, amp, up, R), crownOf(cs, amp, up, n - 1 - R));
      kit.drawQuad();

      kit.bindTarget(scene);
      const { dpr, w, h } = kit.size;
      const [x, y, tw, th] = tile;
      const q = kit.program(LAY_PROGRAM);
      gl.useProgram(q.handle);
      kit.bindTex(q, "uRelief", 0, buffer);
      kit.set2(q, "uStage", w, h);
      kit.set4(q, "uAt", [x * dpr, (y - room) * dpr, n, BH]);
      kit.set4(q, "uClip", [x * dpr, (y - room) * dpr, tw * dpr, (th + room) * dpr]);
      kit.set1(q, "uRad", radius * dpr);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      kit.drawQuad();
      gl.disable(gl.BLEND);
    },
    dispose() {
      for (const t of [art, heights, tall, lifts, buffer]) gl.deleteTexture(t);
      gl.deleteFramebuffer(fbo);
      cast = null;
    },
  };
}
