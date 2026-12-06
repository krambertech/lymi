import {
  recapTypeOf,
  runDates,
  type StreakDay,
  startOfLocalDay,
  summariseStreak,
  type YearRecapOut,
} from "@lymi/core";
import { and, asc, eq, gte, isNull, lt, ne, sql } from "@lymi/core/db";
import { schema } from "../db";
import type { ServiceContext } from "./context";
import { addDays, dateFormatter } from "./days";
import { asked } from "./decks";
import { reviewZone, streakDays } from "./review-days";
import { collection } from "./stats";

const STUBBORN_MIN_FORGOT = 3;

interface Forgotten<Row> {
  count: number;
  last: string;
  row: Row;
}
const TOP_DECKS = 3;

function hourFormatter(zone: string) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    hour: "numeric",
    hourCycle: "h23",
    timeZone: zone,
  });
  return (instant: Date) => Number(fmt.format(instant)) % 24;
}

function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, m ?? 1, 0)).getUTCDate();
}

export function longestRunIn(days: StreakDay[]): YearRecapOut["streak"] {
  let best: YearRecapOut["streak"] = null;
  for (const [i, end] of days.entries()) {
    if (!end.satisfied) continue;
    const upTo = days.slice(0, i + 1);
    const after = addDays(end.date, 1);
    const run = summariseStreak(upTo, after);
    if (run.current < 2 || (best && run.current <= best.longest)) continue;
    const dates = [...runDates(upTo, run.restDays, { date: after, outcome: null })].sort();
    best = { longest: run.current, from: dates[0] ?? end.date, to: end.date };
  }
  return best;
}

async function stageOf(
  { db, userId }: ServiceContext,
  cardId: string,
): Promise<"new" | "learning" | "known"> {
  const rows = await db.all<{ rank: number | null }>(sql`
    select min(case card_states.state when 2 then 2 when 1 then 1 when 3 then 1 else 0 end) as rank
    from cards
    join decks on decks.id = cards.deck_id
    left join card_states
      on card_states.card_id = cards.id
      and card_states.user_id = ${userId}
      and ${asked}
    where cards.id = ${cardId}
  `);
  const rank = rows[0]?.rank ?? 0;
  return rank === 2 ? "known" : rank === 1 ? "learning" : "new";
}

