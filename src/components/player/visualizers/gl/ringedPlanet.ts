/*
 * Ringed Planet: a gas giant with a full ring system seen from above its ring plane, behind the cover. The globe
 * is an oblate spheroid of banded cloud with ovals, billows and an outbreak that erupts in a storm band; the rings
 * (C, B, the Cassini division, A with the Encke gap and its moon, F) are solved per pixel and pass behind the
 * globe, cross in front of it and take its shadow. Dark-only: the scene has no light look.
 *
 * The pace is a quick energy measure against the song's own slow mean, through a soft spring, so the globe and
 * the ringlets slow in a breakdown and run on a drop. Energy above the mean charges the storm band; once charged,
 * the next beat sets off a head that is fed while the energy holds. The bass flexes and corrugates the ring and
 * spins up the ovals, the mids roll up the billows and thicken the spokes, the highs sharpen the filaments and
 * kink the F ring. A beat sends a crest out across the ring and pops a cell in the storm band. Calm and paused
 * hold a fixed slow cruise with no reaction.
 *
 * The kick: a beat's weight sizes a bright, tall crest that runs the whole ring and clears before the next kick, and
 * flashes the storm band and the limb through a decaying envelope. A surge sends one great slow crest and floods the
 * storm band; the highs' hits glint in the ring's ice.
 *
 * Photosensitivity: light follows the beat weight, capped at three a second, or an eased value. The ring's big edges
 * hold still so its lit area never pumps.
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

// The inner ring's orbital pace at the song's own mean, rad/s, and the globe's share of it.
const OMEGA = 0.75;
const SPIN = 0.5;
// The ring's orbit follows the pace to this power, so a quiet part slows it more.
const ORB_EXP = 1.35;
// The share of the pace Calm and paused cruise at.
const CALM_PACE = 0.6;
// The pace range around the mean: [quietest, loudest] as multiples of OMEGA.
const RANGE_BALANCED: readonly [number, number] = [0.6, 2.0];
const RANGE_LIVELY: readonly [number, number] = [0.45, 2.8];
// The drive above which the Lively range applies.
const LIVELY_DRIVE = 1.3;
// The energy measure, quick and slow, in seconds, and the gap between them that reaches the end of the range.
const FAST_TAU = 1;
const SLOW_TAU = 17;
const REL_SPAN = 0.1;
// Extra pace per unit of the mid envelope.
const MID_PACE = 0.2;
// Bending-wave slope: at rest, per unit of relative energy, per unit of bass envelope.
const BEND_BASE = 0.02;
const BEND_REL = 0.05;
const BEND_BASS = 0.16;
// The bending wave's outward phase rate, rad/s, times the square root of the pace.
const BEND_SPEED = 2.6;
// The ring's two-armed flex at the outer edge, planet radii: at rest, per unit of relative energy and of bass.
const WARP_BASE = 0.004;
const WARP_REL = 0.012;
const WARP_BASS = 0.07;
// The compression wave's ringlet shove, planet radii: at rest and per unit of bass envelope.
const COMP_BASE = 0.002;
const COMP_BASS = 0.016;
// Density-wave contrast: at rest and per unit of bass envelope.
const DW_BASE = 0.15;
const DW_BASS = 0.9;
// Least time between two beat crests, and a crest's life, in seconds: it has faded out before a fifth could evict it.
const CREST_GAP = 0.3;
const CREST_LIFE = 0.9;
// A crest's rise time, decay time and the age its fade-out starts, in seconds of its own clock.
const CREST_RISE = 0.06;
const CREST_DECAY = 0.3;
const CREST_FADE_AT = 0.35;
// A crest's outward speed, planet radii per second, times the pace to the quarter power.
const CREST_SPEED = 1.7;
// The tallest a crest's strength goes: its lift stays inside what the plane solve holds.
const CREST_CAP = 1.1;
// A surge's crest runs on a clock this many times slower, so one great crest crosses the whole ring.
const SURGE_SLOW = 2.2;
// A surge's crest decays this many times slower on its own clock, so it still carries light at the outer edge.
const SURGE_HOLD = 2;
// The beat flash on the globe decays over this, and a surge's glow over SURGE_TAU, in seconds.
const BEAT_TAU = 0.28;
const SURGE_TAU = 1.4;
// The ice glints decay over this, in seconds, and cycle their pattern at this rate per unit of hit.
const SPARK_TAU = 0.12;
const SPARK_RATE = 40;
// Beat crests alive at once; the shader's uCrest holds this many.
const CREST_SLOTS = 4;
// Each oval's longitude, latitude (as a share of the half-sphere) and drift over the deep spin.
const OVALS: readonly (readonly [number, number, number])[] = [
  [-0.35, 0.64, 0.12],
  [0.55, 0.3, -0.18],
  [-1.9, 0.165, 0.22],
];
// An oval's size: per unit of relative energy (times drive), per unit of bass envelope.
const OVAL_SIZE_REL = 0.2;
const OVAL_SIZE_BASS = 0.18;
// An oval's spin, rad/s at the mean pace, and its gain per unit of bass envelope.
const OVAL_SPIN = 0.55;
const OVAL_SPIN_BASS = 1.2;
// How far the ovals wind the bands round them: at rest, per unit of bass envelope.
const OVAL_WIND: readonly [number, number] = [0.7, 1.6];
// The billows' roll-up: at rest, per unit of mid envelope.
const SHEAR: readonly [number, number] = [1.0, 5.0];
// The jets' spread runs at this share of the spin, plus this per unit of bass envelope.
const JET_REST = 0.7;
const JET_BASS = 2.6;
// The storm band runs this much ahead of the deep spin.
const OB_JET = 0.45;
// The storm band's charge: it gathers the energy above the mean and leaks over this, in seconds.
const CAPE_TAU = 40;
// The charge at which the next beat sets off an outbreak.
const CAPE_FIRE = 12;
// Where a head erupts, rad east of the globe's centre line, clear of the cover.
const HEAD_LON = 0.32;
// The head drifts west at this share of the deep spin.
const HEAD_DRIFT = 0.05;
// A head is fed this long at most, in seconds.
const HEAD_LIFE = 20;
// The head's latitude as a share of the half-sphere: inside the storm band.
const HEAD_LAT = 0.49;
// The wake fades over this, in seconds, and holds this many slots round the band.
const WAKE_TAU = 24;
const WAKE_SLOTS = 16;
// Least time between two beat cells, a cell's life, and the cells alive at once.
const PUFF_GAP = 0.4;
const PUFF_LIFE = 6;
const PUFF_SLOTS = 4;

const FS = `${SCENE_PRELUDE}${COSMIC_COMMON}
uniform float uOrb;
uniform float uSpinG;
uniform float uJetPh;    // the jets' own phase: they run apart faster with the bass
uniform float uPat;
uniform float uDW;
uniform float uBend;
uniform float uBendPh;
uniform float uWarp;
uniform float uWarpPh;
uniform float uComp;
uniform float uSpoke;
uniform float uHighE;
uniform float uShine;
uniform float uBeatG;    // the beat's eased flash: it lights the storm band and the limb
uniform float uSurgeG;   // a surge's glow: a brighter storm band and a brighter ring
uniform float uSpark;    // sparkle in the ring's ice, from the highs' hits
uniform float uSparkPh;
uniform vec2 uCrest[4];
uniform vec4 uOval[3];   // the ovals: longitude, latitude (yy), size, spin angle
uniform float uOvalW;    // how far each oval winds the bands round it
uniform float uShear;    // how far the billows on the band boundaries are rolled up
uniform float uObJet;    // the storm band's drift, as a share over the deep spin
uniform vec4 uHead;      // the outbreak's head: longitude, latitude (yy), strength, boil clock
uniform vec4 uWake[4];   // what the head has fed into the storm band, 16 slots round it in the band's own frame
uniform vec4 uPuff[4];   // beat-fed convective cells: band-frame longitude, latitude (yy), age, strength
uniform float uFineT;    // the fine eddies' drift and contrast (highs)
uniform float uFineA;
// -- Tunables (shader side) --
const vec2 PLANET_AT = vec2(0.62, 0.32);  // globe centre on screen from the cover centre, in cover widths
const vec2 PLANET_AT_AMB = vec2(0.66, 0.2); // in ambient: lower, so the storm band clears the stage's top
const float PLANET_R = 0.95;              // globe radius on screen, in cover widths
const float DIST = 9.0;                   // camera distance, in planet radii
const float ELEV = 0.42;                  // camera height above the ring plane, rad
const float ROLL = 0.30;                  // the ring plane's tilt on screen, rad
const float OBL = 0.90;                   // polar flattening
const vec3 SUN = vec3(-0.66, 0.44, -0.58); // toward the sun: front left and above, so the night side falls right
const float JET = 0.9;                    // spread of the band drifts round the deep spin
const float STORM_BI = 13.0;              // the storm band (40 to 50 degrees north), where outbreaks erupt
const vec2 OVAL = vec2(0.15, 0.062);      // an oval's half-axes at size 1, radians on the sphere
const float HEAD_R = 0.15;                // the outbreak head's radius at full strength, radians
const float PUFF_R = 0.075;
const float R_IN = 1.24;                  // ring radii, in planet radii: C, B, the Cassini division, A, F
const float R_B = 1.52;
const float R_CAS = 1.95;
const float R_A = 2.025;
const float R_OUT = 2.27;
const float R_F = 2.33;
const float ENCKE = 2.214;
const float ZONE = 0.05;                  // streak zone width: each turns at its own Keplerian rate
const float NB = 18.0;                    // cloud bands pole to pole
const float CREST_W = 0.13;               // a beat crest's half-width, planet radii
const float CREST_H = 0.032;             // its lift at full strength: its slope stays under the view's, so the plane solve holds
const float CREST_LIGHT = 0.8;            // how much of a crest's slope the lighting sees
const float CREST_GLOW = 0.75;            // the light a full crest adds to the ring
const float CREST_DENSE = 0.8;            // how much a full crest thickens the ring under it
const float SURGE_RING = 0.35;            // how much a full surge brightens the ring
const float STORM_FLASH = 0.5;            // how far a full beat whitens the storm band
const float LIMB_BEAT = 2.2;              // the limb glow's gain per unit of beat flash
const float BEND_K = 52.0;                // the bending wave's wavenumber, rad per planet radius
const float COMP_K = 30.0;                // the compression wave's wavenumber, rad per planet radius
const float CREST_PUSH = 0.04;          // how far a full beat crest shoves the ringlets, planet radii
const float WARP_LIGHT = 0.3;             // how much of the warp's tilt the lighting sees
const float EXPOSURE = 1.3;

vec3 gCam, gFwd, gUp, gL;
vec2 gPC;
float gF;

vec3 rayAt(vec2 q) { vec2 o = rot2(q - gPC, -ROLL); return normalize(vec3(o.x, 0.0, 0.0) + gUp * o.y + gFwd * gF); }

float edge2(float r, float a, float b, float aa) { return smoothstep(a - aa, a + aa, r) * (1.0 - smoothstep(b - aa, b + aa, r)); }
float n1(float x, float s) { return vnoise(vec2(x, s)); }

// Vertical lift of the ring plane at (r, th): the bass's warp (a two-armed flex that the outer ring swings
// furthest), its bending wave (fine corrugations running outward) and the beat crests. Returns the height and the
// slopes along r and round the ring that the lighting sees; the warp tilts the ring more than it lights it.
vec3 ringLift(float r, float th) {
  float env = smoothstep(R_IN, R_IN + 0.15, r) * (1.0 - smoothstep(R_OUT - 0.05, R_OUT + 0.1, r));
  float ph = BEND_K * r - uBendPh;
  vec3 hs = vec3(sin(ph) / BEND_K, cos(ph), 0.0) * uBend * env;
  float x = sat((r - R_IN) / (R_OUT - R_IN));
  float wr = x * x, wa = sin(2.0 * th - uWarpPh);
  hs += uWarp * vec3(wr * wa, WARP_LIGHT * 2.0 * x / (R_OUT - R_IN) * wa, WARP_LIGHT * wr * 2.0 * cos(2.0 * th - uWarpPh) / r);
  for (int i = 0; i < 4; i++) {
    float u = (r - uCrest[i].x) / CREST_W;
    float g = uCrest[i].y * CREST_H * exp(-u * u);
    hs += vec3(g, -CREST_LIGHT * 2.0 * u / CREST_W * g, 0.0);
  }
  return hs;
}

// Optical depth of the ring at radius r, and its fine ringlet structure as a factor round 1, faded out where it
// would alias.
vec2 ringTau(float r, float aa, float fine, float push) {
  float tau = 0.10 * edge2(r, R_IN, R_B, aa) * (0.7 + 0.6 * smoothstep(1.40, 1.46, r));
  tau += mix(0.9, 2.4, smoothstep(R_B, 1.66, r)) * edge2(r, R_B, R_CAS, aa);
  tau += 0.07 * edge2(r, R_CAS, R_A, aa) + 0.25 * exp(-pow((r - 1.99) / 0.004, 2.0));
  tau += mix(0.75, 0.5, smoothstep(R_A, R_OUT, r)) * edge2(r, R_A, R_OUT, aa);
  float s = 1.0;
  r -= push;
  s += (n1(r * 45.0, 1.0) - 0.5) * 0.5 * (1.0 - smoothstep(0.15, 0.5, aa * 45.0));
  s += (n1(r * 140.0 + fine, 2.0) - 0.5) * 0.4 * (1.0 - smoothstep(0.15, 0.5, aa * 140.0));
  s += (n1(r * 420.0 + fine * 2.0, 3.0) - 0.5) * 0.3 * (1.0 - smoothstep(0.15, 0.5, aa * 420.0));
  return vec2(tau, max(s, 0.05));
}

// The ring's albedo colour by region: dusty C ring, bright cream B ring, greyer A ring, tinted by the cover.
vec3 ringAlb(float r) {
  vec3 c = mix(vec3(0.42, 0.36, 0.30), vec3(1.0, 0.90, 0.74), smoothstep(R_B - 0.04, R_B + 0.12, r));
  c = mix(c, vec3(0.82, 0.78, 0.72), smoothstep(R_CAS, R_A + 0.05, r));
  return mix(c, c * lift(uPal[2], 1.0), 0.18);
}

// One radial zone's streaks: long soft swells round the ring, turning at the zone's own Keplerian rate.
float streaks(float z, float th, float thW) {
  float rz = (z + 0.5) * ZONE;
  float m = 14.0 + floor(hash21(vec2(z, 5.0)) * 22.0);
  float x = (th - uOrb * pow(R_IN / rz, 1.5)) / 6.2831853 * m;
  // Swells shorter than the pixel's reach round the ring fade to their mean.
  float amp = (0.16 + 0.1 * hash21(vec2(z, 9.0))) * (1.0 - smoothstep(0.25, 0.7, thW * m / 6.2831853));
  return amp * (vnoise(vec2(x, z * 3.7)) * 2.0 - 1.0);
}

// The streak field: neighbouring zones cross-fade smoothly, so no zone edge shows.
float clumpField(float r, float th, float thW) {
  float zz = r / ZONE - 0.5;
  float z = floor(zz);
  return 1.0 + mix(streaks(z, th, thW), streaks(z + 1.0, th, thW), smoothstep(0.0, 1.0, fract(zz)));
}

float wrapPi(float a) { return a - 6.2831853 * floor((a + 3.1415927) / 6.2831853); }
// A band's drift over the deep spin: each band is its own zonal jet.
float jetOf(float bi) { return bi == STORM_BI ? uObJet : (hash21(vec2(bi, 4.0)) - 0.5) * JET; }

// Kelvin-Helmholtz billows: a chain of vortices rides each band boundary at the mean of its two jets and rolls the
// edge into curls, turning the way the shear does. The mids wind them tighter. The roll is a bounded warp of where
// the bands are read, and the bands keep streaming through it, so the curls stay sharp and never smear.
vec2 billows(float lon, float yy, float cl) {
  float bn = floor((yy + 1.0) * 0.5 * NB + 0.5);
  float ja = jetOf(bn - 1.0), jb = jetOf(bn);
  float m = 14.0 + floor(hash21(vec2(bn, 7.0)) * 14.0);
  float cell = (lon + uSpinG + uJetPh * 0.5 * (ja + jb)) * m / 6.2831853;
  float ci = floor(cell);
  vec3 h = vec3(hash21(vec2(ci, bn)), hash21(vec2(ci, bn + 31.0)), hash21(vec2(bn, 11.0)));
  vec2 c = vec2((fract(cell) - 0.5 - 0.3 * (h.y - 0.5)) * 6.2831853 / m * cl, (yy - bn / NB * 2.0 + 1.0) * 1.5708);
  float rho = min(0.085, 3.1415927 / m * cl) * (0.6 + 0.4 * h.y);
  float k = sat(1.0 - length(c) / rho);
  // Each billow grows and dies on its own slow cycle, and some boundaries carry more shear than others.
  float life = 0.5 + 0.5 * sin(uSpinG * 1.7 + h.x * 6.2831853);
  float ang = sign(jb - ja + 1e-3) * uShear * h.x * h.x * life * (0.4 + 1.2 * h.z) * k * k * (3.0 - 2.0 * k);
  vec2 o = rot2(c, ang) - c;
  return vec2(lon + o.x / max(cl, 0.05), yy + o.y / 1.5708);
}

// A band's own colour: pale gold zones and tawny belts, each its own shade, leaning toward the cover's colours.
vec3 bandCol(float bi, float yy) {
  float hb = bi == STORM_BI ? 0.0 : hash21(vec2(bi, 2.0));
  vec3 base = hb > 0.45 ? mix(vec3(1.0, 0.80, 0.48), vec3(1.0, 0.88, 0.62), hash21(vec2(bi, 3.0)))
                        : mix(vec3(0.80, 0.46, 0.22), vec3(0.62, 0.32, 0.16), hash21(vec2(bi, 3.0)));
  base = mix(base, vec3(0.55, 0.62, 0.70), smoothstep(0.62, 0.9, abs(yy)) * 0.6);
  vec3 tint = coverAt(vec2(0.2 + 0.6 * hash21(vec2(bi, 1.0)), 0.1 + 0.8 * (yy * 0.5 + 0.5)), 4.5);
  return mix(base, lift(tint, luma(base)), 0.22);
}

void main() {
  vec2 fc = gl_FragCoord.xy;
  vec2 p = fc / uDpr;
  float hu = hushAt(fc);
  vec2 cc = coverCenter() / uDpr;
  float w = uCover.z / uDpr;
  gPC = cc + mix(PLANET_AT, PLANET_AT_AMB, uAmbient) * w;
  gF = PLANET_R * w * sqrt(DIST * DIST - 1.0);
  float se = sin(ELEV), ce = cos(ELEV);
  gCam = vec3(0.0, DIST * se, -DIST * ce);
  gFwd = vec3(0.0, -se, ce);
  gUp = vec3(0.0, ce, se);
  gL = normalize(SUN);
  float shine = 0.72 + 0.55 * uShine;
  vec3 d = rayAt(p);

  // Space: a faint haze in the cover's colours and stars.
  vec3 col = mix(vec3(0.012, 0.010, 0.026), vec3(0.003, 0.004, 0.012), fc.y / uRes.y);
  float neb = fbm(p * 0.0024 + vec2(4.0, 2.0)) * fbm(p * 0.0017 + vec2(1.0, 6.0));
  col += mix(uPal[1], uPal[0], 0.35) * neb * 0.10;
  col += vec3(0.85, 0.9, 1.0) * (stars(p, 34.0, 0.5, 1.0) + 0.7 * stars(p + 30.0, 61.0, 0.5, 1.5)) * 0.8 * (1.0 - hu);

  // The globe: an oblate spheroid, solved exactly.
  vec3 sc = vec3(1.0, 1.0 / OBL, 1.0);
  vec3 c2 = gCam * sc, d2 = d * sc;
  float qa = dot(d2, d2), qb = dot(c2, d2), qc = dot(c2, c2) - 1.0;
  float disc = qb * qb - qa * qc;
  float cov = sat(0.5 + disc / max(fwidth(disc), 1e-6));
  float ts = disc > 0.0 ? (-qb - sqrt(disc)) / qa : 1e9;
  if (cov > 0.0) {
    vec3 P = gCam + d * ((-qb - sqrt(max(disc, 0.0))) / qa);
    vec3 N = normalize(vec3(P.x, P.y / (OBL * OBL), P.z));
    float y = P.y / OBL;
    float lat = asin(clamp(y, -1.0, 1.0));
    float lon = atan(P.x, -P.z);
    // The weather. Every storm is a bounded warp of where the cloud bands are read, plus cloud of its own; the
    // bands keep streaming through the warps at their own jets, so the flow reads as motion and never smears.
    float yy = lat / 1.5708;
    float cl = cos(lat);
    vec2 w = vec2(lon, yy);
    // The ovals wind the bands round themselves, anticyclonic (clockwise in the north).
    vec2 oq[3];
    for (int i = 0; i < 3; i++) {
      vec4 o = uOval[i];
      oq[i] = vec2(wrapPi(lon - o.x) * cl, (yy - o.y) * 1.5708) / (OVAL * o.z);
      vec2 q = vec2(wrapPi(w.x - o.x) * cl, (w.y - o.y) * 1.5708) / (OVAL * o.z);
      float r2 = dot(q, q);
      if (r2 < 7.0) {
        vec2 qw = rot2(q, -uOvalW * exp(-r2 * 0.55)) * OVAL * o.z;
        w = vec2(o.x + qw.x / max(cl, 0.05), o.y + qw.y / 1.5708);
      }
    }
    w = billows(w.x, w.y, cl);
    // Cloud bands: each its own zonal jet. The colours blend across a soft edge; the drift steps at it.
    float bq = (w.y + 1.0) * 0.5 * NB;
    float bi = floor(bq), bf = fract(bq);
    float lonF = w.x + uSpinG + uJetPh * jetOf(bi);
    float streak = fbm(vec2(lonF * 4.5, w.y * 50.0 + bi * 1.7));
    vec2 fq = vec2(lonF * 13.0 + uFineT, w.y * 150.0);
    float fineS = 0.6 * vnoise(fq) + 0.4 * vnoise(fq * vec2(2.1, 1.7) + 3.7);
    float edgeW = 0.5 * (1.0 - smoothstep(0.0, 0.22, min(bf, 1.0 - bf)));
    vec3 alb = mix(bandCol(bi, yy), bandCol(bf > 0.5 ? bi + 1.0 : bi - 1.0, yy), edgeW);
    alb *= 1.0 + (0.6 * streak - 0.3) * (1.0 - edgeW) + (0.25 + 0.75 * uFineA) * (fineS - 0.5);
    const vec3 WHITE = vec3(1.0, 0.97, 0.92);
    // The outbreak's wake: what the head fed into the storm band, carried downstream by the band's own jet, spread
    // wider and fainter with age, with dark lanes of dredged-up material along its edges.
    float L = w.x + uSpinG + uJetPh * uObJet;
    float sf = fract(L / 6.2831853) * 16.0 - 0.5;
    int i0 = int(floor(sf + 16.0)) % 16, i1 = (i0 + 1) % 16;
    float ws = mix(uWake[i0 / 4][i0 % 4], uWake[i1 / 4][i1 % 4], fract(sf));
    float wt2 = vnoise(vec2(L * 24.0, w.y * 140.0));
    float cloud = 0.0, lane = 0.0;
    if ((ws > 0.01 || uHead.z > 0.01) && abs(w.y - 0.5) < 0.2) {
      float age = fract((uHead.x - w.x) / 6.2831853);
      // Fresh material just downstream follows the head's own eased strength, so a slot filling never shows.
      ws = mix(uHead.z, ws, smoothstep(0.0, 0.16, age)) * (1.0 - smoothstep(0.86, 1.0, age));
      float yc = uHead.y - 0.015 * age;
      float hw = 0.045 + 0.08 * age + 0.025 * ws;
      // The wake churns as it goes: two cloud fields, cross-faded and each re-seeded as it fades.
      float c0 = uHead.w * 1.3, c1 = c0 + 0.5;
      float f0 = fract(c0), f1 = fract(c1);
      vec2 wq = vec2(L * 6.5, w.y * 44.0);
      float wt = (1.0 - abs(2.0 * f0 - 1.0)) * fbm(wq + vec2(0.0, 2.3 * floor(c0)) + f0 * vec2(0.4, 0.3))
               + (1.0 - abs(2.0 * f1 - 1.0)) * fbm(wq + vec2(5.1, 2.3 * floor(c1)) + f1 * vec2(0.4, 0.3));
      float dyw = abs(w.y - yc) + (wt - 0.5) * 0.05;
      float body = 1.0 - smoothstep(hw * 0.55, hw, dyw);
      float wk = sat(ws * 1.6);
      cloud = smoothstep(0.66 - 0.32 * wk, 0.9, wt + 0.3 * wt2) * body * wk;
      lane = exp(-pow((dyw - hw) / (0.3 * hw), 2.0)) * wk;
    }
    // Beat-fed convective cells: they pop up in the storm band and shear out along it.
    for (int i = 0; i < 4; i++) {
      vec4 pf = uPuff[i];
      if (pf.w < 0.01) continue;
      vec2 q = vec2(wrapPi(L - pf.x) * cl, (w.y - pf.y) * 1.5708);
      q.x /= 1.0 + pf.z * 0.9;
      float sz = PUFF_R * (0.45 + 0.55 * sat(pf.z * 2.5));
      cloud = max(cloud, smoothstep(0.35, 0.75, exp(-dot(q, q) / (sz * sz)) * pf.w + (wt2 - 0.5) * 0.35));
    }
    alb = mix(alb, WHITE * (0.86 + 0.18 * wt2), cloud);
    // The beat whitens the whole storm band and a surge floods it, so a kick lands on the globe as well as the ring.
    float stormM = 1.0 - smoothstep(0.045, 0.1, abs(w.y - 0.5));
    alb = mix(alb, WHITE * (0.9 + 0.15 * wt2), sat(stormM * (STORM_FLASH * uBeatG + 0.7 * uSurgeG) * (0.45 + 0.55 * streak)));
    alb *= 1.0 - 0.45 * lane;
    // The ovals themselves: a core turning as one with a fixed spiral wound into it, and a dark collar.
    for (int i = 0; i < 3; i++) {
      vec2 q = oq[i];
      float r = length(q);
      if (r > 1.4) continue;
      vec2 qs = rot2(q, uOval[i].w + 2.4 * (1.0 - r));
      float sv = fbm(qs * 3.6 + float(i) * 5.3);
      vec3 core = i == 1 ? vec3(0.80, 0.40, 0.24) : WHITE;
      alb = mix(alb, core * (0.62 + 0.62 * sv), 1.0 - smoothstep(0.78, 1.02, r));
      alb *= 1.0 - 0.32 * exp(-pow((r - 1.06) / 0.13, 2.0)) * (0.7 + 0.6 * sv);
    }
    // The outbreak's head: a convective plume boiling up through the band, drawn out downstream. It boils by two
    // overlapping swells of cloud cells, cross-faded, each re-seeded as it fades, so it churns without smearing.
    if (uHead.z > 0.01) {
      vec2 hq = vec2(wrapPi(lon - uHead.x) * cl, (yy - uHead.y) * 1.5708) / HEAD_R;
      hq.x *= hq.x < 0.0 ? 0.5 : 1.1;
      float hr = length(hq);
      if (hr < 2.2) {
        float n = 0.0;
        for (int k = 0; k < 2; k++) {
          float c = uHead.w + 0.5 * float(k);
          float ph = fract(c);
          n += (1.0 - abs(2.0 * ph - 1.0)) * fbm(hq / (0.6 + 0.7 * ph) * 2.2 + vec2(7.3 * float(k) + 3.1 * floor(c), 1.7 * floor(c)));
        }
        float m = (sqrt(uHead.z) - hr) * 1.8 + (n - 0.5) * 2.2;
        float hc = smoothstep(-0.2, 1.0, m);
        alb = mix(alb, mix(vec3(0.62, 0.62, 0.66), WHITE, smoothstep(0.3, 0.7, n)), hc);
        alb *= 1.0 - 0.18 * exp(-m * m * 3.0) * step(m, 0.0) * uHead.z;
      }
    }
    // The north polar hexagon, turning with the deep interior.
    vec2 pq = rot2(P.xz, uSpinG * 0.9);
    vec2 aq = abs(pq);
    float hexd = max(aq.x * 0.866 + aq.y * 0.5, aq.y);
    float capK = smoothstep(0.55, 0.85, yy);
    alb = mix(alb, mix(vec3(0.30, 0.38, 0.46), vec3(0.42, 0.40, 0.36), smoothstep(0.18, 0.26, hexd)), capK * 0.8);
    alb *= 1.0 - 0.4 * exp(-pow((hexd - 0.235) / 0.012, 2.0)) * capK;
    float ndl = dot(N, gL);
    float lit = smoothstep(-0.12, 0.5, ndl) * max(ndl + 0.12, 0.0);
    // The ring's shadow on the globe: from this point along the sun ray to the ring plane.
    float tr = -P.y / gL.y;
    if (tr > 0.0) {
      vec3 H = P + gL * tr;
      vec2 tq = ringTau(length(H.xz), 0.004, 0.0, 0.0);
      lit *= exp(-tq.x * tq.y / gL.y * 0.8);
    }
    vec3 V = normalize(gCam - P);
    float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    vec3 g = alb * lit * 1.15 * shine;
    g *= 0.75 + 0.25 * max(dot(N, V), 0.0);
    g += vec3(0.35, 0.55, 1.0) * rim * 0.45 * (1.0 + LIMB_BEAT * uBeatG) * smoothstep(-0.2, 0.4, ndl) * shine;
    // Ringshine: the lit rings faintly light the night side, more toward the equator.
    g += alb * vec3(1.0, 0.85, 0.62) * 0.05 * (1.0 - abs(yy)) * smoothstep(0.3, -0.3, ndl) * shine;
    col = mix(col, g, cov);
  }

  // The rings: solved on the flat plane, then once more on the lifted plane at that radius.
  // The derivatives are taken here and clamped: the compiler may still sink them into the branch below, where a
  // quad straddling its edge reads garbage, so the branch reaches well past every edge they could widen.
  float dy = min(d.y, -1e-4);
  vec3 Q = gCam + d * (-gCam.y / dy);
  float tr = 0.0;
  vec3 hs;
  for (int i = 0; i < 2; i++) {
    hs = ringLift(length(Q.xz), atan(-Q.x, -Q.z));
    tr = (hs.x - gCam.y) / dy;
    Q = gCam + d * tr;
  }
  float r = length(Q.xz);
  float aa = clamp(fwidth(r) * 1.2, 1e-4, 0.02);
  float thW = min(length(vec2(fwidth(Q.x), fwidth(Q.z))) / max(r, 0.5), 1.0);
  if (d.y < 0.0) {
    hs = ringLift(r, atan(-Q.x, -Q.z));
    // Behind the globe the ring is hidden, by the globe's own antialiased coverage at the limb.
    float behind = disc > 0.0 ? step(ts, tr) : step(0.0, dot(Q, gFwd));
    float vis = 1.0 - cov * behind;
    if (r > R_IN - 0.06 && r < R_F + 0.06 && vis > 0.0) {
      float th = atan(-Q.x, -Q.z);
      float fineK = 1.0 - 0.7 * hu;
      // The compression wave: the bass's travelling wave and each beat crest shove the ringlets outward and back,
      // so the ring's grain breathes; the big edges and gaps hold still, so the lit area never pumps.
      float push = uComp * sin(COMP_K * r - uBendPh * 0.8) * smoothstep(R_IN, R_IN + 0.1, r);
      for (int i = 0; i < 4; i++) { float u = (r - uCrest[i].x) / (CREST_W * 1.6); push += uCrest[i].y * CREST_PUSH * u * exp(-u * u); }
      vec2 tq = ringTau(r, aa, uHighE * 0.8 * sin(th * 3.0 + uOrb), push);
      // A beat crest also thickens the ring under it, so it shows over the thin C ring and the Cassini division.
      float crestLit = 0.0;
      for (int i = 0; i < 4; i++) { float u = (r - uCrest[i].x) / CREST_W; crestLit += uCrest[i].y * exp(-u * u); }
      float tau = tq.x * (1.0 + CREST_DENSE * crestLit);
      float grain = tq.y;
      // The Encke gap, with the shepherd moon in it and the wavy edges it leaves behind.
      float mTh = uOrb * pow(R_IN / ENCKE, 1.5) + 1.3;
      float trail = mod(th - mTh, 6.2831853);
      float wake = 0.0018 * exp(-trail * 1.4) * sin(trail * 38.0);
      float gapD = abs(r - ENCKE + wake) - 0.0045;
      tau *= smoothstep(-aa, aa, gapD);
      // The F ring: two braided strands that the highs kink.
      float br = 0.0025 + 0.006 * uHighE;
      float f1 = R_F + br * sin(th * 7.0 - uOrb * 0.4);
      float f2 = R_F + br * sin(th * 7.0 - uOrb * 0.4 + 2.6);
      float fw = max(0.0025, aa * 1.5);
      tau += 0.6 * 0.0025 / fw * (exp(-pow((r - f1) / fw, 2.0)) + 0.6 * exp(-pow((r - f2) / fw, 2.0)));
      // Ringlet clumps, each turning at its own Keplerian rate, so the inner rings visibly outrun the outer.
      float clump = clumpField(r, th, thW);
      grain *= mix(1.0, clump, fineK);
      // Density waves: tight spirals launched at resonances in the A ring, wound up by the pattern speed.
      float dwv = 0.0;
      for (int i = 0; i < 4; i++) {
        float r0 = 2.04 + 0.055 * float(i);
        float x = (r - r0) / 0.05;
        if (x > 0.0 && x < 1.0) {
          float ph = 6.2831853 * (3.0 * x + 5.0 * x * x) - float(2 + i) * th + uPat * (1.0 + 0.3 * float(i));
          float fade = 1.0 - smoothstep(0.2, 0.6, aa * 6.2831853 * (3.0 + 10.0 * x) / 0.05 / 6.2831853);
          dwv += sin(ph) * smoothstep(0.0, 0.12, x) * (1.0 - x) * fade;
        }
      }
      grain *= 1.0 + uDW * dwv * fineK;
      // Spokes over the B ring: dark radial wedges riding with the planet's spin, stronger with the mids.
      float sth = th - uSpinG;
      float spk = smoothstep(0.55, 0.85, vnoise(vec2(sth * 3.82 + (r - 1.75) * 2.0, uSpinG * 0.05)));
      float spokeK = spk * edge2(r, 1.62, 1.90, 0.06) * uSpoke;
      // The structure thins a translucent ring and shades an opaque one, so it reads in both.
      float mu = max(-d.y, 0.05);
      float opaque = 1.0 - exp(-tau / mu);
      float alpha = 1.0 - exp(-tau * grain / mu);
      // Lighting: the sun on the lifted, tilted ring; the waves move light around and keep its mean.
      vec3 rhat = vec3(Q.x, 0.0, Q.z) / r;
      vec3 that = vec3(Q.z, 0.0, -Q.x) / r;
      vec3 n = normalize(vec3(0.0, 1.0, 0.0) - rhat * hs.y - that * hs.z);
      float sunOn = max(dot(n, gL), 0.0) / gL.y;
      float tc = dot(-Q, gL);
      vec3 dv = Q + gL * tc;
      float shadow = tc > 0.0 ? smoothstep(0.97, 1.04, length(vec3(dv.x, dv.y / OBL, dv.z))) : 1.0;
      vec3 rc = ringAlb(r) * mix(1.0, grain, opaque * 0.85) * (1.0 - 0.45 * spokeK) * sunOn * (0.06 + 0.94 * shadow) * 1.15 * shine;
      rc *= 1.0 + SURGE_RING * uSurgeG;
      rc += vec3(1.0, 0.85, 0.6) * crestLit * CREST_GLOW * shadow * shine;
      // Ice glints from the highs' hits: thin points on the lit ring that change with each hit.
      float glint = smoothstep(0.78, 0.95, vnoise(vec2(th * 70.0 + uSparkPh, r * 90.0 - uSparkPh * 0.7)));
      rc += vec3(1.0, 0.95, 0.85) * glint * uSpark * 0.6 * (1.0 - smoothstep(0.15, 0.5, aa * 90.0)) * sunOn * shadow * shine;
      float a2 = alpha * edge2(r, R_IN - 0.01, R_F + 0.02, aa) * vis;
      col = col * (1.0 - a2) + rc * a2;
      // The shepherd moon itself: a small lit body riding in its gap.
      vec2 mp = ENCKE * vec2(-sin(mTh), -cos(mTh));
      float md = length(Q.xz - mp) / max(0.006, aa);
      col += vec3(1.0, 0.95, 0.85) * exp(-md * md) * 1.6 * shadow * shine * vis;
    }
  }

  col = 1.0 - exp(-col * EXPOSURE);
  col = mix(col, uGround, hu * 0.55);
  outColor = vec4(settle(col, fc), 1.0);
}`;

/** One crest riding out across the ring: its radius in planet radii, age in seconds, strength and clock scale. */
interface Crest {
  r: number;
  age: number;
  h: number;
  slow: number;
}

