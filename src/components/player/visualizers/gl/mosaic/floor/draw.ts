/*
 * Draws Mosaic's floor: the bed as one picture, then every stone as an instanced cell. A cell is grout with a stone
 * in it, its edges cut in the fragment shader at device pixels: hand-cut sides, the odd lost corner, an arris that
 * catches the light from the upper left, and a face tipped a little its own way.
 *
 * The music reaches a stone through uniforms only. `uLaid` is how much of the floor is down, and a stone is there once
 * it passes the stone's own order; the beat's rings turn stones over where they pass, as on the tile; the bands light
 * the few bright stones of their own border. Nothing here adds light on a beat.
 */

// -- Local Imports --
import { STONE_FLOATS } from "./mason";
import { TURN_SECS } from "../turn";
import { FS_VS } from "../../shaders";

// -- Type Imports --
import type { Turn } from "../turn";
import type { Kit, ProgramSource } from "../../kit";
import type { MockRgb } from "../../shared/mockStage";
import type { VisRect } from "../../../../../../visRuntime/protocol";

/** The rings a floor is told about at once. */
export const RINGS = 8;

// The stage outside the Player's hero column lies in shade, where the queue is read.
const SHADE = `
uniform vec4 uHero;
uniform float uShade;
float shade(vec2 p) {
  float out_ = max(max(uHero.x - p.x, p.x - uHero.x - uHero.z), 0.0);
  return mix(1.0, uShade, smoothstep(0.0, 130.0, out_));
}`;

const BED_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uBed;
uniform vec2 uSize;
uniform vec3 uGround;
uniform float uLevel;
${SHADE}
void main() {
  vec3 c = texture(uBed, vec2(vUv.x, 1.0 - vUv.y)).rgb;
  outColor = vec4(mix(uGround, c, uLevel * shade(vec2(vUv.x, 1.0 - vUv.y) * uSize)), 1.0);
}`;

const STONE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aP01;
layout(location = 1) in vec4 aP23;
layout(location = 2) in vec4 aFront;
layout(location = 3) in vec4 aBack;
layout(location = 4) in vec4 aMisc;
uniform vec2 uSize;
uniform vec2 uHub;
uniform float uSpeed;
uniform float uTurnSecs;
uniform vec2 uWaves[${RINGS}];
uniform int uCount;
uniform float uFace;
uniform float uLaid;
uniform float uBands[24];
uniform float uGlint;
flat out vec4 vP01;
flat out vec4 vP23;
flat out vec4 vAxis;
flat out vec3 vCol;
flat out vec3 vSide;
flat out vec4 vMisc;
out vec2 vRel;
out vec2 vAt;

const float PI = 3.14159265;

void main() {
  vec2 c = (aP01.xy + aP01.zw + aP23.xy + aP23.zw) * 0.25;
  float down = clamp((uLaid - aFront.a) / 0.035, 0.0, 1.0);
  if (down <= 0.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  float age = distance(c, uHub) / uSpeed;
  float face = uCount > 0 ? 1.0 - uWaves[0].y : uFace;
  float turn = 1.0;
  for (int i = 0; i < uCount && aMisc.w >= 0.0; i++) {
    float u = (uWaves[i].x - age) / uTurnSecs;
    if (u >= 1.0) {
      face = uWaves[i].y;
      turn = 1.0;
    } else if (u > 0.0) {
      turn = max(0.08, abs(cos(PI * u)));
      face = u < 0.5 ? 1.0 - uWaves[i].y : uWaves[i].y;
    }
  }
  vec2 ax = aP01.zw - aP01.xy;
  float al = length(ax);
  vAxis = vec4(al > 0.01 ? ax / al : vec2(1.0, 0.0), turn, down);
  vec3 col = mix(aFront.rgb, aBack.rgb, face);
  float band = aMisc.w < 0.0 ? 0.0 : uBands[int(aMisc.w + 0.5)];
  col = mix(col, vec3(1.0), clamp(band * aBack.a * uGlint, 0.0, 1.0));
  vCol = col;
  vSide = mix(aFront.rgb, aBack.rgb, 0.5) * 0.66;
  vMisc = vec4(aMisc.xyz, aMisc.w < 0.0 ? 1.0 : 0.0);
  vP01 = aP01 - c.xyxy;
  vP23 = aP23 - c.xyxy;
  vec2 p = gl_VertexID == 0 ? vP01.xy : gl_VertexID == 1 ? vP01.zw : gl_VertexID == 2 ? vP23.zw : vP23.xy;
  p += normalize(p + 1e-4) * 1.1;
  vRel = p;
  vAt = c + p;
  vec2 ndc = vAt / uSize * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

const STONE_FS = `#version 300 es
precision highp float;
flat in vec4 vP01;
flat in vec4 vP23;
flat in vec4 vAxis;
flat in vec3 vCol;
flat in vec3 vSide;
flat in vec4 vMisc;
in vec2 vRel;
in vec2 vAt;
out vec4 outColor;
uniform vec3 uGround;
uniform vec3 uGrout;
uniform vec3 uCalm;
uniform float uGap;
uniform float uDpr;
uniform float uLevel;
uniform float uRelief;
${SHADE}

