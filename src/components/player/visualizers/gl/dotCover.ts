/*
 * Dot cover: the album cover redrawn as a square matrix of its own sampled colors, each dot sized by its
 * pixel's tone, on a paper or near-black backing that keeps the cover's size and radius. The bass
 * envelope breathes the whole image, every dot swelling as the matrix opens slightly from its centre, and
 * each beat pushes a ring ripple through the dots. The ripple carries on through an echo: a coarse field
 * of the cover's blurred colors across the stage above the seek bar, hushed behind the words.
 *
 * With the cover in a corner the backing and the matrix move into the corner tile, at a dot count that
 * follows the tile's width, and the echo stays centred on the anchor, raised near it so the middle of the
 * stage still carries the scene.
 *
 * Paints real color in both themes, so it composites straight with no bloom.
 */

// -- Local Imports --
import { createCoverTexture } from "./coverTexture";
import { createDots, DOT_FS, DOT_PRELUDE } from "./dots";
import { FS_VS } from "./shaders";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource, Rect } from "./kit";

// Matrix size across the cover, in ambient and in the Player.
const MATRIX_AMBIENT = 46;
const MATRIX_PLAYER = 40;
// The echo's grid pitch in CSS pixels, in ambient and in the Player.
const ECHO_PITCH_AMBIENT = 26;
const ECHO_PITCH_PLAYER = 20;

// -- Tunables: the cover in a corner --
// The matrix's dot pitch in the corner tile, in CSS pixels, and the dot counts it is held between.
const CORNER_DOT_PX = 6;
const CORNER_MATRIX_MIN = 10;
const CORNER_MATRIX_MAX = 40;
// The corner tile's radius in CSS pixels; the layout carries the anchor's radius only.
const CORNER_TILE_RADIUS = 12;
// How much the echo's dots grow and strengthen at the anchor, and how fast that falls off in anchor widths.
const ECHO_CORNER_GAIN = 0.6;
const ECHO_CORNER_FALL = 1.6;

/** The matrix size across a corner tile `tileCss` CSS pixels wide. */
export function dotMatrixSize(tileCss: number): number {
  return Math.min(CORNER_MATRIX_MAX, Math.max(CORNER_MATRIX_MIN, Math.round(tileCss / CORNER_DOT_PX)));
}

// The echo's lift around the anchor, spliced in only when the cover sits in a corner.
const ECHO_LIFT_SIZE = `
  float lift = 1.0 + ${ECHO_CORNER_GAIN.toFixed(3)} * exp(-d * ${ECHO_CORNER_FALL.toFixed(3)});
  s *= lift;`;
const ECHO_LIFT_FADE = `
  fade *= lift;`;

// Mode 0 draws the cover itself as an N x N matrix; mode 1 draws the echo field. The corner variant lifts
// the echo around the anchor; the matrix reads its rect from uCover either way.
const dotCoverVs = (corner: boolean) => `${DOT_PRELUDE}
uniform sampler2D uCoverTex;
uniform int uMode;
uniform int uN;
uniform vec2 uOrigin;
uniform float uPitch;
uniform int uCols;
uniform vec4 uField;
void main() {
  vec2 cc = coverCenter();
  float side = uCover.z;
  if (uMode == 0) {
    int gx = gl_InstanceID % uN, gy = gl_InstanceID / uN;
    vec2 uv = (vec2(float(gx), float(gy)) + 0.5) / float(uN);
    float pitch = side / float(uN);
    vec3 col = textureLod(uCoverTex, uv, 2.6).rgb;
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    vec2 rel = (uv - 0.5) * side;
    // The matrix keeps the cover's rounded corners.
    if (sdRound(rel, vec2(side * 0.5), uRadius) > -pitch * 0.35) { hide(); return; }
    float d = length(rel) / side;
    vec2 c = cc + rel * (1.0 + 0.035 * uEnvB);
    float w = beatWave(d, 0.9, 0.055, 1.6);
    c += normalize(rel + 1e-4) * w * pitch * 0.8;
    float shimmer = uEnvH * (0.5 + 0.5 * sin(d * 46.0 - uTime * 4.0));
    float s = 0.33 + 0.15 * (uLight > 0.5 ? 1.0 - luma : sqrt(luma));
    s += 0.08 * uEnvB + 0.1 * w + 0.035 * shimmer;
    s = clamp(s, 0.12, 0.52);
    if (uLight > 0.5) emit(c, s * pitch, col, 0.94, 0.0);
    else emit(c, s * pitch, col * (0.85 + 0.25 * uRms), 1.0, 0.0);
    return;
  }
  int gx = gl_InstanceID % uCols, gy = gl_InstanceID / uCols;
  vec2 c = uOrigin + vec2(float(gx) + float(gy % 2) * 0.5, float(gy) * 0.8660254) * uPitch;
  if (c.x < uField.x - uPitch || c.x > uField.z + uPitch || c.y > uField.w + uPitch) { hide(); return; }
  vec2 rel = c - cc;
  float d = length(rel) / side;
  vec2 uv = rel / (side * 2.6) + 0.5;
  vec3 col = textureLod(uCoverTex, uv, 6.0).rgb;
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  float w = beatWave(d, 0.9, 0.08, 0.9);
  c += normalize(rel + 1e-4) * w * uPitch * 0.35;
  float near = exp(-d * 0.9);
  float s = 0.1 + 0.12 * (uLight > 0.5 ? 1.0 - luma : sqrt(luma));
  s += 0.1 * uEnvB * near + 0.16 * w;${corner ? ECHO_LIFT_SIZE : ""}
  s = clamp(s * mix(1.0, 0.45, hushAt(c)), 0.04, 0.45);
  float fade = 0.35 + 0.65 * exp(-d * 0.45);${corner ? ECHO_LIFT_FADE : ""}
  if (uLight > 0.5) emit(c, s * uPitch, col, 0.42 * fade, 0.0);
  else emit(c, s * uPitch, col * (0.75 + 0.3 * uRms) * 0.8 * fade, 0.6 * fade, 0.0);
}`;

