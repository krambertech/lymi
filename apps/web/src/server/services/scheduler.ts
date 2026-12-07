import { STANDARD_PROFILE, DESIRED_RETENTION, type SchedulingProfile } from "@lymi/core";
import { and, asc, eq, isNull, sql } from "@lymi/core/db";
import { default_w } from "ts-fsrs";
import { type Db, schema } from "../db";
import { log } from "../log";
import type { Fitter } from "../scheduler/fsrs-rs";
import {
  fitItems,
  type GradeHistory,
  holdoutSplit,
  logLoss,
  MIN_TARGETS,
  targetsOf,
  utcDay,
  weightsFrom,
} from "../scheduler/history";

export const FIT_TRIGGERS = ["import", "monthly", "doubled"] as const;
export type FitTrigger = (typeof FIT_TRIGGERS)[number];

export interface FitRunParams {
  userId: string;
  trigger: FitTrigger;
}

export type FitResult =
  | { outcome: "too_little_history"; reviews: number; targets: number }
  | { outcome: "kept"; reviews: number; change: number }
  | { outcome: "adopted"; reviews: number; change: number; weights: number[] };

const PAGE = 5000;
const DAY_MS = 86_400_000;
export const REFIT_AFTER_MS = 30 * DAY_MS;
export const QUEUE_STALE_MS = 6 * 3_600_000;
const QUEUE_PER_RUN = 50;
const LOSS_PRECISION = 1000;

function grown<T extends Uint8Array | Uint32Array | Float64Array>(array: T, size: number): T {
  if (size <= array.length) return array;
  const next = new (array.constructor as new (length: number) => T)(
    Math.max(size, array.length * 2),
  );
  next.set(array);
  return next;
}

export async function readGradeHistory(db: Db, userId: string): Promise<GradeHistory> {
  const states = new Map<string, number>();
  let stateOf = new Uint32Array(PAGE);
  let ratings = new Uint8Array(PAGE);
  let at = new Float64Array(PAGE);
  let aided = new Uint8Array(PAGE);
  let n = 0;
  let after: { at: number; id: string } | null = null;
  for (;;) {
    const rows = await db
      .select({
        id: schema.reviews.id,
        cardStateId: schema.reviews.cardStateId,
        rating: schema.reviews.rating,
        reviewedAt: schema.reviews.reviewedAt,
        aid: schema.reviews.aid,
      })
      .from(schema.reviews)
      .leftJoin(schema.reviewUndos, eq(schema.reviewUndos.reviewId, schema.reviews.id))
      .where(
        and(
          eq(schema.reviews.userId, userId),
          isNull(schema.reviewUndos.reviewId),
          after
            ? sql`(${schema.reviews.reviewedAt}, ${schema.reviews.id}) > (${after.at}, ${after.id})`
            : undefined,
        ),
      )
      .orderBy(asc(schema.reviews.reviewedAt), asc(schema.reviews.id))
      .limit(PAGE);
    const size = n + rows.length;
    stateOf = grown(stateOf, size);
    ratings = grown(ratings, size);
    at = grown(at, size);
    aided = grown(aided, size);
    for (const row of rows) {
      if (row.rating < 1 || row.rating > 4) continue;
      let state = states.get(row.cardStateId);
      if (state === undefined) {
        state = states.size;
        states.set(row.cardStateId, state);
      }
      stateOf[n] = state;
      ratings[n] = row.rating;
      at[n] = row.reviewedAt.getTime();
      aided[n] = row.aid ? 1 : 0;
      n++;
    }
    const last = rows.at(-1);
    if (!last || rows.length < PAGE) break;
    after = { at: last.reviewedAt.getTime(), id: last.id };
  }
  states.clear();
  return groupByState({ stateOf, ratings, at, aided, n });
}

function groupByState(read: {
  stateOf: Uint32Array;
  ratings: Uint8Array;
  at: Float64Array;
  aided: Uint8Array;
  n: number;
}): GradeHistory {
  let cards = 0;
  for (let i = 0; i < read.n; i++) cards = Math.max(cards, (read.stateOf[i] as number) + 1);
  const lengths = new Uint32Array(cards);
  for (let i = 0; i < read.n; i++) lengths[read.stateOf[i] as number]!++;
  const offsets = new Uint32Array(cards);
  for (let c = 1; c < cards; c++)
    offsets[c] = (offsets[c - 1] as number) + (lengths[c - 1] as number);
  const history: GradeHistory = {
    ratings: new Uint8Array(read.n),
    days: new Int32Array(read.n),
    at: new Float64Array(read.n),
    aided: new Uint8Array(read.n),
    lengths,
  };
  for (let i = 0; i < read.n; i++) {
    const state = read.stateOf[i] as number;
    const k = offsets[state]!++;
    const ms = read.at[i] as number;
    history.ratings[k] = read.ratings[i] as number;
    history.at[k] = ms;
    history.days[k] = utcDay(ms);
    history.aided[k] = read.aided[i] as number;
  }
  return history;
}

