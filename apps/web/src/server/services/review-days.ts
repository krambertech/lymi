import type { Break, DeviceTimezoneInput, ReviewTimezoneInput } from "@lymi/core";
import {
  type DayChange,
  daySatisfied,
  newId,
  nextOutcome,
  type StreakDay,
  summariseStreak,
} from "@lymi/core";
import { and, asc, eq, isNotNull, isNull, ne, notInArray, sql } from "@lymi/core/db";
import type { ReviewDay } from "@lymi/core/schema";
import { schema } from "../db";
import { log } from "../log";
import { track } from "./analytics";
import { audit } from "./audit";
import { notFound, type ServiceContext, ServiceError } from "./context";
import { dateFormatter, type LocalDateFormatter } from "./days";
import { drawableCount } from "./draw";
import { ensureSettings, getSettings } from "./settings";

/**
 * The daily review goal and the streak are one mechanic: a learner-local day counts when its
 * goal's attempts land, or when every eligible review was done below it. The accepted rules are
 * in docs/proposals/daily-review-goal-and-rolling-queue.md.
 */

export type Outcome = ReviewDay["outcome"];

export interface DayProgress {
  date: string;
  attempts: number;
  goal: number;
  outcome: Outcome;
}

/**
 * The zone that decides where a day begins. The first zone a client reports becomes the
 * automatic one; after that only a visible page (`reportDeviceTimezone`) or Settings moves it,
 * so an offline replay or a background tab never shifts the boundary.
 */
export async function reviewZone(ctx: ServiceContext, reported?: string | undefined) {
  const settings = await getSettings(ctx);
  if (settings.reviewTimezone) return settings.reviewTimezone;
  if (!reported || !isZone(reported)) return "UTC";
  // An integration's zone is a guess about where the learner is; it reads with it but never stores it.
  if (ctx.actor !== "user") return reported;
  await ensureSettings(ctx);
  await ctx.db
    .update(schema.userSettings)
    .set({ reviewTimezone: reported, reviewTimezoneUpdatedAt: new Date(), updatedAt: new Date() })
    .where(
      and(eq(schema.userSettings.userId, ctx.userId), isNull(schema.userSettings.reviewTimezone)),
    );
  return (await getSettings(ctx)).reviewTimezone ?? reported;
}

function isZone(zone: string) {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone }).format();
    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

/** A visible page's device zone. Moves the day boundary only while the mode is automatic. */
export async function reportDeviceTimezone(ctx: ServiceContext, input: DeviceTimezoneInput) {
  await ensureSettings(ctx);
  await ctx.db
    .update(schema.userSettings)
    .set({
      reviewTimezone: input.timezone,
      reviewTimezoneUpdatedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.userSettings.userId, ctx.userId),
        eq(schema.userSettings.reviewTimezoneMode, "automatic"),
      ),
    );
  return getSettings(ctx);
}

/** Settings: keep one zone, or go back to following the device. */
export async function setReviewTimezone(ctx: ServiceContext, input: ReviewTimezoneInput) {
  await ensureSettings(ctx);
  await ctx.db
    .update(schema.userSettings)
    .set(
      input.mode === "manual"
        ? { reviewTimezoneMode: "manual", reviewTimezone: input.timezone, updatedAt: new Date() }
        : { reviewTimezoneMode: "automatic", updatedAt: new Date() },
    )
    .where(eq(schema.userSettings.userId, ctx.userId));
  return getSettings(ctx);
}

/**
 * The day's row, created with the goal and zone it will be measured against. The goal is read as
 * the row is written, so a goal change between the caller's read and this insert is not lost:
 * `applyGoalToToday` finds no row to move then. `goal` stands in only for a learner with no settings.
 */
