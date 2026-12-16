import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { CardInput } from "@lymi/core";
import { eventProperties } from "@lymi/core/analytics";
import { eq, sql } from "@lymi/core/db";
import { default_w } from "ts-fsrs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Db, schema } from "../db";
import type { Fitter } from "../scheduler/fsrs-rs";
import { MIN_TARGETS, targetsOf, weightsFrom } from "../scheduler/history";
import {
  FORGETFUL_WEIGHTS,
  historyOf,
  type SyntheticReview,
  syntheticReviews,
} from "../scheduler/test-synthetic";
import { addCards } from "./cards";
import type { ServiceContext } from "./context";
import { createDeck } from "./decks";
import {
  dueTrigger,
  type FitRunParams,
  fitInputs,
  fittedEvent,
  fitWeights,
  learnerProfile,
  queueFit,
  queueScheduleFits,
  readGradeHistory,
  recordFit,
  reviewsUntilTuned,
  tunedWeights,
} from "./scheduler";
import { updateSettings } from "./settings";
import { learner, testDb } from "./test-db";

vi.hoisted(() => {
  Object.assign(globalThis, { self: new EventTarget() });
});

const { fsrsRsFitter } = await import("../scheduler/fsrs-rs");

const fitter = fsrsRsFitter(
  readFileSync(createRequire(import.meta.url).resolve("fsrs-browser/fsrs_browser_bg.wasm")),
);

const DAY = 86_400_000;
const NOW = new Date(Date.UTC(2026, 11, 7, 12));

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await testDb());
}, 60_000);

afterAll(async () => {
  await dispose();
});

async function seeded(id: string, reviews: readonly SyntheticReview[]) {
  const who = await learner(db, id, id);
  const deck = await createDeck(who, { name: "Italiano", defaultLanguage: "it" });
  const cards = new Set(reviews.map((r) => r.card)).size;
  for (let start = 0; start < cards; start += 200) {
    const terms = Array.from(
      { length: Math.min(200, cards - start) },
      (_, i) => `parola ${start + i}`,
    );
    await addCards(
      who,
      terms.map((term) => CardInput.parse({ deckId: deck.id, term, meaning: term })),
    );
  }
  const states = await db
    .select({ id: schema.cardStates.id, cardId: schema.cardStates.cardId })
    .from(schema.cardStates)
    .where(eq(schema.cardStates.userId, id));
  const rows = reviews.map((review, i) => {
    const state = states[review.card];
    if (!state) throw new Error("not enough card states");
    return {
      id: `${id}-review-${i}`,
      userId: id,
      cardId: state.cardId,
      stateId: state.id,
      rating: review.rating,
      at: review.at,
      aid: review.aided ? "hint" : null,
    };
  });
  for (let start = 0; start < rows.length; start += 500) {
    const chunk = JSON.stringify(rows.slice(start, start + 500));
    await db.run(sql`
      insert into reviews (id, user_id, card_id, card_state_id, direction, rating, state,
        elapsed_days, scheduled_days, stability_after, difficulty_after, reviewed_at, source, aid)
      select r.value ->> 'id', r.value ->> 'userId', r.value ->> 'cardId', r.value ->> 'stateId',
        'forward', r.value ->> 'rating', 2, 0, 0, 1, 5, r.value ->> 'at', 'web', r.value ->> 'aid'
      from json_each(${chunk}) r`);
  }
  return who;
}

describe("reading a learner's grades", () => {
  let who: ServiceContext;
  const reviews = syntheticReviews({ reviews: 600, seed: 3 });

  beforeAll(async () => {
    who = await seeded("reader", reviews);
  }, 60_000);

  it("reads every grade, grouped by card state in time order", async () => {
    const read = await readGradeHistory(db, who.userId);
    const expected = historyOf(reviews);
    expect(read.ratings.length).toBe(reviews.length);
    expect([...read.lengths].sort()).toEqual([...expected.lengths].sort());
    expect(read.aided.reduce((a, b) => a + b, 0)).toBe(reviews.filter((r) => r.aided).length);
    let start = 0;
    for (const length of read.lengths) {
      for (let k = start + 1; k < start + length; k++) {
        expect(read.at[k]).toBeGreaterThanOrEqual(read.at[k - 1] as number);
      }
      start += length;
    }
  });

  it("leaves out an undone grade", async () => {
    await db.insert(schema.reviewUndos).values({
      reviewId: `${who.userId}-review-10`,
      userId: who.userId,
      undoneAt: NOW,
    });
    expect((await readGradeHistory(db, who.userId)).ratings.length).toBe(reviews.length - 1);
  });
});

