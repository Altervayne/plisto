/*
 * Shatter's wall on the GPU. The mural, the slab faces and the broken section are painted once on canvas and held as
 * textures; a frame places each slab's triangles over them in a multisampled target, lays the panel's canvas layer
 * and the dust over that, and copies the whole stage to the scene, shifted by the jolt.
 */

// -- Local Imports --
import { FS_VS } from "../shaders";
import { mixRgb, tones } from "../shared/concrete";
import { KIND, VERTEX, slabMesh } from "./wallMesh";
import { KX, KY, LX, LY, place } from "./wall";

// -- Type Imports --
import type { Slab } from "./slabs";
import type { Placed, Wall } from "./wall";
import type { Kit, Program, ProgramSource } from "../kit";
import type { Mote } from "../shared/concrete";

const SLAB_VS = `#version 300 es
layout(location = 0) in vec4 aP;
layout(location = 1) in vec4 aK;
uniform vec4 uPose[3];
uniform vec4 uView;
uniform vec3 uCast;
uniform vec2 uFoot;
uniform float uLight;
uniform float uScale;
flat out int vKind;
flat out float vValue;
out vec2 vScreen;
out vec2 vWall;
vec2 put(vec2 q) { return uPose[1].xy + mat2(uPose[0].xy, uPose[0].zw) * q; }
void main() {
  int kind = int(aK.x);
  float lift = uPose[1].z;
  vec2 p = put(aP.xy);
  bool hide = false;
  vValue = 0.0;
  if (uCast.z > 0.5) {
    kind = 6;
    p += uCast.xy;
  } else if (kind == ${KIND.penumbra}) {
    p += vec2(${LX + KX}, ${LY + KY}) * lift * aK.y;
    hide = lift <= 0.8;
  } else if (kind == ${KIND.side}) {
    int corner = int(aK.y);
    vec2 u = put(aP.xy);
    vec2 v = put(aP.zw);
    vec2 n = vec2(v.y - u.y, u.x - v.x) * aK.z;
    hide = n.x * ${KX} + n.y * ${KY} <= 0.0;
    p = ((corner & 1) == 1 ? v : u) + ((corner & 2) == 2 ? uFoot : vec2(0.0));
    vValue = mix(0.2, 0.14, uLight) + 0.4 * max(0.0, n.y / max(1e-4, length(n)));
  } else if (kind == ${KIND.foot}) {
    p += uFoot;
  } else if (kind == ${KIND.bar}) {
    vec2 u = put(aP.xy) + uFoot * 0.5;
    vec2 v = put(aP.zw) + uFoot * 0.5;
    vec2 d = normalize(v - u + vec2(1e-5, 0.0));
    float off = aK.w < 0.5 ? 7.0 : aK.w < 1.5 ? 0.0 : -0.7;
    p = (aK.z > 0.5 ? v : u) + vec2(-d.y, d.x) * aK.y + off * uScale;
    vValue = aK.w;
  }
  vKind = kind;
  vScreen = p - uPose[2].zw;
  vWall = aP.xy + uPose[2].xy;
  vec2 ndc = p * uView.z / uView.xy * 2.0 - 1.0;
  gl_Position = hide ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

const SLAB_FS = `#version 300 es
precision highp float;
uniform sampler2D uFaces;
uniform sampler2D uGrit;
uniform vec4 uPose[3];
uniform vec4 uView;
uniform vec3 uBase;
uniform float uLight;
uniform float uCastAlpha;
uniform float uShade;
flat in int vKind;
flat in float vValue;
in vec2 vScreen;
in vec2 vWall;
out vec4 outColor;
vec4 ink(vec3 c, float a) { return vec4(c * a, a); }
void main() {
  if (vKind == 6) outColor = ink(vec3(0.0), uCastAlpha);
  else if (vKind == ${KIND.penumbra}) outColor = ink(vec3(0.0), mix(0.19, 0.11, uLight) * uShade);
  else if (vKind == ${KIND.side}) outColor = vec4(texture(uGrit, vScreen / 220.0).rgb * (1.0 - vValue), 1.0);
  else if (vKind == ${KIND.foot}) outColor = ink(vec3(0.0), 0.3);
  else if (vKind == ${KIND.bar}) {
    if (vValue < 0.5) outColor = ink(vec3(0.0), 0.45);
    else if (vValue < 1.5) outColor = vec4(vec3(44.0, 32.0, 26.0) / 255.0, 1.0);
    else outColor = vec4(mix(vec3(82.0, 66.0, 54.0), vec3(112.0, 88.0, 70.0), uLight) / 255.0, 1.0);
  } else if (vKind == ${KIND.face}) {
    bool inStage = all(greaterThanEqual(vWall, vec2(0.0))) && all(lessThanEqual(vWall, uView.xy / uView.z));
    vec3 c = inStage ? textureLod(uFaces, vWall * uView.z / uView.xy, 0.0).rgb : uBase;
    float sh = uPose[1].w * 0.9;
    if (sh > 0.0) c = mix(c, vec3(255.0, 250.0, 238.0) / 255.0, min(0.3, sh * mix(0.5, 0.8, uLight)));
    else c *= 1.0 - min(0.5, -sh);
    outColor = vec4(c, 1.0);
  } else outColor = ink(uLight > 0.5 ? vec3(30.0, 28.0, 26.0) / 255.0 : vec3(0.0), mix(0.42, 0.3, uLight));
}`;

// A picture over the whole stage (0), the loudness's pool of light (1), or the finished stage shifted by the jolt (2).
const STAGE_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform int uMode;
uniform float uAlpha;
uniform vec4 uView;
uniform vec4 uPool;
uniform vec2 uFrom;
uniform vec2 uShift;
in vec2 vUv;
out vec4 outColor;
void main() {
  if (uMode == 2) {
    outColor = texture(uTex, vUv - uShift / uView.xy);
    return;
  }
  vec2 px = vec2(gl_FragCoord.x, uView.y - gl_FragCoord.y);
  if (uMode == 0) {
    outColor = vec4(texture(uTex, px / vec2(textureSize(uTex, 0))).rgb, 1.0) * uAlpha;
    return;
  }
  // A two-circle gradient as canvas has it: from the 10 px circle at uFrom to the circle uPool, its far root.
  vec2 d = px / uView.z - uFrom;
  vec2 c = uPool.xy - uFrom;
  float dr = uPool.z - 10.0;
  float a2 = dot(c, c) - dr * dr;
  float b = dot(d, c) + 10.0 * dr;
  float k = dot(d, d) - 100.0;
  float t = clamp((b - sqrt(max(0.0, b * b - a2 * k))) / a2, 0.0, 1.0);
  float a = uAlpha * (1.0 - t);
  outColor = vec4(vec3(255.0, 246.0, 228.0) / 255.0 * (1.0 - t) * a, a);
}`;

