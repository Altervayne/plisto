/*
 * `hash` and `noise` of the paint box with the lattice values kept: the blade reads the same few thousand points
 * millions of times. The results are the same to the bit.
 */

// -- Local Imports --
import { hash, lerp } from "../shared/paint";

// The lattice points kept; one outside is computed each time.
const XS = 256;
const YS = 2048;

export function createLattice() {
  const kept = new Float64Array(XS * YS).fill(-1);
  // `x` and `y` are whole numbers.
  const cached = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= XS || y >= YS) return hash(x, y);
    const i = y * XS + x;
    const v = kept[i];
    return v >= 0 ? v : (kept[i] = hash(x, y));
  };
  const noise = (x: number, y = 0) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    return lerp(lerp(cached(xi, yi), cached(xi + 1, yi), u), lerp(cached(xi, yi + 1), cached(xi + 1, yi + 1), u), v);
  };
  return { hash: cached, noise };
}