/** One beat-fed convective cell: band-frame longitude, latitude, age in seconds, strength and its full-weight size. */
interface Puff {
  L: number;
  yy: number;
  age: number;
  h: number;
  base: number;
}

interface Oval {
  lon: number;
  yy: number;
  jet: number;
  ang: number;
}

/** The outbreak's head: on while it is fed, with its strength eased and its cloud clock. */
interface Head {
  on: boolean;
  lon: number;
  str: number;
  age: number;
  boil: number;
}

/** The scene's moving state, and the arrays the last step packed from it for the shader. */
export interface RingedPlanetState {
  orb: number;
  spin: number;
  pat: number;
  bendPh: number;
  fast: number;
  slow: number;
  primed: boolean;
  speed: number;
  vel: number;
  relE: number;
  bend: number;
  warp: number;
  comp: number;
  warpPh: number;
  dw: number;
  spoke: number;
  high: number;
  shine: number;
  // The beat flash, a surge's glow and the ice glints, each eased.
  beatEnv: number;
  surgeEnv: number;
  spark: number;
  sparkPh: number;
  crests: Crest[];
  lastCrest: number;
  clock: number;
  ovals: Oval[];
  ovSize: number;
  ovWind: number;
  shear: number;
  jetPh: number;
  fineA: number;
  fineT: number;
  cape: number;
  head: Head;
  puffs: Puff[];
  lastPuff: number;
  // What the head has fed into the storm band, per slot round it in the band's own frame.
  wake: Float32Array;
  // Per crest slot: its radius and faded height.
  crest: Float32Array;
  // Per cell slot: longitude, latitude, age and faded strength.
  puff: Float32Array;
  // Per oval: longitude, latitude, size and spin angle.
  oval: Float32Array;
}