const DUST_VS = `#version 300 es
layout(location = 0) in vec4 aMote;
uniform vec4 uView;
flat out vec3 vMote;
out vec2 vOff;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float soft = aMote.w < 0.0 ? 1.0 : 0.0;
  float r = abs(aMote.w);
  float reach = soft > 0.5 ? r * 2.0 : r + 1.0 / uView.z;
  vOff = corner * reach;
  vMote = vec3(r, aMote.z, soft);
  vec2 ndc = (aMote.xy + vOff) * uView.z / uView.xy * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}`;

const DUST_FS = `#version 300 es
precision highp float;
uniform vec4 uView;
uniform vec3 uColor;
flat in vec3 vMote;
in vec2 vOff;
out vec4 outColor;
void main() {
  float d = length(vOff);
  float a;
  if (vMote.z > 0.5) {
    float k = d / (vMote.x * 2.0);
    a = k < 0.5 ? mix(0.6, 0.22, k * 2.0) : max(0.0, mix(0.22, 0.0, k * 2.0 - 1.0));
  } else a = clamp((vMote.x - d) * uView.z + 0.5, 0.0, 1.0);
  a *= vMote.y;
  outColor = vec4(uColor * a, a);
}`;

const SLAB_PROGRAM: ProgramSource = { name: "shatter-slabs", vs: SLAB_VS, fs: SLAB_FS };
const STAGE_PROGRAM: ProgramSource = { name: "shatter-stage", vs: FS_VS, fs: STAGE_FS };
const DUST_PROGRAM: ProgramSource = { name: "shatter-dust", vs: DUST_VS, fs: DUST_FS };

export const WALL_PROGRAMS: readonly ProgramSource[] = [SLAB_PROGRAM, STAGE_PROGRAM, DUST_PROGRAM];

