/*
 * The view into the three-mirror scope, one fragment shader. A pixel is folded back across the outer mirrors into
 * the chamber, counting the glass it passed, then across the inner mirrors into one facet; the facet looks at its
 * own spot of the cover at close to the art's own scale. Every crease is a real mirror edge, so its distance is
 * known in pixels and it is drawn bevelled, with a lamp fixed at the top left of the stage.
 */

// -- Local Imports --
import { DIM_SLOTS, MIRRORS, mirrorLines } from "./scope";
import { REACH, SPOTS } from "./spots";
import { FS_VS } from "../shaders";
import { levelLight } from "../shared/lines";

// -- Type Imports --
import type { ScopeField, ScopeState } from "./scope";
import type { Spots } from "./spots";
import type { Kit, ProgramSource } from "../kit";
import type { MockStage } from "../shared/mockStage";

// How far a view strays from the middle of its spot, in cover widths.
const WANDER = 0.035;

const SCOPE_FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uArt;
uniform vec2 uRes;
uniform float uDpr;
uniform vec3 uField;
uniform float uTurn;
uniform float uDrift;
uniform float uLight;
uniform float uGain;
uniform float uFloor;
uniform vec3 uGround;
uniform vec3 uMirror[${MIRRORS}];
uniform float uLv[${MIRRORS}];
uniform vec2 uSpot[${SPOTS}];
uniform vec4 uDim[${DIM_SLOTS}];
uniform float uDimK[${DIM_SLOTS}];
uniform float uPaper;
out vec4 outColor;

const vec2 SLOPE = vec2(-0.5, 0.8660254);
const vec2 MIDDLE = vec2(0.66, 0.19);

float sdRect(vec2 p, vec4 r) {
  vec2 q = abs(p - r.xy - r.zw * 0.5) - r.zw * 0.5;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
}

// The light left at a point: it runs out toward the words, from far px off to near, and over the stage's foot.
float lightAt(vec2 p, float near, float far, float most, vec3 foot) {
  float k = 1.0 - foot.z * smoothstep(uFloor - foot.y, uFloor - foot.x, p.y);
  for (int i = 0; i < ${DIM_SLOTS}; i++) {
    if (uDimK[i] <= 0.0) continue;
    k *= 1.0 - most * uDimK[i] * (1.0 - smoothstep(near, far, sdRect(p, uDim[i])));
  }
  return k;
}