describe("reading a long history", () => {
  it("reads every grade across pages, even where many share one moment", async () => {
    const reviews = syntheticReviews({ reviews: 5200, seed: 21 }).map((review) => ({
      ...review,
      at: Math.floor(review.at / DAY) * DAY,
    }));
    const who = await seeded("pager", reviews);
    const read = await readGradeHistory(db, who.userId);
    expect(read.ratings.length).toBe(reviews.length);
    expect(read.lengths.reduce((a, b) => a + b, 0)).toBe(reviews.length);
  }, 120_000);
});

describe("fitting", () => {
  it("adopts a fit that predicts a forgetful learner better than the defaults", async () => {
    const history = historyOf(syntheticReviews({ reviews: 4000 }));
    const result = await fitWeights(history, null, [], fitter);
    expect(result.outcome).toBe("adopted");
    if (result.outcome !== "adopted") return;
    expect(result.change).toBeLessThan(0);
    expect(result.weights).toHaveLength(21);
    expect(result.weights[0]!).toBeLessThan(default_w[0]!);
  }, 60_000);

  it("keeps weights that already describe the learner", async () => {
    const history = historyOf(syntheticReviews({ reviews: 4000 }));
    const result = await fitWeights(history, weightsFrom(FORGETFUL_WEIGHTS), [], fitter);
    expect(result.outcome).toBe("kept");
    if (result.outcome === "kept") expect(result.change).toBeGreaterThanOrEqual(0);
  }, 60_000);

  it("adopts Anki's weights when they beat both the fit and the defaults", async () => {
    const history = historyOf(syntheticReviews({ reviews: 3000, seed: 11 }));
    const stuck: Fitter = async () => Float32Array.from(default_w);
    const result = await fitWeights(history, null, [[...FORGETFUL_WEIGHTS]], stuck);
    expect(result).toMatchObject({ outcome: "adopted", weights: weightsFrom(FORGETFUL_WEIGHTS) });
  });

  it("keeps the weights in use when a refit gains less than rounding shows", async () => {
    const history = historyOf(syntheticReviews({ reviews: 3000, seed: 13 }));
    const current = weightsFrom(FORGETFUL_WEIGHTS)!;
    const nudged: Fitter = async () =>
      Float32Array.from(current.map((w, i) => (i === 0 ? w + 0.0001 : w)));
    const result = await fitWeights(history, current, [], nudged);
    expect(result).toMatchObject({ outcome: "kept", change: 0 });
  });

  it("reports a fit as schedule_fitted with a review bucket and the change in log loss", () => {
    const event = fittedEvent(
      { outcome: "adopted", reviews: 1554, change: -0.007, weights: [] },
      "import",
    );
    expect(event).toEqual({
      name: "schedule_fitted",
      outcome: "adopted",
      trigger: "import",
      reviews: "500-1999",
      log_loss_change: -0.007,
    });
    expect(eventProperties(event.name, event, "worker")).toMatchObject({ outcome: "adopted" });
    expect(fittedEvent({ outcome: "failed" }, "monthly")).toEqual({
      name: "schedule_fitted",
      outcome: "failed",
      trigger: "monthly",
    });
  });

  it("waits for 64 unaided targets", async () => {
    const history = historyOf(syntheticReviews({ reviews: 60 }));
    const unused: Fitter = async () => {
      throw new Error("fitted too early");
    };
    expect(await fitWeights(history, null, [], unused)).toMatchObject({
      outcome: "too_little_history",
      reviews: 60,
    });
  });
});

