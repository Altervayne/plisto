/*
 * Station: the view forward out of a cupola pane on a space station, 0.18 planet radii up and pitched down past
 * the horizon. One pass round the orbit is a day and a night: the ground rushes toward the lens, a sunrise
 * reddens the limb and lifts a sun, and the night side brings city lights, airglow, lightning in the cloud deck
 * and a wall of aurora curtains. The station is in the window too: a lattice truss across the top and a solar
 * array blade that its rotary joint swings round the truss axis to follow the sun. The truss faces, the array's
 * cells and every tube of its hardware are separate layers sorted by depth per pixel, and the thruster puffs are
 * dimmed by whatever lies in front of them. Dark-only: the scene has no light look.
 *
 * The pace is a quick energy measure against the song's own slow mean, through a soft spring. A beat fires a
 * thruster puff from one of two jet quads and kicks the station's roll, four beats one way and four the other; the
 * bass noses the station up, the mids deepen the aurora's folds, the highs raise lightning. Calm and paused hold
 * a fixed slow orbit with a still attitude and only an occasional strike.
 *
 * Photosensitivity: brightness follows only the eased level and the eased sun visibility. Lightning is a few
 * small eased glows in the night clouds, the array's joint is slew-limited, and a beat adds only a small eased
 * puff.
 */

// -- Local Imports --
import { clamp01, createRng } from "./cozy";
import { COSMIC_COMMON } from "./cosmic";
import { createCoverTexture } from "./coverTexture";
import { SCENE_PRELUDE, setScene } from "./scene";
import { FS_VS } from "./shaders";
import { easeEnvelope } from "../../../../state/player/visualSignal";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource } from "./kit";
import type { VisualSignal } from "../../../../state/player/visualSignal";

// Orbital rate at the song's own mean, rad/s: one day and night every 56 s.
const OMEGA = (2 * Math.PI) / 56;
// The share of it Calm and paused cruise at.
const CALM_PACE = 0.7;
// The pace range around the mean: [quietest, loudest] as multiples of OMEGA.
const RANGE_BALANCED: readonly [number, number] = [0.65, 1.55];
const RANGE_LIVELY: readonly [number, number] = [0.5, 1.8];
// The drive above which the Lively range applies.
const LIVELY_DRIVE = 1.3;
// The energy measure, quick and slow, in seconds, and the gap between them that reaches the end of the range.
const FAST_TAU = 1;
const SLOW_TAU = 17;
const REL_SPAN = 0.1;
// Extra pace per unit of the mid envelope.
const MID_PACE = 0.15;
// Orbital phase at the start: night with the aurora, the sunrise some eight seconds in.
const PHASE0 = 3.55;
// The sun's angle on the orbit and its tilt off the orbit plane, rad.
const SUN_SIGMA = 0;
const SUN_BETA = -0.16;
// Camera altitude in planet radii and the view's pitch below the horizontal; the shader holds the same two.
const ALT = 0.18;
const TILT = 0.69;
// Atmosphere extinction toward the sun, and the time the sun's visibility eases over.
const SUN_EXT = 0.012;
const SUN_TAU = 1.4;
// The truss axis in station space; the shader holds the same vector.
const TR_A: readonly [number, number, number] = [0.8, 0.1, 0.6];
// The array joint's top slew rate, rad/s, and the time constant of the error it chases.
const ARR_SLEW = 0.14;
const ARR_TAU = 0.6;
// Resting roll of the station, rad: the limb climbs to the right, clear of the cover on the left.
const ROLL_BASE = -0.3;
// The roll rate a beat's thruster burst adds, rad/s per unit of beat, and the time the burst is spent over.
const ROLL_KICK = 0.055;
const ROLL_BURST = 0.3;
// Attitude control: spring and damping on the roll.
const ROLL_K = 1.1;
const ROLL_D = 0.95;
// Least time between two beat kicks, in seconds.
const KICK_GAP = 0.3;
// The nose-up per unit of bass envelope, rad, and the time the bass is eased over first.
const PITCH_BASS = 0.07;
const PITCH_TAU = 0.25;
// A thruster puff and its ice crystals live this long, in seconds, and two are alive at once.
const PUFF_LIFE = 2.6;
const PUFF_SLOTS = 2;
// Lightning: strikes per second at rest and per unit of high envelope, a strike's life, and the strikes alive at once.
const BOLT_BASE = 0.35;
const BOLT_HIGH = 3.2;
const BOLT_LIFE = 1.1;
const BOLT_SLOTS = 6;