vec3 art(vec2 uv, float lod) {
  vec3 c = textureLod(uArt, uv, lod).rgb;
  vec3 soft = textureLod(uArt, uv, lod + 2.0).rgb;
  return max(c + (c - soft) * 0.55, 0.0);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  float a = uField.z;
  vec2 q = (p - uField.xy) / a;
  float cs = cos(uTurn), sn = sin(uTurn);
  mat2 m = mat2(cs, -sn, sn, cs);
  vec2 t = m * q;

  // Back across the outer mirrors. m carries the stage's directions along; panes counts the rosettes crossed.
  float panes = 0.0;
  float odd = 0.0;
  for (int i = 0; i < 14; i++) {
    bool moved = false;
    if (t.y < 0.0) { t.y = -t.y; m = mat2(m[0].x, -m[0].y, m[1].x, -m[1].y); odd = 1.0 - odd; moved = true; }
    float s = dot(t, SLOPE);
    if (s > 0.0) {
      t -= 2.0 * s * SLOPE;
      m = mat2(m[0] - 2.0 * dot(m[0], SLOPE) * SLOPE, m[1] - 2.0 * dot(m[1], SLOPE) * SLOPE);
      odd = 1.0 - odd; moved = true;
    }
    if (t.x > 1.0) { t.x = 2.0 - t.x; m = mat2(-m[0].x, m[0].y, -m[1].x, m[1].y); odd = 1.0 - odd; panes += 1.0; moved = true; }
    if (!moved) break;
  }
  // The middle of this copy of the chamber on the stage, so a whole pane keeps one light.
  vec2 pane = p + a * (transpose(m) * (MIDDLE - t));

  float seam = min(min(t.y, -dot(t, SLOPE)), 1.0 - t.x) * a;
  vec2 whole = t;

  // Across the inner mirrors into a facet, keeping its nearest crease and the side of it the facet lies on.
  float crease = 1e3;
  vec2 nrm = vec2(0.0);
  int id = 0;
  float lv = 0.0;
  const int SEQ[5] = int[5](3, 0, 1, 2, 4);
  for (int j = 0; j < ${MIRRORS}; j++) {
    int i = SEQ[j];
    float s = dot(t, uMirror[i].xy) - uMirror[i].z;
    vec2 n = uMirror[i].xy;
    float d = abs(s) * a;
    if (d < crease) { crease = d; nrm = (s > 0.0 ? -1.0 : 1.0) * (transpose(m) * n); }
    if (s > 0.0) {
      t -= 2.0 * s * n;
      m = mat2(m[0] - 2.0 * dot(m[0], n) * n, m[1] - 2.0 * dot(m[1], n) * n);
      id += i + 1;
      lv = uLv[i];
    }
  }
  float r = length(whole);

  // The facet's view of its spot: it wanders and turns there, bent at the bevel.
  float bevel = 1.0 - smoothstep(0.0, 7.0, crease);
  int k = id % ${SPOTS};
  float fk = float(id);
  float an = uDrift * (0.55 + 0.12 * float(k)) * (id % 2 == 0 ? 1.0 : -1.0) + fk * 1.9;
  vec2 v = (t - vec2(0.42, 0.13)) * a;
  v += (m * nrm) * bevel * 9.0;
  float ca = cos(an), sa = sin(an);
  v = mat2(ca, -sa, sa, ca) * v;
  const float TEXELS = 1.15;
  vec2 wander = ${WANDER.toFixed(3)} * vec2(sin(uDrift * 0.8 + fk), cos(uDrift * 0.63 + fk * 2.1));
  // A last pair of mirrors keeps the view on its spot, off any lettering beside it.
  const float KEEP = ${(REACH - WANDER).toFixed(3)};
  vec2 off = v * TEXELS / 512.0;
  off = abs(mod(off - KEEP, 4.0 * KEEP) - 2.0 * KEEP) - KEEP;
  vec2 uv = uSpot[k] + wander + off;
  vec3 c = art(uv, max(0.0, log2(TEXELS / uDpr)));

  // Coloured glass: richer than the print, and deeper in colour the thicker the facet is cut.
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(l), c, 1.55), 0.0) * uGain * mix(1.0, 0.86, uPaper);
  vec2 lamp = normalize(vec2(-0.55, -0.83));
  float thick = 0.8 + 0.85 * fract(fk * 0.618 + 0.25);
  float top = max(c.r, max(c.g, c.b)) + 1e-4;
  c = top * pow(c / top, vec3(thick * 1.15)) * (1.2 - 0.22 * thick) * (0.94 + 0.3 * lv) * (odd > 0.5 ? 0.9 : 1.06);
  // A facet leans its own way, so as the field turns one after another faces the lamp and takes a sheen.
  float lean = dot(transpose(m) * vec2(cos(fk * 2.4), sin(fk * 2.4)), lamp);
  c *= 0.9 + 0.22 * lean;
  c += smoothstep(0.72, 1.0, lean) * 0.1 * (0.4 + 0.6 * dot(p - pane, lamp) / a) * (0.5 + l);
  // Roll the brightest off by their strongest channel, so a pale piece keeps its colour.
  float peak = max(c.r, max(c.g, c.b));
  c *= peak > 0.7 ? (0.7 + 0.3 * (1.0 - exp(-(peak - 0.7) / 0.3))) / peak : 1.0;

  // The cut edge: the side toward the lamp catches it, the other falls into shade.
  float face = dot(nrm, lamp);
  float edge = 1.0 - smoothstep(4.6, 5.8, crease);
  c *= 1.0 + edge * 0.55 * face;
  // Light let in by the lit edge gathers inside the far one.
  c *= 1.0 + (1.0 - edge) * 0.5 * exp(-(crease - 5.0) / 16.0) * max(-face, 0.0);
  float shine = (1.0 - smoothstep(0.6, 1.5, abs(crease - 5.4))) * max(face, 0.0);
  c += shine * 0.35 * (0.3 + l);
  float cut = 1.0 - smoothstep(0.5, 1.3, crease);
  c = mix(c, c * 0.25, cut);

  // The outer mirrors meet in a hairline, with a glint that slides along it.
  float hair = 1.0 - smoothstep(0.4, 1.2, seam);
  float slide = pow(0.5 + 0.5 * sin(r * 9.0 - uDrift * 2.2), 12.0);
  c = mix(c, c * 0.45 + slide * 0.5, hair * 0.8);

  // Every pane further out is one more reflection: less light, and colder.
  float keep = pow(mix(0.8, 0.84, uPaper), panes) * lightAt(pane, 0.2 * a, 0.62 * a, 0.8, vec3(-0.3 * a, 0.25 * a, 0.8)) * lightAt(p, 0.0, 90.0, 0.62, vec3(-6.0, 48.0, 0.8));
  c *= mix(vec3(1.0), vec3(0.66, 0.93, 1.14), 1.0 - pow(0.7, panes));
  keep *= uLight;
  outColor = vec4(mix(uGround, min(c, 1.0), clamp(keep, 0.0, 1.0)), 1.0);
}`;

export const SCOPE_PROGRAM: ProgramSource = { name: "cover-kaleidoscope-scope", vs: FS_VS, fs: SCOPE_FS };

export interface Scope {
  load: (up: OffscreenCanvas, spots: Spots) => void;
  draw: (st: MockStage, field: ScopeField, m: ScopeState, level: number) => void;
  dispose: () => void;
}

export function createScopeView(kit: Kit): Scope {
  const { gl } = kit;
  let tex: WebGLTexture | null = null;
  let spots: Spots | null = null;
  const lines = new Float32Array(MIRRORS * 3);
  const dim = new Float32Array(DIM_SLOTS * 4);
  const dimK = new Float32Array(DIM_SLOTS);

  return {
    load(up, picked) {
      spots = picked;
      tex ??= gl.createTexture();
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, up);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT);
    },
    draw(st, field, m, level) {
      if (!tex || !spots) return;
      const p = kit.program(SCOPE_PROGRAM);
      gl.useProgram(p.handle);
      kit.set2(p, "uRes", kit.size.w, kit.size.h);
      kit.set1(p, "uDpr", st.dpr);
      gl.uniform3f(kit.uniform(p, "uField"), field.x, field.y, field.a * m.size);
      kit.set1(p, "uTurn", m.turn);
      kit.set1(p, "uDrift", m.drift);
      kit.set1(p, "uLight", levelLight(level, 0.82));
      kit.set1(p, "uGain", spots.gain);
      kit.set1(p, "uFloor", field.floor);
      kit.set1(p, "uPaper", st.light);
      gl.uniform3f(kit.uniform(p, "uGround"), st.ground[0] / 255, st.ground[1] / 255, st.ground[2] / 255);
      gl.uniform3fv(kit.uniform(p, "uMirror"), mirrorLines(m, lines));
      gl.uniform1fv(kit.uniform(p, "uLv"), m.lv);
      gl.uniform2fv(kit.uniform(p, "uSpot"), spots.at);
      dimK.fill(0);
      field.dim.forEach((d, i) => {
        dim.set(d.rect, i * 4);
        dimK[i] = d.k;
      });
      gl.uniform4fv(kit.uniform(p, "uDim"), dim);
      gl.uniform1fv(kit.uniform(p, "uDimK"), dimK);
      kit.bindTex(p, "uArt", 0, tex);
      kit.drawQuad();
    },
    dispose() {
      if (tex) gl.deleteTexture(tex);
      tex = null;
    },
  };
}