describe("when a fit is due", () => {
  const at = NOW;
  it("starts once a learner has 64 reviews", () => {
    expect(
      dueTrigger({ reviews: 63, fittedAt: null, fittedReviews: 0, retryAtReviews: null }, at),
    ).toBeNull();
    expect(
      dueTrigger({ reviews: 64, fittedAt: null, fittedReviews: 0, retryAtReviews: null }, at),
    ).toBe("doubled");
  });

  it("comes back when reviews double, or after a month with new reviews", () => {
    const recent = new Date(at.getTime() - 5 * DAY);
    const old = new Date(at.getTime() - 31 * DAY);
    expect(
      dueTrigger({ reviews: 199, fittedAt: recent, fittedReviews: 100, retryAtReviews: null }, at),
    ).toBeNull();
    expect(
      dueTrigger({ reviews: 200, fittedAt: recent, fittedReviews: 100, retryAtReviews: null }, at),
    ).toBe("doubled");
    expect(
      dueTrigger({ reviews: 101, fittedAt: old, fittedReviews: 100, retryAtReviews: null }, at),
    ).toBe("monthly");
    expect(
      dueTrigger({ reviews: 100, fittedAt: old, fittedReviews: 100, retryAtReviews: null }, at),
    ).toBeNull();
  });
});

async function claim(userId: string, at = NOW) {
  const run = await queueFit(
    db,
    { create: async ({ params }) => params },
    { userId, trigger: "import" },
    at,
  );
  if (!run) throw new Error("Fit already queued");
  return run;
}

describe("a fit with too little history", () => {
  it("comes back once enough more reviews could supply the missing targets", async () => {
    const who = await learner(db, "short", "Short");
    await recordFit(
      db,
      await claim(who.userId),
      { outcome: "too_little_history", reviews: 100, targets: 0 },
      NOW,
    );
    const [row] = await db
      .select()
      .from(schema.learnerSchedulers)
      .where(eq(schema.learnerSchedulers.userId, who.userId));
    expect(row).toMatchObject({ fittedReviews: 0, retryAtReviews: 164 });
    const soon = new Date(NOW.getTime() + 5 * DAY);
    const state = { fittedAt: NOW, fittedReviews: 0, retryAtReviews: 164 };
    expect(dueTrigger({ ...state, reviews: 163 }, soon)).toBeNull();
    expect(dueTrigger({ ...state, reviews: 164 }, soon)).toBe("doubled");
  });
});

describe("a failed fit", () => {
  it("waits for the learner's reviews to double before trying again", async () => {
    const who = await learner(db, "failing", "Failing");
    await recordFit(db, await claim(who.userId), { outcome: "failed", reviews: 80 }, NOW);
    const [row] = await db
      .select()
      .from(schema.learnerSchedulers)
      .where(eq(schema.learnerSchedulers.userId, who.userId));
    expect(row).toMatchObject({ fittedReviews: 0, retryAtReviews: 160 });
    const tomorrow = new Date(NOW.getTime() + DAY);
    expect(dueTrigger({ ...row!, reviews: 159 }, tomorrow)).toBeNull();
    expect(dueTrigger({ ...row!, reviews: 160 }, tomorrow)).toBe("doubled");
  });
});

