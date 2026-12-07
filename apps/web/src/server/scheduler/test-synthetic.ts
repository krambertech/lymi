import { LEARNING_STEPS } from "@lymi/core";
import { default_w, type FSRSState, fsrs, generatorParameters } from "ts-fsrs";
import type { GradeHistory } from "./history";

const DAY_MS = 86_400_000;

export const FORGETFUL_WEIGHTS: readonly number[] = (() => {
  const w = [...default_w];
  Object.assign(w, { 0: 0.12, 1: 0.9, 2: 1.8, 3: 12, 8: 1.1, 11: 2.4, 20: 0.3 });
  return w;
})();

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface SyntheticReview {
  card: number;
  rating: number;
  at: number;
  aided: boolean;
}

export function syntheticReviews(options: {
  reviews: number;
  weights?: readonly number[];
  seed?: number;
  start?: number;
  hinted?: number;
}): SyntheticReview[] {
  const rand = random(options.seed ?? 42);
  const truth = fsrs(
    generatorParameters({
      w: [...(options.weights ?? FORGETFUL_WEIGHTS)],
      enable_fuzz: false,
      enable_short_term: true,
      relearning_steps: LEARNING_STEPS,
    }),
  );
  const start = options.start ?? Date.UTC(2025, 0, 1, 9);
  const out: SyntheticReview[] = [];
  for (let card = 0; out.length < options.reviews; card++) {
    const length = 3 + Math.floor(rand() * 12);
    let state: FSRSState | null = null;
    let at = start + Math.floor(card / 15) * DAY_MS + Math.floor(rand() * 8 * 3_600_000);
    let elapsed = 0;
    for (let k = 0; k < length && out.length < options.reviews; k++) {
      let rating: number;
      if (state === null) {
        const u = rand();
        rating = u < 0.25 ? 1 : u < 0.4 ? 2 : u < 0.9 ? 3 : 4;
      } else if (rand() >= truth.forgetting_curve(elapsed, state.stability)) rating = 1;
      else {
        const u = rand();
        rating = u < 0.12 ? 2 : u < 0.92 ? 3 : 4;
      }
      const aided = state !== null && rand() < (options.hinted ?? 0.05);
      out.push({ card, rating, at, aided });
      state = truth.next_state(state, elapsed, rating);
      const relearn = rating === 1 && rand() < 0.5;
      elapsed = relearn
        ? 0
        : Math.max(1, truth.next_interval(state.stability, elapsed) + Math.floor(rand() * 3) - 1);
      at += relearn ? 10 * 60_000 : elapsed * DAY_MS;
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

export function historyOf(reviews: readonly SyntheticReview[]): GradeHistory {
  const byCard = new Map<number, SyntheticReview[]>();
  for (const review of reviews) {
    const list = byCard.get(review.card);
    if (list) list.push(review);
    else byCard.set(review.card, [review]);
  }
  const n = reviews.length;
  const history: GradeHistory = {
    ratings: new Uint8Array(n),
    days: new Int32Array(n),
    at: new Float64Array(n),
    aided: new Uint8Array(n),
    lengths: new Uint32Array(byCard.size),
  };
  let i = 0;
  [...byCard.values()].forEach((list, card) => {
    history.lengths[card] = list.length;
    for (const review of list) {
      history.ratings[i] = review.rating;
      history.days[i] = Math.floor(review.at / DAY_MS);
      history.at[i] = review.at;
      history.aided[i] = review.aided ? 1 : 0;
      i++;
    }
  });
  return history;
}