function rounded(change: number) {
  return Math.round(change * LOSS_PRECISION) / LOSS_PRECISION || 0;
}

export async function fitWeights(
  history: GradeHistory,
  current: readonly number[] | null,
  candidates: readonly (readonly number[])[],
  fitter: Fitter,
): Promise<FitResult> {
  const reviews = history.ratings.length;
  const targets = targetsOf(history);
  if (targets.length < MIN_TARGETS)
    return { outcome: "too_little_history", reviews, targets: targets.length };
  const { train, test } = holdoutSplit(targets);
  const fitted = weightsFrom(await fitter(fitItems(history, train)));
  const standing = logLoss(current ?? default_w, history, test);
  let best: { weights: readonly number[]; loss: number; refit: boolean } | null = null;
  for (const [weights, refit] of [
    ...(fitted ? [[fitted, true] as const] : []),
    ...candidates.map((weights) => [weights, false] as const),
  ]) {
    const loss = logLoss(weights, history, test);
    if (Number.isFinite(loss) && (!best || loss < best.loss)) best = { weights, loss, refit };
  }
  if (!best) throw new Error("fit_produced_no_weights");
  const change = rounded(best.loss - standing);
  if (!(change < 0)) return { outcome: "kept", reviews, change };
  const weights = best.refit
    ? weightsFrom(await fitter(fitItems(history, targets)))
    : weightsFrom(best.weights);
  if (!weights) throw new Error("fit_produced_no_weights");
  return { outcome: "adopted", reviews, change, weights };
}

export function fittedEvent(result: FitResult | { outcome: "failed" }, trigger: FitTrigger) {
  return {
    name: "schedule_fitted" as const,
    outcome: result.outcome,
    trigger,
    ...("reviews" in result ? { reviews: reviewBucket(result.reviews) } : {}),
    ...("change" in result ? { log_loss_change: result.change } : {}),
  };
}

export interface FitInputs {
  tuned: boolean;
  current: number[] | null;
  candidates: number[][];
}

export async function fitInputs(db: Db, userId: string): Promise<FitInputs> {
  const [row] = await db
    .select({
      tuned: schema.userSettings.tunedSchedule,
      weights: schema.learnerSchedulers.weights,
      candidates: schema.learnerSchedulers.candidates,
    })
    .from(schema.user)
    .leftJoin(schema.userSettings, eq(schema.userSettings.userId, schema.user.id))
    .leftJoin(schema.learnerSchedulers, eq(schema.learnerSchedulers.userId, schema.user.id))
    .where(eq(schema.user.id, userId));
  return {
    tuned: row ? row.tuned !== false : false,
    current: weightsFrom(row?.weights) ?? null,
    candidates: (row?.candidates ?? [])
      .map((raw) => weightsFrom(raw))
      .filter((weights): weights is number[] => weights !== null),
  };
}

function progress(result: FitResult | { outcome: "failed"; reviews: number }) {
  if (result.outcome === "too_little_history")
    return { retryAtReviews: result.reviews + MIN_TARGETS - result.targets };
  if (result.outcome === "failed")
    return { retryAtReviews: Math.max(MIN_TARGETS, result.reviews) * 2 };
  return { fittedReviews: result.reviews, retryAtReviews: null };
}

export async function countedReviews(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ reviews: sql<number>`count(*)` })
    .from(schema.reviews)
    .where(eq(schema.reviews.userId, userId));
  return row?.reviews ?? 0;
}