describe("queueing", () => {
  const created: FitRunParams[] = [];
  const queue = {
    create: async ({ params }: { params: FitRunParams }) => {
      created.push(params);
    },
  };

  it("queues a learner once after an import that brought a log", async () => {
    const who = await learner(db, "importer", "Importer");
    await db.insert(schema.learnerSchedulers).values({ userId: who.userId, importedAt: NOW });
    expect(await queueScheduleFits(db, queue, NOW, { sweep: false })).toEqual({
      queued: 1,
      failed: 0,
    });
    expect(
      await queueScheduleFits(db, queue, new Date(NOW.getTime() + 15 * 60_000), {
        sweep: false,
      }),
    ).toEqual({ queued: 0, failed: 0 });
    expect(created).toEqual([{ userId: who.userId, trigger: "import", queuedAt: NOW.getTime() }]);
    await recordFit(db, created[0]!, { outcome: "kept", reviews: 900, change: 0.01 }, NOW);
    expect(
      await queueScheduleFits(db, queue, new Date(NOW.getTime() + 30 * 60_000), { sweep: false }),
    ).toEqual({ queued: 0, failed: 0 });
  });

  it("fits again after an import that landed while a fit was running, keeping its weights", async () => {
    const who = await learner(db, "racer", "Racer");
    const landed = new Date(NOW.getTime() + 60_000);
    await db
      .insert(schema.learnerSchedulers)
      .values({ userId: who.userId, importedAt: landed, candidates: [[...FORGETFUL_WEIGHTS]] });
    await recordFit(
      db,
      await claim(who.userId),
      { outcome: "kept", reviews: 900, change: 0 },
      NOW,
      new Date(NOW.getTime() + 120_000),
    );
    expect((await fitInputs(db, who.userId)).candidates).toHaveLength(1);
    created.length = 0;
    await queueScheduleFits(db, queue, new Date(NOW.getTime() + 15 * 60_000), { sweep: false });
    expect(created).toEqual([
      { userId: who.userId, trigger: "import", queuedAt: NOW.getTime() + 15 * 60_000 },
    ]);
    await recordFit(
      db,
      created[0]!,
      { outcome: "kept", reviews: 900, change: 0 },
      new Date(created[0]!.queuedAt),
    );
  });

  it("leaves a learner who turned tuning off alone", async () => {
    const who = await learner(db, "standard", "Standard");
    await updateSettings(who, { tunedSchedule: false });
    await db.insert(schema.learnerSchedulers).values({ userId: who.userId, importedAt: NOW });
    created.length = 0;
    await queueScheduleFits(db, queue, NOW, { sweep: false });
    expect(created).toEqual([]);
  });

  it("finds an active learner with enough reviews in the daily sweep", async () => {
    const who = await seeded("sweeper", syntheticReviews({ reviews: 120, seed: 5 }));
    await db.insert(schema.learnerOpenings).values({ userId: who.userId, openedAt: NOW });
    created.length = 0;
    await queueScheduleFits(db, queue, NOW, { sweep: true });
    expect(created).toContainEqual({
      userId: who.userId,
      trigger: "doubled",
      queuedAt: NOW.getTime(),
    });
  });

  it("requeues a run that never finished after six hours", async () => {
    const who = await learner(db, "stalled", "Stalled");
    await db
      .insert(schema.learnerSchedulers)
      .values({ userId: who.userId, importedAt: NOW, queuedAt: NOW });
    created.length = 0;
    await queueScheduleFits(db, queue, new Date(NOW.getTime() + 60 * 60_000), { sweep: false });
    expect(created).toEqual([]);
    await queueScheduleFits(db, queue, new Date(NOW.getTime() + 7 * 3_600_000), { sweep: false });
    expect(created).toEqual([
      { userId: who.userId, trigger: "import", queuedAt: NOW.getTime() + 7 * 3_600_000 },
    ]);
  });

  it("keeps a replacement fit in charge when the stalled fit finishes", async () => {
    const { userId } = await learner(db, "replaced", "Replaced");
    await db.insert(schema.learnerSchedulers).values({ userId, importedAt: NOW });
    const later = new Date(NOW.getTime() + 7 * 3_600_000);
    created.length = 0;
    await queueScheduleFits(db, queue, NOW, { sweep: false });
    await queueScheduleFits(db, queue, later, { sweep: false });
    const runs = created.filter((run) => run.userId === userId);
    expect(runs).toHaveLength(2);
    const stale = {
      outcome: "adopted" as const,
      reviews: 500,
      change: -0.01,
      weights: [...default_w],
    };
    await recordFit(db, runs[0]!, stale, NOW, later);
    expect.soft(await tunedWeights(db, userId)).toBeNull();
    expect(await recordFit(db, runs[0]!, { outcome: "off" }, NOW, later)).toBe(false);
    await recordFit(
      db,
      runs[1]!,
      { ...stale, reviews: 900, weights: [...FORGETFUL_WEIGHTS] },
      later,
    );
    expect(await tunedWeights(db, userId)).toEqual(FORGETFUL_WEIGHTS);
    await recordFit(db, runs[0]!, stale, NOW, later);
    expect(await tunedWeights(db, userId)).toEqual(FORGETFUL_WEIGHTS);
    expect(await recordFit(db, runs[0]!, { outcome: "failed", reviews: 500 }, NOW, later)).toBe(
      false,
    );
  });
});

