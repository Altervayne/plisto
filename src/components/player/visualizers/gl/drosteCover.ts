/*
 * Droste Cover (Liminal): the cover holds itself. In the tile's place hangs the cover in a moulded frame, and inside
 * the cover hangs the same framed cover, smaller, and so on inward. The tile hangs on a quiet gallery wall in the
 * same frame, so the outermost picture is one more level of the same room. The inner copy hangs where the cover is
 * emptiest, read on the CPU once per cover, so a centred subject stays in view.
 *
 * One fragment shader renders the recursion twice through a complex log: flat (the cover in the cover) and wound
 * into Escher's Print Gallery spiral (exp(w (1 + ik)), one turn per level). Loud music winds it: the spiral spreads
 * outward from the vanishing point and, while it holds, flows inward without end, each beat a push along it.
 * Quieter, it unwinds and settles on a whole level, so it is the cover again; a beat there only breathes the picture
 * a little way in and back. Loudness warms the light the tile spills on the wall; the words rest on that wall, never
 * on the frame. Every reaction is gated on playing with a gain above 0, so a Calm frame is the flat cover.
 */

// -- Local Imports --
import { createCoverTexture } from "./coverTexture";
import { FRAME, HOLE_GRID, SCALE, holeFor } from "./drosteCover/hole";
import { createDrosteState, stepDroste } from "./drosteCover/wind";
import { FS_VS, PRELUDE } from "./shaders";
import { controlRects, coverSource, grid, home, letters } from "./shared/coverPlay";
import { mockStage } from "./shared/mockStage";
import { readCover } from "./shared/paint";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";

const QUIET_SLOTS = 6;

