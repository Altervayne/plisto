/*
 * The Spin box's motion, as pure math: the tunables of every timing and distance, the coast and slide
 * curves, and where each sleeve sits for a shelf position. Sleeves ride a 3D shelf; a spin flicks it,
 * lets it coast under friction, overshoots the pick a touch and settles back. The neighbours then step
 * aside and the record slides partly out of the chosen sleeve, rolling as it goes. Play lifts the pick:
 * the neighbours fade, the sleeve grows and its record spins further out.
 */

// -- Tunables: every timing and distance of the animation --
export const SPIN = {
  sleeve: 172, // px, the front sleeve's side at full size
  step1: 0.66, // first neighbour's distance from the centre, in sleeves
  step2: 0.3, // each further neighbour's step, in sleeves
  angle: 54, // deg, neighbours turn toward the centre
  depth: 130, // px, the first neighbour sits this far back
  passes: 24, // sleeves that pass before the pick lands
  windupMs: 170, // the shelf eases back before the flick
  windup: 0.16, // how far back, in sleeves
  accelShare: 0.06, // share of the coast spent ramping up to full speed
  spinMs: 3100, // the coast, flick to rest
  friction: 4.4, // exponential slow-down: higher stops sooner and coasts longer at the end
  overshoot: 0.06, // sleeves past the pick before settling back
  settleMs: 460,
  maxBlur: 1.3, // px of motion blur at full speed
  blurPerSpeed: 0.045, // px of blur per sleeve per second
  spreadMs: 440, // neighbours stepping aside
  spread: 64, // px they step aside
  depthVeil: 0.16, // card-coloured veil per step away from the centre
  depthVeilMax: 0.5,
  asideVeil: 0.45, // extra veil once they step aside
  shift: 0.23, // the pick moves left by this many sleeves so sleeve and record sit centred
  slideDelayMs: 90,
  slideMs: 980, // the record sliding out
  slideOut: 0.46, // how far out, as a share of the record
  slideOvershoot: 0.03, // a small pull past the rest point, then back
  roll: 1, // 1 = the record turns as if it rolled out of the sleeve
  settleDropPx: 2, // the sleeve sinks a touch when the record comes to rest
  returnMs: 300, // the record slipping back in before a new spin
  fadeMs: 260, // reduced motion: the crossfade
  liftMs: 300, // Play: the neighbours fade and the pick lifts
  liftGrow: 0.07, // the pick grows by this share
  liftSlide: 0.32, // the record slides this much further out, in slide units
  liftTurn: 220, // deg, the record's extra turn as it goes
  speed: 1, // every duration divides by this: 0.25 plays a run at quarter speed to judge the curve
};

/** Sleeves drawn either side of the shelf position. */
export const REACH = 4;

// Far sleeves fade out from this distance over this span; further sleeves sit back by this share of the depth.
const FADE_FROM = 2.3;
const FADE_SPAN = 0.9;
const FAR_DEPTH = 0.35;

// A wide stage stretches the far steps, up to this many times, so the last full sleeve lands this many
// px short of the stage edge.
const STRETCH_MAX = 2.5;
const STRETCH_EDGE = 16;

/** How much a stage `width` px wide stretches the far steps of a shelf of `size` px sleeves; 1 when it fits. */
export function shelfStretch(width: number, size: number): number {
  if (size <= 0) return 1;
  const room = (width / 2 - STRETCH_EDGE - size / 2) / size - SPIN.step1;
  const natural = (FADE_FROM - 1) * SPIN.step2;
  return Math.min(STRETCH_MAX, Math.max(1, room / natural));
}

// The share of the slide spent going out past the rest point; the rest pulls back and settles.
const SLIDE_OUT_SHARE = 0.78;

// The record is a touch smaller than its sleeve.
const RECORD_SCALE = 0.96;

export const easeOutQuad = (t: number): number => 1 - (1 - t) * (1 - t);
export const easeInOutSine = (t: number): number =>
  -(Math.cos(Math.PI * t) - 1) / 2;
export const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

/** A phase's duration at the current speed. */
export function phaseMs(ms: number): number {
  return ms / SPIN.speed;
}

/** The coast: a speed ramp over the first `accelShare`, then exponential friction to the end. 0 to 1. */
export function coast(u: number): number {
  const r = SPIN.accelShare;
  const w = u < r ? (u * u) / (2 * r) : u - r / 2;
  const wn = w / (1 - r / 2);
  const k = SPIN.friction;
  return (1 - Math.exp(-k * wn)) / (1 - Math.exp(-k));
}

