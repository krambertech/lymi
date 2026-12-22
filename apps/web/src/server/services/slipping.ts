import { type DayWindow, SLIPPING_FORGOTTEN_DAYS, SLIPPING_RECENT_DAYS } from "@lymi/core";
import { and, eq, inArray, isNull, lt, lte, sql } from "@lymi/core/db";
import { schema } from "../db";
import { selectIn } from "./batch";
import type { ServiceContext } from "./context";
import { memberOf } from "./members";

export const lapsesSql = sql<number>`sum(case when ${schema.reviews.rating} = 1 then 1 else 0 end)`;
export const reviewCountSql = sql<number>`count(${schema.reviews.id})`;

/** The learner's own accepted grades. The caller left-joins `review_undos` on the review. */
export const countedReviewsWhere = (userId: string) =>
  and(eq(schema.reviews.userId, userId), isNull(schema.reviewUndos.reviewId));

/** Accepted reviews of active cards: an undone grade never makes a card slip. */
export const slippingReviewsWhere = (userId: string) =>
  and(
    countedReviewsWhere(userId),
    memberOf(userId),
    isNull(schema.cards.archivedAt),
    isNull(schema.decks.archivedAt),
  );

const DAY_MS = 86_400_000;

/**
 * How many days before `day` a review earlier than `day.start` fell, 0 for the day before, counted
 * back from local midnight in 24-hour steps and so an hour off across a DST change.
 */
export const reviewDaysAgo = (day: DayWindow) =>
  sql<number>`cast((${day.start.getTime() - 1} - ${schema.reviews.reviewedAt}) / ${DAY_MS} as integer)`;

/**
 * Often-forgotten cards, as a subquery a caller joins or awaits: the first grade of the day was
 * Forgot on enough of the card's latest review days before today, so returns within a day never
 * count twice and a card that sticks leaves the group. ADR 0024.
 */
export function slippingCardIds(
  { db, userId }: Pick<ServiceContext, "db" | "userId">,
  day: DayWindow,
  ids?: readonly string[],
) {
  const ago = reviewDaysAgo(day);
  const enoughMisses = db
    .select({ cardId: schema.reviews.cardId })
    .from(schema.reviews)
    .where(
      and(
        eq(schema.reviews.userId, userId),
        eq(schema.reviews.rating, 1),
        lt(schema.reviews.reviewedAt, day.start),
      ),
    )
    .groupBy(schema.reviews.cardId)
    .having(sql`count(*) >= ${SLIPPING_FORGOTTEN_DAYS}`);
  const firsts = db
    .select({
      cardId: sql<string>`${schema.reviews.cardId}`.as("card_id"),
      rating: sql<number>`${schema.reviews.rating}`.as("rating"),
      ago: ago.as("ago"),
      nth: sql<number>`row_number() over (partition by ${schema.reviews.cardId}, ${ago} order by ${schema.reviews.reviewedAt}, ${schema.reviews.id})`.as(
        "nth",
      ),
    })
    .from(schema.reviews)
    .innerJoin(schema.cards, eq(schema.cards.id, schema.reviews.cardId))
    .innerJoin(schema.decks, eq(schema.decks.id, schema.cards.deckId))
    .leftJoin(schema.reviewUndos, eq(schema.reviewUndos.reviewId, schema.reviews.id))
    .where(
      and(
        slippingReviewsWhere(userId),
        lt(schema.reviews.reviewedAt, day.start),
        ids ? inArray(schema.reviews.cardId, ids) : inArray(schema.reviews.cardId, enoughMisses),
      ),
    )
    .as("firsts");
  const recent = db
    .select({
      cardId: sql<string>`${firsts.cardId}`.as("card_id"),
      rating: sql<number>`${firsts.rating}`.as("rating"),
      recency:
        sql<number>`row_number() over (partition by ${firsts.cardId} order by ${firsts.ago})`.as(
          "recency",
        ),
    })
    .from(firsts)
    .where(eq(firsts.nth, 1))
    .as("recent");
  return db
    .select({ id: sql<string>`${recent.cardId}`.as("slipping_card_id") })
    .from(recent)
    .where(lte(recent.recency, SLIPPING_RECENT_DAYS))
    .groupBy(sql`${recent.cardId}`)
    .having(
      sql`sum(case when ${recent.rating} = 1 then 1 else 0 end) >= ${SLIPPING_FORGOTTEN_DAYS}`,
    );
}

export async function slippingForCards(
  ctx: ServiceContext,
  day: DayWindow,
  ids: readonly string[],
) {
  const rows = await selectIn(ids, (slice) => slippingCardIds(ctx, day, slice), 500);
  return new Set(rows.map((row) => row.id));
}
