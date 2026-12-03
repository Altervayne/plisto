/*
 * The Spin box's draw, pure with an injected random source: which candidate a spin lands on, and the
 * deck of sleeves the shelf runs past on its way there.
 */

// -- Unit Imports --
import { REACH } from "./spinMotion";

/** What the draw reads of a candidate. */
export interface SpinCandidate {
  key: string;
  trackIds: readonly number[];
}

/**
 * The next pick: never the current one, and preferably nothing holding a recently played track. When
 * every other candidate holds one, they all stay in. The current pick comes back only when it is the
 * sole candidate; null when the pool is empty.
 */
export function pickSpin<T extends SpinCandidate>(
  pool: readonly T[],
  recent: ReadonlySet<number>,
  current: string | null,
  random: () => number,
): T | null {
  const others = pool.filter((item) => item.key !== current);
  if (others.length === 0) return pool[0] ?? null;
  const fresh = others.filter((item) => !item.trackIds.some((id) => recent.has(id)));
  const from = fresh.length > 0 ? fresh : others;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}

/** A copy of the pool in random order. */
function shuffled<T>(pool: readonly T[], random: () => number): T[] {
  const out = [...pool];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * The shelf for a run of `passes` sleeves: `REACH` sleeves either side of the start and of the landing,
 * the pick at `REACH + passes`. `lead` fills the first slots, so the sleeves on screen when a spin starts
 * stay put. The rest cycle through the pool shuffled, never the same item twice in a row when the pool
 * has two; an empty pool leaves them empty.
 */
export function buildDeck<T extends SpinCandidate>(
  pool: readonly T[],
  pick: T | null,
  passes: number,
  random: () => number,
  lead: readonly (T | null)[] = [],
): (T | null)[] {
  const target = REACH + passes;
  const deck: (T | null)[] = new Array<T | null>(target + REACH + 1).fill(null);
  const order = shuffled(pool, random);
  let next = 0;
  for (let i = 0; i < deck.length; i += 1) {
    if (i === target) {
      deck[i] = pick;
      continue;
    }
    if (i < lead.length && i < target) {
      deck[i] = lead[i];
      continue;
    }
    if (order.length === 0) continue;
    let item = order[next % order.length];
    next += 1;
    if (order.length > 1 && item.key === deck[i - 1]?.key) {
      item = order[next % order.length];
      next += 1;
    }
    deck[i] = item;
  }
  return deck;
}