const drosteFs = `${PRELUDE}
uniform sampler2D uArt;
uniform vec4 uTile;
uniform float uRad;
uniform vec2 uHole;
uniform float uFlat;
uniform float uFlow;
uniform float uWind;
uniform float uLight;
uniform float uWarm;
uniform float uLevel;
uniform vec4 uQuiet[${QUIET_SLOTS}];
const float S = ${SCALE.toFixed(3)};
const float FR = ${FRAME.toFixed(3)};

vec2 cssPx() { return vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr; }
float boxDist(vec2 p, vec4 r) { vec2 c = r.xy + r.zw * 0.5; vec2 d = abs(p - c) - r.zw * 0.5; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
float quietAt(vec2 p, float grow, float feather) {
  float q = 0.0;
  for (int i = 0; i < ${QUIET_SLOTS}; i++) {
    if (uQuiet[i].z <= 0.0) continue;
    q = max(q, 1.0 - smoothstep(grow, grow + feather, boxDist(p, uQuiet[i])));
  }
  return q;
}
// The cover at a unit-square uv with v = 0 at the top of the art; the texture holds the bitmap flipped for GL.
vec3 coverTop(vec2 uv, float lod) { uv = clamp(uv, 0.0, 1.0); return textureLod(uArt, vec2(uv.x, 1.0 - uv.y), lod).rgb; }

vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 clog(vec2 z) { return vec2(log(length(z)), atan(z.y, z.x)); }
vec2 cexp(vec2 z) { return exp(z.x) * vec2(cos(z.y), sin(z.y)); }
float grainHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float grain(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(grainHash(i), grainHash(i + vec2(1, 0)), u.x), mix(grainHash(i + vec2(0, 1)), grainHash(i + vec2(1, 1)), u.x), u.y); }
float sdRound(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

// A moulding of width w round a square of half size a, at q: lit on its upper left, a groove along it.
vec3 moulding(vec2 q, float a, float w) {
  float t = (max(abs(q.x), abs(q.y)) - a) / w;
  bool upperLeft = (abs(q.x) > abs(q.y)) ? q.x < 0.0 : q.y < 0.0;
  vec3 wood = mix(vec3(0.16, 0.12, 0.09), vec3(0.36, 0.3, 0.24), uLight);
  float bevel = smoothstep(0.0, 0.25, t) * smoothstep(1.0, 0.7, t);
  return wood * (upperLeft ? 1.35 : 0.62) * (0.78 + 0.22 * sin(t * 15.0)) * (0.7 + 0.3 * bevel);
}

// The picture at one level, in tile units (y down, the tile is [-1, 1]): the cover, with the frame of the inner copy.
vec3 picture(vec2 z, float px) {
  vec2 h = z - uHole;
  float m = max(abs(h.x), abs(h.y)), a = 1.0 / S;
  if (m < a + FR) return moulding(h, a, FR);
  float lod = clamp(log2(512.0 / (2.0 * px)), 0.0, 8.0);
  vec3 art = coverTop(z * 0.5 + 0.5, lod);
  // The inner frame casts a shadow down and to the right onto the cover.
  vec2 sh = h - vec2(0.022, 0.03);
  float sd = max(abs(sh.x), abs(sh.y)) - (a + FR);
  art *= 1.0 - 0.42 * smoothstep(0.045, 0.0, sd);
  return art;
}

// The recursion at p (tile units from the fixed point), k = 0 flat or one turn per level, moved off levels inward.
vec3 droste(vec2 p, vec2 fix, float k, float off, float half_) {
  // One full turn out here is one level and one turn in the picture, which the picture repeats: (1 - ik) maps it.
  vec2 w = cmul(clog(p + vec2(1e-6)), vec2(1.0, -k));
  w.x -= off * log(S);
  vec2 z0 = cexp(w), z = z0;
  float sc = 1.0;
  vec2 pic = fix + z;
  // Out of the picture: one level in. Inside the inner copy: one level out.
  for (int i = 0; i < 24; i++) {
    if (max(abs(pic.x), abs(pic.y)) > 1.0) { z /= S; sc /= S; pic = fix + z; continue; }
    vec2 h = abs(pic - uHole);
    if (max(h.x, h.y) < 1.0 / S) { z *= S; sc *= S; pic = fix + z; continue; }
    break;
  }
  float px = half_ * uDpr * length(p) / max(sc * length(z0) * length(vec2(1.0, k)), 1e-6);
  return picture(pic, px);
}

// The bare gallery wall: lit at the top, falling off toward the floor, with a plaster grain.
vec3 plaster(vec2 css) {
  vec3 lit = mix(vec3(0.075, 0.072, 0.08), vec3(0.88, 0.855, 0.81), uLight);
  vec3 dim = mix(vec3(0.03, 0.03, 0.036), vec3(0.7, 0.68, 0.65), uLight);
  vec3 col = mix(lit, dim, clamp(css.y / uRes.y * uDpr, 0.0, 1.0));
  return col * (0.95 + 0.06 * grain(css * 0.05) + 0.03 * grain(css * 0.4));
}

// The wall with the light the framed cover spills on it: warm by night, a faint tint by day.
vec3 litWall(vec2 css, vec4 t) {
  vec2 q = (css - t.xy - t.zw * 0.5) / (t.z * 0.5);
  float d = max(abs(q.x), abs(q.y)) - 1.0 - FR * 1.4;
  vec3 warm = mix(uPal[0], vec3(1.0, 0.82, 0.6), 0.45);
  return plaster(css) + warm * exp(-max(d, 0.0) * mix(3.2, 1.4, uWarm)) * mix(0.12 + 0.35 * uWarm, 0.04 + 0.05 * uWarm, uLight);
}

vec3 wall(vec2 css, vec4 t) {
  vec2 c = t.xy + t.zw * 0.5;
  vec2 q = (css - c) / (t.z * 0.5);
  float d = max(abs(q.x), abs(q.y)) - 1.0 - FR * 1.4;
  vec3 col = litWall(css, t);
  // The frame's cast shadow, down and to the right.
  vec2 sq = q - vec2(0.05, 0.08);
  float sd = max(abs(sq.x), abs(sq.y)) - 1.0 - FR * 1.4;
  col *= 1.0 - 0.5 * smoothstep(0.18, -0.02, sd) * step(0.0, d);
  // The outer frame: the same moulding as every inner copy.
  if (d < 0.0) col = moulding(q, 1.0 + FR * 0.15, FR * 1.4);
  return col;
}

void main() {
  vec2 css = cssPx();
  vec4 t = uTile;
  vec2 c = t.xy + t.zw * 0.5;
  float half_ = t.z * 0.5;
  vec3 col;
  if (sdRound(css - c, t.zw * 0.5, uRad) > 0.0) {
    col = wall(css, t);
  } else {
    vec2 fix = uHole * S / (S - 1.0);
    vec2 p = (css - c) / half_ - fix;
    // The wound spiral spreads from the vanishing point: inside radius r it is wound, outside still flat.
    float r = log(length(p) + 1e-6);
    float edge = mix(-7.0, 1.2, uWind);
    float m = smoothstep(edge + 0.5, edge - 0.5, r);
    if (uWind <= 0.0) m = 0.0;
    if (uWind >= 1.0) m = 1.0;
    vec3 a = m < 1.0 ? droste(p, fix, 0.0, uFlat, half_) : vec3(0.0);
    vec3 b = m > 0.0 ? droste(p, fix, log(S) / TAU, uFlow, half_) : vec3(0.0);
    col = mix(a, b, m) * mix(0.8 + 0.2 * uLevel, 1.0, uLight);
  }
  // The rest stays on the wall: the framed cover is never fogged by the words beside it.
  float qm = quietAt(css, 10.0, 46.0) * smoothstep(0.0, 6.0, sdRound(css - c, t.zw * 0.5, uRad) - t.z * FR * 0.7);
  // The words rest on the bare wall, not on a pad of the app's ground laid over the plaster.
  col = mix(col, litWall(css, t), qm * 0.9);
  outColor = vec4(col, 1.0);
}`;

