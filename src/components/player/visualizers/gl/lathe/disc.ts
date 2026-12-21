/*
 * The deck and the disc: the lathe's machined top plate, the platter with its strobe ring, and the lacquer on its
 * aluminium blank. Outward of the stylus lie the cut grooves, spaced and greyed by the pitch they were cut at; inward
 * lies the uncut lacquer, a black mirror holding the studio's strip lights and the microscope lamp, whose light the
 * fresh grooves split into the cover's inks. The grooves nearest the stylus carry the cutter's drive as a wake: a
 * ripple born at the stylus that slides away along the disc, so the music reads in the cut as it is made.
 */

// -- Local Imports --
import { CUT_BUCKETS, WAKE_N, WAKE_STEP, ringPitch } from "./motion";
import { bucketAt } from "./pose";
import { brushedPlate, dropShadow, heat, lampGlow, shadeBy } from "../shared/analog";
import { TAU, mix, rgba } from "../shared/lines";

// -- Type Imports --
import type { LatheMotion } from "./motion";
import type { LatheDisc, LathePose } from "./pose";
import type { AnalogFrame, Scratch } from "../shared/analog";
import type { LineCtx } from "../shared/lines";
import type { MockRgb, MockStage } from "../shared/mockStage";

/** Where the microscope lamp lands on the mirror, inward of the stylus. */
export function lampSpot(P: LathePose): [number, number] {
  const ux = Math.cos(P.th);
  const uy = Math.sin(P.th);
  return [P.px + (-uy * 46 - ux * 30) * P.s, P.py + (ux * 46 - uy * 30) * P.s];
}

/**
 * The angles a circle round (cx, cy) sweeps over the stage, so a groove strokes only what can show; the whole turn
 * when the centre lies on the stage.
 */
function stageSpan(cx: number, cy: number, w: number, h: number): [number, number] {
  const m = 4;
  if (cx > -m && cx < w + m && cy > -m && cy < h + m) return [0, TAU];
  const mid = Math.atan2(h / 2 - cy, w / 2 - cx);
  let lo = 0;
  let hi = 0;
  for (const [x, y] of [[-m, -m], [w + m, -m], [-m, h + m], [w + m, h + m]]) {
    let d = Math.atan2(y - cy, x - cx) - mid;
    while (d > Math.PI) d -= TAU;
    while (d < -Math.PI) d += TAU;
    lo = Math.min(lo, d);
    hi = Math.max(hi, d);
  }
  return [mid + lo, mid + hi];
}

// How far from the stylus the wake still shows, in px at scale 1, and its swing at the stylus.
const WAKE_FIELD = 420;
const WAKE_SWING = 9;
// The bright trace on the freshest groove swings this much further than the grooves beside it.
const TRACE_GAIN = 1.9;

/**
 * Strokes one groove of radius `rr` over the angles a0..a1, with the wake riding on it from angle `th0` along
 * direction `wd`: the ripple has no swing at its start and its far end, so it joins the plain arc on both sides.
 * With `bare` only the ripple is traced.
 */
