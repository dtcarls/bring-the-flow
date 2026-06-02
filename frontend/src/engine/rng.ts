import seedrandom from "seedrandom";

export type RNG = () => number;

export function makeRng(seed: number | string): RNG {
  return seedrandom(String(seed)) as RNG;
}

export function pickWeighted<T>(rng: RNG, items: T[], weights: number[]): T {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r <= 0) return items[i];
  }
  return items[items.length - 1];
}

/** Like pickWeighted but returns the chosen index instead of the value. */
export function pickWeightedIdx(rng: RNG, weights: number[]): number {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = rng() * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r <= 0) return i;
  }
  return weights.length - 1;
}