export async function openDay(
  ctx: ServiceContext,
  date: string,
  zone: string,
  goal: number,
): Promise<ReviewDay> {
  const current = sql<number>`coalesce((select ${schema.userSettings.dailyGoal} from ${schema.userSettings} where ${schema.userSettings.userId} = ${ctx.userId}), ${goal})`;
  const created = await ctx.db
    .insert(schema.reviewDays)
    .values({ id: newId(), userId: ctx.userId, date, goal: current, timezone: zone })
    .onConflictDoNothing()
    .returning({ id: schema.reviewDays.id });
  if (created.length) recordStreakChange(ctx, date, zone);
  const [day] = await ctx.db
    .select()
    .from(schema.reviewDays)
    .where(and(eq(schema.reviewDays.userId, ctx.userId), eq(schema.reviewDays.date, date)));
  if (!day) throw new Error("review_days insert did not land");
  return day;
}

/** Accepted attempts on a day: its reviews less the ones taken back. */
const acceptedAttempts = (dayId: string) =>
  sql<number>`(select count(*) from reviews
    left join review_undos on review_undos.review_id = reviews.id
    where reviews.review_day_id = ${dayId} and review_undos.review_id is null)`;

async function attemptsOn(ctx: ServiceContext, dayId: string): Promise<number> {
  const [{ n } = { n: 0 }] = await ctx.db
    .select({ n: acceptedAttempts(dayId) })
    .from(schema.reviewDays)
    .where(eq(schema.reviewDays.id, dayId));
  return n;
}

/** Writers that keep overtaking each other give up and report the day as last read. */
const SETTLE_TRIES = 4;

/**
 * Work out where a day stands after something changed it, by `nextOutcome`'s rules. The write
 * lands only while the outcome, goal and attempts it was decided from still hold; when another
 * grade, undo or visit moved one of them first, the day is read again and decided again.
 * Exhaustion is judged only for today, because only today's queue is the day's queue.
 */
export async function settleDay(
  ctx: ServiceContext,
  day: ReviewDay,
  change: DayChange,
  now = new Date(),
  known: { nothingDue?: boolean; isToday?: boolean } = {},
): Promise<DayProgress> {
  for (let attempt = 0; ; attempt++) {
    // Decided from the row as it is now: the caller's copy predates the grade or Undo it settles.
    const [current] = await ctx.db
      .select()
      .from(schema.reviewDays)
      .where(eq(schema.reviewDays.id, day.id));
    if (!current) throw notFound("Review day");
    const attempts = await attemptsOn(ctx, current.id);
    const progress = (outcome: Outcome) => ({
      date: current.date,
      attempts,
      goal: current.goal,
      outcome,
    });
    const isToday = known.isToday ?? current.date === dateFormatter(current.timezone).format(now);
    const nothingLeft =
      isToday &&
      attempts < current.goal &&
      (attempts > 0 || change === "visit") &&
      (attempt === 0 && known.nothingDue !== undefined
        ? known.nothingDue
        : (await drawableCount(ctx, { now, zone: current.timezone })) === 0);
    const outcome = nextOutcome(
      {
        outcome: current.outcome,
        goal: current.goal,
        attempts,
        zeroDueConfirmed: current.zeroDueConfirmedAt !== null,
        nothingLeft,
      },
      change,
    );
    if (outcome === current.outcome) return progress(outcome);
    const confirming = change === "visit" && outcome === "nothing_due";
    const landed = await ctx.db
      .update(schema.reviewDays)
      .set({ outcome, ...(confirming ? { zeroDueConfirmedAt: now } : {}), updatedAt: now })
      .where(
        and(
          eq(schema.reviewDays.id, current.id),
          eq(schema.reviewDays.outcome, current.outcome),
          eq(schema.reviewDays.goal, current.goal),
          sql`${acceptedAttempts(current.id)} = ${attempts}`,
        ),
      )
      .returning({ id: schema.reviewDays.id });
    if (landed.length) return progress(outcome);
    if (attempt + 1 >= SETTLE_TRIES) return progress(current.outcome);
  }
}

/**
 * Opening Lymi settles today. With nothing eligible and no attempts yet, the day is confirmed
 * as nothing due, which protects the streak without adding to it; with attempts and nothing
 * left, it is exhausted. A visit is what protects a zero-due day: without one it is missed.
 */
