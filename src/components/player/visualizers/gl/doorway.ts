/*
 * Doorway: a one-point-perspective room whose doorway shows the same room, recursively, in one fragment shader.
 * Each level is its parent scaled by S and turned by the twist angle about the vanishing point, so a push of
 * exactly one level (and any twist) is seamless. The vanishing point sits on the cover rect, so the cover is the
 * light at the end of the rooms and every door frame grows out from behind it. A framed copy of the cover hangs on
 * the back wall, on the side away from the title; a still figure stands against the back wall of every third room.
 * Pale stone by day, deep shadow with spilled light by night.
 *
 * Reactions: a beat is one step, exactly one level deeper, and lights the door's jamb edge; level is the inward
 * drift; loudness is the light spilling out of every doorway; a surge winds the recursion into a spiral and a cut
 * unwinds it. Every beat and surge reaction is gated on a nonzero drive, so under Calm the room moves only with
 * time, the level and the loudness, and a paused room drifts slowly.
 *
 * In the corner place the vanishing point stays on the anchor. A copy of the picture grown past a set size fades
 * into the wall before it reaches the stage edge, and the room calms toward the plain wall behind the tag (tile
 * and words) and any block of words away from it, the lyric box.
 */

// -- Local Imports --
import { createCoverTexture } from "./coverTexture";
import { FS_VS, PRELUDE } from "./shaders";

// -- Type Imports --
import type { Candidate, Frame, Kit, ProgramSource, Rect } from "./kit";