export function createRingedPlanetState(): RingedPlanetState {
  return {
    orb: 0,
    spin: 0,
    pat: 0,
    bendPh: 0,
    fast: 0,
    slow: 0,
    primed: false,
    speed: 1,
    vel: 0,
    relE: 0,
    bend: BEND_BASE,
    warp: WARP_BASE,
    comp: COMP_BASE,
    warpPh: 0,
    dw: DW_BASE,
    spoke: 0.3,
    high: 0,
    shine: 0.4,
    beatEnv: 0,
    surgeEnv: 0,
    spark: 0,
    sparkPh: 0,
    crests: [],
    lastCrest: -9,
    clock: 0,
    ovals: OVALS.map(([lon, yy, jet]) => ({ lon, yy, jet, ang: 0 })),
    ovSize: 1,
    ovWind: OVAL_WIND[0],
    shear: SHEAR[0],
    jetPh: 0,
    fineA: 0,
    fineT: 0,
    cape: 0,
    head: { on: false, lon: 0, str: 0, age: 0, boil: 0 },
    puffs: [],
    lastPuff: -9,
    wake: new Float32Array(WAKE_SLOTS),
    crest: new Float32Array(CREST_SLOTS * 2),
    puff: new Float32Array(PUFF_SLOTS * 4),
    oval: new Float32Array(OVALS.length * 4),
  };
}