float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}

// Inside distance to one side, with the side's outward normal.
void side(vec2 q, vec2 a, vec2 b, float cut, inout float d, inout vec2 n) {
  vec2 e = b - a;
  float l = length(e);
  if (l < 0.05) return;
  vec2 m = vec2(e.y, -e.x) / l;
  float o = dot(a, m);
  if (o < 0.0) { m = -m; o = -o; }
  float v = o - dot(q, m) - cut;
  if (v < d) { d = v; n = m; }
}

float body(vec2 q, float s, out vec2 n) {
  float d = 1e3;
  n = vec2(0.0);
  float g = uGap * 0.5;
  side(q, vP01.xy, vP01.zw, g + 0.55 * uGap * fract(s * 7.3), d, n);
  side(q, vP01.zw, vP23.xy, g + 0.55 * uGap * fract(s * 13.7), d, n);
  side(q, vP23.xy, vP23.zw, g + 0.55 * uGap * fract(s * 29.1), d, n);
  side(q, vP23.zw, vP01.xy, g + 0.55 * uGap * fract(s * 41.9), d, n);
  // One corner is chipped off, more on some stones than on others.
  float k = fract(s * 57.7) * 4.0;
  vec2 c = k < 1.0 ? vP01.xy : k < 2.0 ? vP01.zw : k < 3.0 ? vP23.xy : vP23.zw;
  float l = length(c);
  if (l > 0.5) {
    float v = l * (0.98 - 0.2 * fract(s * 91.3)) - uGap - dot(q, c / l);
    if (v < d) { d = v; n = c / l; }
  }
  return d;
}