export async function recordFit(
  db: Db,
  userId: string,
  result: FitResult | { outcome: "failed"; reviews: number } | { outcome: "off" },
  inputsAt: Date,
  at: Date = inputsAt,
) {
  if (result.outcome === "off") {
    await db
      .update(schema.learnerSchedulers)
      .set({ queuedAt: null, updatedAt: at })
      .where(eq(schema.learnerSchedulers.userId, userId));
    return;
  }
  const scored = result.outcome === "adopted" || result.outcome === "kept";
  const importedLater = sql`${schema.learnerSchedulers.importedAt} > ${inputsAt.getTime()}`;
  const set = {
    queuedAt: null,
    fittedAt: inputsAt,
    updatedAt: at,
    ...progress(result),
    ...(scored
      ? {
          candidates: sql`case when ${importedLater} then ${schema.learnerSchedulers.candidates} else null end`,
        }
      : {}),
    ...(result.outcome === "adopted" ? { weights: result.weights, adoptedAt: at } : {}),
  };
  await db
    .insert(schema.learnerSchedulers)
    .values({ userId, ...set, ...(scored ? { candidates: null } : {}) })
    .onConflictDoUpdate({ target: schema.learnerSchedulers.userId, set });
}

export async function tunedWeights(db: Db, userId: string): Promise<number[] | null> {
  const [row] = await db
    .select({ weights: schema.learnerSchedulers.weights, tuned: schema.userSettings.tunedSchedule })
    .from(schema.learnerSchedulers)
    .leftJoin(schema.userSettings, eq(schema.userSettings.userId, schema.learnerSchedulers.userId))
    .where(eq(schema.learnerSchedulers.userId, userId));
  if (!row || row.tuned === false) return null;
  return weightsFrom(row.weights);
}

const COUNTED_REVIEWS = 2000;

export async function reviewsUntilTuned(db: Db, userId: string): Promise<number> {
  const [row] = await db
    .select({ weights: schema.learnerSchedulers.weights })
    .from(schema.learnerSchedulers)
    .where(eq(schema.learnerSchedulers.userId, userId));
  if (weightsFrom(row?.weights)) return 0;
  const counted = await db.get<{ targets: number }>(sql`
    select count(*) as targets from (
      select aid, reviewed_at,
        lag(reviewed_at) over (partition by card_state_id order by reviewed_at, id) as previous
      from (
        select r.id, r.card_state_id, r.reviewed_at, r.aid from reviews r
        where r.user_id = ${userId}
          and not exists (select 1 from review_undos u where u.review_id = r.id)
        order by r.reviewed_at desc, r.id desc
        limit ${COUNTED_REVIEWS}
      )
    )
    where previous is not null and aid is null
      and reviewed_at / ${sql.raw(String(DAY_MS))} - previous / ${sql.raw(String(DAY_MS))} >= 1`);
  return Math.max(0, MIN_TARGETS - (counted?.targets ?? 0));
}

export function profileFor(retention: number, weights: number[] | null): SchedulingProfile {
  if (weights) return { retention, weights };
  return retention === DESIRED_RETENTION ? STANDARD_PROFILE : { retention };
}

export async function learnerProfile(db: Db, userId: string): Promise<SchedulingProfile> {
  const [row] = await db
    .select({
      retention: schema.userSettings.recallLevel,
      tuned: schema.userSettings.tunedSchedule,
      weights: schema.learnerSchedulers.weights,
    })
    .from(schema.user)
    .leftJoin(schema.userSettings, eq(schema.userSettings.userId, schema.user.id))
    .leftJoin(schema.learnerSchedulers, eq(schema.learnerSchedulers.userId, schema.user.id))
    .where(eq(schema.user.id, userId));
  const weights = row?.tuned === false ? null : weightsFrom(row?.weights);
  return profileFor(row?.retention ?? DESIRED_RETENTION, weights);
}

export function noteImportedLog(db: Db, userId: string, candidates: number[][], at: Date) {
  const set = {
    importedAt: at,
    updatedAt: at,
    ...(candidates.length > 0 ? { candidates } : {}),
  };
  return db
    .insert(schema.learnerSchedulers)
    .values({ userId, ...set })
    .onConflictDoUpdate({ target: schema.learnerSchedulers.userId, set });
}

export interface FitQueue {
  create(options: { params: FitRunParams }): Promise<unknown>;
}

export interface DueFit {
  userId: string;
  trigger: FitTrigger;
}

export function dueTrigger(
  row: {
    reviews: number;
    fittedAt: Date | null;
    fittedReviews: number;
    retryAtReviews: number | null;
  },
  at: Date,
): FitTrigger | null {
  if (row.reviews < MIN_TARGETS) return null;
  const doubling = row.retryAtReviews ?? Math.max(MIN_TARGETS, row.fittedReviews * 2);
  if (row.reviews >= doubling) return "doubled";
  if (
    row.fittedAt &&
    row.fittedAt.getTime() <= at.getTime() - REFIT_AFTER_MS &&
    row.reviews > row.fittedReviews
  )
    return "monthly";
  return null;
}

