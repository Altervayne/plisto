/*
 * Metamorphosis: a three-tone stone inlay that changes kind with its distance from the cover, in one fragment
 * shader. Far out, offset squares; nearer, hexagons shaded as tumbling blocks that turn inside out on every beat;
 * nearest, a ring: each block is lit from the cover, so the ring reads convex on one side and hollow on the other
 * with no seam, a Penrose ring made of tiles. The tiling is a Voronoi over a brick lattice whose metric blends box
 * to round (square to hexagon), and every beat effect starts at the cover and travels out as a ripple.
 *
 * Reactions: a beat turns the blocks inside out in a ripple from the cover; the smoothed bands bulge the
 * transformation front by angle around the cover; a mid hit shivers the tile edges; a surge sends one wave that
 * re-inks the field; loudness is the contrast between the tones. Every band, hit, beat and surge reaction is gated
 * on a nonzero drive, so under Calm the field moves only with time, the loudness and a slow tumble of the blocks
 * every few seconds on its own clock.
 *
 * In the corner place there is no centre: the transformation rolls away from the tile across the stage in slow
 * diagonal bands, the blocks are lit from the tile, and beats and surges ripple out from it. The tile and the
 * words beside it are calmed as one block, and any block of words away from it on its own.
 */

// -- Local Imports --
import { FS_VS, PRELUDE } from "./shaders";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource, Rect } from "./kit";