const FS = `${SCENE_PRELUDE}${COSMIC_COMMON}
uniform float uPhase;
uniform float uRoll;
uniform float uPitch;
uniform float uShine;
uniform float uSunVis;
uniform float uAur;
uniform float uAurT;
uniform float uHighE;
uniform float uArr;
uniform vec4 uBolt[6];
uniform vec4 uPuff[2];
// -- Tunables (shader side) --
const float ALT = 0.18;           // camera altitude, planet radii
const float TILT = 0.69;          // the view's pitch below the horizontal, rad: the limb sits in the upper third
const float FOCAL = 0.95;         // focal length, stage heights
const float SUN_SIGMA = 0.0;
const float SUN_BETA = -0.16;
const float HS = 0.011;           // atmosphere scale height, planet radii
const float AUR_LO = 0.016;       // aurora curtain foot and top, planet radii above the ground
const float AUR_HI = 0.06;
const float AUR_U = -0.13;        // the oval's lateral place, left of the ground track: a wall of curtains to the limb
const float K_LAND = 16.0;        // ground noise scales, per rad
const float K_CLOUD = 46.0;
const float K_CITY = 260.0;
const vec3 TR_C = vec3(0.3, 0.64, 2.6);         // the truss: centre, axis and half size, station space
const vec3 TR_A = vec3(0.8, 0.1, 0.6);
const float TR_LEN = 2.6;
const float TR_W = 0.11;
const float ARR_S0 = -1.25;       // the array wing: its width along the truss axis, from the truss centre,
const float ARR_S1 = -0.5;
const float ARR_L0 = 0.14;        // and its length out from the truss: a long blade swinging round the truss axis
const float ARR_L1 = 1.5;          // shorter than the camera's 1.95 from the axis, so the blade never sweeps through the lens
const float WIN_SIDE_B = 0.035;   // the window's opening: side insets at the foot and the head, top and bottom
const float WIN_SIDE_T = 0.10;    // insets, corner radius, all in stage heights: a cupola pane, wider at its foot
const float WIN_T = 0.04;
const float WIN_B = 0.14;          // the sill is deep: it hides the fastest ground, right under the lens
const float WIN_R = 0.07;
const float EXPOSURE = 1.15;
const float CELL = 0.0425;        // the array's cell pitch: eight cells across each blanket, five to a fold
const float NU = 8.0;
const float NV = 30.0;
const float MAST_GAP = 0.03;      // from the mast's line to each blanket's inner edge
const float V0 = 0.185;           // where the blankets start out from the truss axis, past the root box

vec3 gR, gU, gF, gC, gS, gDown;
float gFoc;
// The neighbouring pixels' view rays and the size of a device pixel per unit of depth: every footprint in the
// station is worked out from these, never from screen derivatives, so no branch can break an edge.
vec3 gDx, gDy;
float gPix;
// The station's layers, sorted far to near: colour and coverage, and depth along the view ray. Each truss face,
// the array and each tube of its hardware is its own layer, so the nearest hit always wins.
const int NL = 11;
vec4 gL[NL];
float gLz[NL];
int gN;

void layer(vec4 c, float z) {
  if (c.a <= 0.0) return;
  int i = gN;
  // A tie goes on top: the array's in-plane rails, mast and tip bar draw over its cells.
  for (; i > 0; i--) {
    if (gLz[i - 1] >= z) break;
    gL[i] = gL[i - 1];
    gLz[i] = gLz[i - 1];
  }
  gL[i] = c;
  gLz[i] = z;
  gN++;
}

// Stripes of width wl centred on the integers, box-filtered over a footprint fw: exact, so a grid never aliases.
float stripeI(float x, float wl) { return floor(x) * wl + min(fract(x), wl); }
float stripes(float x, float wl, float fw) {
  x += 0.5 * wl;
  fw = max(fw, 1e-3);
  return (stripeI(x + 0.5 * fw, wl) - stripeI(x - 0.5 * fw, wl)) / fw;
}
// The share of a footprint fw round x inside [lo, hi].
float band(float x, float lo, float hi, float fw) {
  fw = max(fw, 1e-4);
  return sat((min(x + 0.5 * fw, hi) - max(x - 0.5 * fw, lo)) / fw);
}

// Ray-sphere: the near hit distance, or -1.
float hitSphere(vec3 o, vec3 d, float r) {
  float b = dot(o, d), c = dot(o, o) - r * r, h = b * b - c;
  if (h < 0.0) return -1.0;
  float t = -b - sqrt(h);
  return t > 0.0 ? t : -1.0;
}

// The ground's fixed coordinates under a point on the unit sphere: across the track and along it, unwrapped.
vec2 groundUV(vec3 n) { return vec2(n.x, atan(n.z, n.y) + uPhase); }
// Sunlight on the ground at a ground point, as the cosine of the sun's angle there.
float sunMu(vec3 n) {
  float rho = length(n.yz);
  return n.x * sin(SUN_BETA) + rho * cos(SUN_BETA) * cos(atan(n.z, n.y) + uPhase - SUN_SIGMA);
}

// The oval's line on the ground: it bends slowly as the night pass goes by.
float auroraU(float v) { return AUR_U + 0.07 * sin(v * 2.3) + 0.03 * sin(v * 5.1 + 1.0); }

// The night side's aurora: curtains along a wavy line at high latitude, marched through the emitting shell.
vec3 aurora(vec3 d) {
  float tIn = hitSphere(gC, d, 1.0 + AUR_HI);
  if (tIn < 0.0) return vec3(0.0);
  float tOut = hitSphere(gC, d, 1.0 + AUR_LO);
  if (tOut < 0.0) {
    float b = dot(gC, d);
    tOut = -b + sqrt(max(b * b - dot(gC, gC) + (1.0 + AUR_HI) * (1.0 + AUR_HI), 0.0));
  }
  vec3 e = normalize(gC + d * tIn), x = normalize(gC + d * tOut);
  float ue = auroraU(groundUV(e).y), night = 1.0 - smoothstep(-0.12, 0.08, sunMu(e));
  if (night <= 0.0 || min(e.x, x.x) > ue + 0.09 || max(e.x, x.x) < ue - 0.09) return vec3(0.0);
  vec3 acc = vec3(0.0);
  float dt = (tOut - tIn) / 6.0;
  for (int i = 0; i < 6; i++) {
    vec3 Q = gC + d * (tIn + dt * (float(i) + 0.5));
    float r = length(Q);
    vec3 n = Q / r;
    vec2 g = groundUV(n);
    float h = sat((r - 1.0 - AUR_LO) / (AUR_HI - AUR_LO));
    float fold = 0.02 * (0.5 + uAur) * sin(g.y * 9.0 + uAurT) + 0.008 * sin(g.y * 31.0 - uAurT * 1.7) + 0.004 * (0.4 + uAur) * sin(g.y * 77.0 + uAurT * 2.6);
    float w = 0.0035 + 0.006 * h;
    float du = g.x - auroraU(g.y);
    float sheet = exp(-pow((du - fold) / w, 2.0));
    float rn = vnoise(vec2(g.y * 190.0 + uAurT * (0.6 + uHighE), 0.5));
    float rays = 0.25 + 0.75 * rn * rn * (1.0 + 0.6 * h);
    // A bright lower border, rays rising out of it, green turning to magenta at the top.
    float body = (smoothstep(0.0, 0.04, h) * exp(-h * 2.6) + 0.9 * exp(-pow((h - 0.06) / 0.04, 2.0))) * (0.6 + 0.4 * rn)
      + 0.2 * exp(-pow(du / 0.05, 2.0)) * exp(-h * 3.0);
    vec3 c = mix(vec3(0.15, 1.0, 0.45), vec3(0.85, 0.15, 0.75), smoothstep(0.4, 0.95, h));
    acc += c * sheet * rays * body;
  }
  acc *= night;
  return acc * dt * 260.0;
}

// One face of the truss lattice where the ray meets it at t: its colour and coverage. The footprint comes from the
// neighbouring rays met on the same face plane.
vec4 trussFace(vec3 ro, vec3 rd, vec3 rdx, vec3 rdy, float t, vec3 ext, vec3 a, vec3 b, vec3 c, vec3 Sc, float lit, float earth) {
  vec3 L = ro + rd * t;
  // Which face: the one whose coordinate sits on the box surface.
  vec3 q = abs(L) / ext;
  bool yf = q.y > q.z;
  vec2 fc = yf ? L.xz : L.xy;
  vec3 nl = yf ? vec3(0.0, sign(L.y), 0.0) : vec3(0.0, 0.0, sign(L.z));
  float k = yf ? L.y - ro.y : L.z - ro.z, kx = yf ? rdx.y : rdx.z, ky = yf ? rdy.y : rdy.z;
  vec3 Lx = ro + rdx * (k / (abs(kx) < 1e-5 ? 1e-5 : kx)), Ly = ro + rdy * (k / (abs(ky) < 1e-5 ? 1e-5 : ky));
  float px = min(abs(Lx.x - L.x) + abs(Ly.x - L.x), 1.0) / (2.0 * TR_W) + 1e-4;
  float s = fract(fc.x / (2.0 * TR_W) * 0.9);
  float v = fc.y / (2.0 * TR_W) + 0.5;
  float rail = smoothstep(0.86 - px, 0.86 + px, abs(v - 0.5) * 2.0);
  float rung = 1.0 - smoothstep(0.05, 0.05 + px * 1.5, min(s, 1.0 - s));
  float diag = 1.0 - smoothstep(0.035, 0.035 + px * 1.5, abs(s - v));
  float m = max(rail, max(rung, diag) * 0.95);
  vec3 n = a * nl.x + b * nl.y + c * nl.z;
  float diff = max(dot(n, Sc), 0.0) * lit;
  float up = max(dot(n, gDown), 0.0);
  return vec4(vec3(0.62, 0.62, 0.6) * (0.06 + 0.95 * diff) + vec3(0.25, 0.42, 0.75) * up * earth * 0.35, m);
}

// The truss: a square lattice beam, its far and near faces as two layers with their depths (1e4 where missed).
void truss(vec3 d, vec3 Sc, float lit, float earth, out vec4 farL, out vec4 nearL, out float tF, out float tN) {
  vec3 a = normalize(TR_A), b = normalize(cross(a, vec3(0.0, 0.0, 1.0))), c = cross(a, b);
  vec3 o = -TR_C;
  vec3 ro = vec3(dot(o, a), dot(o, b), dot(o, c)), rd = vec3(dot(d, a), dot(d, b), dot(d, c));
  vec3 rdx = vec3(dot(gDx, a), dot(gDx, b), dot(gDx, c)), rdy = vec3(dot(gDy, a), dot(gDy, b), dot(gDy, c));
  vec3 inv = 1.0 / rd, ext = vec3(TR_LEN, TR_W, TR_W);
  vec3 t0 = (-ext - ro) * inv, t1 = (ext - ro) * inv;
  vec3 tn = min(t0, t1), tf = max(t0, t1);
  tN = max(max(tn.x, tn.y), tn.z);
  tF = min(min(tf.x, tf.y), tf.z);
  farL = vec4(0.0); nearL = vec4(0.0);
  if (tN > tF || tF < 0.0) { tF = tN = 1e4; return; }
  farL = trussFace(ro, rd, rdx, rdy, tF, ext, a, b, c, Sc, lit, earth);
  farL.rgb *= 0.55;
  nearL = trussFace(ro, rd, rdx, rdy, tN, ext, a, b, c, Sc, lit, earth);
}

// Ray and plane: the point's coordinates along the truss axis a and out along e, and the ray's distance t.
vec2 planeSW(vec3 d, vec3 n, vec3 a, vec3 e, out float t) {
  float dn = dot(d, n);
  t = dot(TR_C, n) / (abs(dn) < 1e-6 ? 1e-6 : dn);
  vec3 L = d * t - TR_C;
  return vec2(dot(L, a), dot(L, e));
}

// A tube from A to B of radius r: its box-filtered coverage of the pixel, the depth of its near surface, its
// cylinder normal and the place along it.
float tube(vec3 d, vec3 A, vec3 B, float r, out float tz, out vec3 nrm, out float along) {
  vec3 u = B - A;
  float len = length(u);
  u /= len;
  float du = dot(d, u), uA = dot(u, A);
  float tr = (dot(d, A) - du * uA) / max(1.0 - du * du, 1e-5);
  along = clamp(tr * du - uA, 0.0, len);
  vec3 Q = A + u * along;
  float qd = dot(Q, d);
  tz = max(qd, 1e-3);
  vec3 off = d * tz - Q;
  float dist = length(off), pw = tz * gPix;
  float hd = min(dist / r, 1.0);
  nrm = normalize(off / max(dist, 1e-6) * hd - d * sqrt(1.0 - hd * hd));
  tz = max(tz - r * sqrt(1.0 - hd * hd) / max(sqrt(1.0 - du * du), 0.3), 1e-3);
  return qd > 0.0 ? sat((min(dist + 0.5 * pw, r) - max(dist - 0.5 * pw, -r)) / pw) : 0.0;
}

// Brushed metal, lit by the sun and the planet below.
vec3 metal(vec3 base, vec3 nrm, vec3 d, vec3 Sc, float lit, float earth, float gloss) {
  float diff = max(dot(nrm, Sc), 0.0) * lit;
  float up = max(dot(nrm, gDown), 0.0) * earth;
  float sp = pow(max(dot(reflect(d, nrm), Sc), 0.0), 40.0) * lit;
  return base * (0.06 + 0.95 * diff) + vec3(0.25, 0.42, 0.75) * up * 0.3 * (0.4 + base.g) + vec3(1.0, 0.95, 0.85) * sp * gloss;
}

// The solar array wing on the truss's near end, turned about the truss axis by its rotary joint (uArr) to face the
// sun: a root box on a boom from the truss, two blankets of cells either side of a lattice mast, framed by edge
// rails and a tip bar. The cells and each piece of hardware go in as separate layers.
void wing(vec3 d, vec3 Sc, float lit, float earth) {
  vec3 a = normalize(TR_A), b = normalize(cross(a, vec3(0.0, 0.0, 1.0))), cc = cross(a, b);
  vec3 n = b * cos(uArr) + cc * sin(uArr);
  vec3 e = cross(n, a);
  float sm = 0.5 * (ARR_S0 + ARR_S1);
  // Rays that pass wide of the wing's bounding sphere skip it.
  vec3 Cw = TR_C + a * sm + e * 0.82;
  if (length(d * max(dot(Cw, d), 0.0) - Cw) > 0.85) return;
  float t, tx, ty;
  vec2 P = planeSW(d, n, a, e, t), Px = planeSW(gDx, n, a, e, tx), Py = planeSW(gDy, n, a, e, ty);
  vec2 fc = min(abs(Px - P) + abs(Py - P), vec2(1.0)) / CELL;
  float cu = (abs(P.x - sm) - MAST_GAP) / CELL, cv = (P.y - V0) / CELL;
  float cover = band(cu, 0.0, NU, fc.x) * band(cv, 0.0, NV, fc.y) * step(0.0, t);
  if (cover > 0.0) {
    // Fine detail fades before it goes below a pixel: per-cell tints and glints first, the cell fingers sooner.
    float fine = 1.0 - smoothstep(0.3, 0.7, max(fc.x, fc.y));
    vec2 id = floor(vec2(cu, cv)) + (P.x > sm ? 37.0 : 0.0);
    vec2 q = fract(vec2(cu, cv)) - 0.5;
    // The cells: a kapton gap between them, cut corners, two busbars each and fine fingers across them; a gold
    // margin down the long edges and a gold fold strip with hinge pins every five cells.
    float gap = 1.0 - (1.0 - stripes(cu, 0.05, fc.x)) * (1.0 - stripes(cv, 0.05, fc.y));
    float cham = mix(smoothstep(0.84 - fc.x - fc.y, 0.84 + fc.x + fc.y, abs(q.x) + abs(q.y)), 0.05, 1.0 - fine);
    float bus = stripes(cu * 3.0, 0.07, fc.x * 3.0);
    float fing = stripes(cv * 12.0, 0.12, fc.y * 12.0) * (1.0 - smoothstep(0.25, 0.6, fc.y * 12.0));
    float fold = stripes(cv / 5.0, 0.3 / 5.0, fc.y / 5.0);
    float pin = stripes(cv / 5.0, 0.12 / 5.0, fc.y / 5.0) * stripes(cu * 2.0 + 0.25, 0.45, fc.x * 2.0);
    float marg = 1.0 - band(cu, 0.3, NU - 0.3, fc.x);
    bool front = dot(d, n) < 0.0;
    vec3 nn = front ? n : -n;
    float diff = max(dot(nn, Sc), 0.0) * lit;
    float up = max(dot(nn, gDown), 0.0) * earth;
    vec3 c;
    if (front) {
      // Silicon under an anti-reflective coat: near-black blue-violet, the coat sheen turning from blue face-on to
      // violet at a slant, and mirroring the planet and its limb, so the sheen slides as the station rolls.
      float ndv = sat(dot(nn, -d));
      vec3 r = reflect(d, nn);
      float kd = dot(r, gDown);
      vec3 env = vec3(0.10, 0.20, 0.45) * earth * smoothstep(0.48, 0.62, kd) + vec3(0.30, 0.50, 1.0) * exp(-pow((kd - 0.53) / 0.035, 2.0)) * (0.1 + 0.6 * earth);
      float spec = pow(max(dot(r, Sc), 0.0), 24.0) * lit;
      vec3 coat = mix(vec3(0.42, 0.26, 0.85), vec3(0.18, 0.32, 0.80), ndv);
      float fres = 0.12 + 0.88 * pow(1.0 - ndv, 5.0);
      vec3 si = mix(vec3(0.030, 0.034, 0.110), vec3(0.052, 0.036, 0.128), mix(0.5, hash21(id), fine));
      vec3 jit = (vec3(hash21(id + 3.1), hash21(id + 7.7), 0.5) - 0.5) * 0.12;
      float gl = pow(max(dot(reflect(d, normalize(nn + jit)), Sc), 0.0), 900.0) * lit * fine;
      c = si * (0.12 + 1.5 * diff + 1.6 * up) + coat * (env * fres * 1.6 + spec * 0.22) + vec3(1.0, 0.92, 0.8) * gl * 0.5;
      vec3 silver = vec3(0.62, 0.64, 0.68) * (0.08 + 0.9 * diff + 0.5 * up) + env * 0.5 + vec3(1.0, 0.95, 0.85) * spec * 0.35;
      c = mix(c, silver, max(bus * (1.0 - gap), fing * 0.3));
      c = mix(c, vec3(0.46, 0.45, 0.42) * (0.08 + 0.9 * diff + 0.6 * up), max(gap, cham));
      c = mix(c, vec3(0.62, 0.44, 0.17) * (0.07 + 1.2 * diff + 0.4 * up) + vec3(1.0, 0.8, 0.4) * spec * 0.3, max(fold, marg));
      c = mix(c, silver * 1.3, pin);
    } else {
      // The back: grey kapton with the cell grid and the folds faintly showing through.
      vec3 back = vec3(0.30, 0.31, 0.33) * (0.8 + 0.2 * (1.0 - gap)) * (1.0 - 0.25 * fold);
      c = back * (0.08 + 0.7 * up) + vec3(0.02);
    }
    layer(vec4(c, cover), t);
  }
  // The hardware, in station space: rails down both edges of each blanket, the lattice mast between them, the tip
  // bar, the root box and the boom from the truss with its hinge collar.
  float s1 = sm - MAST_GAP - NU * CELL, s2 = sm + MAST_GAP + NU * CELL, wt = V0 + NV * CELL + 0.008;
  vec3 nr; float al, tt, k;
  for (int i = 0; i < 8; i++) {
    vec3 A, B; float r; vec3 base = vec3(0.50, 0.51, 0.54); float gloss = 0.5;
    if (i == 0) { A = TR_C + a * s1 + e * 0.15; B = TR_C + a * s1 + e * wt; r = 0.0050; }
    else if (i == 1) { A = TR_C + a * s2 + e * 0.15; B = TR_C + a * s2 + e * wt; r = 0.0050; }
    else if (i == 2) { A = TR_C + a * (sm - MAST_GAP) + e * 0.15; B = TR_C + a * (sm - MAST_GAP) + e * wt; r = 0.0035; }
    else if (i == 3) { A = TR_C + a * (sm + MAST_GAP) + e * 0.15; B = TR_C + a * (sm + MAST_GAP) + e * wt; r = 0.0035; }
    else if (i == 4) { A = TR_C + a * sm + e * 0.15; B = TR_C + a * sm + e * wt; r = 0.0105; base = vec3(0.58, 0.58, 0.60); }
    else if (i == 5) { A = TR_C + a * (s1 - 0.008) + e * wt; B = TR_C + a * (s2 + 0.008) + e * wt; r = 0.0115; }
    else if (i == 6) { A = TR_C + a * (s1 - 0.012) + e * 0.152; B = TR_C + a * (s2 + 0.012) + e * 0.152; r = 0.022; base = vec3(0.62, 0.60, 0.56); gloss = 0.25; }
    else { A = TR_C + a * sm; B = TR_C + a * sm + e * 0.135; r = 0.026; base = vec3(0.42, 0.43, 0.46); }
    k = tube(d, A, B, r, tt, nr, al);
    if (k <= 0.0) continue;
    vec3 m = metal(base, nr, d, Sc, lit, earth, gloss);
    // The mast's battens, the root box's end caps and the boom's hinge collar, filtered along the tube.
    float fa = tt * gPix * 1.5;
    if (i == 4) m *= 0.55 + 0.45 * stripes(al / 0.04, 0.3, fa / 0.04);
    if (i == 6) m *= 1.0 - 0.35 * (1.0 - band(al, 0.03, length(B - A) - 0.03, fa));
    if (i == 7) m = mix(m, metal(vec3(0.70, 0.68, 0.62), nr, d, Sc, lit, earth, 0.8), band(al, 0.09, 0.115, fa));
    layer(vec4(m, k), tt);
  }
}

// The share of a light at depth z, softness soft, that the station's layers in front of it let through.
float occl(float z, float soft) {
  float o = 1.0;
  for (int i = 0; i < gN; i++) o *= 1.0 - smoothstep(-soft, soft, z - gLz[i]) * gL[i].a;
  return o;
}

// A thruster puff from one of the two jet quads, and the ice crystals it throws into the sunlight. Each is hidden
// by whatever part of the station lies in front of it.
vec3 puff(vec3 d, vec4 P, float lit) {
  if (P.z <= 0.0) return vec3(0.0);
  vec3 a = normalize(TR_A), b = normalize(cross(a, vec3(0.0, 0.0, 1.0))), cc = cross(a, b);
  vec3 q0 = TR_C + a * (P.x > 0.0 ? 0.5 : -0.9) - b * TR_W * 1.1;
  vec3 dir = normalize(-b + a * 0.35 * P.x);
  float age = P.y;
  float len = 0.55 * (1.0 - exp(-age / 0.18));
  // Closest approach of the view ray to the plume's axis.
  float t = clamp(dot(dir, d * dot(q0, d) - q0) / (1.0 - pow(dot(dir, d), 2.0) + 1e-4), 0.0, len);
  vec3 X = q0 + dir * t;
  float far = dot(X, d);
  float dist = length(X - d * far);
  float rad = 0.02 + 0.22 * t;
  float body = exp(-pow(dist / rad, 2.0)) * (1.0 - t / max(len, 1e-3) * 0.6);
  float fade = smoothstep(0.0, 0.12, age) * exp(-age / 0.45);
  // The occlusion loop is skipped where the puff is too faint to show through it.
  float pw = body * fade * P.z * (0.25 + 0.75 * lit) * 0.8;
  vec3 c = vec3(0.75, 0.85, 1.0) * pw;
  if (pw > 1e-4) c *= occl(far, rad);
  // Ice crystals: a handful of grains thrown along the plume, glinting while the station is in sunlight.
  for (int i = 0; i < 8; i++) {
    float fi = float(i) + P.w * 13.0;
    vec3 jit = vec3(hash21(vec2(fi, 1.3)), hash21(vec2(fi, 4.1)), hash21(vec2(fi, 8.9))) - 0.5;
    vec3 gp = q0 + normalize(dir + jit * 0.9) * (0.25 + 0.5 * hash21(vec2(fi, 2.2))) * age;
    float gz = dot(gp, d);
    float px = length(gp - d * gz) / max(gz, 0.1) * gFoc;
    float gw = exp(-px * px / 1.6) * exp(-age / 1.1) * smoothstep(0.0, 0.2, age) * P.z * (0.15 + 0.85 * lit) * 0.8;
    if (gw > 1e-4) c += vec3(1.0, 0.92, 0.8) * gw * occl(gz, 0.01);
  }
  return c;
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  vec2 p = fc / uDpr;
  vec2 sz = uRes / uDpr;
  float hu = hushAt(fc);
  vec2 cc = coverCenter() / uDpr;
  float w = uCover.z / uDpr;
  vec2 ctr = uAmbient > 0.5 ? sz * 0.5 : cc;
  gFoc = FOCAL * sz.y;
  float shine = 0.72 + 0.55 * uShine;

  // The station's frame: x right, y up, z ahead. The world: the planet's centre at the origin, the camera above it.
  float pt = TILT - uPitch;
  vec3 F0 = vec3(0.0, -sin(pt), cos(pt)), U0 = vec3(0.0, cos(pt), sin(pt)), R0 = vec3(1.0, 0.0, 0.0);
  float cr = cos(uRoll), sr = sin(uRoll);
  gR = R0 * cr + U0 * sr;
  gU = U0 * cr - R0 * sr;
  gF = F0;
  gC = vec3(0.0, 1.0 + ALT, 0.0);
  gDown = -vec3(gR.y, gU.y, gF.y);
  vec2 o = p - ctr;
  vec3 dc = normalize(vec3(o, gFoc));
  gDx = normalize(vec3(o + vec2(1.0 / uDpr, 0.0), gFoc));
  gDy = normalize(vec3(o + vec2(0.0, 1.0 / uDpr), gFoc));
  gPix = 1.0 / (gFoc * uDpr);
  // Ambient looks out of the other side of the cupola: the world is mirrored, so the sunrise and the aurora land
  // right of the cover, which sits at the left there. The station's own structure keeps its place.
  float mx = uAmbient > 0.5 ? -1.0 : 1.0;
  gDown.x *= mx;
  vec3 d = normalize(gR * dc.x * mx + gU * dc.y + gF * dc.z);
  // The sun in the world and in the station's frame (with and without the attitude swing).
  float sl = SUN_SIGMA - uPhase;
  gS = vec3(sin(SUN_BETA), cos(SUN_BETA) * cos(sl), cos(SUN_BETA) * sin(sl));
  vec3 Sc = vec3(dot(gS, gR) * mx, dot(gS, gU), dot(gS, gF));
  float lit = uSunVis;
  // How much daylit ground the station sees below it: the earthshine on the structure.
  float earth = sat(0.5 + 0.9 * cos(sl)) * (0.4 + 0.6 * uSunVis);

  vec3 col;
  float tg = hitSphere(gC, d, 1.0);
  float b = dot(gC, d);
  float rmin = b < 0.0 ? sqrt(max(dot(gC, gC) - b * b, 0.0)) : length(gC);
  if (tg < 0.0) {
    // Space: stars on the orbit's sky, the limb's layered glow lit by the sun at the tangent point.
    float alt = rmin - 1.0;
    vec2 sky = vec2(atan(d.z, d.y) + uPhase, asin(clamp(d.x, -1.0, 1.0))) * gFoc;
    float st = stars(sky, 34.0, 0.4, 0.9) + 0.6 * stars(sky * 1.31 + 17.0, 29.0, 0.22, 0.7);
    col = vec3(0.004, 0.005, 0.012) + vec3(0.85, 0.9, 1.0) * st * (1.0 - hu) * (0.85 - 0.55 * lit) * smoothstep(0.004, 0.03, alt);
    vec3 tp = normalize(gC + d * max(-b, 0.0));
    float mu = sunMu(tp);
    float dayK = smoothstep(-0.15, 0.2, mu);
    float twiK = exp(-pow((mu + 0.02) / 0.13, 2.0));
    float glow = exp(-alt / HS);
    vec3 dayC = mix(vec3(0.20, 0.45, 1.0), vec3(0.55, 0.75, 1.0), exp(-alt / (0.4 * HS)));
    vec3 twiC = mix(vec3(1.0, 0.28, 0.05), mix(vec3(1.0, 0.75, 0.3), vec3(0.25, 0.4, 1.0), smoothstep(0.006, 0.02, alt)), smoothstep(0.0, 0.008, alt));
    col += (dayC * dayK * 1.3 + twiC * twiK * 1.6) * glow * shine;
    // Night: the thin green airglow line above the dark limb.
    col += vec3(0.25, 0.95, 0.45) * exp(-pow((alt - 0.016) / 0.003, 2.0)) * 0.16 * (1.0 - dayK) * shine;
  } else {
    vec3 P = gC + d * tg;
    vec3 n = normalize(P);
    vec2 g = groundUV(n);
    float mu = sunMu(n);
    float day = smoothstep(-0.07, 0.34, mu);
    float twi = exp(-pow((mu - 0.01) / 0.08, 2.0));
    // Detail fades out where the ground's texture would shimmer toward the limb.
    float lod = fwidth(g.y) * K_CLOUD;
    float fine = 1.0 - smoothstep(0.25, 0.9, lod);
    vec2 wp = g * K_CLOUD + vec2(uTime * 0.01, 3.0);
    vec2 warp = vec2(vnoise(wp * 0.35), vnoise(wp * 0.35 + 7.3)) - 0.5;
    float landN = fbm(g * K_LAND + vec2(5.0, 1.0) + warp * 0.3);
    float land = smoothstep(0.55, 0.6, landN);
    float big = fbm(wp * 0.45 + warp * 1.5);
    float small = fine > 0.0 ? mix(0.5, fbm(wp * 1.7 + warp * 3.0), fine) : 0.5;
    // Near the lens a finer octave breaks up the cloud edges, faded out well before it could shimmer.
    float fine2 = 1.0 - smoothstep(0.08, 0.3, lod);
    float tiny = fine2 > 0.0 ? (vnoise(wp * 6.3 + warp * 4.0) - 0.5) * fine2 : 0.0;
    float cloud = smoothstep(0.46, 0.68, big * 0.62 + small * 0.38 + 0.2 * (landN - 0.5) + 0.12 * tiny);
    vec3 ocean = mix(vec3(0.01, 0.05, 0.16), mix(vec3(0.02, 0.12, 0.30), uPal[1] * 0.35, 0.3), big);
    vec3 ground = mix(ocean, mix(vec3(0.24, 0.18, 0.10), vec3(0.07, 0.12, 0.05), small), land);
    // Cloud tops: thicker cores brighter, thin edges greyer, so the deck has relief.
    vec3 surf = mix(ground, vec3(0.74, 0.78, 0.86) * (0.72 + 0.4 * small + 0.6 * tiny), cloud);
    col = surf * day * 0.72 * shine;
    col += surf * vec3(1.0, 0.45, 0.2) * twi * 0.5 * shine;
    // Night: moonlit cloud tops, city lights on the clear land, and lightning glowing inside the clouds.
    float night = 1.0 - smoothstep(-0.12, 0.02, mu);
    col += vec3(0.045, 0.065, 0.13) * cloud * night * shine;
    if (night > 0.0 && fine > 0.0) {
      // Cities: points of light in clusters on the clear land, fading out before they shimmer at a distance.
      vec2 cg = g * K_CITY;
      vec2 cf = fract(cg) - 0.5 - (vec2(hash21(floor(cg) + 2.0), hash21(floor(cg) + 5.0)) - 0.5) * 0.6;
      float urban = smoothstep(0.45, 0.7, vnoise(g * K_LAND * 2.3 + 9.0)) * smoothstep(0.3, 0.8, vnoise(g * K_CITY * 0.21)) * land * (1.0 - cloud);
      float city = step(1.0 - urban * 0.7, hash21(floor(cg) + 0.37)) * exp(-dot(cf, cf) * 40.0) * (0.4 + 0.6 * hash21(floor(cg) + 9.0)) + urban * urban * 0.22;
      col += vec3(1.0, 0.62, 0.25) * city * 1.6 * fine * night * shine;
    }
    vec3 bolt = vec3(0.0);
    for (int i = 0; i < 6; i++) {
      vec4 B = uBolt[i];
      if (B.z <= 0.0) continue;
      vec2 q = vec2(g.x - B.y, g.y - B.x) / B.w;
      float r2 = dot(q, q);
      bolt += vec3(0.75, 0.82, 1.0) * B.z * exp(-r2) * (0.35 + 0.65 * cloud) + vec3(0.9, 0.95, 1.0) * B.z * exp(-r2 * 9.0) * 0.6;
    }
    col += bolt * night * shine;
    // Haze toward the limb: blue by day, a glow of orange at the terminator.
    float cv = sat(dot(n, -d));
    float haze = pow(1.0 - cv, 5.0);
    col = mix(col, vec3(0.25, 0.5, 1.0) * day * shine + vec3(1.0, 0.4, 0.12) * twi * 0.6 * shine, haze * 0.85);
  }
  col += aurora(d) * shine;

  // The sun: a small disk dimmed and reddened by the atmosphere, its glare following the eased visibility.
  float ca = dot(d, gS);
  float ang = acos(clamp(ca, -1.0, 1.0));
  float bs = dot(gC, gS);
  float salt = bs < 0.0 ? sqrt(max(dot(gC, gC) - bs * bs, 0.0)) - 1.0 : ALT;
  vec3 sunC = mix(vec3(1.0, 0.4, 0.12), vec3(1.0, 0.96, 0.88), sat(salt / 0.05));
  col += sunC * (1.0 - smoothstep(0.008, 0.011, ang)) * (tg < 0.0 ? 1.0 : 0.0) * 3.0 * uSunVis;
  col += sunC * (exp(-ang / 0.035) * 0.7 + exp(-ang / 0.2) * 0.12) * uSunVis * shine;

  // The station, fixed to the window and composited by depth: the truss's faces, the array's cells and each tube
  // painted back to front, then the puffs' light, each part of it dimmed by the layers in front of it.
  vec4 TF, TN;
  float tF, tN;
  gN = 0;
  truss(dc, Sc, lit, earth, TF, TN, tF, tN);
  layer(TF, tF);
  layer(TN, tN);
  wing(dc, Sc, lit, earth);
  for (int i = 0; i < gN; i++) col = mix(col, gL[i].rgb, gL[i].a);
  for (int i = 0; i < 2; i++) col += puff(dc, uPuff[i], lit);

  // The cover's own light, faintly reflected in the inner pane round the tile.
  vec3 cov = coverAt(vec2(0.5), 6.0);
  col += lift(cov, 0.5) * exp(-pow(max(sdRound(p - cc, vec2(0.5 * w), 0.06 * w), 0.0) / (0.35 * w), 2.0)) * 0.10 * (0.5 + 0.5 * uShine);

  // The deep sill's shade on the pane just above it, where the ground streams fastest: it keeps the steps of
  // mean brightness from the rushing cloud deck small.
  col *= 0.5 + 0.5 * smoothstep(0.0, 0.2, p.y / sz.y - WIN_B);

  // The window frame: dark cabin metal round the pane, its inner lip lit by the planet below.
  vec2 sc = p - vec2(sz.x * 0.5, sz.y * (0.5 + 0.5 * (WIN_B - WIN_T)));
  float hw = sz.x * 0.5 - mix(WIN_SIDE_B, WIN_SIDE_T, p.y / sz.y) * sz.y;
  float sd = sdRound(sc, vec2(hw, sz.y * (0.5 - 0.5 * (WIN_B + WIN_T))), WIN_R * sz.y);
  float fr = smoothstep(-0.8, 0.8, sd);
  if (fr > 0.0) {
    float panel = 0.85 + 0.15 * hash21(floor(p / vec2(140.0, 90.0)));
    vec3 metal = vec3(0.030, 0.033, 0.040) * panel;
    vec3 lipC = mix(vec3(0.12, 0.13, 0.15), vec3(0.25, 0.45, 0.85), 0.6) * (0.25 + 0.75 * earth) * shine;
    metal += lipC * exp(-sd / 4.0) * 0.6 + lipC * exp(-sd / 30.0) * 0.12;
    col = mix(col, metal, fr);
  }
  col = 1.0 - exp(-col * EXPOSURE);
  col = mix(col, uGround, hu * 0.4);
  outColor = vec4(settle(col, fc), 1.0);
}`;