/** Wraps an angle into [-pi, pi). */
function wrapAngle(a: number): number {
  return a - 2 * Math.PI * Math.floor((a + Math.PI) / (2 * Math.PI));
}

/**
 * Advances the state by dt. Under Calm and while paused the motion envelopes and beats are ignored, so the
 * planet cruises at a fixed slow pace with no outbreak, cells or crests; only the eased level, through `shine`,
 * sets the light. `rng` picks where a beat cell pops up.
 */
export function stepRingedPlanet(
  st: RingedPlanetState,
  s: VisualSignal,
  dt: number,
  playing: boolean,
  rng: () => number,
): void {
  const live = playing && s.drive > 0;
  const drive = live ? s.drive : 0;
  const bassM = live ? s.bassMotion : 0;
  const midM = live ? s.midMotion : 0;
  const highM = live ? s.highMotion : 0;
  const beat = live ? s.beat : 0;
  const weight = live ? Math.min(CREST_CAP, s.beatWeight) : 0;
  const surge = live ? s.surge : 0;
  const highHit = live ? s.highHit : 0;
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
  const pace = drive === 0 ? CALM_PACE : st.speed;
  st.orb += OMEGA * Math.pow(pace, ORB_EXP) * dt;
  const spinRate = OMEGA * SPIN * pace;
  st.spin += spinRate * dt;
  st.jetPh += spinRate * (JET_REST + JET_BASS * bassM) * dt;
  st.pat += OMEGA * 0.7 * pace * dt;
  st.relE = easeEnvelope(st.relE, drive === 0 ? 0 : rel, dt, 0.8);
  const relUp = Math.max(0, st.relE) * drive;
  // Rings. Bass: the bending wave's slope and the density waves' contrast. Mids: the spokes.
  st.bend = easeEnvelope(st.bend, BEND_BASE + BEND_REL * relUp + BEND_BASS * bassM, dt, 0.3);
  st.bendPh += BEND_SPEED * Math.sqrt(pace) * dt;
  st.warp = easeEnvelope(st.warp, WARP_BASE + WARP_REL * relUp + WARP_BASS * bassM, dt, 0.35);
  st.warpPh += OMEGA * 0.55 * pace * dt;
  st.comp = easeEnvelope(st.comp, COMP_BASE + COMP_BASS * bassM, dt, 0.25);
  st.dw = easeEnvelope(st.dw, DW_BASE + DW_BASS * bassM, dt, 0.3);
  st.spoke = easeEnvelope(st.spoke, 0.3 + 0.7 * midM, dt, 0.4);
  st.high = easeEnvelope(st.high, highM, dt, 0.35);
  st.shine = easeEnvelope(st.shine, clamp01(s.level * 1.6), dt, 1.4);
  // The beat's flash on the globe and a surge's glow peak-follow their signals and decay on their own clocks; the
  // highs' hits set the ice glints and turn their pattern over.
  st.beatEnv = Math.max(st.beatEnv * Math.exp(-dt / BEAT_TAU), weight);
  st.surgeEnv = Math.max(st.surgeEnv * Math.exp(-dt / SURGE_TAU), Math.min(1, surge));
  st.spark = Math.max(st.spark * Math.exp(-dt / SPARK_TAU), Math.min(1, highHit));
  st.sparkPh += SPARK_RATE * st.spark * dt;
  // The globe's weather. Energy against the mean and the bass feed the ovals: they swell, spin up and wind the
  // bands tighter round them. The mids roll up the billows on the band boundaries. The highs stir the fine eddies.
  st.ovSize = easeEnvelope(st.ovSize, 1 + OVAL_SIZE_REL * st.relE * Math.min(drive, 1.6) + OVAL_SIZE_BASS * bassM, dt, 1.6);
  st.ovWind = easeEnvelope(st.ovWind, OVAL_WIND[0] + OVAL_WIND[1] * bassM, dt, 0.8);
  for (const o of st.ovals) {
    o.lon = wrapAngle(o.lon - spinRate * (1 + o.jet) * dt);
    o.ang += OVAL_SPIN * pace * (1 + OVAL_SPIN_BASS * bassM) * dt;
  }
  st.shear = easeEnvelope(st.shear, SHEAR[0] + SHEAR[1] * midM, dt, 0.6);
  st.fineA = easeEnvelope(st.fineA, highM, dt, 0.5);
  st.fineT += (0.4 + 2.2 * st.fineA) * Math.sqrt(pace) * dt;
  // The outbreak. Energy above the song's mean charges the storm band; once charged, the next beat sets off a
  // head that boils up east of the cover, fed while the energy holds, and the band's jet carries what it lifts
  // downstream into a wake that wraps the band over many seconds.
  const h = st.head;
  st.cape = drive === 0 ? 0 : Math.max(0, st.cape + ((h.on ? 0 : Math.max(0, st.relE)) - st.cape / CAPE_TAU) * dt);
  if (!h.on && h.str < 0.05 && st.cape > CAPE_FIRE && beat > 0) {
    h.on = true;
    h.lon = HEAD_LON;
    h.age = 0;
    st.cape = 0;
  }
  if (h.on) {
    h.age += dt;
    if (h.age > HEAD_LIFE || st.relE < -0.25 || !live) h.on = false;
  }
  const feed = h.on ? Math.min(1.4, 0.75 + 0.35 * Math.max(0, st.relE) + 0.3 * bassM) : 0;
  h.str = easeEnvelope(h.str, feed, dt, feed > h.str ? 1.2 : 3.5);
  h.lon = wrapAngle(h.lon - spinRate * HEAD_DRIFT * dt);
  h.boil += dt * (0.2 + 0.25 * h.str);
  const obPh = st.spin + st.jetPh * OB_JET;
  const decay = Math.exp(-dt / WAKE_TAU);
  for (let i = 0; i < WAKE_SLOTS; i++) st.wake[i] *= decay;
  const turns = (h.lon + obPh) / (2 * Math.PI);
  const slot = Math.floor((((turns % 1) + 1) % 1) * WAKE_SLOTS) % WAKE_SLOTS;
  st.wake[slot] = Math.max(st.wake[slot], h.str);
  // Beat: a crest rides out across the ring from its inner edge, and a convective cell pops up in the storm
  // band: at the head while it burns, elsewhere in view as the band charges, small while it is quiet.
  // A crest's size is the beat's weight: the newest one keeps rising with it while the weight is held. A surge
  // sends one great crest on a slow clock, and the crests it finds in the way give way before it does.
  for (const k of st.crests) {
    k.r += (CREST_SPEED * Math.pow(pace, 0.25) * dt) / k.slow;
    k.age += dt;
  }
  st.crests = st.crests.filter((k) => k.age < CREST_LIFE * k.slow);
  const evict = () => {
    if (st.crests.length < CREST_SLOTS) return;
    const i = st.crests.findIndex((k) => k.slow === 1);
    st.crests.splice(i < 0 ? 0 : i, 1);
  };
  if (surge > 0) {
    evict();
    st.crests.push({ r: 1.2, age: 0, h: CREST_CAP, slow: SURGE_SLOW });
  }
  if (beat > 0 && st.clock - st.lastCrest >= CREST_GAP) {
    st.lastCrest = st.clock;
    evict();
    st.crests.push({ r: 1.3, age: 0, h: weight, slow: 1 });
  } else {
    for (const k of st.crests) if (k.slow === 1 && k.age < 0.15) k.h = Math.max(k.h, weight);
  }
  for (const p of st.puffs) p.age += dt;
  st.puffs = st.puffs.filter((p) => p.age < PUFF_LIFE);
  // A cell's size follows the beat's weight as it is held; a surge pops a pair at once.
  const cellK = 0.25 + 0.75 * clamp01(weight / 0.7);
  const popCell = (base: number, burning: boolean) => {
    if (st.puffs.length === PUFF_SLOTS) st.puffs.shift();
    const lon = burning ? h.lon + 0.03 + 0.05 * rng() : -0.7 + 1.3 * rng();
    st.puffs.push({ L: lon + obPh, yy: 0.5 + (rng() - 0.5) * 0.06, age: 0, h: base * cellK, base });
  };
  if (surge > 0) {
    popCell(0.9, false);
    popCell(0.9, false);
  }
  if (beat > 0 && st.clock - st.lastPuff >= PUFF_GAP) {
    st.lastPuff = st.clock;
    const burning = h.str > 0.2;
    popCell(burning ? 0.9 : 0.4 + 0.55 * Math.min(1, st.cape / CAPE_FIRE), burning);
  } else {
    for (const p of st.puffs) if (p.age < 0.15) p.h = Math.max(p.h, p.base * cellK);
  }
  st.crest.fill(0);
  st.puff.fill(0);
  st.crests.forEach((k, i) => {
    const t = k.age / k.slow;
    const fin = Math.min(1, t / CREST_RISE);
    st.crest[i * 2] = k.r;
    st.crest[i * 2 + 1] = k.h * fin * fin * (3 - 2 * fin) * Math.exp(-t / (CREST_DECAY * (k.slow > 1 ? SURGE_HOLD : 1))) * (1 - clamp01((t - CREST_FADE_AT) / (CREST_LIFE - CREST_FADE_AT)));
  });
  st.puffs.forEach((p, i) => {
    const fin = Math.min(1, p.age / 1.1);
    st.puff.set([p.L, p.yy, p.age, p.h * fin * fin * (3 - 2 * fin) * (1 - p.age / PUFF_LIFE)], i * 4);
  });
  st.ovals.forEach((o, i) => st.oval.set([o.lon, o.yy, st.ovSize, o.ang], i * 4));
}

