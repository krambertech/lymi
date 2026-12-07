import { CardInput, SettingsPatch } from "@lymi/core";
import { and, eq } from "@lymi/core/db";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { type Db, schema } from "../db";
import type { AnalyticsEvent } from "./analytics";
import { analyticsContext } from "./analytics-context";
import { addCards } from "./cards";
import type { ServiceContext } from "./context";
import { createDeck } from "./decks";
import { gradeCard, reviewQueue } from "./review";
import { reviewForecast } from "./review-forecast";
import { getSettings, updateSettings } from "./settings";
import { holdNoon } from "./test-clock";
import { learner, testDb } from "./test-db";

const DAY = 86_400_000;

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await testDb());
}, 60_000);

afterAll(async () => {
  await dispose();
});

afterEach(() => {
  vi.useRealTimers();
});

function listening(who: ServiceContext) {
  const events: AnalyticsEvent[] = [];
  const ctx: ServiceContext = {
    ...who,
    analytics: { writeDataPoint: () => {}, capture: (event) => events.push(event) },
  };
  return { ctx, events };
}

async function cards(who: ServiceContext, terms: readonly string[]) {
  const deck = await createDeck(who, { name: "Estonian", defaultLanguage: "et" });
  const outcomes = await addCards(
    who,
    terms.map((term) => CardInput.parse({ deckId: deck.id, term, meaning: `${term} meaning` })),
  );
  return outcomes.map((outcome) => {
    if (outcome.status !== "added") throw new Error("not added");
    return outcome.card.id;
  });
}

async function due(who: ServiceContext, cardId: string) {
  const [state] = await db
    .select({ due: schema.cardStates.due })
    .from(schema.cardStates)
    .where(
      and(
        eq(schema.cardStates.userId, who.userId),
        eq(schema.cardStates.cardId, cardId),
        eq(schema.cardStates.direction, "recognition"),
      ),
    );
  return state?.due ?? null;
}

describe("the recall level", () => {
  it("is 0.9 until chosen, takes only the three levels, and records each choice once", async () => {
    const { ctx, events } = listening(await learner(db, "levels", "Levels"));
    expect(await getSettings(ctx)).toMatchObject({ recallLevel: 0.9, recallLevelChosenAt: null });
    expect(SettingsPatch.safeParse({ recallLevel: 0.8 }).success).toBe(false);
    expect(SettingsPatch.safeParse({ recallLevel: 0.95 }).success).toBe(true);

    await updateSettings(ctx, { recallLevel: 0.9 });
    await updateSettings(ctx, { recallLevel: 0.95 });
    await updateSettings(ctx, { recallLevel: 0.95 });
    const back = await updateSettings(ctx, { recallLevel: 0.9 });

    expect(back.recallLevel).toBe(0.9);
    expect(back.recallLevelChosenAt).not.toBeNull();
    expect(events.filter((e) => e.name === "recall_level_set")).toEqual([
      { name: "recall_level_set", value: 90, is_change: false },
      { name: "recall_level_set", value: 95, is_change: true },
      { name: "recall_level_set", value: 90, is_change: true },
    ]);
    const audits = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.userId, ctx.userId));
    expect(audits.filter((a) => a.action === "recall_level.set")).toHaveLength(3);
    expect((await analyticsContext(db, ctx.userId)).recall_level).toBe(90);
  });

  it("can be set by a connected app, as the app language can", async () => {
    const who = await learner(db, "levels-app", "App");
    const updated = await updateSettings({ ...who, actor: "mcp" }, { recallLevel: 0.85 });
    expect(updated.recallLevel).toBe(0.85);
  });

  it("schedules the next grade at the level and previews the date that grade gets", async () => {
    const standard = await learner(db, "levels-standard", "Standard");
    const more = await learner(db, "levels-more", "More");
    await updateSettings(more, { recallLevel: 0.95 });
    const first = new Date(Date.now() - 20 * DAY);
    const second = new Date(Date.now() - 10 * DAY);
    const intervals: number[] = [];
    for (const who of [standard, more]) {
      const [cardId] = await cards(who, ["tere"]);
      if (!cardId) throw new Error("no card");
      await gradeCard(who, { cardId, direction: "recognition", rating: 3, reviewedAt: first });
      const graded = await gradeCard(who, {
        cardId,
        direction: "recognition",
        rating: 3,
        reviewedAt: second,
      });
      if (!("due" in graded)) throw new Error("not graded");
      intervals.push((Date.parse(graded.due) - second.getTime()) / DAY);
    }
    const [atStandard, atMore] = intervals as [number, number];
    expect(atMore).toBeGreaterThanOrEqual(1);
    expect(atMore).toBeLessThan(atStandard);

    const [cardId] = await cards(more, ["kass"]);
    if (!cardId) throw new Error("no card");
    holdNoon();
    const queue = await reviewQueue(more);
    const item = queue.items.find((entry) => entry.card.id === cardId);
    if (!item) throw new Error("not queued");
    const graded = await gradeCard(more, { cardId, direction: "recognition", rating: 3 });
    if (!("due" in graded)) throw new Error("not graded");
    expect(item.next[3]).toBe(graded.due);
  });

  it("moves no due date when it changes", async () => {
    const who = await learner(db, "levels-still", "Still");
    const [cardId] = await cards(who, ["koer"]);
    if (!cardId) throw new Error("no card");
    await gradeCard(who, {
      cardId,
      direction: "recognition",
      rating: 3,
      reviewedAt: new Date(Date.now() - 3 * DAY),
    });
    const before = await due(who, cardId);
    await updateSettings(who, { recallLevel: 0.95 });
    expect(await due(who, cardId)).toEqual(before);
  });
});

describe("the review forecast", () => {
  it("runs the learner's cards and pace forward 30 days at each level beside the goal", async () => {
    holdNoon();
    const who = await learner(db, "forecast", "Forecast");
    const ids = await cards(who, ["üks", "kaks", "kolm", "neli", "viis", "kuus", "seitse"]);
    const started = ids.slice(0, 5);
    for (const [i, cardId] of started.entries()) {
      const daysAgo = i < 3 ? 12 : 3;
      await gradeCard(who, {
        cardId,
        direction: "recognition",
        rating: 3,
        reviewedAt: new Date(Date.now() - daysAgo * DAY),
      });
    }

    const forecast = await reviewForecast(who, { zone: "Europe/Tallinn" });

    expect(forecast).toMatchObject({ days: 30, goal: 50, recallLevel: 0.9, newPerDay: 0.4 });
    expect(forecast.levels.map((level) => level.recallLevel)).toEqual([0.85, 0.9, 0.95]);
    for (const level of forecast.levels) expect(level.reviews).toHaveLength(30);
    const total = (i: number) => (forecast.levels[i]?.reviews ?? []).reduce((sum, n) => sum + n, 0);
    expect(total(0)).toBeLessThan(total(1));
    expect(total(1)).toBeLessThan(total(2));
    expect(await reviewForecast(who, { zone: "Europe/Tallinn" })).toEqual(forecast);
  });

  it("leaves a card already reviewed today for tomorrow, as the draw does", async () => {
    holdNoon();
    const who = await learner(db, "forecast-today", "Today");
    const [cardId] = await cards(who, ["maja"]);
    if (!cardId) throw new Error("no card");
    await gradeCard(who, { cardId, direction: "recognition", rating: 2 });

    const forecast = await reviewForecast(who, { zone: "Europe/Tallinn" });

    for (const level of forecast.levels) {
      expect(level.reviews[0]).toBe(0);
      expect(level.reviews[1]).toBeGreaterThan(0);
    }
  });
});