export async function yearRecap(
  ctx: ServiceContext,
  opts: { year: number; zone?: string | undefined },
): Promise<YearRecapOut> {
  const { db, userId } = ctx;
  const zone = await reviewZone(ctx, opts.zone);
  const fmt = dateFormatter(zone);
  const hourOf = hourFormatter(zone);
  const year = String(opts.year);
  const start = startOfLocalDay(`${year}-01-01`, zone);
  const end = startOfLocalDay(`${opts.year + 1}-01-01`, zone);

  const [reviewRows, addedRows, allDays, learned] = await Promise.all([
    db
      .select({
        cardId: schema.reviews.cardId,
        rating: schema.reviews.rating,
        reviewedAt: schema.reviews.reviewedAt,
        term: schema.cards.term,
        meaning: schema.cards.meaning,
        example: schema.cards.example,
        deckId: schema.cards.deckId,
        deck: schema.decks.name,
      })
      .from(schema.reviews)
      .innerJoin(schema.cards, eq(schema.cards.id, schema.reviews.cardId))
      .innerJoin(schema.decks, eq(schema.decks.id, schema.cards.deckId))
      .leftJoin(schema.reviewUndos, eq(schema.reviewUndos.reviewId, schema.reviews.id))
      .where(
        and(
          eq(schema.reviews.userId, userId),
          ne(schema.reviews.source, "import"),
          isNull(schema.reviewUndos.reviewId),
          gte(schema.reviews.reviewedAt, start),
          lt(schema.reviews.reviewedAt, end),
        ),
      )
      .orderBy(asc(schema.reviews.reviewedAt)),
    db
      .select({
        term: schema.cards.term,
        meaning: schema.cards.meaning,
        example: schema.cards.example,
        deck: schema.decks.name,
        createdAt: schema.cards.createdAt,
        createdBy: schema.cards.createdBy,
        importId: schema.cards.importId,
      })
      .from(schema.cards)
      .innerJoin(schema.decks, eq(schema.decks.id, schema.cards.deckId))
      .where(
        and(
          eq(schema.cards.userId, userId),
          gte(schema.cards.createdAt, start),
          lt(schema.cards.createdAt, end),
        ),
      )
      .orderBy(asc(schema.cards.createdAt)),
    streakDays(ctx, fmt),
    collection(ctx),
  ]);

  const first = addedRows[0];
  const addedByDeck = new Map<string, number>();
  const counts = { wrote: 0, assistant: 0, imported: 0 };
  for (const c of addedRows) {
    addedByDeck.set(c.deck, (addedByDeck.get(c.deck) ?? 0) + 1);
    if (c.importId) counts.imported++;
    else if (c.createdBy === "user") counts.wrote++;
    else counts.assistant++;
  }
  const cardsAdded = {
    total: addedRows.length,
    ...counts,
    decks: [...addedByDeck.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, TOP_DECKS),
  };

  const months = Array.from({ length: 12 }, (_, m) => ({
    month: `${year}-${String(m + 1).padStart(2, "0")}`,
    count: 0,
  }));
  const grades = { forgot: 0, hard: 0, good: 0, easy: 0 };
  const hours = Array.from({ length: 24 }, () => 0);
  const byDate = new Map<string, number>();
  const byDeck = new Map<string, { name: string; reviews: number }>();
  const forgotten = new Map<string, Forgotten<(typeof reviewRows)[number]>>();

  for (const r of reviewRows) {
    const date = fmt.format(r.reviewedAt);
    const month = months[Number(date.slice(5, 7)) - 1];
    if (month) month.count++;
    if (r.rating === 1) grades.forgot++;
    else if (r.rating === 2) grades.hard++;
    else if (r.rating === 3) grades.good++;
    else grades.easy++;
    const hour = hourOf(r.reviewedAt);
    hours[hour] = (hours[hour] ?? 0) + 1;
    byDate.set(date, (byDate.get(date) ?? 0) + 1);
    const deck = byDeck.get(r.deckId) ?? { name: r.deck, reviews: 0 };
    deck.reviews++;
    byDeck.set(r.deckId, deck);
    if (r.rating === 1) {
      const f = forgotten.get(r.cardId) ?? { count: 0, last: date, row: r };
      f.count++;
      f.last = date;
      forgotten.set(r.cardId, f);
    }
  }

  const busiestMonth = months.reduce<(typeof months)[number] | null>(
    (best, m) => (m.count > 0 && (!best || m.count > best.count) ? m : best),
    null,
  );
  const peak = hours.reduce((best, n, h) => (n > (hours[best] ?? 0) ? h : best), 0);
  const peakHour = reviewRows.length > 0 ? peak : null;

  const busiest = [...byDate.entries()].reduce<[string, number] | null>(
    (best, entry) => (!best || entry[1] > best[1] ? entry : best),
    null,
  );
  const busiestDay = busiest
    ? {
        date: busiest[0],
        count: busiest[1],
        month: Array.from(
          { length: daysInMonth(busiest[0].slice(0, 7)) },
          (_, d) => byDate.get(`${busiest[0].slice(0, 8)}${String(d + 1).padStart(2, "0")}`) ?? 0,
        ),
      }
    : null;

  const yearDays = allDays.filter((d) => d.date.startsWith(year));
  const lit = yearDays.filter((d) => d.attempts > 0).map((d) => d.date);

  const most = [...forgotten.entries()].reduce<
    [string, Forgotten<(typeof reviewRows)[number]>] | null
  >((best, entry) => (!best || entry[1].count > best[1].count ? entry : best), null);
  const stubborn =
    most && most[1].count >= STUBBORN_MIN_FORGOT
      ? {
          term: most[1].row.term,
          meaning: most[1].row.meaning,
          example: most[1].row.example,
          deck: most[1].row.deck,
          forgot: most[1].count,
          lastForgot: most[1].last,
          stage: await stageOf(ctx, most[0]),
        }
      : null;

  return {
    year: opts.year,
    timezone: zone,
    firstCard: first
      ? {
          term: first.term,
          meaning: first.meaning,
          example: first.example,
          deck: first.deck,
          addedOn: fmt.format(first.createdAt),
        }
      : null,
    cardsAdded,
    reviews: { total: reviewRows.length, months, busiestMonth: busiestMonth?.month ?? null },
    grades,
    learned: { known: learned.known, learning: learned.learning, new: learned.new },
    days: { count: lit.length, since: lit[0] ?? null, lit },
    hours,
    peakHour,
    type: peakHour === null ? null : recapTypeOf(peakHour),
    streak: longestRunIn(yearDays),
    stubborn,
    busiestDay,
    decks: [...byDeck.values()].sort((a, b) => b.reviews - a.reviews).slice(0, TOP_DECKS),
  };
}