/** One lightning strike: ground coordinates across and along the track, age in seconds, size and strength. */
interface Bolt {
  u: number;
  v: number;
  age: number;
  size: number;
  h: number;
}

/** One thruster puff: the jet quad it fires from (-1 or 1), age in seconds, strength and the seed of its crystals. */
interface Puff {
  side: number;
  age: number;
  h: number;
  seed: number;
}

/** The scene's moving state, and the arrays the last step packed from it for the shader. */
export interface StationState {
  phase: number;
  fast: number;
  slow: number;
  primed: boolean;
  speed: number;
  vel: number;
  roll: number;
  rollV: number;
  rollImp: number;
  pitch: number;
  pitchV: number;
  pitchT: number;
  kicks: number;
  lastKick: number;
  shine: number;
  sunVis: number;
  aur: number;
  aurT: number;
  high: number;
  clock: number;
  seed: number;
  // The array joint's angle about the truss axis; null until the first step places it on the sun.
  arr: number | null;
  bolts: Bolt[];
  puffs: Puff[];
  // The last strike's place, which the next strikes cluster round.
  storm: { u: number; v: number } | null;
  // Per strike slot: along, across, faded strength and size.
  bolt: Float32Array;
  // Per puff slot: side, age, strength and seed.
  puff: Float32Array;
}

