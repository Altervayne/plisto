/*
 * The film on the stage: two planes in perspective, cut into crisp lanes that taper to needles where the stage has to
 * rest. A lane carries one row or column of the cover, and along it the line the slit stood on when that stretch of
 * film ran past, so the colours are read from the cover itself at the size of a device pixel.
 *
 * A second, deeper strip runs behind the first and shows through its gaps.
 */

// -- Local Imports --
import { FS_VS } from "../shaders";
import { BENDS, PER_UNIT, ROWS } from "./film";

// -- Type Imports --
import type { ProgramSource } from "../kit";

/** Rects the film rests around: words and controls. */
export const REST_SLOTS = 10;

const FILM_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D uArt;
uniform sampler2D uRows;
uniform sampler2D uBend;
uniform vec2 uSize;
uniform float uDpr;
uniform vec2 uCentre;
uniform vec2 uHalf;
uniform float uAxis;
uniform float uGrow;
uniform vec2 uBow;
uniform float uLanes;
uniform float uHead;
uniform float uFloor;
uniform vec3 uGround;
uniform float uLight;
uniform vec2 uTone;
uniform vec4 uRest[${REST_SLOTS}];
out vec4 outColor;

const float ROWS = ${ROWS}.0;
const float PER = ${PER_UNIT}.0;
const float STEPS = 150.0;
const float BENDS = ${BENDS}.0;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float hash(float n) { n = fract(n * 0.1031); n *= n + 33.33; n *= n + n; return fract(n); }

// The bend of the film at a lane, 0 bass to 1 treble, and a distance along it.
float bendAt(float lane, float s) {
  float x = (clamp(lane, 0.0, 1.0) * (BENDS - 1.0) + 0.5) / BENDS;
  return texture(uBend, vec2(x, (uHead - s * PER) / ROWS)).r;
}

// How much the stage must rest at a point: 1 on the words, the controls and below the seek bar.
float restAt(vec2 p) {
  float k = 0.8 * smoothstep(uFloor - 90.0, uFloor, p.y);
  for (int i = 0; i < ${REST_SLOTS}; i++) {
    vec4 r = uRest[i];
    if (r.z <= 0.0) continue;
    vec2 q = abs(p - r.xy - r.zw * 0.5) - r.zw * 0.5;
    float d = length(max(q, 0.0));
    // Over a floor the lanes run along the words, so they come back as long needles from far beside them.
    if (uAxis > 0.5) d = 90.0 * length(max(q, 0.0) / vec2(230.0, 62.0));
    k = max(k, 1.0 - smoothstep(4.0, 90.0, d));
  }
  return k;
}

// The cover's colour pulled onto the stage's range: lifted out of the dark, or held down as ink on a light ground.
// The tone, 0..1 over the cover's own range, comes back in the fourth channel.
vec4 grade(vec3 c) {
  float y = dot(c, LUMA);
  float n = clamp((y - uTone.x) / max(0.05, uTone.y - uTone.x), 0.0, 1.0);
  float want = mix(0.1 + 0.72 * pow(n, 0.75), 0.1 + 0.62 * n, uLight);
  return vec4(clamp(mix(vec3(y), c, 1.35) * clamp(want / max(y, 0.02), 0.3, 4.0), 0.0, 1.0), n);
}

