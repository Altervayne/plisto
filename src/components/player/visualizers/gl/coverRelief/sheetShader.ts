/*
 * The canyon seen from above under one raking light from the upper left, the light the tile's relief takes: flat card
 * in the cover's colours, a visible thickness at each cut, and shadows that lengthen and soften with the height of
 * the sheet that casts them.
 */

// -- Local Imports --
import { SHEETS } from "./canyon";

export const CANYON_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
const int N = ${SHEETS};
uniform sampler2DArray uCuts;
uniform vec2 uStage;
uniform float uDpr;
uniform vec2 uFocus;
uniform float uZ[N];
uniform float uSlide[N];
uniform vec3 uInk[N + 1];
uniform vec4 uTile;
uniform float uTileRad;
uniform float uTileZ;
uniform float uLight;
uniform float uLevel;
in vec2 vUv;
out vec4 outColor;

// Toward the light, in css px per px of height.
const vec2 SUN = vec2(-0.72, -0.86);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

float cut(int i, vec2 p) {
  vec2 q = uFocus + (p - uFocus) / uSlide[i];
  return texture(uCuts, vec3(q / uStage, float(i))).r * uSlide[i];
}

float tileAt(vec2 p) {
  vec2 q = abs(p - uTile.xy - uTile.zw * 0.5) - uTile.zw * 0.5 + uTileRad;
  return uTileRad - length(max(q, 0.0)) - min(max(q.x, q.y), 0.0);
}

// The light that reaches height z at p, past every sheet above it: x the raking light, y the open sky.
vec2 lightAt(int i, float z, vec2 p) {
  float sun = 1.0, sky = 1.0;
  for (int j = i + 1; j < N; j++) {
    float gap = max(uZ[j] - z, 0.0);
    float pen = 0.8 + gap * 0.16;
    sun = min(sun, 1.0 - smoothstep(-pen, pen, cut(j, p + SUN * gap)));
    if (j < i + 4) sky *= 1.0 - 0.3 * smoothstep(-6.0 - gap * 1.1, gap * 0.5, cut(j, p));
  }
  float up = max(uTileZ - z, 0.0);
  if (up > 0.0) {
    sun = min(sun, 1.0 - smoothstep(-2.0 - up * 0.25, 2.0 + up * 0.25, tileAt(p + SUN * up)));
    sky *= 1.0 - 0.4 * smoothstep(-34.0, 4.0, tileAt(p));
  }
  return vec2(sun, sky);
}

// Paper tooth: fine grain, a looser mottle and a few long fibres, its own on every sheet.
float tooth(vec2 p, int i) {
  vec2 o = p + float(i) * vec2(37.0, 91.0);
  float g = hash(floor(o * uDpr) + 0.5) - 0.5;
  float m = noise(o * 0.9) + noise(o * 0.23) - 1.0;
  float a = float(i) * 0.7 + 0.4;
  vec2 r = mat2(cos(a), -sin(a), sin(a), cos(a)) * o;
  float fibre = smoothstep(0.83, 0.95, noise(r * vec2(0.09, 1.3)));
  return g * 0.035 + m * 0.022 + fibre * 0.03;
}

vec3 lit(vec3 ink, vec2 l, float grain) {
  vec3 shade = mix(vec3(0.20, 0.23, 0.33), vec3(0.56, 0.59, 0.70), uLight);
  vec3 sun = 1.0 - shade * 0.92;
  return ink * (shade * l.y + sun * l.x * (0.75 + 0.25 * l.y)) * (1.0 + grain);
}

void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uStage;
  vec3 acc = vec3(0.0);
  float rem = 1.0;
  for (int i = N - 1; i >= 0; i--) {
    float d = cut(i, p);
    float thick = 1.6 + 0.28 * float(i);
    float body = clamp((d + thick) * uDpr + 0.5, 0.0, 1.0);
    if (body <= 0.0) continue;
    vec2 l = lightAt(i, uZ[i], p);
    float g = tooth(p, i);
    vec3 col = lit(uInk[i + 1], l, g);
    float top = clamp(d * uDpr + 0.5, 0.0, 1.0);
    if (d < 7.0) {
      vec2 e = vec2(cut(i, p + vec2(1.5, 0.0)) - cut(i, p - vec2(1.5, 0.0)), cut(i, p + vec2(0.0, 1.5)) - cut(i, p - vec2(0.0, 1.5)));
      // The cut face looks out over the hole, away from the card.
      float face = dot(-e / max(length(e), 1e-3), normalize(SUN));
      vec3 core = mix(uInk[i + 1], vec3(1.0, 0.98, 0.94), 0.42);
      vec3 side = core * mix(0.30, 1.12, smoothstep(-0.5, 0.8, face)) * mix(0.55, 1.0, l.x);
      col *= 1.0 + 0.10 * face * (1.0 - smoothstep(0.0, 7.0, d));
      col = mix(side, col, top);
    }
    acc += rem * body * col;
    rem *= 1.0 - body;
    if (rem < 0.004) break;
  }
  if (rem >= 0.004) acc += rem * lit(uInk[0], lightAt(-1, 0.0, p), tooth(p, 11));
  float level = mix(mix(0.55, 1.15, uLevel), mix(0.9, 1.0, uLevel), uLight);
  outColor = vec4(clamp(acc * level, 0.0, 1.0), 1.0);
}`;
