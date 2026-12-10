/*
 * The dust textures: specks in a 100 unit box, packed along the top edge where a standing sleeve
 * collects them, with a fibre or two. Built once per variant as SVG data URIs, so a dusty sleeve is a
 * couple of background layers rather than a node per speck. A seeded source keeps every speck in place
 * from one run to the next.
 */

/** Distinct speck patterns; a record picks one by its id. */
export const DUST_VARIANTS = 4;

/** A small seeded random source in [0, 1). */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

interface Layer {
  specks: number;
  /** Above 1, specks crowd toward the top edge. */
  crowd: number;
  /** The largest speck radius over the smallest. */
  spread: number;
  fibres: number;
}

/** The specks every dusty sleeve wears. */
const LIGHT: Layer = { specks: 55, crowd: 1.9, spread: 0.4, fibres: 1 };

/** The extra specks heavy dust adds over the light ones. */
const HEAVY: Layer = { specks: 115, crowd: 1.5, spread: 0.55, fibres: 2 };

/** One layer's SVG markup. */
export function dustSvg(seed: number, layer: Layer): string {
  const rnd = seeded(seed);
  let out = "";
  for (let i = 0; i < layer.specks; i++) {
    const x = rnd() * 100;
    const y = Math.pow(rnd(), layer.crowd) * 100;
    const r = 0.18 + rnd() * layer.spread;
    const opacity = 0.35 + rnd() * 0.5;
    out += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(2)}" fill="#f4f0e8" opacity="${opacity.toFixed(2)}"/>`;
  }
  for (let i = 0; i < layer.fibres; i++) {
    const x = 10 + rnd() * 80;
    const y = 4 + rnd() * 40;
    const d = `M${x.toFixed(1)} ${y.toFixed(1)} q ${(3 + rnd() * 4).toFixed(1)} ${(-2 + rnd() * 4).toFixed(1)} ${(7 + rnd() * 6).toFixed(1)} ${(rnd() * 3).toFixed(1)}`;
    out += `<path d="${d}" fill="none" stroke="#efe9df" stroke-width="0.25" opacity="0.6"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">${out}</svg>`;
}

const asImage = (svg: string): string => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

const build = (layer: Layer, salt: number): string[] =>
  Array.from({ length: DUST_VARIANTS }, (_, i) => asImage(dustSvg(i * 97 + salt, layer)));

/** The light speck layer of each variant, as a CSS image. */
export const LIGHT_SPECKS: readonly string[] = build(LIGHT, 13);

/** The heavy speck layer of each variant, as a CSS image. */
export const HEAVY_SPECKS: readonly string[] = build(HEAVY, 41);

/** The variant a record wears, and whether it is mirrored, so neighbours rarely match. */
export function dustVariant(albumId: number): { index: number; mirror: boolean } {
  const n = Math.abs(Math.trunc(albumId));
  return { index: n % DUST_VARIANTS, mirror: Math.floor(n / DUST_VARIANTS) % 2 === 1 };
}
