import {
  dayWindow,
  FORECAST_DAYS,
  forecastReviews,
  localDate,
  RECALL_LEVELS,
  readFsrs,
  State,
} from "@lymi/core";
import { and, eq, gte, isNull, lt, ne, sql } from "@lymi/core/db";
import { schema } from "../db";
import type { ServiceContext } from "./context";
import { asked } from "./decks";
import { dayLog } from "./draw";
import { memberOf } from "./members";
import { stateMode } from "./modes";
import { reviewZone } from "./review-days";
import { profileFor, tunedWeights } from "./scheduler";
import { waitingCardsSql } from "./sections";
import { getSettings } from "./settings";

const DAY_MS = 86_400_000;
const PACE_DAYS = 14;

const tenths = (value: number) => Math.round(value * 10) / 10;

export async function reviewForecast(
  ctx: ServiceContext,
  opts: { zone?: string | undefined } = {},
) {
  const { db, userId } = ctx;
  const now = new Date();
  const [settings, zone, waiting, weights] = await Promise.all([
    getSettings(ctx),
    reviewZone(ctx, opts.zone),
    waitingCardsSql(ctx),
    tunedWeights(db, userId),
  ]);
  const horizon = new Date(now.getTime() + (FORECAST_DAYS + 1) * DAY_MS);
  const window = new Date(now.getTime() - PACE_DAYS * DAY_MS);
  const counted = and(eq(schema.reviews.userId, userId), ne(schema.reviews.source, "import"));

  const studied = and(
    eq(schema.cardStates.userId, userId),
    memberOf(userId),
    isNull(schema.cards.archivedAt),
    isNull(schema.decks.archivedAt),
    asked,
    waiting ? sql`not ${waiting}` : undefined,
  );
  const [rows, [unseen], [pace], earlier, log] = await Promise.all([
    db
      .select({
        cardId: schema.cardStates.cardId,
        direction: schema.cardStates.direction,
        mode: schema.cardStates.mode,
        fsrs: schema.cardStates.fsrs,
      })
      .from(schema.cardStates)
      .innerJoin(schema.cards, eq(schema.cards.id, schema.cardStates.cardId))
      .innerJoin(schema.decks, eq(schema.decks.id, schema.cards.deckId))
      .where(
        and(studied, ne(schema.cardStates.state, State.New), lt(schema.cardStates.due, horizon)),
      ),
    db
      .select({ count: sql<number>`count(*)` })
      .from(schema.cardStates)
      .innerJoin(schema.cards, eq(schema.cards.id, schema.cardStates.cardId))
      .innerJoin(schema.decks, eq(schema.decks.id, schema.cards.deckId))
      .where(and(studied, eq(schema.cardStates.state, State.New))),
    db
      .select({
        introduced: sql<number>`count(case when ${schema.reviews.state} = ${State.New} then 1 end)`,
        first: sql<number | null>`min(${schema.reviews.reviewedAt})`,
      })
      .from(schema.reviews)
      .leftJoin(schema.reviewUndos, eq(schema.reviewUndos.reviewId, schema.reviews.id))
      .where(
        and(counted, gte(schema.reviews.reviewedAt, window), isNull(schema.reviewUndos.reviewId)),
      ),
    db
      .select({ id: schema.reviews.id })
      .from(schema.reviews)
      .where(and(counted, lt(schema.reviews.reviewedAt, window)))
      .limit(1),
    dayLog(ctx, dayWindow(now, zone)),
  ]);

  const cards = rows.flatMap((row) => {
    const state = readFsrs(row);
    return state ? [{ cardId: row.cardId, mode: stateMode(row), state }] : [];
  });
  const newCards = unseen?.count ?? 0;
  const since = earlier.length > 0 ? window.getTime() : (pace?.first ?? null);
  const days =
    since === null ? 0 : Math.min(PACE_DAYS, Math.max(1, (now.getTime() - Number(since)) / DAY_MS));
  const newPerDay = days > 0 ? (pace?.introduced ?? 0) / days : 0;

  return {
    start: localDate(now, zone),
    days: FORECAST_DAYS,
    goal: settings.dailyGoal,
    recallLevel: settings.recallLevel,
    newPerDay: tenths(newPerDay),
    levels: RECALL_LEVELS.map((recallLevel) => {
      const reviews = forecastReviews({
        cards,
        newCards,
        newPerDay,
        log,
        profile: profileFor(recallLevel, weights),
        now,
        zone,
      });
      return {
        recallLevel,
        reviews: reviews.map(tenths),
        average: tenths(reviews.reduce((sum, n) => sum + n, 0) / reviews.length),
      };
    }),
  };
}