describe("adopted weights", () => {
  it("schedule only while tuning is on", async () => {
    const who = await learner(db, "adopter", "Adopter");
    const weights = weightsFrom(FORGETFUL_WEIGHTS)!;
    await recordFit(
      db,
      await claim(who.userId),
      { outcome: "adopted", reviews: 500, change: -0.02, weights },
      NOW,
    );
    expect(await tunedWeights(db, who.userId)).toEqual(weights);
    expect((await fitInputs(db, who.userId)).current).toEqual(weights);
    await updateSettings(who, { tunedSchedule: false });
    expect(await tunedWeights(db, who.userId)).toBeNull();
    expect((await fitInputs(db, who.userId)).tuned).toBe(false);
  });

  it("schedule at the learner's recall level, tuned or not", async () => {
    const who = await learner(db, "leveled", "Leveled");
    const weights = weightsFrom(FORGETFUL_WEIGHTS)!;
    await updateSettings(who, { recallLevel: 0.95 });
    expect(await learnerProfile(db, who.userId)).toEqual({ retention: 0.95 });
    await recordFit(
      db,
      await claim(who.userId),
      { outcome: "adopted", reviews: 500, change: -0.02, weights },
      NOW,
    );
    expect(await learnerProfile(db, who.userId)).toEqual({ retention: 0.95, weights });
    await updateSettings(who, { tunedSchedule: false });
    expect(await learnerProfile(db, who.userId)).toEqual({ retention: 0.95 });
  });

  it("clear Anki's candidates once they have been scored", async () => {
    const who = await learner(db, "candidate", "Candidate");
    await db
      .insert(schema.learnerSchedulers)
      .values({ userId: who.userId, candidates: [[...FORGETFUL_WEIGHTS]] });
    expect((await fitInputs(db, who.userId)).candidates).toHaveLength(1);
    await recordFit(
      db,
      await claim(who.userId),
      { outcome: "too_little_history", reviews: 10, targets: 2 },
      NOW,
    );
    expect((await fitInputs(db, who.userId)).candidates).toHaveLength(1);
    await recordFit(
      db,
      await claim(who.userId, new Date(NOW.getTime() + DAY)),
      { outcome: "kept", reviews: 500, change: 0 },
      new Date(NOW.getTime() + DAY),
    );
    expect((await fitInputs(db, who.userId)).candidates).toEqual([]);
  });
});

describe("reviews until the first fit", () => {
  it("counts the unaided grades a day after the one before that are still missing", async () => {
    const reviews = syntheticReviews({ reviews: 50, seed: 9 });
    const who = await seeded("beginner", reviews);
    const targets = targetsOf(historyOf(reviews)).length;
    expect(targets).toBeLessThan(MIN_TARGETS);
    expect(await reviewsUntilTuned(db, who.userId)).toBe(MIN_TARGETS - targets);
  }, 60_000);

  it("is 0 once there are enough grades, or once weights are adopted", async () => {
    const enough = await seeded("practised", syntheticReviews({ reviews: 600, seed: 4 }));
    expect(await reviewsUntilTuned(db, enough.userId)).toBe(0);
    const fresh = await learner(db, "fitted", "Fitted");
    expect(await reviewsUntilTuned(db, fresh.userId)).toBe(MIN_TARGETS);
    await recordFit(
      db,
      await claim(fresh.userId),
      { outcome: "adopted", reviews: 500, change: -0.02, weights: weightsFrom(FORGETFUL_WEIGHTS)! },
      NOW,
    );
    expect(await reviewsUntilTuned(db, fresh.userId)).toBe(0);
  }, 60_000);
});