const metamorphosisFs = `${PRELUDE}
uniform float uT, uS, uLight, uLoud, uJit, uBandAmt, uDrift, uRad;
uniform float uReach, uFlipBase, uBeatAge, uWave, uWaveAmt;
uniform int uSurgeN, uTide;
uniform vec3 uTone[3];
uniform vec3 uGrout, uAccent;
uniform vec4 uCore;
uniform vec4 uCalm[3];
uniform int uCalmN;
uniform vec2 uTideDir;

float bandWrap(float u) {
  float x = fract(u) * 24.0;
  int i = int(floor(x)) % 24;
  int j = (i + 1) % 24;
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(uBands[i], uBands[j], f);
}
float hash(vec2 p) {
  p = fract(p * vec2(0.1031, 0.1030));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
float sdBox(vec2 p, vec2 b, float r) {
  vec2 d = abs(p) - b + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}
float ease3(float t) { t = clamp(t, 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }

void main() {
  // CSS pixels, origin top left, as the tile geometry arrives.
  vec2 stage = uRes / uDpr;
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec2 p = (px - 0.5 * stage) / uS;
  vec2 cc = uCore.xy + 0.5 * uCore.zw;

  // Morph amount: 0 squares, 1 hexagons, 2 the ring. Falls off with the distance from the cover tile,
  // bulged by the spectrum laid around the cover by angle.
  float rCov = max(sdBox(px - cc, 0.5 * uCore.zw, uRad), 0.0) / uS;
  vec2 fromC = px - cc;
  float ang = atan(fromC.y, fromC.x) / TAU + 0.5;
  float m = 2.6 - 2.7 * pow(clamp(rCov / uReach, 0.0, 1.2), 0.85) + uDrift + 0.12 * sin(p.y * 0.55 + p.x * 0.3 + uT * 0.11);
  if (uTide == 1) {
    // Tide: crests of the ring state roll away from the tile across the stage; the spectrum lies along the crest.
    float along = dot(fromC, uTideDir) / uS, across = dot(fromC, vec2(-uTideDir.y, uTideDir.x)) / uS;
    float w = fract(along / 9.0 - uT * 0.025) - 0.5;
    m = 0.2 + 2.45 * exp(-w * w / 0.05) + uDrift + 0.12 * sin(p.y * 0.55 + p.x * 0.3 + uT * 0.11);
    ang = fract(across / 14.0 + 0.5);
  }
  m += (bandWrap(ang) - 0.3) * 1.1 * uBandAmt;
  float wv = rCov - uWave;
  m += uWaveAmt * 1.2 * exp(-wv * wv * 0.5);
  float s1 = smoothstep(0.45, 1.05, m);
  float s2 = smoothstep(1.35, 2.15, m);
  float ky = mix(1.0, 0.866, s1);

  vec2 q = vec2(p.x, p.y / ky);
  float U = q.x - 0.5 * q.y, V = q.y;
  p += uJit * 0.03 * vec2(sin(TAU * 3.0 * V + uT * 9.0), sin(TAU * 3.0 * U - uT * 8.0));
  q = vec2(p.x, p.y / ky);

  // Nearest and second nearest brick-lattice points under the blended metric.
  float jb = floor(q.y + 0.5);
  float d1 = 1e9, d2 = 1e9;
  vec2 c1 = vec2(0.0), id = vec2(0.0);
  for (int dj = -1; dj <= 1; dj++) {
    float j = jb + float(dj);
    float off = 0.5 * mod(j, 2.0);
    float ib = floor(q.x - off + 0.5);
    for (int di = -1; di <= 1; di++) {
      float i = ib + float(di);
      vec2 c = vec2(i + off, j);
      vec2 a = abs((q - c) * vec2(1.0, ky));
      float d = mix(max(a.x, a.y), length(a), s1);
      if (d < d1) { d2 = d1; d1 = d; c1 = c; id = vec2(i, j); }
      else if (d < d2) { d2 = d; }
    }
  }
  float e = d2 - d1;

  // Three-colouring of the lattice; the surge wave re-inks what it has crossed.
  float iu = id.x - floor(id.y * 0.5);
  vec2 cpx = vec2(c1.x, c1.y * ky) * uS + 0.5 * stage;
  float rCell = max(sdBox(cpx - cc, 0.5 * uCore.zw, uRad), 0.0) / uS;
  float flip = float(uSurgeN) + (rCell < uWave ? 0.0 : 2.0) * uWaveAmt;
  int k = int(mod(iu - id.y + flip, 3.0));
  vec3 col = uTone[k];
  vec2 loc = (q - c1) * vec2(1.0, ky);

  // Each beat starts at the cover and travels out; this tile's share of it.
  float local = uBeatAge - rCell * 0.035;
  float flipNow = uFlipBase + ease3(local / 0.32);

  // Tumbling blocks: the hexagon split into three rhombi from its centre. The split turns 60 degrees per beat,
  // which reads as the block turning inside out.
  vec2 v = vec2(loc.x, -loc.y);
  vec2 toC = cc - cpx;
  float angC = atan(-toC.y, toC.x);
  float phi0 = PI / 6.0 + flipNow * PI / 3.0;
  float a = atan(v.y, v.x);
  float sector = floor(mod(a - phi0, TAU) / (TAU / 3.0));
  float mid = phi0 + PI / 3.0 + sector * TAU / 3.0;
  float lit = 0.5 + 0.5 * cos(mid - 1.92);
  // Each block is lit from the cover. Lit from above a block reads convex, lit from below it reads hollow, so the
  // ring is solid under the cover and hollow over it with no seam in between.
  lit = mix(lit, 0.5 + 0.5 * cos(mid - angC), s2);
  float faceK = mix(0.42, 0.62, uLight) + mix(0.95, 0.62, uLight) * lit;
  // The ring is lit harder than the field, so the cover reads as its only lamp.
  float ringK = mix(0.22, 0.42, uLight) + mix(1.25, 0.85, uLight) * pow(lit, 1.6);
  faceK = mix(faceK, ringK, s2);
  col *= mix(1.0, faceK, s1);

  // The seams between the rhombi, as a thin chiselled line.
  float seamD = 1.0;
  for (int r = 0; r < 3; r++) {
    float ra = phi0 + float(r) * TAU / 3.0;
    vec2 dir = vec2(cos(ra), sin(ra));
    if (dot(v, dir) > 0.0) seamD = min(seamD, abs(v.x * dir.y - v.y * dir.x));
  }
  col *= 1.0 - 0.3 * s1 * (1.0 - smoothstep(0.004, 0.018, seamD));

  // The face turned to the cover catches its colour.
  float facing = max(0.0, cos(mid - angC));
  float nearC = 1.0 - smoothstep(0.0, uReach * 0.45, rCell);
  col += uAccent * pow(facing, 3.0) * s2 * nearC * (0.25 + 0.35 * uLoud) * mix(1.0, 0.55, uLight);

  // Stone: per-tile value, a chiselled edge, grain.
  col *= 0.94 + 0.1 * hash(id + 17.0);
  float rim = 1.0 - smoothstep(0.0, 0.45, e);
  col *= 1.0 - 0.1 * rim + 0.09 * rim * dot(normalize(loc + 1e-4), vec2(-0.7, -0.7));
  col += (hash(px * uDpr) - 0.5) * 0.035;

  // Grout, warmed by the accent along the two morph fronts.
  float gw = 0.03;
  float g = smoothstep(gw, gw + 3.0 / uS, e);
  float fr = exp(-pow((m - 0.75) / 0.2, 2.0)) + exp(-pow((m - 1.75) / 0.24, 2.0));
  vec3 grout = mix(uGrout, uAccent, clamp(fr, 0.0, 1.0) * (0.25 + 0.55 * uLoud));
  col = mix(grout, col, g);

  // Quiet the pattern under each block of words, and a soft vignette.
  float calm = 0.0;
  for (int i = 0; i < 3; i++) {
    if (i >= uCalmN) break;
    vec4 r = uCalm[i];
    float sd = sdBox(gl_FragCoord.xy - r.xy - 0.5 * r.zw, 0.5 * r.zw + 12.0 * uDpr, 12.0 * uDpr) / uDpr;
    calm = max(calm, 1.0 - smoothstep(0.0, 70.0, sd));
  }
  col = mix(col, uTone[0], calm * 0.62);
  // The transport sits along the foot of the stage; calm it less, it is larger and sturdier.
  float foot = smoothstep(stage.y - 190.0, stage.y - 80.0, px.y);
  col = mix(col, uTone[0], foot * 0.45);
  vec2 vg = (px / stage - 0.5) * 1.35;
  col *= 1.0 - mix(0.38, 0.12, uLight) * dot(vg, vg);

  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

const METAMORPHOSIS_PROGRAM: ProgramSource = { name: "metamorphosis", vs: FS_VS, fs: metamorphosisFs };
/** The programs Metamorphosis compiles, for warming the shader cache ahead of the stage. */
export const METAMORPHOSIS_PROGRAMS: readonly ProgramSource[] = [METAMORPHOSIS_PROGRAM];

// -- Tunables --
// The lattice unit in CSS px: a share of the short stage side, held between these.
const UNIT_DIV = 8.5;
const UNIT_MIN = 44;
const UNIT_MAX = 92;
// Seconds between the slow tumbles while playing without a drive, and between a beat's ripples at the least.
const IDLE_TUMBLE = 4;
const BEAT_GAP = 0.25;
// The corner tile's radius in CSS px; the layout carries the anchor's radius only.
const CORNER_TILE_RADIUS = 12;
// Corner place: words within this gap of the tile join it as one tag.
const TAG_GAP = 40;
const CALM_SLOTS = 3;

const lum = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const mix3 = (a: number[], b: number[], k: number) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

/** Scales a colour to a target luminance, washing toward white when a channel would clip. */
function atLum(c: number[], target: number): number[] {
  const l = Math.max(lum(c), 0.02);
  let out = c.map((v) => (v * target) / l);
  const top = Math.max(out[0], out[1], out[2]);
  if (top > 1) out = mix3(out, [target, target, target], Math.min(1, ((top - 1) / top) * 1.6)).map((v) => Math.min(1, v));
  return out;
}

/** The corner place's blocks of words: those near the tile merge with it into one tag, the rest stand alone. */
function calmRects(tile: Rect | null, hush: Rect[], gapMax: number): Rect[] {
  if (!tile) return hush;
  let tag: Rect = [...tile];
  const rest: Rect[] = [];
  for (const r of hush) {
    const gap = Math.max(r[0] - tag[0] - tag[2], tag[0] - r[0] - r[2], r[1] - tag[1] - tag[3], tag[1] - r[1] - r[3]);
    if (gap < gapMax) {
      const x0 = Math.min(tag[0], r[0]);
      const y0 = Math.min(tag[1], r[1]);
      tag = [x0, y0, Math.max(tag[0] + tag[2], r[0] + r[2]) - x0, Math.max(tag[1] + tag[3], r[1] + r[3]) - y0];
    } else rest.push(r);
  }
  return [tag, ...rest];
}

export function createMetamorphosis(kit: Kit): Candidate {
  const { gl } = kit;
  const calmBuf = new Float32Array(CALM_SLOTS * 4);
  const bands = new Float32Array(24).fill(0.35);
  const flat = new Float32Array(24).fill(0.3);
  const tones = new Float32Array(9);

  // Smoothed state: the bands, the share of them the field takes, the shiver, the loudness and the beat clock.
  let seeded = false;
  let time = 0;
  let driftPh = 0;
  let bandAmt = 0;
  let jit = 0;
  let loud = 0.4;
  let flips = 0;
  let beatAge = 9;
  let idleClock = 0;
  let surgeN = 0;
  let wave = -1;
  let waveAmt = 0;

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      const s = f.sig;
      const dt = f.dt;
      const live = f.playing && s.drive > 0;
      if (!seeded) {
        seeded = true;
        loud = s.loudness;
      }
      time += dt * (f.playing ? 1 : 0.4);
      driftPh += dt * (f.playing ? 0.12 : 0.06);

      for (let i = 0; i < 24; i++) {
        const v = s.bands[i] || 0;
        bands[i] += (v - bands[i]) * Math.min(1, dt * (v > bands[i] ? 7 : 2.2));
      }
      bandAmt += ((live ? 1 : 0) - bandAmt) * Math.min(1, dt * 1.5);
      loud += (s.loudness - loud) * Math.min(1, dt * 4);

      // A beat folds the previous turn into the base and starts a new ripple at the cover. Without a drive the
      // blocks keep a slow tumble on their own clock.
      beatAge += dt;
      if (live && s.beat > 0 && beatAge > BEAT_GAP) {
        flips = (flips + 1) % 6;
        beatAge = 0;
      } else if (f.playing && !live) {
        idleClock += dt;
        if (idleClock > IDLE_TUMBLE) {
          idleClock = 0;
          flips = (flips + 1) % 6;
          beatAge = 0;
        }
      }

      jit = Math.max(jit * Math.exp(-dt / 0.12), live ? Math.min(1, s.midHit || 0) : 0);

      // A surge sends one wave out from the cover; tiles behind it take the next ink.
      if (live && s.surge > 0 && waveAmt === 0) {
        wave = -1;
        waveAmt = 1;
        surgeN = (surgeN + 1) % 3;
      }
      if (waveAmt > 0) {
        wave += dt * 7;
        if (wave > 16) waveAmt = 0;
      }

      // Three tones from the cover: the ground (shadow or paper), a mid ink, and the far tone (pale stone or dark ink).
      const pal = f.palette;
      const A = [pal[0], pal[1], pal[2]];
      const B = [pal[3], pal[4], pal[5]];
      const C = [pal[6], pal[7], pal[8]];
      const L = f.light ? 1 : 0;
      const t0 = mix3(mix3([0.035, 0.036, 0.045], A, 0.07), mix3([0.93, 0.91, 0.87], A, 0.06), L);
      const t1 = mix3(atLum(mix3(B, [0.5, 0.5, 0.5], 0.25), 0.2), atLum(mix3(B, [0.6, 0.58, 0.55], 0.3), 0.42), L);
      const t2 = mix3(atLum(mix3([0.86, 0.83, 0.78], A, 0.3), 0.56), atLum(mix3(A, [0.1, 0.1, 0.13], 0.55), 0.06), L);
      const mean = [(t0[0] + t1[0] + t2[0]) / 3, (t0[1] + t1[1] + t2[1]) / 3, (t0[2] + t1[2] + t2[2]) / 3];
      const contrast = 0.5 + 0.5 * Math.min(1, loud / 0.85);
      [t0, t1, t2].forEach((t, i) => tones.set(mix3(mean, t, contrast), i * 3));
      const grout = mix3(mix3(t0, [0, 0, 0], 0.55), mix3(t2, [0.2, 0.19, 0.18], 0.4), L);
      const accent = mix3(atLum(C, 0.5), atLum(C, 0.3), L);

      // Geometry in CSS px with a top-left origin. In the corner place the core is the tile; centered, the cover.
      const { dpr } = kit.size;
      const W = kit.size.w / dpr;
      const H = kit.size.h / dpr;
      const corner = kit.geo.place === "corner";
      const tile = corner && kit.geo.tile && kit.geo.tile[2] > 0 ? kit.geo.tile : null;
      const core: Rect = tile ?? kit.geo.cover;
      const cr: Rect = [core[0] / dpr, H - (core[1] + core[3]) / dpr, core[2] / dpr, core[3] / dpr];
      const unit = Math.max(UNIT_MIN, Math.min(UNIT_MAX, Math.min(W, H) / UNIT_DIV));
      // Reach: the distance in tiles from the core to the farthest stage corner, so all three kinds show.
      const fx = Math.max(cr[0], W - cr[0] - cr[2]);
      const fy = Math.max(cr[1], H - cr[1] - cr[3]);
      const dx = W / 2 - (cr[0] + cr[2] / 2);
      const dy = H / 2 - (cr[1] + cr[3] / 2);
      const dl = Math.hypot(dx, dy) || 1;

      let calmN = 0;
      const rects = corner ? calmRects(kit.geo.tile, kit.geo.hush, TAG_GAP * dpr) : kit.geo.hush;
      for (const r of rects) {
        if (calmN === CALM_SLOTS) break;
        if (r[2] <= 0) continue;
        calmBuf.set(r, calmN * 4);
        calmN++;
      }

      const p = kit.program(METAMORPHOSIS_PROGRAM);
      kit.setCommon(p, f);
      // The field takes the smoothed bands only while the drive is on; otherwise a flat array, so Calm cannot see them.
      gl.uniform1fv(kit.uniform(p, "uBands"), bandAmt > 0 ? bands : flat);
      kit.set1(p, "uT", time);
      kit.set1(p, "uS", unit);
      kit.set1(p, "uLight", L);
      kit.set1(p, "uLoud", loud);
      kit.set1(p, "uJit", jit);
      kit.set1(p, "uBandAmt", bandAmt);
      kit.set1(p, "uDrift", 0.22 * Math.sin(driftPh));
      kit.set1(p, "uRad", corner ? CORNER_TILE_RADIUS : kit.geo.radius / dpr);
      kit.set1(p, "uReach", Math.max(2, Math.hypot(fx, fy) / unit));
      kit.set1(p, "uFlipBase", flips - 1);
      kit.set1(p, "uBeatAge", beatAge);
      kit.set1(p, "uWave", wave);
      kit.set1(p, "uWaveAmt", waveAmt);
      kit.seti(p, "uSurgeN", surgeN);
      kit.seti(p, "uTide", corner ? 1 : 0);
      kit.set2(p, "uTideDir", dx / dl, dy / dl);
      kit.set4(p, "uCore", cr);
      gl.uniform3fv(kit.uniform(p, "uTone"), tones);
      gl.uniform3fv(kit.uniform(p, "uGrout"), grout);
      gl.uniform3fv(kit.uniform(p, "uAccent"), accent);
      gl.uniform4fv(kit.uniform(p, "uCalm"), calmBuf);
      kit.seti(p, "uCalmN", calmN);
      kit.drawQuad();
    },
    dispose() {},
  };
}