/** The record's travel: out past the rest point by the overshoot, then back to 1. */
export function slideCurve(t: number): number {
  const o = 1 + SPIN.slideOvershoot;
  if (t < SLIDE_OUT_SHARE) return o * easeOutCubic(t / SLIDE_OUT_SHARE);
  return (
    o + (1 - o) * easeInOutSine((t - SLIDE_OUT_SHARE) / (1 - SLIDE_OUT_SHARE))
  );
}

/** How far the landed sleeve sinks during the slide: nothing until the record turns back, then a dip. */
export function settleDrop(t: number): number {
  if (t <= SLIDE_OUT_SHARE) return 0;
  return (
    SPIN.settleDropPx *
    Math.sin((Math.PI * (t - SLIDE_OUT_SHARE)) / (1 - SLIDE_OUT_SHARE))
  );
}

/** The motion blur for a shelf speed in sleeves per second. */
export function blurFor(speed: number): number {
  return Math.min(SPIN.maxBlur, speed * SPIN.blurPerSpeed);
}

/** Where one sleeve sits and how it reads. */
export interface SleevePose {
  x: number;
  y: number;
  z: number;
  rotation: number;
  /** The card-coloured veil over the sleeve, 0 to 1. */
  veil: number;
  opacity: number;
  /** The sleeve nearest the centre, which takes the lifted shadow. */
  front: boolean;
}

/**
 * The pose of sleeve `i` with the shelf at `p`. `target` is the pick's index; `f` (0 to 1) is how far the
 * neighbours have stepped aside for it. `size` is the sleeve's side in px; `drop` sinks the pick;
 * `stretch` widens the far steps on a wide stage.
 */
export function sleevePose(
  i: number,
  p: number,
  target: number,
  f: number,
  size: number,
  drop = 0,
  stretch = 1,
): SleevePose {
  const d = i - p;
  const s = Math.sign(d);
  const a = Math.abs(d);
  const near = Math.min(a, 1);
  const far = Math.max(a - 1, 0);
  let x = s * (near * SPIN.step1 + far * SPIN.step2 * stretch) * size;
  let y = 0;
  // Depth reads as a veil of the card colour over the far sleeves; it deepens once they step aside.
  let veil = Math.min(SPIN.depthVeilMax, a * SPIN.depthVeil);
  if (i === target) {
    x -= SPIN.shift * size * f;
    y = drop;
  } else {
    x += s * SPIN.spread * f;
    veil += (1 - veil) * SPIN.asideVeil * f;
  }
  return {
    x,
    y,
    z: -(near * SPIN.depth + far * SPIN.depth * FAR_DEPTH),
    rotation: -s * near * SPIN.angle,
    veil,
    opacity: a < FADE_FROM ? 1 : Math.max(0, 1 - (a - FADE_FROM) / FADE_SPAN),
    front: a < 0.5,
  };
}

/** The record's offset out of its sleeve and its turn in degrees, for a slide `out` (0 in, 1 at rest). */
export function recordPose(
  out: number,
  size: number,
): { dx: number; turn: number } {
  const diameter = size * RECORD_SCALE;
  const dx = out * SPIN.slideOut * diameter;
  return { dx, turn: (dx / (Math.PI * diameter)) * 360 * SPIN.roll };
}

/** The landed pick lifted for a play, `t` 0 to 1: its scale, its record's extra slide and turn, and the neighbours' opacity. */
export function liftPose(t: number): { scale: number; slide: number; turn: number; others: number } {
  const e = easeOutCubic(t);
  return {
    scale: 1 + SPIN.liftGrow * e,
    slide: SPIN.liftSlide * e,
    turn: SPIN.liftTurn * e,
    others: 1 - easeOutQuad(t),
  };
}

/** One step of a run. */
export type SpinPhase =
  | "return"
  | "windup"
  | "coast"
  | "settle"
  | "spread"
  | "slide"
  | "fadeOut"
  | "fadeIn";

/**
 * The phases a spin runs. Reduced motion crossfades to the pick and never moves the shelf. Otherwise a
 * record already out slips back in first, then the shelf winds up, coasts, settles and the pick lands.
 */
export function spinPlan(reduced: boolean, recordOut: boolean): SpinPhase[] {
  if (reduced) return ["fadeOut", "fadeIn"];
  return [
    ...(recordOut ? (["return"] as const) : []),
    "windup",
    "coast",
    "settle",
    "spread",
    "slide",
  ];
}