export async function checkToday(ctx: ServiceContext, reported?: string | undefined) {
  const zone = await reviewZone(ctx, reported);
  const settings = await getSettings(ctx);
  const now = new Date();
  // An integration's call is not the learner opening Lymi.
  if (ctx.actor === "user") {
    await ctx.db
      .insert(schema.learnerOpenings)
      .values({ userId: ctx.userId, openedAt: now })
      .onConflictDoUpdate({
        target: schema.learnerOpenings.userId,
        set: { openedAt: now },
      });
  }
  const date = dateFormatter(zone).format(now);
  const due = await drawableCount(ctx, { now, zone });
  const [existing] = await ctx.db
    .select()
    .from(schema.reviewDays)
    .where(and(eq(schema.reviewDays.userId, ctx.userId), eq(schema.reviewDays.date, date)));

  if (due > 0 && !existing) {
    return { date, attempts: 0, goal: settings.dailyGoal, outcome: "open" as const };
  }
  const day = existing ?? (await openDay(ctx, date, zone, settings.dailyGoal));
  // The day was found by today's date in the current zone, even when it opened in another.
  return settleDay(ctx, day, "visit", now, { nothingDue: due === 0, isToday: true });
}

/**
 * A new goal applies to today while today is still open, and to every day after. A day that is
 * already complete stays complete: continuing or changing the goal never takes it back.
 */
export async function applyGoalToToday(ctx: ServiceContext, goal: number) {
  const settings = await getSettings(ctx);
  const zone = settings.reviewTimezone ?? "UTC";
  const date = dateFormatter(zone).format(new Date());
  const [day] = await ctx.db
    .select()
    .from(schema.reviewDays)
    .where(and(eq(schema.reviewDays.userId, ctx.userId), eq(schema.reviewDays.date, date)));
  if (!day || daySatisfied(day.outcome) || day.goal === goal) return;
  // A grade that completed the day since it was read keeps the goal it was measured against.
  const [moved] = await ctx.db
    .update(schema.reviewDays)
    .set({ goal, updatedAt: new Date() })
    .where(
      and(
        eq(schema.reviewDays.id, day.id),
        notInArray(schema.reviewDays.outcome, ["goal_met", "exhausted"]),
      ),
    )
    .returning();
  if (moved) await settleDay(ctx, moved, "goal");
}

/** What a grade replaced, so Undo can restore it exactly. */
export interface StateBefore {
  fsrs: string;
  due: number;
  state: number;
  lastReview: number | null;
}

/**
 * The undo write, as one transaction in which each statement re-checks that the grade is still
 * the card's latest. A grade that lands after the caller read the state therefore survives: no
 * undo row is written and the state is left as that newer grade set it.
 */
export async function restoreIfLatest(
  ctx: ServiceContext,
  u: { reviewId: string; stateId: string; reviewedAt: Date; before: StateBefore; now: Date },
) {
  await ctx.db.batch([
    ctx.db
      .insert(schema.reviewUndos)
      .select(
        ctx.db
          .select({
            reviewId: sql<string>`${u.reviewId}`.as("review_id"),
            userId: sql<string>`${ctx.userId}`.as("user_id"),
            undoneAt: sql<number>`${u.now.getTime()}`.as("undone_at"),
          })
          .from(schema.cardStates)
          .where(
            and(
              eq(schema.cardStates.id, u.stateId),
              eq(schema.cardStates.lastReview, u.reviewedAt),
            ),
          ),
      )
      .onConflictDoNothing(),
    ctx.db
      .update(schema.cardStates)
      .set({
        fsrs: u.before.fsrs,
        due: new Date(u.before.due),
        state: u.before.state,
        lastReview: u.before.lastReview === null ? null : new Date(u.before.lastReview),
        updatedAt: u.now,
      })
      .where(
        and(
          eq(schema.cardStates.id, u.stateId),
          eq(schema.cardStates.lastReview, u.reviewedAt),
          sql`exists (select 1 from review_undos where review_id = ${u.reviewId} and undone_at = ${u.now.getTime()})`,
        ),
      ),
  ]);
}