// The backing under the matrix: the cover's rounded rect in one flat color.
const BACKING_FS = `#version 300 es
precision highp float;
uniform vec4 uCover;
uniform float uRadius;
uniform vec3 uColor;
in vec2 vUv;
out vec4 outColor;
float sdRound(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
void main() {
  float sd = sdRound(gl_FragCoord.xy - (uCover.xy + uCover.zw * 0.5), uCover.zw * 0.5, uRadius);
  float a = clamp(0.5 - sd, 0.0, 1.0);
  outColor = vec4(uColor * a, a);
}`;

const DOT_COVER_PROGRAM: ProgramSource = { name: "dotCover", vs: dotCoverVs(false), fs: DOT_FS };
const DOT_COVER_CORNER_PROGRAM: ProgramSource = { name: "dotCoverCorner", vs: dotCoverVs(true), fs: DOT_FS };
const DOT_COVER_BACKING_PROGRAM: ProgramSource = { name: "dotCoverBacking", vs: FS_VS, fs: BACKING_FS };
/** The programs dotCover compiles, for warming the shader cache ahead of the stage. */
export const DOT_COVER_PROGRAMS: readonly ProgramSource[] = [
  DOT_COVER_PROGRAM,
  DOT_COVER_CORNER_PROGRAM,
  DOT_COVER_BACKING_PROGRAM,
];

export function createDotCover(kit: Kit): Candidate {
  const { gl } = kit;
  const dots = createDots(kit);
  const art = createCoverTexture(gl);

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      if (!f.cover) return;
      art.sync(f.cover);
      const { w: W, h: H, dpr } = kit.size;
      const { mask, cover } = kit.geo;
      // In a corner the backing and the matrix sit on the tile; the echo keeps the anchor.
      const tile = kit.geo.place === "corner" && kit.geo.tile && kit.geo.tile[2] > 0 ? kit.geo.tile : null;
      const matrixAt: Rect = tile ?? cover;
      const matrixRadius = tile ? CORNER_TILE_RADIUS * dpr : kit.geo.radius;
      // The echo first, then the backing over it, then the cover's own dots.
      const pitch = (f.ambient ? ECHO_PITCH_AMBIENT : ECHO_PITCH_PLAYER) * dpr;
      const rowH = pitch * 0.8660254;
      const x0 = mask ? mask[0] : 0;
      const x1 = mask ? mask[0] + mask[2] : W;
      const y0 = dots.floorY();
      const cx = cover[0] + cover[2] / 2;
      const ox = cx - pitch * Math.ceil((cx - x0) / pitch + 1);
      const cols = Math.ceil((x1 - ox) / pitch) + 1;
      const rows = Math.max(0, Math.ceil((H - y0) / rowH) + 1);
      const p = tile ? kit.program(DOT_COVER_CORNER_PROGRAM) : kit.program(DOT_COVER_PROGRAM);
      dots.begin(p, f);
      kit.bindTex(p, "uCoverTex", 0, art.tex);
      kit.seti(p, "uMode", 1);
      kit.set2(p, "uOrigin", ox, y0 + pitch * 0.5);
      kit.set1(p, "uPitch", pitch);
      kit.seti(p, "uCols", cols);
      kit.set4(p, "uField", [x0, y0, x1, H]);
      dots.draw(cols * rows, false);

      const b = kit.program(DOT_COVER_BACKING_PROGRAM);
      gl.useProgram(b.handle);
      kit.set4(b, "uCover", matrixAt);
      kit.set1(b, "uRadius", matrixRadius);
      gl.uniform3f(kit.uniform(b, "uColor"), f.backing[0], f.backing[1], f.backing[2]);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      kit.drawQuad();
      gl.disable(gl.BLEND);

      const n = tile ? dotMatrixSize(tile[2] / dpr) : f.ambient ? MATRIX_AMBIENT : MATRIX_PLAYER;
      gl.useProgram(p.handle);
      kit.seti(p, "uMode", 0);
      if (tile) {
        kit.set4(p, "uCover", tile);
        kit.set1(p, "uRadius", matrixRadius);
      }
      kit.seti(p, "uN", n);
      dots.draw(n * n, false);
    },
    dispose() {
      art.dispose();
      dots.dispose();
    },
  };
}
