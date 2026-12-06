import { eq } from "@lymi/core/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Db, schema } from "../db";
import { addCards } from "./cards";
import type { ServiceContext } from "./context";
import { createDeck } from "./decks";
import { yearRecap } from "./recap";
import { gradeCard } from "./review";
import { setReviewTimezone, undoReview } from "./review-days";
import { holdNoon } from "./test-clock";
import { learner, testDb } from "./test-db";

let db: Db;
let dispose: () => Promise<void>;
let people = 0;

beforeAll(async () => {
  holdNoon();
  ({ db, dispose } = await testDb());
}, 60_000);

afterAll(async () => {
  vi.useRealTimers();
  await dispose();
});

async function setup(timezone: string, terms: string[]) {
  people += 1;
  const ctx = await learner(db, `recap-${people}`, `Recap ${people}`);
  await setReviewTimezone(ctx, { mode: "manual", timezone });
  const deck = await createDeck(ctx, { name: "Lesson", defaultLanguage: "et" });
  const outcomes = await addCards(
    ctx,
    terms.map((term) => ({ deckId: deck.id, term })),
  );
  const cards = outcomes.flatMap((o) => (o.status === "added" ? [o.card] : []));
  return { ctx, deck, cards };
}

const grade = (ctx: ServiceContext, cardId: string) =>
  gradeCard(ctx, { cardId, direction: "recognition", rating: 3, reviewedAt: new Date() });

const thisYear = () => new Date().getUTCFullYear();

describe("yearRecap", () => {
  it("counts only the reviews the learner made and kept", async () => {
    const { ctx, cards } = await setup("UTC", ["maja", "koer", "kass"]);
    const [kept, undone, imported] = cards;
    if (!kept || !undone || !imported) throw new Error("cards were not added");
    await grade(ctx, kept.id);
    const { reviewId } = await grade(ctx, undone.id);
    if (!reviewId) throw new Error("the grade was not recorded");
    await undoReview(ctx, reviewId);
    await grade(ctx, imported.id);
    await db
      .update(schema.reviews)
      .set({ source: "import" })
      .where(eq(schema.reviews.cardId, imported.id));

    const recap = await yearRecap(ctx, { year: thisYear() });

    expect(recap.reviews.total).toBe(1);
    expect(recap.grades).toEqual({ forgot: 0, hard: 0, good: 1, easy: 0 });
  });

  it("puts a review in the hour of the learner's own time zone", async () => {
    const { ctx, cards } = await setup("Asia/Tokyo", ["vesi"]);
    const card = cards[0];
    if (!card) throw new Error("card was not added");
    await grade(ctx, card.id);

    const recap = await yearRecap(ctx, { year: thisYear() });

    expect(recap.peakHour).toBe(21);
    expect(recap.type).toBe("evening");
  });

  it("tells apart cards the learner wrote, an assistant added and other ways", async () => {
    const { ctx, deck } = await setup("UTC", ["üks", "kaks"]);
    await addCards({ ...ctx, actor: "mcp" }, [{ deckId: deck.id, term: "kolm" }]);
    await addCards({ ...ctx, actor: "system" }, [{ deckId: deck.id, term: "neli" }]);

    const recap = await yearRecap(ctx, { year: thisYear() });

    expect(recap.cardsAdded).toMatchObject({
      total: 4,
      wrote: 2,
      assistant: 1,
      imported: 0,
      other: 1,
    });
  });
});