function wakeGroove(c: LineCtx, cx: number, cy: number, rr: number, a0: number, a1: number, th0: number, wd: 1 | -1, wake: Float32Array, swing: number, s: number, bare = false) {
  const start = Math.min(a1, Math.max(a0, th0));
  const lim = wd > 0 ? a1 : a0;
  let n = 1;
  while (n < WAKE_N && (wd > 0 ? start + (n * WAKE_STEP * s) / rr < lim : start - (n * WAKE_STEP * s) / rr > lim)) n++;
  const at = (i: number) => {
    const th = start + (wd * i * WAKE_STEP * s) / rr;
    const u = i / WAKE_N;
    const rise = Math.min(1, i / 4);
    const rad = rr + wake[i] * swing * rise * rise * (1 - u) * (1 - u);
    return [cx + Math.cos(th) * rad, cy + Math.sin(th) * rad] as const;
  };
  const far = start + (wd * (n - 1) * WAKE_STEP * s) / rr;
  c.beginPath();
  if (wd > 0) {
    if (!bare) c.arc(cx, cy, rr, a0, start);
    for (let i = 1; i < n; i++) {
      const [x, y] = at(i);
      if (bare && i === 1) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    if (!bare) c.arc(cx, cy, rr, far, a1);
  } else {
    if (!bare) c.arc(cx, cy, rr, a0, far);
    for (let i = n - 1; i >= 1; i--) {
      const [x, y] = at(i);
      if (bare && i === n - 1) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    if (!bare) c.arc(cx, cy, rr, start, a1);
  }
}

/** The studio's two strip lights, fixed to the room. */
function tubes(c: LineCtx, F: AnalogFrame) {
  for (const o of [0, 1]) {
    const y0 = F.floor * (0.6 + o * 0.16);
    c.beginPath();
    c.moveTo(F.x0 + F.w * (0.04 + o * 0.08), y0 + F.w * (0.11 - o * 0.02));
    c.lineTo(F.x0 + F.w * (0.62 + o * 0.08), y0 - F.w * (0.06 + o * 0.02));
    c.stroke();
  }
}

export function drawDisc(
  c: LineCtx,
  scratch: Scratch,
  st: MockStage,
  F: AnalogFrame,
  P: LathePose,
  D: LatheDisc,
  m: LatheMotion,
  ink: readonly MockRgb[],
) {
  const L = st.light;
  const s = P.s;
  const ux = Math.cos(P.th);
  const uy = Math.sin(P.th);
  const { R, rc, cx, cy } = D;

  c.drawImage(brushedPlate(scratch, st.w, st.h, mix([30, 30, 34], [188, 189, 194], L), 11), 0, 0);
  const plat = mix([70, 70, 76], [160, 161, 166], L);
  dropShadow(
    c,
    st,
    () => {
      c.fillStyle = rgba(plat);
      c.beginPath();
      c.arc(cx, cy, R + 34 * s, 0, TAU);
      c.fill();
    },
    30,
    10,
  );
  c.save();
  c.strokeStyle = rgba(shadeBy(plat, -0.5), 0.9);
  for (let i = 0; i < 2; i++) {
    c.lineWidth = 5 * s;
    c.setLineDash([5 * s, 5 * s]);
    c.lineDashOffset = i * 5 * s;
    c.beginPath();
    c.arc(cx, cy, R + (14 + i * 11) * s, 0, TAU);
    c.stroke();
  }
  c.restore();
  // The aluminium blank's bright rim round the black coat.
  c.fillStyle = rgba(mix([150, 152, 158], [210, 212, 216], L));
  c.beginPath();
  c.arc(cx, cy, R + 3 * s, 0, TAU);
  c.fill();
  c.fillStyle = rgba([8, 8, 10]);
  c.beginPath();
  c.arc(cx, cy, R, 0, TAU);
  c.fill();

  c.save();
  c.beginPath();
  c.arc(cx, cy, R, 0, TAU);
  c.clip();
  // The room's window across the mirror: a long soft band that does not turn with the disc.
  const wg = c.createLinearGradient(F.x0, 0, F.x0 + F.w * 0.7, F.floor);
  const wa = L ? 0.16 : 0.07;
  wg.addColorStop(0, "rgba(255,255,255,0)");
  wg.addColorStop(0.44, `rgba(220,228,255,${wa * 0.5})`);
  wg.addColorStop(0.52, `rgba(240,244,255,${wa})`);
  wg.addColorStop(0.6, "rgba(255,255,255,0)");
  c.fillStyle = wg;
  c.fillRect(0, 0, st.w, st.h);
  // The strip lights in the uncut lacquer: a soft bloom round a hard core, since fresh lacquer is a near-perfect
  // mirror.
  c.save();
  c.beginPath();
  c.arc(cx, cy, rc - 4, 0, TAU);
  c.clip();
  c.lineCap = "round";
  c.filter = `blur(${Math.max(4, Math.round(9 * s))}px)`;
  c.strokeStyle = `rgba(220,230,255,${L ? 0.3 : 0.2})`;
  c.lineWidth = 16 * s;
  tubes(c, F);
  c.filter = "blur(1px)";
  c.strokeStyle = `rgba(246,248,255,${L ? 0.75 : 0.6})`;
  c.lineWidth = Math.max(2, 3.2 * s);
  tubes(c, F);
  c.filter = "none";
  c.restore();

  // Cut grooves, outward of the stylus.
  const [a0, a1] = stageSpan(cx, cy, st.w, st.h);
  // The disc turns clockwise under the stylus, so the wake leaves toward the larger angles.
  const wakeOn = m.wakeAmp > 0.02 && a1 - a0 < TAU - 0.01;
  const th0 = P.th + TAU * Math.round(((a0 + a1) / 2 - P.th) / TAU);
  const field = WAKE_FIELD * s;
  let r = rc + 1.4 * s;
  while (r < R - 1) {
    const v = ringPitch(m, bucketAt(R, r, CUT_BUCKETS));
    const gap = (1.5 + v * 3.2) * s;
    const g = 120 + v * 110;
    const near = wakeOn && r - rc < field;
    const swing = near ? (1 - (r - rc) / field) ** 1.2 * WAKE_SWING * s : 0;
    c.strokeStyle = `rgba(${g},${g},${g + 8},${0.1 + v * 0.24})`;
    c.lineWidth = Math.max(0.6, 0.55 * gap);
    if (near) wakeGroove(c, cx, cy, r + gap / 2, a0, a1, th0, P.wd, m.wake, swing, s);
    else {
      c.beginPath();
      c.arc(cx, cy, r + gap / 2, a0, a1);
    }
    c.stroke();
    c.strokeStyle = "rgba(0,0,0,0.55)";
    c.lineWidth = 0.6;
    if (near) wakeGroove(c, cx, cy, r, a0, a1, th0, P.wd, m.wake, swing, s);
    else {
      c.beginPath();
      c.arc(cx, cy, r, a0, a1);
    }
    c.stroke();
    r += gap;
  }
  // The freshest groove glints under the lamp and draws the drive's trace out from the stylus.
  if (wakeOn) {
    c.strokeStyle = `rgba(255,238,205,${0.3 + 0.5 * m.cutLevel})`;
    c.lineWidth = Math.max(1, 1.5 * s);
    wakeGroove(c, cx, cy, rc + 2 * s, a0, a1, th0, P.wd, m.wake, WAKE_SWING * TRACE_GAIN * s, s, true);
    c.stroke();
  }

  // Diffraction: the lamp's light thrown across the fresh grooves along the radius, split into the cover's inks.
  const [lx, ly] = lampSpot(P);
  const lampK = 0.35 + 0.65 * m.lamp;
  c.save();
  c.beginPath();
  c.arc(cx, cy, R, 0, TAU);
  c.arc(cx, cy, rc + 1, 0, TAU, true);
  c.clip("evenodd");
  c.globalCompositeOperation = L ? "source-over" : "lighter";
  for (let i = 0; i < 3; i++) {
    const off = (i - 1) * 22 * s;
    const ox = lx - uy * off;
    const oy = ly + ux * off;
    const g2 = c.createLinearGradient(ox - uy * 30 * s, oy + ux * 30 * s, ox + uy * 30 * s, oy - ux * 30 * s);
    const a = (L ? 0.22 : 0.3) * lampK;
    g2.addColorStop(0, rgba(ink[i], 0));
    g2.addColorStop(0.5, rgba(ink[i], a));
    g2.addColorStop(1, rgba(ink[i], 0));
    c.fillStyle = g2;
    c.beginPath();
    c.moveTo(ox - uy * 28 * s, oy + ux * 28 * s);
    c.lineTo(ox + ux * 900 * s - uy * 70 * s, oy + uy * 900 * s + ux * 70 * s);
    c.lineTo(ox + ux * 900 * s + uy * 70 * s, oy + uy * 900 * s - ux * 70 * s);
    c.lineTo(ox + uy * 28 * s, oy - ux * 28 * s);
    c.fill();
  }
  c.restore();
  // The lamp pool on the mirror and its hard reflection.
  lampGlow(c, st, lx, ly, 150 * s, mix(heat(0.9), [255, 255, 255], 0.3), 0.1 + 0.22 * m.lamp);
  c.fillStyle = `rgba(255,248,232,${0.35 + 0.5 * m.lamp})`;
  c.beginPath();
  c.ellipse(lx, ly, 7 * s, 3 * s, P.th, 0, TAU);
  c.fill();
  c.restore();
}
