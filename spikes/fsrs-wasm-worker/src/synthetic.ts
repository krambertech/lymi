// A synthetic learner whose memory follows FSRS-6 with known weights, so a fit can be checked
// against the weights the grades were drawn from. Deterministic for a given seed.
import { default_w, fsrs, generatorParameters, type FSRSState } from "ts-fsrs";

// Default FSRS-6 weights with the initial stabilities, forgetting and decay moved, so a fit that
// returned the defaults would visibly miss.
export const TRUE_W: number[] = (() => {
  const w = [...default_w];
  w[0] = 0.12; // Again on a new card
  w[1] = 0.9; // Hard
  w[2] = 1.8; // Good
  w[3] = 12.0; // Easy
  w[8] = 1.4; // stability growth on success
  w[11] = 2.2; // stability after a lapse
  w[20] = 0.25; // decay
  return w;
})();

export interface Review {
  rating: number;
  deltaT: number; // whole days since the previous review, 0 on the first
  day: number; // absolute day of this review
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cards' histories, about `totalReviews` grades in all, 20 new cards a day. */
export function simulate(totalReviews: number, seed = 42): Review[][] {
  const rand = mulberry32(seed);
  const truth = fsrs(generatorParameters({ w: TRUE_W, enable_fuzz: false, enable_short_term: false }));
  const cards: Review[][] = [];
  let count = 0;
  for (let i = 0; count < totalReviews; i++) {
    const start = Math.floor(i / 20);
    const length = 3 + Math.floor(rand() * 10);
    const history: Review[] = [];
    let state: FSRSState | null = null;
    let day = start;
    let elapsed = 0;
    for (let k = 0; k < length && count < totalReviews; k++) {
      let rating: number;
      if (state === null) {
        const u = rand();
        rating = u < 0.2 ? 1 : u < 0.35 ? 2 : u < 0.9 ? 3 : 4;
      } else {
        const r = truth.forgetting_curve(elapsed, state.stability);
        if (rand() >= r) rating = 1;
        else {
          const u = rand();
          rating = u < 0.15 ? 2 : u < 0.9 ? 3 : 4;
        }
      }
      history.push({ rating, deltaT: k === 0 ? 0 : elapsed, day });
      count++;
      state = truth.next_state(state, elapsed, rating);
      // The learner comes back on the interval 90% recall asks for, give or take a few days.
      const interval = Math.max(1, truth.next_interval(state.stability, elapsed) + Math.floor(rand() * 5) - 2);
      elapsed = interval;
      day += interval;
    }
    cards.push(history);
  }
  return cards;
}

/** Every prefix of two or more grades is one training target, as fsrs-rs expects. */
export function targets(cards: Review[][]): { reviews: Review[]; day: number }[] {
  const out: { reviews: Review[]; day: number }[] = [];
  for (const history of cards) {
    for (let k = 2; k <= history.length; k++) {
      const reviews = history.slice(0, k);
      out.push({ reviews, day: reviews[k - 1]!.day });
    }
  }
  return out;
}
