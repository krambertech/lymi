import {
  createEmptyCard,
  dateDiffInDays,
  type Card as FsrsCard,
  Rating as FsrsRating,
  type FSRS,
  fsrs,
  type Grade,
  generatorParameters,
  State,
} from "ts-fsrs";
import type { Rating } from "./types";

export type { FsrsCard };
export { State };

export const LEARNING_STEPS = ["10m"] as const;

export const DESIRED_RETENTION = 0.9;

export const RECALL_LEVELS = [0.85, 0.9, 0.95] as const;

export interface SchedulingProfile {
  retention: number;
  weights?: readonly number[] | undefined;
}

export const STANDARD_PROFILE: SchedulingProfile = Object.freeze({ retention: DESIRED_RETENTION });

export function schedulerParameters(profile: SchedulingProfile = STANDARD_PROFILE, fuzz = true) {
  return generatorParameters({
    request_retention: profile.retention,
    enable_fuzz: fuzz,
    learning_steps: LEARNING_STEPS,
    relearning_steps: LEARNING_STEPS,
    ...(profile.weights ? { w: [...profile.weights] } : {}),
  });
}

export const SCHEDULER_PARAMETERS = Object.freeze(schedulerParameters());

const SCHEDULERS_KEPT = 32;
const schedulers = new Map<string, FSRS>();

export function schedulerFor(profile: SchedulingProfile = STANDARD_PROFILE, fuzz = true): FSRS {
  const key = `${fuzz ? "f" : "x"}${profile.retention}:${profile.weights?.join(",") ?? ""}`;
  const kept = schedulers.get(key);
  if (kept) {
    schedulers.delete(key);
    schedulers.set(key, kept);
    return kept;
  }
  const made = fsrs(schedulerParameters(profile, fuzz));
  schedulers.set(key, made);
  if (schedulers.size > SCHEDULERS_KEPT) {
    const oldest = schedulers.keys().next().value;
    if (oldest !== undefined) schedulers.delete(oldest);
  }
  return made;
}

const RATING_MAP: Record<Rating, Grade> = {
  1: FsrsRating.Again,
  2: FsrsRating.Hard,
  3: FsrsRating.Good,
  4: FsrsRating.Easy,
};

export function emptyState(now: Date = new Date()): FsrsCard {
  return createEmptyCard(now);
}

export interface ScheduleResult {
  card: FsrsCard;
  log: {
    rating: Rating;
    state: State;
    due: Date;
    elapsedDays: number;
    scheduledDays: number;
    review: Date;
  };
}

export function schedule(
  state: FsrsCard,
  rating: Rating,
  now: Date = new Date(),
  profile: SchedulingProfile = STANDARD_PROFILE,
): ScheduleResult {
  const { card, log } = schedulerFor(profile).next(state, now, RATING_MAP[rating]);
  return {
    card,
    log: {
      rating,
      state: log.state,
      due: log.due,
      elapsedDays: log.elapsed_days,
      scheduledDays: log.scheduled_days,
      review: log.review,
    },
  };
}

export function preview(
  state: FsrsCard,
  now: Date = new Date(),
  profile: SchedulingProfile = STANDARD_PROFILE,
): Record<Rating, Date> {
  const at = state.last_review && state.last_review > now ? state.last_review : now;
  const all = schedulerFor(profile).repeat(state, at);
  return {
    1: all[FsrsRating.Again].card.due,
    2: all[FsrsRating.Hard].card.due,
    3: all[FsrsRating.Good].card.due,
    4: all[FsrsRating.Easy].card.due,
  };
}

export type IntervalUnit = "minute" | "hour" | "day" | "month" | "year";
export type Interval = { value: number; unit: IntervalUnit };

export function interval(from: Date, to: Date): Interval {
  const ms = Math.max(0, to.getTime() - from.getTime());
  const min = Math.round(ms / 60_000);
  if (min < 60) return { value: Math.max(1, min), unit: "minute" };
  const hours = Math.round(min / 60);
  if (hours < 24) return { value: hours, unit: "hour" };
  const days = Math.round(hours / 24);
  if (days < 30) return { value: days, unit: "day" };
  const months = Math.round(days / 30);
  if (months < 12) return { value: months, unit: "month" };
  return { value: Math.round(days / 365), unit: "year" };
}

export function retrievability(
  state: FsrsCard,
  now: Date = new Date(),
  profile: SchedulingProfile = STANDARD_PROFILE,
): number {
  if (state.state === State.New || !state.last_review) return 0;
  return schedulerFor(profile).get_retrievability(state, now, false);
}

export const RETRIEVABILITY_BAND = 5;

export function retrievabilityBand(
  state: FsrsCard,
  now: Date = new Date(),
  profile: SchedulingProfile = STANDARD_PROFILE,
): number | null {
  if (state.state === State.New || !state.last_review) return null;
  const days = Math.max(0, dateDiffInDays(state.last_review, now));
  const r = schedulerFor(profile).forgetting_curve(days, state.stability);
  if (!Number.isFinite(r)) return null;
  const percent = Math.min(99, Math.max(0, Math.floor(r * 100 + 1e-9)));
  return percent - (percent % RETRIEVABILITY_BAND);
}

export function serializeState(card: FsrsCard): string {
  return JSON.stringify(card);
}

export function deserializeState(json: string): FsrsCard {
  const raw = JSON.parse(json) as Record<string, unknown>;
  const card = { ...(raw as unknown as FsrsCard), due: new Date(raw.due as string) };
  if (raw.last_review) card.last_review = new Date(raw.last_review as string);
  else delete (card as Partial<FsrsCard>).last_review;
  card.learning_steps = Math.min(card.learning_steps, LEARNING_STEPS.length - 1);
  return card;
}

export function readFsrs(state: { fsrs: string } | null): FsrsCard | null {
  if (!state) return null;
  try {
    const card = deserializeState(state.fsrs);
    return typeof card.stability === "number" ? card : null;
  } catch {
    return null;
  }
}