export function createStationState(): StationState {
  return {
    phase: PHASE0,
    fast: 0,
    slow: 0,
    primed: false,
    speed: 1,
    vel: 0,
    roll: ROLL_BASE,
    rollV: 0,
    rollImp: 0,
    pitch: 0,
    pitchV: 0,
    pitchT: 0,
    kicks: 0,
    lastKick: -9,
    shine: 0.4,
    sunVis: 0,
    aur: 0,
    aurT: 0,
    high: 0,
    clock: 0,
    seed: 1,
    arr: null,
    bolts: [],
    puffs: [],
    storm: null,
    bolt: new Float32Array(BOLT_SLOTS * 4),
    puff: new Float32Array(PUFF_SLOTS * 4),
  };
}

// The truss frame the array's joint turns in: the axis, then two vectors across it.
const AXIS_LEN = Math.hypot(...TR_A);
const AXIS_A: readonly [number, number, number] = [TR_A[0] / AXIS_LEN, TR_A[1] / AXIS_LEN, TR_A[2] / AXIS_LEN];
const AXIS_BL = Math.hypot(AXIS_A[1], AXIS_A[0]);
const AXIS_B: readonly [number, number, number] = [AXIS_A[1] / AXIS_BL, -AXIS_A[0] / AXIS_BL, 0];
const AXIS_C: readonly [number, number, number] = [
  AXIS_A[1] * AXIS_B[2] - AXIS_A[2] * AXIS_B[1],
  AXIS_A[2] * AXIS_B[0] - AXIS_A[0] * AXIS_B[2],
  AXIS_A[0] * AXIS_B[1] - AXIS_A[1] * AXIS_B[0],
];