const RINGED_PLANET_PROGRAM: ProgramSource = { name: "ringed-planet", vs: FS_VS, fs: FS };
/** The programs ringed-planet compiles, for warming the shader cache ahead of the stage. */
export const RINGED_PLANET_PROGRAMS: readonly ProgramSource[] = [RINGED_PLANET_PROGRAM];

export function createRingedPlanet(kit: Kit): Candidate {
  const art = createCoverTexture(kit.gl);
  const st = createRingedPlanetState();
  // One seed per surface: the cells land the same way on every run.
  const rng = createRng(0x5a7);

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
      stepRingedPlanet(st, f.sig, f.dt, f.playing, rng);
      const p = kit.program(RINGED_PLANET_PROGRAM);
      setScene(kit, p, f, 0, null, art.tex);
      const h = st.head;
      kit.set1(p, "uOrb", st.orb);
      kit.set1(p, "uSpinG", st.spin);
      kit.set1(p, "uJetPh", st.jetPh);
      kit.set1(p, "uPat", st.pat);
      kit.set1(p, "uDW", st.dw);
      kit.set1(p, "uBend", st.bend);
      kit.set1(p, "uBendPh", st.bendPh);
      kit.set1(p, "uWarp", st.warp);
      kit.set1(p, "uWarpPh", st.warpPh);
      kit.set1(p, "uComp", st.comp);
      kit.set1(p, "uSpoke", st.spoke);
      kit.set1(p, "uHighE", st.high);
      kit.set1(p, "uShine", st.shine);
      kit.set1(p, "uBeatG", st.beatEnv);
      kit.set1(p, "uSurgeG", st.surgeEnv);
      kit.set1(p, "uSpark", st.spark);
      kit.set1(p, "uSparkPh", st.sparkPh);
      kit.gl.uniform2fv(kit.uniform(p, "uCrest"), st.crest);
      kit.gl.uniform4fv(kit.uniform(p, "uOval"), st.oval);
      kit.set1(p, "uOvalW", st.ovWind);
      kit.set1(p, "uShear", st.shear);
      kit.set1(p, "uObJet", OB_JET);
      kit.set4(p, "uHead", [h.lon, HEAD_LAT, h.str, h.boil]);
      kit.gl.uniform4fv(kit.uniform(p, "uWake"), st.wake);
      kit.gl.uniform4fv(kit.uniform(p, "uPuff"), st.puff);
      kit.set1(p, "uFineT", st.fineT);
      kit.set1(p, "uFineA", st.fineA);
      kit.drawQuad();
    },
    dispose() {
      art.dispose();
    },
  };
}