/**
 * Take one attempt back. Only the latest grade of a card's direction can be undone, because
 * restoring an older state would erase the grades after it. The review row stays; the undo
 * removes it from the day's count and the day settles again.
 */
export async function undoReview(ctx: ServiceContext, reviewId: string): Promise<DayProgress> {
  const [review] = await ctx.db
    .select({
      review: schema.reviews,
      undone: schema.reviewUndos.reviewId,
      state: schema.cardStates,
    })
    .from(schema.reviews)
    .innerJoin(schema.cardStates, eq(schema.cardStates.id, schema.reviews.cardStateId))
    .leftJoin(schema.reviewUndos, eq(schema.reviewUndos.reviewId, schema.reviews.id))
    .where(and(eq(schema.reviews.id, reviewId), eq(schema.reviews.userId, ctx.userId)));
  if (!review) throw notFound("Review");

  const dayId = review.review.reviewDayId;
  const [day] = dayId
    ? await ctx.db.select().from(schema.reviewDays).where(eq(schema.reviewDays.id, dayId))
    : [];

  if (!review.undone) {
    const before = review.review.stateBefore
      ? (JSON.parse(review.review.stateBefore) as StateBefore)
      : null;
    const latest = review.state.lastReview?.getTime() === review.review.reviewedAt.getTime();
    if (!before || !latest) {
      throw new ServiceError("conflict", "Only the latest grade of a card can be undone.");
    }
    const now = new Date();
    await restoreIfLatest(ctx, {
      reviewId,
      stateId: review.state.id,
      reviewedAt: review.review.reviewedAt,
      before,
      now,
    });
    const [undo] = await ctx.db
      .select({ undoneAt: schema.reviewUndos.undoneAt })
      .from(schema.reviewUndos)
      .where(eq(schema.reviewUndos.reviewId, reviewId));
    if (!undo) {
      throw new ServiceError("conflict", "Only the latest grade of a card can be undone.");
    }
    if (undo.undoneAt.getTime() === now.getTime()) {
      track(ctx.analytics, {
        name: "review_undone",
        ...(review.review.mode ? { mode: review.review.mode } : {}),
        grade: review.review.rating,
      });
      await audit(ctx, {
        entity: "review",
        action: "undo_grade",
        id: review.review.cardId,
        details: { reviewId, direction: review.review.direction },
      });
    }
  }

  if (!day) {
    const settings = await getSettings(ctx);
    const date = dateFormatter(settings.reviewTimezone ?? "UTC").format(new Date());
    return { date, attempts: 0, goal: settings.dailyGoal, outcome: "open" };
  }
  return settleDay(ctx, day, "undo");
}

/**
 * A day's first activity decides the days since the last one: each was a rest day or ended the
 * run. Only the request that creates the day's row reports them, after the response.
 */
function recordStreakChange(ctx: ServiceContext, today: string, zone: string): void {
  ctx.analytics?.later?.(async () => {
    try {
      const [all, breaks] = await Promise.all([
        streakDays(ctx, dateFormatter(zone)),
        breaksOf(ctx),
      ]);
      const before = all.filter((d) => d.date < today);
      const last = before.at(-1);
      if (!last) return;
      // The run as the last active day left it, which the days since then kept or ended.
      const was = summariseStreak(before, last.date, breaks).current;
      const now = summariseStreak(before, today, breaks);
      for (const date of now.restDays) {
        if (date >= last.date) track(ctx.analytics, { name: "rest_day_used", streak_days: was });
      }
      if (was > 0 && now.current === 0)
        track(ctx.analytics, { name: "streak_ended", streak_days: was });
    } catch (error) {
      log.warn("product_analytics_failed", { marker: "streak", error });
    }
  });
}

