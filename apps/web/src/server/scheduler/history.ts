import { LEARNING_STEPS } from "@lymi/core";
import { type FSRSState, fsrs, generatorParameters, migrateParameters } from "ts-fsrs";

const DAY_MS = 86_400_000;

export const FSRS6_WEIGHTS = 21;

export const MIN_TARGETS = 64;

export const HOLDOUT_SHARE = 0.2;

export interface GradeHistory {
  ratings: Uint8Array;
  days: Int32Array;
  at: Float64Array;
  aided: Uint8Array;
  lengths: Uint32Array;
}

export interface FitItems {
  ratings: Uint32Array;
  deltaTs: Uint32Array;
  lengths: Uint32Array;
}

export function utcDay(ms: number): number {
  return Math.floor(ms / DAY_MS);
}

export function reviewCount(history: GradeHistory): number {
  return history.ratings.length;
}

export function targetsOf(history: GradeHistory): Uint32Array {
  const found: number[] = [];
  let start = 0;
  for (const length of history.lengths) {
    for (let k = start + 1; k < start + length; k++) {
      const days = (history.days[k] as number) - (history.days[k - 1] as number);
      if (days >= 1 && history.aided[k] === 0) found.push(k);
    }
    start += length;
  }
  const targets = Uint32Array.from(found);
  return targets.sort((a, b) => (history.at[a] as number) - (history.at[b] as number) || a - b);
}

export function holdoutSplit(targets: Uint32Array): { train: Uint32Array; test: Uint32Array } {
  const cut = Math.floor(targets.length * (1 - HOLDOUT_SHARE));
  return { train: targets.slice(0, cut), test: targets.slice(cut) };
}

function cardStarts(history: GradeHistory): Uint32Array {
  const starts = new Uint32Array(history.ratings.length);
  let start = 0;
  for (const length of history.lengths) {
    starts.fill(start, start, start + length);
    start += length;
  }
  return starts;
}

export function fitItems(history: GradeHistory, targets: Uint32Array): FitItems {
  const starts = cardStarts(history);
  let total = 0;
  for (const k of targets) total += k - (starts[k] as number) + 1;
  const ratings = new Uint32Array(total);
  const deltaTs = new Uint32Array(total);
  const lengths = new Uint32Array(targets.length);
  let at = 0;
  targets.forEach((k, item) => {
    const start = starts[k] as number;
    lengths[item] = k - start + 1;
    for (let j = start; j <= k; j++) {
      ratings[at] = history.ratings[j] as number;
      deltaTs[at] = j === start ? 0 : (history.days[j] as number) - (history.days[j - 1] as number);
      at++;
    }
  });
  return { ratings, deltaTs, lengths };
}

const EPSILON = 1e-6;

export function logLoss(weights: readonly number[], history: GradeHistory, targets: Uint32Array) {
  if (targets.length === 0) return Number.NaN;
  const scorer = fsrs(
    generatorParameters({
      w: [...weights],
      enable_fuzz: false,
      enable_short_term: true,
      relearning_steps: LEARNING_STEPS,
    }),
  );
  const wanted = new Uint8Array(history.ratings.length);
  for (const k of targets) wanted[k] = 1;
  let sum = 0;
  let start = 0;
  for (const length of history.lengths) {
    let state: FSRSState | null = null;
    for (let k = start; k < start + length; k++) {
      const elapsed =
        k === start ? 0 : (history.days[k] as number) - (history.days[k - 1] as number);
      const rating = history.ratings[k] as number;
      if (wanted[k] === 1 && state) {
        const r = scorer.forgetting_curve(elapsed, state.stability);
        const p = Math.min(Math.max(r, EPSILON), 1 - EPSILON);
        sum += rating > 1 ? -Math.log(p) : -Math.log(1 - p);
      }
      state = scorer.next_state(state, elapsed, rating);
    }
    start += length;
  }
  return sum / targets.length;
}

export function weightsFrom(raw: ArrayLike<number> | null | undefined): number[] | null {
  if (!raw || ![17, 19, 21].includes(raw.length)) return null;
  const values = Array.from(raw);
  if (!values.every(Number.isFinite)) return null;
  const migrated = migrateParameters(values, LEARNING_STEPS.length, true);
  if (migrated.length !== FSRS6_WEIGHTS) return null;
  return migrated.map((w) => Math.round(w * 10_000) / 10_000);
}