const DROSTE_PROGRAM: ProgramSource = { name: "droste-cover", vs: FS_VS, fs: drosteFs };
/** The programs Droste Cover compiles, for warming the shader cache ahead of the stage. */
export const DROSTE_COVER_PROGRAMS: readonly ProgramSource[] = [DROSTE_PROGRAM];

export function createDrosteCover(kit: Kit): Candidate {
  const { gl } = kit;
  const art = createCoverTexture(gl);
  const st = createDrosteState();
  const holes = new WeakMap<object, [number, number]>();
  const quiet = new Float32Array(QUIET_SLOTS * 4);
  const none = {};
  const scratch = (w: number, h: number) => new OffscreenCanvas(w, h);

  return {
    mode: "image",
    bloom: 0,
    exposure: 1,
    inkGain: 1,
    trail: null,
    vignette: 0,
    draw(f: Frame) {
      const cover = f.cover;
      if (!cover) return;
      art.sync(cover);
      const stage = mockStage(kit, f);
      const s = f.sig;

      let hole = holes.get(cover);
      if (!hole) {
        const src = coverSource(cover, none, stage.palette, (n) => readCover(scratch, cover, n, stage.palette));
        hole = holeFor(grid(src, HOLE_GRID, HOLE_GRID), letters(src));
        holes.set(cover, hole);
      }

      stepDroste(st, {
        dt: f.dt,
        on: f.playing && s.drive > 0,
        beat: s.beat,
        beatWeight: s.beatWeight,
        level: s.level,
        loudness: s.loudness,
        surge: s.surge,
        cut: s.cut,
      });

      const h = home(stage.geo);
      quiet.fill(0);
      [...stage.geo.hush, ...controlRects(stage.geo)].slice(0, QUIET_SLOTS).forEach((r, i) => quiet.set(r, i * 4));

      const p = kit.program(DROSTE_PROGRAM);
      kit.setCommon(p, f);
      kit.bindTex(p, "uArt", 0, art.tex);
      kit.set4(p, "uTile", [h.x, h.y, h.w, h.h]);
      kit.set1(p, "uRad", h.rad);
      kit.set2(p, "uHole", hole[0], hole[1]);
      kit.set1(p, "uFlat", st.flat);
      kit.set1(p, "uFlow", st.flow % 1);
      kit.set1(p, "uWind", st.wind);
      kit.set1(p, "uLight", f.light ? 1 : 0);
      kit.set1(p, "uWarm", st.warm);
      kit.set1(p, "uLevel", s.level);
      gl.uniform4fv(kit.uniform(p, "uQuiet"), quiet);
      kit.drawQuad();
    },
    dispose() {
      art.dispose();
    },
  };
}