/**
 * Everything the streak shows: today against its goal, the runs, and every day that had an
 * attempt or a nothing-due confirmation. Pre-goal reviews have no day row and keep their old
 * meaning, so history from before goals still reads as the streak it was.
 */
export async function streak(
  ctx: ServiceContext,
  opts: { zone?: string | undefined; now?: Date | undefined } = {},
) {
  const zone = await reviewZone(ctx, opts.zone);
  const fmt = dateFormatter(zone);
  const [settings, list, breaks] = await Promise.all([
    getSettings(ctx),
    streakDays(ctx, fmt),
    breaksOf(ctx),
  ]);
  const today = fmt.format(opts.now ?? new Date());
  const todayDay = list.find((d) => d.date === today);

  return {
    today: {
      date: today,
      attempts: todayDay?.attempts ?? 0,
      goal: todayDay?.goal ?? settings.dailyGoal,
      outcome: todayDay?.outcome ?? ("open" as const),
    },
    goal: settings.dailyGoal,
    ...summariseStreak(list, today, breaks),
    days: list,
    breaks,
  };
}

export async function breaksOf(ctx: ServiceContext): Promise<Break[]> {
  const rows = await ctx.db
    .select({ start: schema.breaks.startsOn, end: schema.breaks.endsOn })
    .from(schema.breaks)
    .where(eq(schema.breaks.userId, ctx.userId))
    .orderBy(asc(schema.breaks.startsOn));
  return rows;
}

/**
 * Every day that had an attempt or a nothing-due confirmation, oldest first. Insights reads it
 * too, so the streak and the day grid can never disagree about what a day was.
 */
export async function streakDays(
  ctx: ServiceContext,
  fmt: LocalDateFormatter,
): Promise<StreakDay[]> {
  const [rows, counted, legacy] = await Promise.all([
    ctx.db.select().from(schema.reviewDays).where(eq(schema.reviewDays.userId, ctx.userId)),
    ctx.db
      .select({ dayId: schema.reviews.reviewDayId, n: sql<number>`count(*)` })
      .from(schema.reviews)
      .leftJoin(schema.reviewUndos, eq(schema.reviewUndos.reviewId, schema.reviews.id))
      .where(
        and(
          eq(schema.reviews.userId, ctx.userId),
          isNotNull(schema.reviews.reviewDayId),
          isNull(schema.reviewUndos.reviewId),
        ),
      )
      .groupBy(schema.reviews.reviewDayId),
    // Quarter hours: every zone's offset is a whole number of them, so no bucket straddles a
    // local midnight and the query stays bounded by sessions rather than by reviews.
    ctx.db
      .select({
        at: sql<number>`min(${schema.reviews.reviewedAt})`,
        n: sql<number>`count(*)`,
      })
      .from(schema.reviews)
      .where(
        and(
          eq(schema.reviews.userId, ctx.userId),
          isNull(schema.reviews.reviewDayId),
          // An imported recall has no day either, but it was never measured against a goal.
          ne(schema.reviews.source, "import"),
        ),
      )
      .groupBy(sql`${schema.reviews.reviewedAt} / 900000`),
  ]);

  const attemptsByDay = new Map(counted.map((c) => [c.dayId, c.n]));
  const days = new Map<string, StreakDay>();
  for (const r of legacy) {
    const date = fmt.format(new Date(r.at));
    const d = days.get(date) ?? {
      date,
      attempts: 0,
      goal: null,
      satisfied: true,
      outcome: null,
    };
    d.attempts += r.n;
    days.set(date, d);
  }
  for (const row of rows) {
    const d = days.get(row.date);
    const attempts = attemptsByDay.get(row.id) ?? 0;
    days.set(row.date, {
      date: row.date,
      attempts: attempts + (d?.attempts ?? 0),
      goal: row.goal,
      satisfied: daySatisfied(row.outcome) || !!d?.satisfied,
      outcome: row.outcome,
    });
  }

  return [...days.values()].sort((a, b) => a.date.localeCompare(b.date));
}