/** The frame the wall is drawn into: css size, pixel ratio and theme. */
export interface View {
  w: number;
  h: number;
  dpr: number;
  light: boolean;
}

/** The wall as it stands this frame: the broken one, or the bare casting, and the old one dissolving over it. */
export interface WallView {
  wall: Wall | null;
  ghost: OffscreenCanvas | null;
  fade: number;
}

export interface WallGl {
  // Opens the frame and draws the wall.
  begin: (v: View, view: WallView, cast: OffscreenCanvas) => void;
  pool: (from: readonly [number, number], to: readonly [number, number], far: number, alpha: number) => void;
  // Turns to the single-sampled stage, for what lies over the wall.
  over: () => void;
  dust: (motes: readonly Mote[], colour: readonly number[], alpha: number) => void;
  // Copies the stage to the scene, moved by (sx, sy) css px.
  end: (sx: number, sy: number) => void;
  dispose: () => void;
}

interface Mesh {
  wall: Wall;
  vao: WebGLVertexArrayObject;
  vbo: WebGLBuffer;
  faces: WebGLTexture;
  mural: WebGLTexture;
  grit: WebGLTexture;
  runs: Map<Slab, { start: number; face: number; count: number; faces: number }>;
}

export function createWallGl(kit: Kit): WallGl {
  const { gl } = kit;
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
  const msaa = gl.createFramebuffer();
  const colour = gl.createRenderbuffer();
  const stencil = gl.createRenderbuffer();
  const flat = gl.createFramebuffer();
  const stageTex = gl.createTexture();
  const dustVao = gl.createVertexArray();
  const dustVbo = gl.createBuffer();
  let tw = 0;
  let th = 0;
  let view: View = { w: 1, h: 1, dpr: 1, light: false };
  let mesh: Mesh | null = null;
  // The canvases held as textures apart from a wall's own.
  const held = new Map<string, { of: OffscreenCanvas; tex: WebGLTexture }>();
  const pose = new Float32Array(12);
  let motesData = new Float32Array(0);

  gl.bindVertexArray(dustVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, dustVbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(0, 1);
  gl.bindVertexArray(null);

  const texture = (of: OffscreenCanvas, wrap: number = gl.CLAMP_TO_EDGE) => {
    const tex = gl.createTexture();
    if (!tex) throw new Error("texture allocation failed");
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, of);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return tex;
  };

  const keep = (name: string, of: OffscreenCanvas) => {
    let k = held.get(name);
    if (k?.of !== of) {
      if (k) gl.deleteTexture(k.tex);
      k = { of, tex: texture(of) };
      held.set(name, k);
    }
    return k.tex;
  };

  const drop = () => {
    if (!mesh) return;
    gl.deleteVertexArray(mesh.vao);
    gl.deleteBuffer(mesh.vbo);
    for (const t of [mesh.faces, mesh.mural, mesh.grit]) gl.deleteTexture(t);
    mesh = null;
  };

  const build = (wall: Wall): Mesh => {
    drop();
    const data: number[] = [];
    const runs: Mesh["runs"] = new Map();
    for (const b of wall.slabs) {
      if (b.gone) continue;
      const start = data.length / VERTEX;
      slabMesh(data, b.poly, b.c, wall.stubs.get(b) ?? [], wall.thick * 0.15, wall.st.s);
      const count = data.length / VERTEX - start;
      // The face's run sits before the rim's band of six vertices an edge.
      const faces = (b.poly.length - 2) * 3;
      runs.set(b, { start, count, faces, face: start + count - b.poly.length * 6 - faces });
    }
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    if (!vao || !vbo) throw new Error("buffer allocation failed");
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, VERTEX * 4, i * 16);
    }
    gl.bindVertexArray(null);
    return { wall, vao, vbo, runs, faces: texture(wall.faces), mural: texture(wall.mural), grit: texture(wall.section, gl.REPEAT) };
  };

  const resize = (w: number, h: number) => {
    if (w === tw && h === th) return;
    tw = w;
    th = h;
    for (const [buf, format, at] of [[colour, gl.RGBA8, gl.COLOR_ATTACHMENT0], [stencil, gl.STENCIL_INDEX8, gl.STENCIL_ATTACHMENT]] as const) {
      gl.bindRenderbuffer(gl.RENDERBUFFER, buf);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, msaa);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, buf);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, stageTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, flat);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, stageTex, 0);
  };

  const uniforms = (src: ProgramSource): Program => {
    const p = kit.program(src);
    gl.useProgram(p.handle);
    const l = kit.uniform(p, "uView");
    if (l) gl.uniform4f(l, tw, th, view.dpr, 0);
    return p;
  };

  const picture = (mode: number, tex: WebGLTexture | null, alpha: number) => {
    const p = uniforms(STAGE_PROGRAM);
    if (tex) kit.bindTex(p, "uTex", 0, tex);
    kit.seti(p, "uMode", mode);
    kit.set1(p, "uAlpha", alpha);
    return p;
  };

  const slabs = (m: Mesh) => {
    const { wall } = m;
    const T = wall.thick;
    // The wall keeps the theme it was cast in until the new one dissolves in.
    const { light } = wall.st;
    const all: Placed[] = wall.slabs.filter((b) => !b.gone).map((b) => place(b, wall));
    const p = uniforms(SLAB_PROGRAM);
    kit.bindTex(p, "uGrit", 1, m.grit);
    kit.bindTex(p, "uFaces", 0, m.faces);
    const base = mixRgb(tones(light).face, tones(light).shade, light ? 0 : 0.4);
    gl.uniform3f(kit.uniform(p, "uBase"), base[0] / 255, base[1] / 255, base[2] / 255);
    kit.set2(p, "uFoot", KX * T, KY * T);
    kit.set1(p, "uLight", light ? 1 : 0);
    kit.set1(p, "uScale", wall.st.s);
    const at = kit.uniform(p, "uPose[0]");
    const cast = kit.uniform(p, "uCast");
    const set = (q: Placed) => {
      pose.set([q.m[0], q.m[1], q.m[2], q.m[3], q.m[4] + q.m[0] * q.b.c[0] + q.m[2] * q.b.c[1], q.m[5] + q.m[1] * q.b.c[0] + q.m[3] * q.b.c[1]]);
      pose.set([Math.max(0, q.z), q.p.lean, q.b.c[0], q.b.c[1], q.top[0][0], q.top[0][1]], 6);
      gl.uniform4fv(at, pose);
    };
    const shade = kit.uniform(p, "uShade");
    gl.uniform1f(shade, 1);
    gl.bindVertexArray(m.vao);
    // One flat shadow of the whole wall on the mural: each sample takes it once, however many slabs cover it.
    gl.enable(gl.STENCIL_TEST);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
    for (const [k, a] of [[1.1, light ? 0.2 : 0.3], [0.86, light ? 0.32 : 0.46]]) {
      gl.clearStencil(0);
      gl.clear(gl.STENCIL_BUFFER_BIT);
      gl.stencilFunc(gl.EQUAL, 0, 0xff);
      kit.set1(p, "uCastAlpha", a);
      for (const q of all) {
        const h = (T + Math.max(-T * 0.8, q.z)) * k;
        const run = m.runs.get(q.b);
        if (!run) continue;
        set(q);
        gl.uniform3f(cast, (LX + KX) * h, (LY + KY) * h, 1);
        gl.drawArrays(gl.TRIANGLES, run.face, run.faces);
      }
    }
    gl.disable(gl.STENCIL_TEST);
    gl.uniform3f(cast, 0, 0, 0);
    // The shade at the foot of a slab's sides stays inside the foot's outline, and lands once: each slab marks its
    // foot in the stencil with a value of its own.
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.enable(gl.STENCIL_TEST);
    let mark = 0;
    for (const q of all) {
      const run = m.runs.get(q.b);
      if (!run) continue;
      set(q);
      if (++mark > 255) {
        gl.clear(gl.STENCIL_BUFFER_BIT);
        mark = 1;
      }
      const n = q.b.poly.length * 6;
      const foot = run.start + run.faces * 4 + n;
      gl.stencilFunc(gl.ALWAYS, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      gl.drawArrays(gl.TRIANGLES, run.start, foot - run.start);
      gl.colorMask(false, false, false, false);
      gl.stencilFunc(gl.ALWAYS, mark, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
      gl.uniform3f(cast, KX * T, KY * T, 1);
      gl.drawArrays(gl.TRIANGLES, run.face, run.faces);
      gl.colorMask(true, true, true, true);
      gl.uniform3f(cast, 0, 0, 0);
      gl.stencilFunc(gl.EQUAL, mark, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.ZERO);
      gl.drawArrays(gl.TRIANGLES, foot, n);
      gl.stencilFunc(gl.ALWAYS, 0, 0xff);
      gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
      // The bars.
      gl.drawArrays(gl.TRIANGLES, foot + n, run.face - foot - n);
    }
    gl.disable(gl.STENCIL_TEST);
    // Every face over every side: the faces never overlap, so no slab's depth lies on a neighbour. A slab a shock has
    // lifted throws a soft shadow on the ones drawn before it, in an order that never changes.
    for (const q of all) {
      const run = m.runs.get(q.b);
      if (!run) continue;
      set(q);
      const lift = q.b.z * T;
      if (lift > 0.8) {
        gl.uniform1f(shade, Math.min(1, q.b.z * 1.5));
        pose[6] = lift;
        gl.uniform4fv(at, pose);
        gl.drawArrays(gl.TRIANGLES, run.start, run.faces * 4);
        set(q);
      }
      gl.drawArrays(gl.TRIANGLES, run.face, run.start + run.count - run.face);
    }
  };

  return {
    begin(v, { wall, ghost, fade }, cast) {
      view = v;
      resize(kit.size.w, kit.size.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, msaa);
      gl.viewport(0, 0, tw, th);
      gl.disable(gl.BLEND);
      const own = wall && wall.st.w === v.w && wall.st.h === v.h ? wall : null;
      if (!own) {
        picture(0, keep("cast", cast), 1);
        kit.drawQuad();
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        return;
      }
      if (mesh?.wall !== own) mesh = build(own);
      picture(0, mesh.mural, 1);
      kit.drawQuad();
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      slabs(mesh);
      if (ghost && fade > 0) {
        picture(0, keep("ghost", ghost), fade * fade * (3 - 2 * fade));
        kit.drawQuad();
      } else {
        const k = held.get("ghost");
        if (k) gl.deleteTexture(k.tex);
        held.delete("ghost");
      }
    },
    pool(from, to, far, alpha) {
      const p = picture(1, null, alpha);
      kit.set2(p, "uFrom", from[0], from[1]);
      gl.uniform4f(kit.uniform(p, "uPool"), to[0], to[1], far, 0);
      kit.drawQuad();
    },
    over() {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, msaa);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, flat);
      gl.blitFramebuffer(0, 0, tw, th, 0, 0, tw, th, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, flat);
    },
    dust(motes, col, alpha) {
      if (!motes.length) return;
      if (motesData.length < motes.length * 4) motesData = new Float32Array(motes.length * 8);
      motes.forEach((q, i) => {
        const k = q.age / q.life;
        // A negative radius marks a soft puff, which swells as it goes.
        motesData.set([q.x, q.y, alpha * Math.min(1, k * 8) * (1 - k), q.r > 2.2 ? -q.r * (1 + k * 1.5) : q.r], i * 4);
      });
      const p = uniforms(DUST_PROGRAM);
      gl.uniform3f(kit.uniform(p, "uColor"), col[0] / 255, col[1] / 255, col[2] / 255);
      gl.bindVertexArray(dustVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, dustVbo);
      gl.bufferData(gl.ARRAY_BUFFER, motesData.subarray(0, motes.length * 4), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, motes.length);
    },
    end(sx, sy) {
      gl.disable(gl.BLEND);
      const scene = kit.boundTarget();
      kit.bindTarget(scene);
      const p = picture(2, stageTex, 1);
      // The edge row fills the strip the shift uncovers.
      kit.set2(p, "uShift", sx * view.dpr, -sy * view.dpr);
      kit.drawQuad();
      gl.bindVertexArray(null);
    },
    dispose() {
      drop();
      for (const k of held.values()) gl.deleteTexture(k.tex);
      held.clear();
      gl.deleteFramebuffer(msaa);
      gl.deleteFramebuffer(flat);
      gl.deleteRenderbuffer(colour);
      gl.deleteRenderbuffer(stencil);
      gl.deleteTexture(stageTex);
      gl.deleteVertexArray(dustVao);
      gl.deleteBuffer(dustVbo);
    },
  };
}