void main() {
  float s = vMisc.z;
  vec2 n;
  float cell = 1e3;
  side(vRel, vP01.xy, vP01.zw, 0.0, cell, n);
  side(vRel, vP01.zw, vP23.xy, 0.0, cell, n);
  side(vRel, vP23.xy, vP23.zw, 0.0, cell, n);
  side(vRel, vP23.zw, vP01.xy, 0.0, cell, n);
  float a = clamp((cell + 0.6) * uDpr + 0.5, 0.0, 1.0) * smoothstep(0.0, 0.35, vAxis.w);
  float grow = mix(0.25, 1.0, smoothstep(0.25, 1.0, vAxis.w));

  vec2 q = vRel / grow;
  float along = dot(q, vAxis.xy);
  // The joints of the plain fields come close to their stone, so words have an even ground.
  vec3 col = mix(uGrout, uCalm, vMisc.w) * (0.86 + 0.28 * hash(floor(vAt * uDpr)));
  if (vAxis.z < 0.97) {
    vec2 m;
    float w = 0.4 + 0.6 * (1.0 - vAxis.z);
    float d = body(q + vAxis.xy * along * (1.0 / w - 1.0), s, m) * w;
    col = mix(col, vSide * uLevel, clamp(d * grow * uDpr + 0.5, 0.0, 1.0));
  }
  float d = body(q + vAxis.xy * along * (1.0 / vAxis.z - 1.0), s, n);
  float on = clamp(d * grow * uDpr * vAxis.z + 0.5, 0.0, 1.0);
  const vec2 L = vec2(-0.6, -0.8);
  float arris = dot(n, L) * (1.0 - smoothstep(0.0, 1.7, d));
  float tip = dot(vMisc.xy, L) + dot(vMisc.yx, vRel) * 0.03;
  float grain = hash(floor(vAt * uDpr) + s * 71.0) - 0.5;
  vec3 st = vCol * (1.0 + uRelief * (0.3 * arris + 0.2 * tip) + 0.07 * grain);
  st = mix(uGround, st, uLevel);
  col = mix(col, st, on);
  col = mix(uGround, col, shade(vAt));
  outColor = vec4(col * a, a);
}`;

export const BED_PROGRAM: ProgramSource = { name: "mosaic-bed", vs: FS_VS, fs: BED_FS };
export const STONE_PROGRAM: ProgramSource = { name: "mosaic-stone", vs: STONE_VS, fs: STONE_FS };

/** What a frame tells the floor. */
export interface FloorLook {
  w: number;
  h: number;
  u: number;
  // Where the beat's rings start, and their speed in px a second.
  hub: readonly [number, number];
  speed: number;
  turn: Turn;
  laid: number;
  bands: Float32Array;
  // The floor's light, 0..1, from the eased level.
  level: number;
  dark: boolean;
  ground: MockRgb;
  grout: MockRgb;
  // The joints of the plain fields.
  calm: MockRgb;
  hero: VisRect | null;
}

export interface FloorGl {
  // Takes the bed's picture.
  setBed: (cv: OffscreenCanvas) => void;
  // Takes the stones laid so far, `count` of them.
  setStones: (data: Float32Array, count: number) => void;
  draw: (look: FloorLook) => void;
  dispose: () => void;
}

export function createFloorGl(kit: Kit): FloorGl {
  const { gl } = kit;
  const tex = gl.createTexture();
  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  if (!tex || !vao || !vbo) throw new Error("floor allocation failed");
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  for (let i = 0; i < 5; i++) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STONE_FLOATS * 4, i * 16);
    gl.vertexAttribDivisor(i, 1);
  }
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);

  let stones = 0;
  let sent = 0;
  let room = 0;
  let bed = false;
  const rings = new Float32Array(RINGS * 2);
  const rgb = (p: ReturnType<Kit["program"]>, name: string, c: MockRgb) => {
    const l = kit.uniform(p, name);
    if (l) gl.uniform3f(l, c[0] / 255, c[1] / 255, c[2] / 255);
  };
  const common = (p: ReturnType<Kit["program"]>, k: FloorLook) => {
    kit.set2(p, "uSize", k.w, k.h);
    kit.set1(p, "uLevel", k.level);
    rgb(p, "uGround", k.ground);
    const q = k.hero ?? [-1e4, 0, 2e4, k.h];
    kit.set4(p, "uHero", [q[0], q[1], q[2], q[3]]);
    kit.set1(p, "uShade", k.dark ? 0.42 : 0.5);
  };

  return {
    setBed(cv) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      bed = true;
      stones = 0;
      sent = 0;
    },
    setStones(data, count) {
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      if (data.length > room) {
        room = data.length;
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      } else if (count > sent) {
        gl.bufferSubData(gl.ARRAY_BUFFER, sent * STONE_FLOATS * 4, data, sent * STONE_FLOATS, (count - sent) * STONE_FLOATS);
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      sent = count;
      stones = count;
    },
    draw(k) {
      if (!bed) return;
      const p = kit.program(BED_PROGRAM);
      gl.useProgram(p.handle);
      kit.bindTex(p, "uBed", 0, tex);
      common(p, k);
      kit.drawQuad();
      if (stones === 0) return;
      const q = kit.program(STONE_PROGRAM);
      gl.useProgram(q.handle);
      common(q, k);
      kit.set2(q, "uHub", k.hub[0], k.hub[1]);
      kit.set1(q, "uSpeed", k.speed);
      kit.set1(q, "uTurnSecs", TURN_SECS);
      const waves = k.turn.waves.slice(-RINGS);
      rings.fill(0);
      waves.forEach((w, i) => rings.set([w.age, w.to], i * 2));
      const l = kit.uniform(q, "uWaves[0]");
      if (l) gl.uniform2fv(l, rings);
      kit.seti(q, "uCount", waves.length);
      kit.set1(q, "uFace", k.turn.face);
      kit.set1(q, "uLaid", k.laid);
      const b = kit.uniform(q, "uBands[0]");
      if (b) gl.uniform1fv(b, k.bands);
      kit.set1(q, "uGlint", k.dark ? 0.42 : 0.3);
      rgb(q, "uGrout", k.grout);
      rgb(q, "uCalm", k.calm);
      kit.set1(q, "uGap", Math.max(0.7, k.u * 0.12));
      kit.set1(q, "uDpr", kit.size.dpr);
      kit.set1(q, "uRelief", k.dark ? 1 : 0.7);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, stones);
      gl.bindVertexArray(null);
      gl.disable(gl.BLEND);
    },
    dispose() {
      gl.deleteTexture(tex);
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(vbo);
    },
  };
}
