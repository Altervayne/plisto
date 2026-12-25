/*
 * The fragment shader of Droste Cover: the recursion through a complex log, flat or wound, the picture at one level
 * with its framed inner copy, and the fall of the room's light where the words sit.
 *
 * The whole map is conformal, so one complex derivative gives both the size of a device pixel in the picture and the
 * turn of the picture on the screen; the lamp, the shadows and every antialiased edge come from it.
 *
 * Direct3D's compiler inlines every call and unrolls every loop it can count, which once took half a minute here. So
 * each costly function has one call site, and the loops round those calls end at uZero, a bound it cannot see.
 */

// -- Local Imports --
import { PRELUDE } from "../shaders";
import { FRAME, SCALE } from "./hole";
import { MOULDING } from "./moulding";

export const DROSTE_FS = `${PRELUDE}
uniform sampler2D uArt;
uniform vec4 uTile;
uniform vec2 uHole;
uniform vec3 uFar;
uniform float uFlow;
uniform float uWind;
uniform float uLight;
uniform float uWarm;
uniform float uLevel;
uniform vec3 uStain;
uniform vec3 uLeaf;
uniform vec2 uDusk;
uniform vec4 uBeside;
// Left unset, so 0.
uniform int uZero;
const float S = ${SCALE.toFixed(3)};
const float FR = ${FRAME.toFixed(3)};
// The spiral: one level a turn.
const float TURN = log(S) / TAU;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

vec2 cmul(vec2 a, vec2 b) { return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 cdiv(vec2 a, vec2 b) { return vec2(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / dot(b, b); }
vec2 clog(vec2 z) { return vec2(log(length(z)), atan(z.y, z.x)); }
vec2 cexp(vec2 z) { return exp(z.x) * vec2(cos(z.y), sin(z.y)); }
${MOULDING}

// The cover at a unit-square uv with v = 0 at the top of the art; the texture holds the bitmap flipped for GL.
vec3 coverTop(vec2 uv, float lod) { uv = clamp(uv, 0.0, 1.0); return textureLod(uArt, vec2(uv.x, 1.0 - uv.y), lod).rgb; }

// A cubic B-spline read of the art, at a texel position.
vec3 smoothArt(vec2 x) {
  vec2 i = floor(x - 0.5) + 0.5, f = x - i;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w3 = f * f * f / 6.0;
  vec2 w1 = 2.0 / 3.0 - f * f * (1.0 - 0.5 * f), w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (i - 1.0 + w1 / g0) / 512.0, b = (i + 1.0 + w3 / g1) / 512.0;
  return (coverTop(a, 0.0) * g0.x + coverTop(vec2(b.x, a.y), 0.0) * g1.x) * g0.y
       + (coverTop(vec2(a.x, b.y), 0.0) * g0.x + coverTop(b, 0.0) * g1.x) * g1.y;
}

// The art at z with px device pixels to a picture unit. Past its own resolution its edges are redrawn at the
// screen's: the tone snaps to the lighter or darker side within a couple of texels.
vec3 artAt(vec2 z, float px) {
  vec2 uv = z * 0.5 + 0.5;
  float over = px / 256.0;
  vec3 plain = coverTop(uv, clamp(-log2(over), 0.0, 9.0));
  if (over <= 1.0) return plain;
  vec2 x = uv * 512.0;
  // Seven taps: the texel, its four neighbours for the slope, then one each way up it.
  vec3 c, across, down, lo, hi;
  vec2 up = vec2(0.0);
  for (int i = 0; i < 7; i++) {
    vec2 at = i == 0 ? vec2(0.0) : i < 3 ? vec2(i == 1 ? 1.0 : -1.0, 0.0) : i < 5 ? vec2(0.0, i == 3 ? 1.0 : -1.0) : i == 5 ? -up : up;
    vec3 tap = smoothArt(x + at);
    if (i == 0) c = tap;
    else if (i == 1) across = tap;
    else if (i == 2) across -= tap;
    else if (i == 3) down = tap;
    else if (i == 4) {
      down -= tap;
      vec2 slope = vec2(dot(across, LUMA), dot(down, LUMA));
      up = slope / max(length(slope), 1e-5) * 1.5;
    } else if (i == 5) lo = tap;
    else hi = tap;
  }
  float l = dot(c, LUMA), ll = dot(lo, LUMA), lh = dot(hi, LUMA);
  // On a thin line both sides read the same way, and the line itself is the extreme.
  if (ll > l) { ll = l; lo = c; }
  if (lh < l) { lh = l; hi = c; }
  float span = lh - ll;
  float k = clamp((l - ll) / max(span, 1e-4), 0.0, 1.0);
  k = smoothstep(0.0, 1.0, clamp((k - 0.5) * clamp(over, 1.0, 5.0) + 0.5, 0.0, 1.0));
  vec3 cut = mix(c, mix(lo, hi, k), smoothstep(0.02, 0.09, span));
  return mix(plain, cut, smoothstep(1.0, 1.5, over));
}

// The shadow a frame of outer half size a, centred on h, throws on what hangs behind it.
float thrownShade(vec2 h, vec2 away, float a) {
  vec2 sh = abs(h - away * 0.02) - a;
  return 0.5 * smoothstep(0.022, -0.006, length(max(sh, 0.0)) + min(max(sh.x, sh.y), 0.0));
}
// The light left at z under the lip of the picture's own frame.
float lipShade(vec2 z, vec2 away) {
  vec2 lip = 1.0 + z * sign(away) - 0.05 * abs(away);
  return 1.0 - 0.45 * smoothstep(0.012, -0.012, min(lip.x, lip.y));
}

// A frame to lay over the picture: round the point h from its centre, with half size a and width w, at share.
struct Lay { vec2 h; float a; float w; vec2 turn; float unit; float share; };
const Lay NONE = Lay(vec2(0.0), 0.0, 1.0, vec2(1.0, 0.0), 1.0, 0.0);

// The picture at one level, in tile units (y down, the tile is [-1, 1]): the cover, and in inner and outer the
// frames to lay over it, of the inner copy and of the level round it.
// jac is the derivative of the picture by the screen, in picture units a device pixel.
vec3 picture(vec2 z, vec2 jac, out Lay inner, out Lay outer) {
  float unit = length(jac);
  vec2 dir = jac / max(unit, 1e-9);
  vec2 turn = vec2(dir.x, -dir.y);
  vec2 h = z - uHole;
  float a = 1.0 / S;
  float m = max(abs(h.x), abs(h.y));
  inner = Lay(h, a, FR, turn, unit, 1.0);
  outer = NONE;
  if (m < a + FR) return vec3(0.0);
  vec3 col = artAt(z, 1.0 / max(unit, 1e-6));
  // The lamp throws the inner frame's shadow on this picture, and this picture's own frame's over its edge.
  vec2 away = -cmul(normalize(LAMP.xy), dir);
  col *= (1.0 - thrownShade(h, away, a + FR)) * lipShade(z, away);
  // Antialiased joints to the frame inside and the frame outside.
  inner.share = (1.0 - smoothstep(0.0, unit, m - a - FR)) * 0.5;
  outer = Lay(z / S, a, FR, turn, unit / S, (1.0 - smoothstep(0.0, unit, 1.0 - max(abs(z.x), abs(z.y)))) * 0.5);
  return col;
}

// The recursion at z from the vanishing point, lz its log, k = 0 flat or one turn per level. dz is the derivative of z
// by a device pixel.
vec3 droste(vec2 z, vec2 lz, vec2 dz, vec2 fix, float k, out Lay inner, out Lay outer) {
  // One full turn out here is one level and one turn in the picture, which the picture repeats: (1 - ik) maps it.
  vec2 bend = vec2(1.0, -k);
  vec2 w = cmul(lz, bend);
  w.x -= uFlow * log(S);
  vec2 q = cexp(w);
  vec2 jac = cmul(cdiv(cmul(q, bend), z), dz);
  vec2 pic = fix + q;
  // Out of the picture: one level in. Inside the inner copy: one level out.
  for (int i = 0; i < 24 + uZero; i++) {
    float step_ = 1.0;
    if (max(abs(pic.x), abs(pic.y)) > 1.0) step_ = 1.0 / S;
    else if (max(abs(pic.x - uHole.x), abs(pic.y - uHole.y)) < 1.0 / S) step_ = S;
    else break;
    q *= step_; jac *= step_; pic = fix + q;
  }
  return picture(pic, jac, inner, outer);
}

// The picture at z with its frames. Part way into a wind it is flat outside, wound inside. A turn round the centre
// closes on the same level when flat and one level on when wound, so no smooth twist joins the two. A frame of the
// picture's own shape carries the change: it opens out of the vanishing point, the spiral hanging in it, and sinks
// back there when the music lets go.
vec3 scene(vec2 z, vec2 lz, vec2 dz, vec2 fix) {
  float k = uWind <= 0.0 ? 0.0 : TURN;
  float shade = 1.0;
  Lay rim = NONE;
  if (uWind > 0.0 && uWind < 1.0) {
    float size = exp(mix(-7.0, uFar.z > 0.0 ? 10.5 : 4.2, uWind));
    vec2 h = z / size + fix, jac = dz / size;
    float unit = length(jac), w = FR * S;
    vec2 dir = jac / max(unit, 1e-9);
    float m = max(abs(h.x), abs(h.y));
    k = m < 1.0 ? TURN : 0.0;
    vec2 away = -cmul(normalize(LAMP.xy), dir);
    shade = m < 1.0 ? lipShade(h, away) : 1.0 - thrownShade(h / S, away, 1.0 / S + FR);
    float on = smoothstep(-0.5, 0.5, (m - 1.0) / unit) * (1.0 - smoothstep(-0.5, 0.5, (m - 1.0 - w) / unit));
    rim = Lay(h, 1.0, w, vec2(dir.x, -dir.y), unit, on);
  }
  Lay inner, outer;
  vec3 col = droste(z, lz, dz, fix, k, inner, outer);
  for (int i = 0; i < 3 + uZero; i++) {
    // The wound frame hangs over the picture's shading, the others under it.
    if (i == 2) col *= shade;
    Lay lay = inner;
    if (i == 1) lay = outer;
    if (i == 2) lay = rim;
    if (lay.share > 0.0) col = mix(col, moulding(lay.h, lay.a, lay.w, lay.turn, lay.unit), lay.share);
  }
  return col;
}

// The room's light where the words sit, 0 full to 1 lowest: it falls toward the foot of the stage, and off to the
// side of a small tile. Neither has an edge.
float duskAt(vec2 css, vec2 c, float half_) {
  float d = smoothstep(uDusk.x, uDusk.y + 1.0, css.y);
  if (uBeside.z > 0.0) {
    vec2 rad = uBeside.zw * 0.5 + vec2(20.0, 14.0);
    vec2 q = (css - uBeside.xy - uBeside.zw * 0.5) / rad;
    float side = 1.0 - smoothstep(0.9, 3.2, pow(pow(abs(q.x), 3.0) + pow(abs(q.y), 3.0), 1.0 / 3.0));
    // It falls away from the tile sideways, so no outline of the tile is left in it.
    side *= smoothstep(0.3, 1.4, (css.x - c.x) * sign(uBeside.x + uBeside.z * 0.5 - c.x) / half_);
    d = max(d, side);
  }
  return d;
}

// Low light holds the picture's brightest tones down, and leaves its dark ones and its colours alone. By day the
// same fall goes the other way, into haze.
vec3 dim(vec3 col, float d) {
  vec3 x = mix(col, 1.0 - col, uLight);
  float l = max(dot(x, LUMA), 1e-4);
  float cap = mix(0.23, 0.27, uLight);
  float held = cap * (1.0 - exp(-l / cap));
  // What is left of the light takes the cover's own deep colour.
  vec3 hue = mix(vec3(1.0), uStain / max(dot(uStain, LUMA), 1e-3), 0.3 * (1.0 - uLight));
  x *= mix(vec3(1.0), hue * held / l, d);
  // The haze of a dark cover is a pale tint of that cover, never gray.
  vec3 pale = mix(vec3(1.0), uStain / max(max(uStain.r, max(uStain.g, uStain.b)), 1e-3), 0.24);
  return mix(x, (1.0 - x) * mix(vec3(1.0), pale * 1.09, d), uLight);
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uDpr;
  vec2 c = uTile.xy + uTile.zw * 0.5;
  float half_ = uTile.z * 0.5;
  // The recursion fills the whole stage: past the tile it is the next level out, the tile hung in its frame.
  vec2 fix = uHole * S / (S - 1.0);
  vec2 p = (css - c) / half_ - fix + vec2(1e-5);
  vec2 z = p, dz = vec2(1.0 / (half_ * uDpr), 0.0);
  if (uFar.z > 0.0) {
    // A second vanishing point, where the levels end up. The tile itself stays square on.
    vec2 far = (uFar.xy - c) / half_ - fix;
    vec2 den = vec2(1.0, 0.0) - smoothstep(1.2, 3.6, length(p)) * cdiv(p, far);
    if (dot(den, den) < 1e-7) den = vec2(3e-4, 0.0);
    z = cdiv(p, den);
    dz = cdiv(dz, cmul(den, den));
  }
  vec2 lz = clog(z);
  float r = lz.x;
  vec3 col = scene(z, lz, dz, fix);
  col *= mix(0.84 + 0.16 * uLevel, 1.0, uLight);
  // The light deepens outward from the vanishing point, level by level, and comes up again round the far one.
  float deep = smoothstep(-0.4, 2.0, r);
  if (uFar.z > 0.0) deep *= 1.0 - smoothstep(1.8, 3.4, r);
  col *= 1.0 - mix(0.28, 0.1, uLight) * deep;
  outColor = vec4(dim(col, duskAt(css, c, half_)), 1.0);
}`;
