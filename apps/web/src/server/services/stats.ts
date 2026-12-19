import {
  type DayWindow,
  dayWindow,
  SLIPPING_FORGOTTEN_DAYS,
  SLIPPING_RECENT_DAYS,
  type StreakDay,
} from "@lymi/core";
import { and, desc, eq, gte, isNull, lt, lte, ne, sql } from "@lymi/core/db";
import { schema } from "../db";
import type { ServiceContext } from "./context";
import { addDays, dateFormatter, daysBetween, type LocalDateFormatter } from "./days";
import { asked } from "./decks";
import { deckAccess, memberOf } from "./members";
import { type Outcome, reviewZone, streakDays } from "./review-days";
import { waitingCardsSql } from "./sections";
import { getSettings } from "./settings";
import { lapsesSql, reviewCountSql, slippingCardIds, slippingReviewsWhere } from "./slipping";

/**
 * Everything the Insights screen reads. One call, because the screen shows all of it at
 * once and four round trips to answer one question is four chances to look half-loaded.
 *
 * Days are bucketed in the learner's IANA timezone, which the client sends as `tz`.
 * Everything stored is UTC. A fixed minute offset would be wrong for any history that
 * crosses a daylight-saving change: applying today's +03:00 to a review taken at 21:30 UTC
 * last January files it on the wrong local day, which fabricates and breaks runs.
 */

/** A day the learner reviewed, or did not. Lit is the only thing said about it. */
export interface DayLight {
  /** Local YYYY-MM-DD. */
  date: string;
  lit: boolean;
}

export type Period = 30 | 90 | 0;

const DAY_MS = 86_400_000;

/** The Monday on or before a local date, so weeks line up with how a week is read. */
function weekOf(date: string): string {
  const dow = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(date, -dow);
}

/** One point on the recall line: a week, or a month when the period is everything. */
export interface RecallPoint {
  /** Local YYYY-MM-DD for the week's Monday, or YYYY-MM for a month. */
  at: string;
  passed: number;
  failed: number;
  rate: number;
}

function retentionCalendar(zone: string, fallback: LocalDateFormatter): LocalDateFormatter {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: zone });
  } catch (error) {
    if (error instanceof RangeError) return fallback;
    throw error;
  }
}

/**
 * True retention: of the reviews that came back, how many were remembered. Only the first
 * review of a card on a day counts, because the second is the same card seen again after a
 * lapse and counting it twice punishes the day you did the work. Rating 1 is a fail; 2, 3
 * and 4 pass. New cards are excluded — a card seen for the first time was never retained.
 */
