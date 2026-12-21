/*
 * A bitonic sorting network of the kind whose comparators all point the same way: each merge opens by folding two
 * sorted halves onto each other (lane j against lane 2p-1-j), then halves its span down to neighbours. After the
 * fold the two halves never touch again, so a layout may part them. Lane 0 is the top, and the network leaves the
 * largest key on the last lane.
 */

export interface Comparator {
  a: number;
  b: number;
  // Its column inside the step: comparators whose spans overlap sit side by side, as printed networks draw them.
  col: number;
}

export interface Step {
  // The merge this step belongs to, 0-based; merge m joins runs of 2^m lanes.
  merge: number;
  // The lanes of one block of the step.
  block: number;
  cols: number;
  comps: Comparator[];
}

/** The steps of the network for n lanes, n a power of two. */
export function bitonic(n: number): Step[] {
  const steps: Step[] = [];
  let merge = 0;
  for (let p = 1; p < n; p *= 2) {
    const fold: Comparator[] = [];
    for (let o = 0; o < n; o += 2 * p) for (let j = 0; j < p; j++) fold.push({ a: o + j, b: o + 2 * p - 1 - j, col: j });
    steps.push({ merge, block: 2 * p, cols: p, comps: fold });
    for (let d = p / 2; d >= 1; d /= 2) {
      const comps: Comparator[] = [];
      for (let o = 0; o < n; o += 2 * d) for (let j = 0; j < d; j++) comps.push({ a: o + j, b: o + j + d, col: j });
      steps.push({ merge, block: 2 * d, cols: d, comps });
    }
    merge++;
  }
  return steps;
}

/**
 * Runs keys through the network. `lanes[i]` is the index of the value on lane i, reordered in place; `onSwap` hears
 * every exchange as (step, comparator, value leaving the upper lane, value leaving the lower lane).
 */
export function run(
  steps: readonly Step[],
  keys: ArrayLike<number>,
  lanes: Int32Array,
  onSwap?: (step: number, comp: number, down: number, up: number) => void,
) {
  for (let s = 0; s < steps.length; s++) {
    const { comps } = steps[s];
    for (let c = 0; c < comps.length; c++) {
      const { a, b } = comps[c];
      const va = lanes[a];
      const vb = lanes[b];
      if (keys[va] <= keys[vb]) continue;
      lanes[a] = vb;
      lanes[b] = va;
      onSwap?.(s, c, va, vb);
    }
  }
}