// One strip: premultiplied colour. deep 0 is the near film, 1 the one behind it.
vec4 strip(vec2 rel, float rest, float deep) {
  float d = abs(uAxis > 0.5 ? rel.y : rel.x);
  float a = uAxis > 0.5 ? rel.x : rel.y;
  float run = uAxis > 0.5 ? uHalf.y : uHalf.x;
  float line = uAxis > 0.5 ? uHalf.x : uHalf.y;
  float m = d / run;
  // Off the tile the film comes from further back, so its cuts bow round the tile.
  float past = smoothstep(0.0, 1.0, (abs(a) - 0.8 * line) / (line * uBow.x));
  float s;
  if (uAxis > 0.5) {
    // Floor and ceiling run back to the horizon behind the tile; the film crosses that far stretch quickly.
    m = max(m, 0.4 / run);
    s = m > 1.0 ? (1.0 - pow(m, -0.5)) * 2.0 : -uBow.y * (1.0 - pow(m, 1.0 / uBow.y));
    // The bow is deep at the horizon and all but straight by the stage's edge.
    s = max(0.0, s + uBow.y * past / (1.0 + 0.8 * max(0.0, m - 1.0)));
  } else {
    float from = mix(1.0, uBow.y, past);
    s = (1.0 - pow(m / from, -0.5)) * 2.0;
    if (s < 0.0) return vec4(0.0);
  }
  float scale = mix(1.0, 0.62, deep);
  s = s * mix(1.0, 0.7, deep) + deep * 0.23;
  float u = a / (line * 2.0 * m) / scale + 0.5 + deep * 0.31;
  // The bands spread over the lanes that reach the stage's edge: bass at the foot of a wall, or left on a floor.
  float side = 0.5 + (uAxis > 0.5 ? u - 0.5 : 0.5 - u) * 1.5;
  float bend = bendAt(side, s);
  float turn = (bendAt(side, s + 0.012) - bend) / 0.012;
  u += bend * 0.12;

  int now = int(mod(floor(uHead - s * PER), ROWS));
  u += texelFetch(uRows, ivec2(1, now), 0).y;

  float x = u * uLanes;
  float px = fwidth(a / (line * 2.0 * m) / scale * uLanes) + 1e-4;
  // Four lanes at a time run as one ribbon, as four threads, or split into hairlines.
  float g = hash(floor(x / 4.0) + 7.0 + deep * 53.0);
  float k = g > 0.74 ? 0.25 : g < 0.24 ? 2.5 : 1.0;
  // Far off, lanes join until each is wide enough to stay an edge on the screen.
  // The width they join at varies by group, except where the join is wider than a group.
  float fit = px > 6.0 ? 0.4 : 0.28 + 0.26 * hash(floor(x / 64.0) + 3.0);
  if (k * px > fit) k = pow(0.25, max(0.0, ceil(log2(px / fit) * 0.5)));
  x *= k;
  px *= k;
  float id = floor(x);
  float h = hash(id + 17.0 + deep * 311.0 + k * 1009.0);
  float h2 = hash(id * 1.7 + 91.0);
  // Each lane left the slit a hair apart, so a cut in the film is a comb and not a ruled line.
  float sl = max(0.0, s + (h2 - 0.5) * 0.014);
  float at = uHead - sl * PER;
  int row = int(mod(floor(at), ROWS));
  vec4 r = texelFetch(uRows, ivec2(0, row), 0);
  vec4 r2 = texelFetch(uRows, ivec2(1, row), 0);
  vec4 nx = texelFetch(uRows, ivec2(0, (row + 1) % int(ROWS)), 0);
  float slit = r.y == nx.y ? mix(r.x, nx.x, fract(at)) : r.x;
  slit += (h - 0.5) * 0.03;
  // The slit moves in small steps, so a colour changes along a lane at an edge and never as a smear.
  float steps = fwidth(slit) < 0.4 / STEPS ? STEPS : 640.0;
  slit = (floor(slit * steps + h2) + 0.5 - h2) / steps;

  float across = (id + 0.5) / (uLanes * k);
  vec2 uv = uAxis > 0.5 ? vec2(across, slit) : vec2(slit, across);
  float lod = clamp(log2(px * 640.0 / (uLanes * k)), 1.6, 5.5);
  vec4 c = grade(textureLod(uArt, uv, lod).rgb);

  // Lanes come in clusters: threads and ribbons, thinned out by a quiet passage and by the rest.
  float crowd = 0.5 + 0.5 * sin(id / k * 0.21 + 2.0 * sin(id / k * 0.043));
  float wide = mix(0.3, 0.98, h * (0.4 + 0.6 * crowd) + 0.3 * crowd);
  float keep = r2.x * (0.65 + 0.5 * crowd);
  wide *= smoothstep(0.0, 0.25, keep - h2 * 0.8);
  // Tone is width too, as in an engraving: the lanes that stand off the ground are the broad ones.
  float stand = mix(c.a, 1.0 - c.a, uLight);
  wide *= 0.42 + 0.85 * stand;
  wide *= clamp(1.2 - rest * (1.05 + 2.4 * h2), 0.0, 1.0);
  // Beside the tile the lanes are born as needles, each from its own depth.
  if (uAxis < 0.5) wide *= mix(1.0, clamp(s / (0.04 + 0.3 * h2), 0.0, 1.0), past);
  float edge = (wide * 0.5 - abs(x - id - 0.5)) / px + 0.5 * min(1.0, wide / px);
  float cover = mix(clamp(edge, 0.0, 1.0), wide, smoothstep(0.45, 1.0, px));

  // The cut: a sliver of unexposed film, then a shot with its own exposure.
  float since = r.w;
  if (sl > 0.004) cover *= smoothstep(0.004, 0.004 + fwidth(s) + 1e-5, since);
  float shot = mix(0.72, 1.0, hash(r.y * 3.1 + 5.0));
  float far = smoothstep(0.55, 1.0 + 0.45 * (uGrow - 1.0), m);
  float light = r.z * shot * mix(0.62, 1.0, far) * mix(1.0, 0.45, deep);
  // The planes sink into the dark as they near the horizon.
  if (uAxis > 0.5) light *= mix(0.2, 1.0, sqrt(min(1.0, m))) * smoothstep(0.5, 9.0, d);
  light *= clamp(1.0 + turn * 0.045, 0.55, 1.3) * (1.0 - 0.5 * rest);
  // Less light is a thinner exposure on either ground.
  float alpha = cover * clamp(light * 1.2, 0.0, 1.0);
  return vec4(c.rgb * alpha, alpha);
}

void main() {
  vec2 p = vec2(gl_FragCoord.x / uDpr, uSize.y - gl_FragCoord.y / uDpr);
  vec2 rel = p - uCentre;
  float rest = restAt(p);
  vec4 near = strip(rel, rest, 0.0);
  vec4 far = strip(rel, rest, 1.0);
  vec4 film = near + far * (1.0 - near.a);
  outColor = vec4(film.rgb + uGround * (1.0 - film.a), 1.0);
}`;

export const FILM_PROGRAM: ProgramSource = { name: "slit-scan-film", vs: FS_VS, fs: FILM_FS };