async function retention(
  { db, userId }: ServiceContext,
  since: Date | null,
  fmt: LocalDateFormatter,
  zone: string,
  bucket: "week" | "month",
): Promise<{ passed: number; failed: number; series: RecallPoint[] }> {
  const rows = await db
    .select({
      cardId: schema.reviews.cardId,
      direction: schema.reviews.direction,
      rating: schema.reviews.rating,
      reviewedAt: schema.reviews.reviewedAt,
    })
    .from(schema.reviews)
    .where(
      and(
        eq(schema.reviews.userId, userId),
        // State 0 is New: the card had never been seen, so there was nothing to retain.
        sql`${schema.reviews.state} != 0`,
        since ? gte(schema.reviews.reviewedAt, since) : undefined,
      ),
    )
    .orderBy(schema.reviews.reviewedAt);

  const seen = new Set<string>();
  const buckets = new Map<string, { passed: number; failed: number }>();
  const calendar = retentionCalendar(zone, fmt);
  const periodByDay = new Map<string, string>();
  let passed = 0;
  let failed = 0;
  for (const r of rows) {
    const day = calendar.format(r.reviewedAt);
    const key = `${r.cardId}:${r.direction}:${day}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let at = periodByDay.get(day);
    if (!at) {
      const date = fmt.format(r.reviewedAt);
      at = bucket === "month" ? date.slice(0, 7) : weekOf(date);
      periodByDay.set(day, at);
    }
    const b = buckets.get(at) ?? { passed: 0, failed: 0 };
    if (r.rating === 1) {
      failed++;
      b.failed++;
    } else {
      passed++;
      b.passed++;
    }
    buckets.set(at, b);
  }

  // Only buckets that actually graded something. A week with no reviews is a gap in the
  // line, not a zero: nobody forgot anything, they were away.
  const series = [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([at, b]) => ({
      at,
      passed: b.passed,
      failed: b.failed,
      rate: b.passed / (b.passed + b.failed),
    }));

  return { passed, failed, series };
}

/**
 * One entry per local day from the first review to today. Feeds both the thirty-day strip
 * and the all-time counts, so the two can never disagree about what a day was.
 */
async function lights(
  { db, userId }: ServiceContext,
  fmt: LocalDateFormatter,
): Promise<DayLight[]> {
  // Grouped by UTC day, keeping the first and last review of each. Reviews inside one UTC
  // day span 24 hours, so they can touch at most two local days, and those two are the
  // local dates of the earliest and latest review. That keeps the query bounded by days
  // rather than by reviews while still resolving each timestamp in the learner's zone.
  const rows = await db
    .select({
      first: sql<number>`min(${schema.reviews.reviewedAt})`,
      last: sql<number>`max(${schema.reviews.reviewedAt})`,
    })
    .from(schema.reviews)
    .where(eq(schema.reviews.userId, userId))
    .groupBy(sql`date(${schema.reviews.reviewedAt} / 1000, 'unixepoch')`);

  if (rows.length === 0) return [];

  const litDays = new Set<string>();
  for (const r of rows) {
    litDays.add(fmt.format(new Date(r.first)));
    litDays.add(fmt.format(new Date(r.last)));
  }

  const start = [...litDays].sort()[0];
  const today = fmt.format(new Date());
  if (!start) return [];

  const out: DayLight[] = [];
  for (let i = 0, n = daysBetween(start, today); i <= n; i++) {
    const date = addDays(start, i);
    out.push({ date, lit: litDays.has(date) });
  }
  return out;
}

/**
 * The thirty local days ending today, always thirty of them. Days before the first review
 * are unlit rather than absent: a strip scaled to the days that exist makes a learner's
 * first day the same picture as a perfect month.
 */
export function lastThirty(days: DayLight[], today: string): DayLight[] {
  const lit = new Set(days.filter((d) => d.lit).map((d) => d.date));
  return Array.from({ length: 30 }, (_, i) => {
    const date = addDays(today, i - 29);
    return { date, lit: lit.has(date) };
  });
}

/** The longest unbroken run of lit days anywhere in `days`. */
export function longestRun(days: DayLight[]): number {
  let best = 0;
  let run = 0;
  for (const d of days) {
    run = d.lit ? run + 1 : 0;
    if (run > best) best = run;
  }
  return best;
}

/** One local day of the grid: how much it held, and what it was measured against. */
export interface DayActivity {
  /** Local YYYY-MM-DD. */
  date: string;
  /** Accepted recall attempts, imported history included. */
  attempts: number;
  /** The goal that day was measured against. Null before goals, and for an imported day. */
  goal: number | null;
  /** The day counted toward a streak. An imported day never does. */
  satisfied: boolean;
  /** How the day ended, so met and exhausted keep their own sentences. Null before goals. */
  outcome: Outcome | null;
}

/**
 * Every local day that held an attempt, oldest first, sparse: a day with nothing is absent
 * rather than a zero.
 *
 * The streak's own count leaves an imported recall out, because it was never measured against
 * a goal. Insights lights the day it landed on, so the grid adds those attempts back on top and
 * the two counts are deliberately different.
 */
export async function activity(ctx: ServiceContext, fmt: LocalDateFormatter) {
  const [days, imported] = await Promise.all([
    streakDays(ctx, fmt),
    // Quarter hours, as the streak's own pre-goal count does: no bucket straddles a local
    // midnight in any zone, and the query stays bounded by sessions rather than by reviews.
    // An imported recall cannot be undone, so there is no undo to discount here.
    ctx.db
      .select({ at: sql<number>`min(${schema.reviews.reviewedAt})`, n: sql<number>`count(*)` })
      .from(schema.reviews)
      .where(and(eq(schema.reviews.userId, ctx.userId), eq(schema.reviews.source, "import")))
      .groupBy(sql`${schema.reviews.reviewedAt} / 900000`),
  ]);

  return withImported(days, imported, fmt);
}

/** Folds imported attempts onto the streak's days. Split out so the merge can be tested alone. */
export function withImported(
  days: StreakDay[],
  imported: { at: number; n: number }[],
  fmt: LocalDateFormatter,
): DayActivity[] {
  const byDate = new Map<string, DayActivity>(
    days.map((d) => [
      d.date,
      {
        date: d.date,
        attempts: d.attempts,
        goal: d.goal,
        satisfied: d.satisfied,
        outcome: d.outcome,
      },
    ]),
  );
  for (const r of imported) {
    const date = fmt.format(new Date(r.at));
    const d = byDate.get(date) ?? {
      date,
      attempts: 0,
      goal: null,
      satisfied: false,
      outcome: null,
    };
    d.attempts += r.n;
    byDate.set(date, d);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Cards by FSRS state, plus the ones that have no state yet because nothing asked them. */
async function collection({ db, userId }: ServiceContext, deckId?: string) {
  // A card is counted once, at the least advanced of the directions it is actually asked
  // in: it is not Known until every direction is. Hardcoding `recognition` here would file
  // every card in a production-only deck under New.
  const rows = await db.all<{
    total: number;
    new_cards: number;
    learning: number;
    known: number;
  }>(sql`
    select
      count(*) as total,
      sum(case when rank = 0 then 1 else 0 end) as new_cards,
      sum(case when rank = 1 then 1 else 0 end) as learning,
      sum(case when rank = 2 then 1 else 0 end) as known
    from (
      select
        cards.id,
        min(case card_states.state when 2 then 2 when 1 then 1 when 3 then 1 else 0 end) as rank
      from cards
      join decks on decks.id = cards.deck_id
      left join card_states
        on card_states.card_id = cards.id
        and card_states.user_id = ${userId}
        and ${asked}
      where ${memberOf(userId)}
        and cards.archived_at is null
        and decks.archived_at is null
        ${deckId ? sql`and cards.deck_id = ${deckId}` : sql``}
      group by cards.id
    )
  `);

  const totals = rows[0];
  return {
    total: totals?.total ?? 0,
    new: totals?.new_cards ?? 0,
    learning: totals?.learning ?? 0,
    known: totals?.known ?? 0,
  };
}

/** One deck's active cards by stage, counted as Insights counts the whole collection. */
export async function deckStages(ctx: ServiceContext, deckId: string) {
  await deckAccess(ctx, deckId);
  const { new: fresh, learning, known } = await collection(ctx, deckId);
  return { new: fresh, learning, known };
}

/**
 * Cards due on each of the next seven local days, today first. Anything already overdue is
 * counted into today, because that is when the learner will meet it. A card asked in several
 * directions counts once, on the day its first direction comes back. A direction whose sibling
 * was reviewed today waits for tomorrow, as it does in the draw.
 */
async function forecast(ctx: ServiceContext, fmt: LocalDateFormatter, day: DayWindow) {
  const { db, userId } = ctx;
  const today = fmt.format(new Date());
  // Cards in a locked section wait, as they do in the draw, so the forecast never promises them.
  const waiting = await waitingCardsSql(ctx);
  // One extra day of slack so a due time late on day seven is not cut off by the zone.
  const horizon = new Date(Date.parse(`${addDays(today, 8)}T00:00:00Z`) + DAY_MS);

  const rows = await db
    .select({
      cardId: schema.cardStates.cardId,
      direction: schema.cardStates.direction,
      due: schema.cardStates.due,
    })
    .from(schema.cardStates)
    .innerJoin(schema.cards, eq(schema.cards.id, schema.cardStates.cardId))
    .innerJoin(schema.decks, eq(schema.decks.id, schema.cards.deckId))
    .where(
      and(
        eq(schema.cardStates.userId, userId),
        memberOf(userId),
        isNull(schema.cards.archivedAt),
        isNull(schema.decks.archivedAt),
        asked,
        lte(schema.cardStates.due, horizon),
        waiting ? sql`not ${waiting}` : undefined,
      ),
    );

  // The same log the draw reads: undone grades and imported history do not count.
  const reviewedToday = await db
    .select({ cardId: schema.reviews.cardId, direction: schema.reviews.direction })
    .from(schema.reviews)
    .leftJoin(schema.reviewUndos, eq(schema.reviewUndos.reviewId, schema.reviews.id))
    .where(
      and(
        eq(schema.reviews.userId, userId),
        gte(schema.reviews.reviewedAt, day.start),
        lt(schema.reviews.reviewedAt, day.end),
        isNull(schema.reviewUndos.reviewId),
        ne(schema.reviews.source, "import"),
      ),
    );
  const reviewed = new Map<string, Set<string>>();
  for (const r of reviewedToday) {
    const directions = reviewed.get(r.cardId) ?? new Set<string>();
    directions.add(r.direction);
    reviewed.set(r.cardId, directions);
  }

  const firstDay = new Map<string, number>();
  for (const r of rows) {
    // Anything already overdue counts into today, because that is when it will be met.
    let i = Math.max(0, daysBetween(today, fmt.format(r.due)));
    const siblings = reviewed.get(r.cardId);
    if (i === 0 && siblings && !siblings.has(r.direction)) i = 1;
    const seen = firstDay.get(r.cardId);
    if (seen === undefined || i < seen) firstDay.set(r.cardId, i);
  }

  const buckets = new Array<number>(7).fill(0);
  for (const i of firstDay.values()) {
    if (i < 7) buckets[i] = (buckets[i] ?? 0) + 1;
  }
  return buckets.map((count, i) => ({ date: addDays(today, i), count }));
}

/**
 * Cards that keep coming back, most forgotten first. The rule is returned with the list so the
 * screen can say what put a card there.
 */
async function leeches(ctx: ServiceContext, day: DayWindow, limit: number) {
  const { db, userId } = ctx;
  const slip = slippingCardIds(ctx, day).as("slip");
  return db
    .select({
      id: schema.cards.id,
      deckId: schema.cards.deckId,
      term: schema.cards.term,
      meaning: schema.cards.meaning,
      language: schema.cards.language,
      lapses: lapsesSql,
      reviews: reviewCountSql,
    })
    .from(schema.reviews)
    .innerJoin(slip, eq(slip.id, schema.reviews.cardId))
    .innerJoin(schema.cards, eq(schema.cards.id, schema.reviews.cardId))
    .innerJoin(schema.decks, eq(schema.decks.id, schema.cards.deckId))
    .leftJoin(schema.reviewUndos, eq(schema.reviewUndos.reviewId, schema.reviews.id))
    .where(slippingReviewsWhere(userId))
    .groupBy(schema.cards.id)
    .orderBy(desc(lapsesSql))
    .limit(limit);
}

/**
 * Everything Insights shows. `period` scopes retention only: the lights and the day grid are
 * always the whole history, because "since you started" is the only window that makes sense
 * for them and a five-column strip is not a picture.
 */
export async function insights(
  ctx: ServiceContext,
  opts: { period?: Period | undefined; zone?: string | undefined } = {},
) {
  // The same zone the streak resolves, because the grid draws the streak's own day rows and a
  // manual review timezone would otherwise put today on a different cell from the row it holds.
  const zone = await reviewZone(ctx, opts.zone);
  const fmt = dateFormatter(zone);
  const period = opts.period ?? 30;
  const since = period === 0 ? null : new Date(Date.now() - period * DAY_MS);

  const [recall, days, grid, settings, cards, due, keepsComingBack] = await Promise.all([
    retention(ctx, since, fmt, zone, period === 0 ? "month" : "week"),
    lights(ctx, fmt),
    activity(ctx, fmt),
    getSettings(ctx),
    collection(ctx),
    forecast(ctx, fmt, dayWindow(new Date(), zone)),
    leeches(ctx, dayWindow(new Date(), zone), 10),
  ]);

  const graded = recall.passed + recall.failed;
  const today = fmt.format(new Date());
  const last30 = lastThirty(days, today);

  return {
    period,
    recall: {
      passed: recall.passed,
      failed: recall.failed,
      /** Null rather than zero when nothing has come back yet: no data is not 0%. */
      rate: graded > 0 ? recall.passed / graded : null,
      series: recall.series,
    },
    consistency: {
      days: last30,
      lit: last30.filter((d) => d.lit).length,
      longestRun: longestRun(days),
      litAllTime: days.filter((d) => d.lit).length,
      daysAllTime: days.length,
    },
    activity: {
      today,
      /** The reference a day with no goal of its own is drawn against. */
      goal: settings.dailyGoal,
      /** Where paging back stops. Null until there is a first review to page back to. */
      firstDay: days[0]?.date ?? null,
      days: grid,
    },
    cards,
    forecast: due,
    leeches: {
      forgottenDays: SLIPPING_FORGOTTEN_DAYS,
      recentDays: SLIPPING_RECENT_DAYS,
      cards: keepsComingBack,
    },
  };
}