const tunedOn = sql`coalesce((select ${schema.userSettings.tunedSchedule} from ${schema.userSettings} where ${schema.userSettings.userId} = ${schema.learnerSchedulers.userId}), 1) = 1`;

export async function dueFits(db: Db, at: Date, sweep: boolean): Promise<DueFit[]> {
  const stale = new Date(at.getTime() - QUEUE_STALE_MS);
  const notQueued = sql`(${schema.learnerSchedulers.queuedAt} is null or ${schema.learnerSchedulers.queuedAt} < ${stale.getTime()})`;
  const imported = await db
    .select({ userId: schema.learnerSchedulers.userId })
    .from(schema.learnerSchedulers)
    .where(
      and(
        sql`${schema.learnerSchedulers.importedAt} is not null`,
        sql`(${schema.learnerSchedulers.fittedAt} is null or ${schema.learnerSchedulers.importedAt} > ${schema.learnerSchedulers.fittedAt})`,
        notQueued,
        tunedOn,
      ),
    )
    .limit(QUEUE_PER_RUN);
  const due: DueFit[] = imported.map(({ userId }) => ({ userId, trigger: "import" }));
  if (!sweep || due.length >= QUEUE_PER_RUN) return due;
  const since = at.getTime() - 2 * DAY_MS;
  const active = await db.all<{
    userId: string;
    reviews: number;
    fittedAt: number | null;
    fittedReviews: number | null;
    retryAtReviews: number | null;
  }>(sql`
    select o.user_id as userId,
      (select count(*) from reviews r where r.user_id = o.user_id) as reviews,
      s.fitted_at as fittedAt,
      s.fitted_reviews as fittedReviews,
      s.retry_at_reviews as retryAtReviews
    from learner_openings o
    left join learner_schedulers s on s.user_id = o.user_id
    left join user_settings us on us.user_id = o.user_id
    where o.opened_at >= ${since}
      and coalesce(us.tuned_schedule, 1) = 1
      and (s.queued_at is null or s.queued_at < ${stale.getTime()})
  `);
  const seen = new Set(due.map((d) => d.userId));
  for (const row of active) {
    if (due.length >= QUEUE_PER_RUN) break;
    if (seen.has(row.userId)) continue;
    const trigger = dueTrigger(
      {
        reviews: row.reviews,
        fittedAt: row.fittedAt === null ? null : new Date(row.fittedAt),
        fittedReviews: row.fittedReviews ?? 0,
        retryAtReviews: row.retryAtReviews,
      },
      at,
    );
    if (trigger) due.push({ userId: row.userId, trigger });
  }
  return due;
}

export async function queueScheduleFits(
  db: Db,
  queue: FitQueue,
  at: Date,
  options: { sweep: boolean },
): Promise<{ queued: number; failed: number }> {
  const stale = new Date(at.getTime() - QUEUE_STALE_MS);
  let queued = 0;
  let failed = 0;
  for (const fit of await dueFits(db, at, options.sweep)) {
    const claimed = await db
      .insert(schema.learnerSchedulers)
      .values({ userId: fit.userId, queuedAt: at, updatedAt: at })
      .onConflictDoUpdate({
        target: schema.learnerSchedulers.userId,
        set: { queuedAt: at, updatedAt: at },
        setWhere: sql`${schema.learnerSchedulers.queuedAt} is null or ${schema.learnerSchedulers.queuedAt} < ${stale.getTime()}`,
      })
      .returning({ userId: schema.learnerSchedulers.userId });
    if (!claimed.length) continue;
    try {
      await queue.create({ params: { userId: fit.userId, trigger: fit.trigger } });
      queued++;
    } catch (error) {
      log.warn("schedule_fit_not_queued", { error });
      failed++;
      await db
        .update(schema.learnerSchedulers)
        .set({ queuedAt: null })
        .where(
          and(
            eq(schema.learnerSchedulers.userId, fit.userId),
            eq(schema.learnerSchedulers.queuedAt, at),
          ),
        );
    }
  }
  return { queued, failed };
}

export function reviewBucket(reviews: number) {
  if (reviews < MIN_TARGETS) return "0-63" as const;
  if (reviews < 500) return "64-499" as const;
  if (reviews < 2000) return "500-1999" as const;
  if (reviews < 10_000) return "2000-9999" as const;
  return "10000+" as const;
}