const doorwayFs = `${PRELUDE}
uniform vec2 uC;
uniform float uPh;
uniform float uA;
uniform float uLoud;
uniform float uLight;
uniform float uBeat;
uniform float uSide;
uniform float uUnit;
uniform float uRoom;
uniform vec3 uLc;
uniform vec3 uTint;
uniform sampler2D uArt;
// Corner place only: how far the near copies of the picture fade into the wall, and the size in device px at
// which they are gone; the rects the room calms behind (device px, origin bottom left), and how many there are.
uniform float uPicFade;
uniform float uPicMax;
uniform vec4 uCalm[3];
uniform int uCalmN;

// Scale of one level, back wall extents (x, down, up), door half width and top, jamb reveal.
const float S = 0.42;
const float BX = 0.86;
const float BD = 0.30;
const float BU = 0.40;
const float DW = 0.30;
const float DT = 0.27;
const float JW = 0.016;
// Framed cover on the back wall: centre, half size, frame width.
const vec2 PC = vec2(0.5, 0.03);
const float PH = 0.115;
const float FW = 0.02;
const int KOUT = 3;
const int NIT = 12;

vec3 gAmb;
vec3 gWall;
vec3 gTrim;
float gSpill;

mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, s, -s, c);
}
bool inDoor(vec2 p) {
  return abs(p.x) < DW && p.y < DT && p.y > -BD;
}

// The room for a point outside the door. sc is the size of a pixel in room units.
vec3 shade(vec2 p, float sc, float lvl) {
  p.x *= uSide;
  vec2 ap = max(abs(p), vec2(1e-5));
  float ey = p.y > 0.0 ? BU : BD;
  float kx = BX / ap.x;
  float ky = ey / ap.y;
  float k = min(kx, ky);
  float soft = clamp(1.0 - sc * 60.0, 0.0, 1.0);
  vec3 alb = gWall;
  float spill = 0.0;
  float occ = 1.0;

  if (k >= 1.0) {
    // Back wall.
    alb = gWall * (0.94 + 0.08 * soft * vnoise(p * vec2(9.0, 5.0)));
    vec2 dc = vec2(0.0, 0.5 * (DT - BD));
    vec2 dh = vec2(DW, 0.5 * (DT + BD));
    float dd = length(max(abs(p - dc) - dh, vec2(0.0)));
    spill = 0.6 * exp(-dd * 6.0);
    float ex = BX - ap.x;
    float eyd = min(p.y + BD, BU - p.y);
    occ = 0.70 + 0.30 * smoothstep(0.0, 0.18, min(ex, eyd));
    if (dd < 0.034) {
      // Architrave.
      alb = gTrim * (0.92 + 0.08 * smoothstep(0.0, 0.006 + sc, abs(dd - 0.017)));
      spill += 0.25;
    } else if (p.y < -BD + 0.035) {
      alb = gTrim * 0.95;
    } else {
      occ *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.012 + sc, p.y + BD - 0.035));
      occ *= 1.0 - 0.18 * (1.0 - smoothstep(0.0, 0.02 + sc, dd - 0.034));
    }
    // Picture: a soft shadow, a dark frame, the cover.
    vec2 q = p - PC;
    float sh = max(abs(q.x + 0.008), abs(q.y + 0.022));
    // A picture copy grown past uPicMax is wall: it leaves before its room arrives, like the figure.
    float picA = 1.0 - uPicFade * smoothstep(uPicMax * 0.6, uPicMax, PH / sc);
    vec3 bare = alb * occ * (gAmb + spill * gSpill * uLc);
    occ *= 1.0 - 0.32 * picA * (1.0 - smoothstep(PH + FW - 0.012, PH + FW + 0.03, sh));
    float m = max(abs(q.x), abs(q.y));
    if (m < PH + FW && picA > 0.0) {
      if (m < PH) {
        vec2 uv = vec2(0.5 + uSide * q.x / (2.0 * PH), 0.5 + q.y / (2.0 * PH));
        float lod = log2(max(sc * 512.0 / (2.0 * PH), 1.0));
        vec3 tex = textureLod(uArt, uv, lod).rgb;
        float inner = 0.86 + 0.14 * smoothstep(0.0, 0.012, PH - m);
        vec3 pic = tex * inner * (mix(0.62, 0.96, uLight) + 0.22 * spill * gSpill * uLc);
        return uPicFade > 0.0 ? mix(bare, pic, picA) : pic;
      }
      float bev = smoothstep(PH, PH + FW, m);
      alb = mix(vec3(0.10, 0.095, 0.09), vec3(0.24, 0.21, 0.18), uLight) * (1.25 - 0.5 * bev);
      alb += 0.10 * (1.0 - smoothstep(0.0, 0.004 + sc, abs(m - PH - 0.004)));
      occ = 1.0;
      if (uPicFade > 0.0) return mix(bare, alb * (gAmb + spill * gSpill * uLc), picA);
    }
    // The figure: a dark standing shape against the wall, in every third room, with its soft shadow beside it.
    if (mod(lvl, 3.0) < 0.5) {
      vec2 fq = p - vec2(-0.41, -BD + 0.035);
      float body = max(abs(fq.x) - (0.017 + 0.016 * smoothstep(0.02, 0.23, fq.y)), max(-fq.y, fq.y - 0.245));
      body = max(body, length(vec2(abs(fq.x), max(fq.y - 0.215, 0.0))) - 0.036);
      float head = length((fq - vec2(0.0, 0.282)) * vec2(1.0, 0.86)) - 0.021;
      float fig = min(body, head);
      float figS = min(max(abs(fq.x + 0.035) - 0.04, max(-fq.y, fq.y - 0.27)), length(fq - vec2(-0.035, 0.3)) - 0.03);
      occ *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.05, figS));
      float cover = 1.0 - smoothstep(-sc, sc, fig);
      if (cover > 0.0) {
        vec3 sil = mix(vec3(0.02, 0.02, 0.03), vec3(0.16, 0.15, 0.16), uLight);
        sil += uLc * gSpill * 0.08 * (1.0 - smoothstep(0.0, 0.01, -fig));
        vec3 wall = alb * occ * (gAmb + spill * gSpill * uLc);
        return mix(wall, sil, cover);
      }
    }
  } else if (ky < kx) {
    float xb = p.x * k;
    float near = 1.0 - k;
    float side = 0.68 + 0.32 * smoothstep(0.0, 0.22, BX - abs(xb));
    if (p.y < 0.0) {
      // Floor: square stone tiles, a pool of light in front of the door.
      vec2 g = vec2(xb, k) * 6.0;
      float w = sc * k / ap.y * 6.0 * (1.0 + ap.x / ap.y);
      vec2 fg = abs(fract(g) - 0.5);
      float dl = 0.5 - max(fg.x, fg.y);
      float fade = 1.0 / (1.0 + w * 8.0);
      float line = (1.0 - smoothstep(0.012, 0.012 + w * 1.5 + 0.004, dl)) * fade;
      float chk = mod(floor(g.x) + floor(g.y), 2.0);
      alb = gWall * vec3(0.80, 0.79, 0.78) * (0.92 + 0.08 * chk * fade) * (1.0 - 0.38 * line);
      float hw = DW + near * 0.30;
      float edge = 0.05 + near * 0.35;
      spill = (1.0 - smoothstep(hw - edge * 0.3, hw + edge, abs(xb))) * exp(-near * 2.4) * 1.15
            + 0.10 * exp(-near * 2.0);
      occ = side * mix(0.50, 1.0, smoothstep(0.15, 1.0, k));
    } else {
      // Ceiling.
      alb = gWall * 1.02;
      spill = 0.22 * (1.0 - smoothstep(0.0, 0.6, abs(xb))) * exp(-near * 3.0);
      occ = side * mix(0.45, 0.94, smoothstep(0.15, 1.0, k));
    }
    occ *= 0.82 + 0.18 * (1.0 - smoothstep(0.86, 1.0, k));
  } else {
    // Side walls.
    float yb = p.y * k;
    float near = 1.0 - k;
    alb = gWall * (0.90 + 0.05 * soft * vnoise(vec2(k * 14.0, yb * 6.0)));
    if (yb < -BD + 0.035) alb = gTrim * 0.88;
    spill = 0.32 * exp(-near * 3.2);
    occ = (0.72 + 0.28 * (1.0 - smoothstep(0.82, 1.0, k))) * mix(0.48, 1.0, smoothstep(0.15, 1.0, k));
    occ *= 0.74 + 0.26 * smoothstep(0.0, 0.16, min(yb + BD, BU - yb));
  }
  return alb * occ * (gAmb + spill * gSpill * uLc);
}

vec3 scene(vec2 P, float px) {
  float e = uPh + float(KOUT);
  float z = pow(S, e);
  vec2 p = rot(uA * e) * P * z;
  float sc = px * z;
  float d = -e;
  vec3 glow = uLc * mix(mix(0.08, 0.50, uLight), mix(1.15, 1.06, uLight), uLoud);
  vec3 col = glow;
  for (int i = 0; i < NIT; i++) {
    if (!inDoor(p)) {
      col = shade(p, sc, uRoom + float(i));
      break;
    }
    float je = min(DW - abs(p.x), DT - p.y);
    if (je < JW) {
      // Jamb reveal, lit from inside; its edge carries the beat.
      float t = je / JW;
      col = gTrim * (0.78 + 0.22 * t) * (gAmb + 0.9 * gSpill * uLc);
      col += uLc * uBeat * 0.55 * (1.0 - t);
      break;
    }
    p = rot(-uA) * p / S;
    sc /= S;
    d += 1.0;
  }
  float g = 1.0 - exp(-0.42 * max(d, 0.0));
  return mix(col, glow, g);
}

void main() {
  float amb = mix(0.24, 0.78, uLight);
  gAmb = mix(vec3(0.76, 0.85, 1.0), vec3(1.0, 0.99, 0.97), uLight) * amb;
  gWall = mix(vec3(0.56, 0.57, 0.62), vec3(0.90, 0.88, 0.84), uLight);
  gWall = mix(gWall, gWall * (0.6 + 0.8 * uTint), 0.14);
  gTrim = min(gWall * 1.12, vec3(1.0));
  gSpill = mix(1.5, 0.40, uLight) * (0.10 + uLoud);

  float px = 1.0 / uUnit;
  vec3 c = vec3(0.0);
  c += scene((gl_FragCoord.xy + vec2(0.125, 0.375) - uC) * px, px);
  c += scene((gl_FragCoord.xy + vec2(-0.375, 0.125) - uC) * px, px);
  c += scene((gl_FragCoord.xy + vec2(0.375, -0.125) - uC) * px, px);
  c += scene((gl_FragCoord.xy + vec2(-0.125, -0.375) - uC) * px, px);
  c *= 0.25;

  // Calm the room behind the blocks of words: toward the plain lit wall, feathered out from each rect.
  for (int i = 0; i < 3; i++) {
    if (i >= uCalmN) break;
    vec4 r = uCalm[i];
    vec2 d = abs(gl_FragCoord.xy - r.xy - 0.5 * r.zw) - 0.5 * r.zw;
    float ds = length(max(d, vec2(0.0))) + min(max(d.x, d.y), 0.0);
    float a = 1.0 - smoothstep(-uUnit * 0.03, uUnit * 0.15, ds);
    c = mix(c, gWall * gAmb * mix(1.15, 1.0, uLight), a * 0.68);
  }

  vec2 uv = gl_FragCoord.xy / uRes;
  float vg = pow(min(length(uv - 0.5) * 1.35, 1.0), 2.4);
  c *= 1.0 - mix(0.40, 0.12, uLight) * vg;
  c = c / (1.0 + max(c - 0.8, vec3(0.0)));
  c += (hash21(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.016;
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

const DOORWAY_PROGRAM: ProgramSource = { name: "doorway", vs: FS_VS, fs: doorwayFs };
/** The programs Doorway compiles, for warming the shader cache ahead of the stage. */
export const DOORWAY_PROGRAMS: readonly ProgramSource[] = [DOORWAY_PROGRAM];

// -- Tunables --
// Turn per level at the full spiral, and how long a surge holds it, s.
const TWIST = 0.55;
const TWIST_HOLD = 7;
// A beat leads the room by at most this many levels, so a burst of beats cannot run away.
const MAX_LEAD = 2;
// A picture copy this big (half size, CSS px) is wall in the corner place.
const PIC_MAX = 110;
// Corner place: words within this gap of the tile join it as one tag, and a calmed rect grows by this much.
const TAG_GAP = 40;
const CALM_PAD = 12;
const CALM_SLOTS = 3;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The x of the block of words nearest the visible art, or of the cover when there are none. */
function titleX(cover: Rect, art: Rect, hush: Rect[]): number {
  let x = cover[0] + cover[2] / 2;
  let gap = Infinity;
  for (const r of hush) {
    const dx = Math.max(r[0] - art[0] - art[2], art[0] - r[0] - r[2], 0);
    const dy = Math.max(r[1] - art[1] - art[3], art[1] - r[1] - r[3], 0);
    const d = Math.hypot(dx, dy);
    if (d < gap) {
      gap = d;
      x = r[0] + r[2] / 2;
    }
  }
  return x;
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

export function createDoorway(kit: Kit): Candidate {
  const { gl } = kit;
  const art = createCoverTexture(gl);
  const calm = new Float32Array(CALM_SLOTS * 4);

  // pos: depth travelled in levels; target leads it. twist: turn per level in radians.
  let pos = 0;
  let target = 0;
  let twist = 0;
  let twistHold = 0;
  let twistSign = 1;
  let beatEnv = 0;
  let cx: number | null = null;
  let cy = 0;
  let sideEase = -1;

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
      const s = f.sig;
      const dt = f.dt;
      const { dpr } = kit.size;
      const live = f.playing && s.drive > 0;

      // Drift inward; each beat adds exactly one level, caught up with a fast ease-out.
      target += dt * (f.playing ? 0.02 + 0.07 * s.level : 0.012);
      if (live && s.beat > 0) {
        target = Math.min(target + 1, pos + MAX_LEAD);
        beatEnv = Math.min(1, 0.35 + s.beatWeight);
      }
      pos += (target - pos) * (1 - Math.exp(-dt / 0.075));
      if (pos > 16) {
        pos -= 16;
        target -= 16;
      }
      beatEnv *= Math.exp(-dt / 0.22);

      // The drop winds the spiral for a few bars; a cut lets it go.
      if (live && s.surge > 0) {
        twistHold = TWIST_HOLD;
        twistSign = -twistSign;
      }
      if (s.cut > 0 || !f.playing) twistHold = 0;
      twistHold = Math.max(0, twistHold - dt);
      const want = twistHold > 0 ? TWIST * twistSign : 0;
      twist += (want - twist) * (1 - Math.exp(-dt / (twistHold > 0 ? 1.3 : 0.9)));
      const angle = twist + 0.022 * Math.sin(f.t * 0.13);

      // The vanishing point sits on the cover rect; the door at rest frames it with a margin.
      // The picture hangs on the side away from the title.
      const g = kit.geo.cover;
      const wantX = g[0] + g[2] / 2;
      const wantY = g[1] + g[3] / 2;
      // The door frames the cover exactly, so it stays on the tile through a resize or a change of place.
      cx = wantX;
      cy = wantY;
      const k = 1 - Math.exp(-dt / 0.5);
      const tx = titleX(g, kit.geo.tile ?? g, kit.geo.hush);
      const side = tx > wantX + 10 * dpr ? -1 : tx < wantX - 10 * dpr ? 1 : -1;
      sideEase += (side - sideEase) * k;

      const pal = f.palette;
      const mx = Math.max(pal[0], pal[1], pal[2], 1 / 255);
      const base = [1.0, 0.93, 0.82];
      const corner = kit.geo.place === "corner";
      let calmN = 0;
      if (corner) {
        const pad = CALM_PAD * dpr;
        for (const r of calmRects(kit.geo.tile, kit.geo.hush, TAG_GAP * dpr).slice(0, CALM_SLOTS)) {
          calm.set([r[0] - pad, r[1] - pad, r[2] + 2 * pad, r[3] + 2 * pad], calmN * 4);
          calmN++;
        }
      }

      const p = kit.program(DOORWAY_PROGRAM);
      kit.setCommon(p, f);
      kit.bindTex(p, "uArt", 0, art.tex);
      kit.set2(p, "uC", cx, cy);
      kit.set1(p, "uPh", pos - Math.floor(pos));
      kit.set1(p, "uA", angle);
      kit.set1(p, "uLoud", clamp01(s.loudness));
      kit.set1(p, "uLight", f.light ? 1 : 0);
      kit.set1(p, "uBeat", beatEnv);
      kit.set1(p, "uSide", sideEase);
      kit.set1(p, "uUnit", Math.max(160 * dpr, g[3] * 2.3));
      kit.set1(p, "uRoom", ((Math.floor(pos) % 3) + 3) % 3);
      gl.uniform3f(
        kit.uniform(p, "uLc"),
        base[0] * 0.7 + (pal[0] / mx) * 0.3,
        base[1] * 0.7 + (pal[1] / mx) * 0.3,
        base[2] * 0.7 + (pal[2] / mx) * 0.3,
      );
      gl.uniform3f(kit.uniform(p, "uTint"), pal[3], pal[4], pal[5]);
      kit.set1(p, "uPicFade", corner ? 1 : 0);
      kit.set1(p, "uPicMax", PIC_MAX * dpr);
      gl.uniform4fv(kit.uniform(p, "uCalm"), calm);
      kit.seti(p, "uCalmN", calmN);
      kit.drawQuad();
    },
    dispose() {
      art.dispose();
    },
  };
}