/** The joint angle that turns the array's face toward the sun at orbital angle `sl` from the sun. */
function arrayTarget(sl: number): number {
  const sx = Math.sin(SUN_BETA);
  const sy = Math.cos(SUN_BETA) * Math.cos(sl);
  const sz = Math.cos(SUN_BETA) * Math.sin(sl);
  const S = [sx, sy * Math.cos(TILT) + sz * Math.sin(TILT), -sy * Math.sin(TILT) + sz * Math.cos(TILT)];
  const dot = (v: readonly number[]) => S[0] * v[0] + S[1] * v[1] + S[2] * v[2];
  return Math.atan2(dot(AXIS_C), dot(AXIS_B));
}

/**
 * Advances the state by dt. Under Calm and while paused the motion envelopes and beats are ignored: the orbit
 * cruises at a fixed slow pace with a still attitude, and only the eased level, through `shine`, sets the light.
 * `rng` places the lightning, which keeps its resting rate in every mode.
 */
export function stepStation(st: StationState, s: VisualSignal, dt: number, playing: boolean, rng: () => number): void {
  const live = playing && s.drive > 0;
  const drive = live ? s.drive : 0;
  const bassM = live ? s.bassMotion : 0;
  const midM = live ? s.midMotion : 0;
  const highM = live ? s.highMotion : 0;
  const beat = live ? s.beat : 0;
  st.clock += dt;
  // Pace: a quick energy measure against the song's own slow mean, through a soft spring.
  if (!st.primed) {
    st.fast = st.slow = s.rms;
    st.primed = true;
  }
  // Paused, the loudness sinks to silence; the mean holds, so a resume continues from the last playing pace.
  if (playing) {
    st.fast = easeEnvelope(st.fast, s.rms, dt, FAST_TAU);
    st.slow = easeEnvelope(st.slow, s.rms, dt, SLOW_TAU);
  }
  const rel = Math.max(-1, Math.min(1, (st.fast - st.slow) / REL_SPAN));
  const range = drive === 0 ? [1, 1] : drive > LIVELY_DRIVE ? RANGE_LIVELY : RANGE_BALANCED;
  let target = rel < 0 ? 1 + (1 - range[0]) * rel : 1 + (range[1] - 1) * rel;
  target *= 1 + MID_PACE * midM;
  // The spring speeds up firmly and coasts down slowly.
  const up = target > st.speed;
  st.vel += ((target - st.speed) * (up ? 1.5 : 0.5) - st.vel * (up ? 2.45 : 1.4)) * dt;
  st.speed = Math.max(0.3, st.speed + st.vel * dt);
  st.phase += OMEGA * (drive === 0 ? CALM_PACE : st.speed) * dt;
  // The sun's visibility from the window, eased: it rises through the atmosphere over a second or more.
  const sl = SUN_SIGMA - st.phase;
  const R = 1 + ALT;
  const by = R * Math.cos(SUN_BETA) * Math.cos(sl);
  const salt = by < 0 ? Math.sqrt(Math.max(R * R - by * by, 0)) - 1 : ALT;
  const vis = salt <= 0 ? 0 : Math.exp(-SUN_EXT / salt);
  st.sunVis = easeEnvelope(st.sunVis, vis, dt, SUN_TAU);
  // The array's rotary joint tracks the sun at a limited slew, so the blade sweeps round once a pass and never jumps.
  const tgt = arrayTarget(sl);
  if (st.arr === null) st.arr = tgt;
  let err = tgt - st.arr;
  err -= 2 * Math.PI * Math.round(err / (2 * Math.PI));
  st.arr += Math.max(-ARR_SLEW * dt, Math.min(ARR_SLEW * dt, err * Math.min(1, dt / ARR_TAU)));
  // Attitude: a beat fires a thruster burst that rolls the station, four beats one way then four the other;
  // the bass noses it up; attitude control springs it back.
  if (beat > 0 && st.clock - st.lastKick >= KICK_GAP) {
    st.lastKick = st.clock;
    st.kicks++;
    const side = Math.floor(st.kicks / 4) % 2 ? 1 : -1;
    st.rollImp += side * ROLL_KICK * Math.min(1.5, beat) * Math.min(drive, 1.3);
    if (st.puffs.length === PUFF_SLOTS) st.puffs.shift();
    st.seed = (st.seed * 7 + 3) % 97;
    st.puffs.push({ side, age: 0, h: Math.min(1.2, 0.5 + 0.4 * beat), seed: st.seed });
  }
  // The burst's push is spent over a moment, so the roll gathers speed instead of jumping to it.
  const push = st.rollImp * (1 - Math.exp(-dt / ROLL_BURST));
  st.rollImp -= push;
  const rollTarget = ROLL_BASE + 0.05 * Math.sin(st.clock * 0.07);
  st.rollV += push + (-ROLL_K * (st.roll - rollTarget) - ROLL_D * st.rollV) * dt;
  st.roll += st.rollV * dt;
  // The bass is eased first, so the heave of a near terminator across the view never jumps.
  st.pitchT = easeEnvelope(st.pitchT, PITCH_BASS * bassM, dt, PITCH_TAU);
  st.pitchV += (4.0 * (st.pitchT - st.pitch) - 2.6 * st.pitchV) * dt;
  st.pitch += st.pitchV * dt;
  for (const k of st.puffs) k.age += dt;
  st.puffs = st.puffs.filter((k) => k.age < PUFF_LIFE);
  // Mids: the aurora's folds and their flow. Highs: lightning in the night clouds ahead.
  st.aur = easeEnvelope(st.aur, midM, dt, 0.5);
  st.aurT += dt * (0.25 + 1.4 * st.aur);
  st.high = easeEnvelope(st.high, highM, dt, 0.35);
  st.shine = easeEnvelope(st.shine, clamp01(s.level * 1.6), dt, 1.3);
  for (const k of st.bolts) k.age += dt;
  st.bolts = st.bolts.filter((k) => k.age < BOLT_LIFE);
  const rate = BOLT_BASE + BOLT_HIGH * st.high * drive;
  if (st.bolts.length < BOLT_SLOTS && rng() < rate * dt) {
    // A strike somewhere ahead on the night side, inside a storm that drifts with the ground. Most strikes land
    // near the last one, so they flicker round a storm as it drifts by.
    const last = st.bolts[st.bolts.length - 1] || st.storm;
    const a = 0.15 + rng() * 0.33;
    let u = (rng() - 0.5) * 1.1 * a;
    let v = st.phase + a;
    if (last && rng() < 0.6 && last.v - st.phase > 0.12) {
      u = last.u + (rng() - 0.5) * 0.03;
      v = last.v + (rng() - 0.5) * 0.03;
    }
    const mu = u * Math.sin(SUN_BETA) + Math.sqrt(1 - u * u) * Math.cos(SUN_BETA) * Math.cos(v - SUN_SIGMA);
    if (mu < -0.1) {
      st.bolts.push({ u, v, age: 0, size: 0.009 + 0.008 * rng(), h: 0.7 + 0.5 * rng() });
      st.storm = { u, v };
    }
  }
  st.bolt.fill(0);
  st.puff.fill(0);
  st.bolts.forEach((k, i) => {
    const rise = Math.min(1, k.age / 0.14);
    st.bolt.set([k.v, k.u, k.h * rise * rise * (3 - 2 * rise) * Math.exp(-k.age / 0.32), k.size], i * 4);
  });
  st.puffs.forEach((k, i) => st.puff.set([k.side, k.age, k.h, k.seed], i * 4));
}

const STATION_PROGRAM: ProgramSource = { name: "station", vs: FS_VS, fs: FS };
/** The programs station compiles, for warming the shader cache ahead of the stage. */
export const STATION_PROGRAMS: readonly ProgramSource[] = [STATION_PROGRAM];

export function createStation(kit: Kit): Candidate {
  const art = createCoverTexture(kit.gl);
  const st = createStationState();
  // One seed per surface: the lightning lands the same way on every run.
  const rng = createRng(0x57a);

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
      stepStation(st, f.sig, f.dt, f.playing, rng);
      const p = kit.program(STATION_PROGRAM);
      setScene(kit, p, f, 0, null, art.tex);
      kit.set1(p, "uPhase", st.phase);
      kit.set1(p, "uRoll", st.roll);
      kit.set1(p, "uPitch", st.pitch);
      kit.set1(p, "uShine", st.shine);
      kit.set1(p, "uSunVis", st.sunVis);
      kit.set1(p, "uAur", st.aur);
      kit.set1(p, "uAurT", st.aurT);
      kit.set1(p, "uHighE", st.high);
      kit.set1(p, "uArr", st.arr ?? 0);
      kit.gl.uniform4fv(kit.uniform(p, "uBolt"), st.bolt);
      kit.gl.uniform4fv(kit.uniform(p, "uPuff"), st.puff);
      kit.drawQuad();
    },
    dispose() {
      art.dispose();
    },
  };
}
