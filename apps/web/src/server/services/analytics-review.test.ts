import { eq } from "@lymi/core/db";
import { default_w } from "ts-fsrs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type Db, schema } from "../db";
import type { AnalyticsWriter } from "./analytics";
import { recordFirstReview } from "./analytics-review";
import { addCards } from "./cards";
import { createDeck } from "./decks";
import { addPublishedDeck, publishDeck } from "./publications";
import { gradeCard } from "./review";
import { updateSettings } from "./settings";
import { learner, testDb } from "./test-db";

let db: Db;
let dispose: () => Promise<void>;
beforeAll(async () => {
  ({ db, dispose } = await testDb());
}, 60000);
afterAll(async () => {
  await dispose();
});

function writer(capture = vi.fn()) {
  const work: Promise<void>[] = [];
  const analytics: AnalyticsWriter = {
    capture,
    writeDataPoint: vi.fn(),
    later: (run) => {
      work.push(run());
    },
  };
  return { analytics, capture, settled: () => Promise.all(work.splice(0)) };
}
it("adds, joins and activates a published deck once, without private fields", async () => {
  const publisher = await learner(db, "analytics-publisher", "Publisher");
  const student = await learner(db, "analytics-student", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(publisher, { name: "Private title", defaultLanguage: "et" });
  const [added] = await addCards(publisher, [
    { deckId: deck.id, term: "private word", meaning: "private meaning" },
  ]);
  if (added?.status !== "added") throw new Error("Card not added");
  await publishDeck(
    publisher,
    deck.id,
    {
      slug: "analytics-example",
      summary: "Public summary",
      meaningLanguage: "en",
      publisher: "Lymi",
      sources: [],
    },
    new Set(["analytics-publisher@lymi.test"]),
  );
  await addPublishedDeck(ctx, "analytics-example");
  await addPublishedDeck(ctx, "analytics-example");
  const grade = {
    cardId: added.card.id,
    direction: "recognition" as const,
    rating: 3 as const,
    reviewedAt: new Date(),
  };
  await gradeCard(ctx, grade);
  await settled();
  await gradeCard(ctx, grade);
  await settled();
  const events = capture.mock.calls.map((call) => call[0]);
  expect(events.filter((event) => event.name === "deck_added")).toEqual([
    { name: "deck_added", deck_slug: "analytics-example" },
  ]);
  expect(events.filter((event) => event.name === "first_session_started")).toEqual([
    { name: "first_session_started", deck_slug: "analytics-example" },
  ]);
  expect(events.filter((event) => event.name === "welcome_step_finished")).toEqual([
    { name: "welcome_step_finished", step_name: "deck", skipped: false },
    { name: "welcome_step_finished", step_name: "review", skipped: false },
  ]);
  expect(events.filter((event) => event.name === "review_graded")).toHaveLength(1);
  expect(JSON.stringify(events)).not.toContain("private");
  await db.delete(schema.reviews).where(eq(schema.reviews.userId, student.userId));
  recordFirstReview(ctx, deck.id, { id: "later-review", reviewedAt: new Date() });
  await settled();
  expect(
    capture.mock.calls.filter((call) => call[0].name === "first_session_started"),
  ).toHaveLength(1);
});
it("does not manufacture first activation for historical learners", async () => {
  const student = await learner(db, "historical-learner", "Learner");
  const deck = await createDeck(student, { name: "History" });
  const [added] = await addCards(student, [{ deckId: deck.id, term: "historical" }]);
  if (added?.status !== "added") throw new Error("Card not added");
  await gradeCard(student, { cardId: added.card.id, direction: "recognition", rating: 3 });
  const { analytics, capture, settled } = writer();
  recordFirstReview({ ...student, analytics }, deck.id, {
    id: "later-review",
    reviewedAt: new Date(),
  });
  await settled();
  expect(capture).not.toHaveBeenCalled();
});
it("does not fail a stored grade when analytics storage is unavailable", async () => {
  const { analytics, settled } = writer();
  const ctx = {
    db: {
      select: () => {
        throw new Error("unavailable");
      },
    } as unknown as Db,
    userId: "opaque-id",
    actor: "user" as const,
    analytics,
  };
  recordFirstReview(ctx, "deck", { id: "review", reviewedAt: new Date() });
  await expect(settled()).resolves.toEqual([undefined]);
});
it("activates the earlier grade when a later one's marker runs first", async () => {
  const student = await learner(db, "racing-learner", "Learner");
  const deck = await createDeck(student, { name: "Race" });
  const added = await addCards(student, [
    { deckId: deck.id, term: "first" },
    { deckId: deck.id, term: "second" },
  ]);
  const queued: (() => Promise<void>)[] = [];
  const capture = vi.fn();
  const ctx = {
    ...student,
    analytics: {
      capture,
      writeDataPoint: vi.fn(),
      later: (run: () => Promise<void>) => queued.push(run),
    },
  };
  const now = Date.now();
  for (const [index, outcome] of added.entries()) {
    if (outcome.status !== "added") throw new Error("Card not added");
    await gradeCard(ctx, {
      cardId: outcome.card.id,
      direction: "recognition",
      rating: 3,
      reviewedAt: new Date(now + index),
    });
  }
  for (const run of queued.reverse()) await run();
  expect(capture.mock.calls.filter((call) => call[0].name === "welcome_step_finished")).toEqual([
    [{ name: "welcome_step_finished", step_name: "review", skipped: false }],
  ]);
});

it("names the language whose reading was drawn, so Chinese, Japanese and Russian chart apart", async () => {
  const student = await learner(db, "analytics-reading-language", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const ids: string[] = [];
  for (const [language, term, pronunciation] of [
    ["zh-TW", "學習", "xue2 xi2"],
    ["ja", "見る", "みる"],
    ["ru", "замок", "замо́к"],
    ["ru-RU", "мука", "[mʊˈka]"],
    ["ko", "학교", "hakgyo"],
  ] as const) {
    const deck = await createDeck(ctx, { name: language, defaultLanguage: language });
    const [added] = await addCards(ctx, [{ deckId: deck.id, term, meaning: "m", pronunciation }]);
    ids.push(added?.status === "added" ? added.card.id : "");
  }
  for (const cardId of ids) {
    await gradeCard(ctx, { cardId, direction: "recognition", rating: 3, reviewedAt: new Date() });
  }
  await settled();
  const graded = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded")
    .map((event) => [event.reading, event.reading_language]);
  expect(graded).toEqual([
    ["cue", "zh"],
    ["cue", "ja"],
    ["cue", "ru"],
    [undefined, undefined],
    [undefined, undefined],
  ]);
});

it("leaves out where the stress showed for a phone that draws it only after the reveal", async () => {
  const student = await learner(db, "analytics-stress-since", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(ctx, { name: "Слова", defaultLanguage: "ru" });
  const [lock, eat] = await addCards(ctx, [
    { deckId: deck.id, term: "замок", meaning: "a lock", pronunciation: "замо́к" },
    { deckId: deck.id, term: "食べる", meaning: "to eat", pronunciation: "たべる", language: "ja" },
  ]);
  // A 0.0.3 phone draws furigana but shows the stress as a line after the reveal.
  const older = { over: true, inPlace: {}, byWord: false };
  for (const added of [lock, eat]) {
    const cardId = added?.status === "added" ? added.card.id : "";
    await gradeCard(
      ctx,
      { cardId, direction: "recognition", rating: 3, reviewedAt: new Date() },
      older,
    );
  }
  await settled();
  const graded = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded")
    .map((event) => [event.reading, event.reading_language]);
  expect(graded).toEqual([
    [undefined, undefined],
    ["cue", "ja"],
  ]);
});

it("says where a Ukrainian stress showed only for a grader whose build knows Ukrainian", async () => {
  const student = await learner(db, "analytics-stress-uk", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(ctx, { name: "Слова", defaultLanguage: "uk" });
  const added = await addCards(ctx, [
    { deckId: deck.id, term: "руки", meaning: "hands", pronunciation: "ру́ки" },
    { deckId: deck.id, term: "замок", meaning: "a lock", pronunciation: "замо́к" },
  ]);
  // A 0.0.7 phone draws Russian stress in place but shows Ukrainian's as a line; the web draws both.
  const graders = [{ ru: true }, { ru: true, uk: true }];
  for (const [i, inPlace] of graders.entries()) {
    const card = added[i];
    await gradeCard(
      ctx,
      {
        cardId: card?.status === "added" ? card.card.id : "",
        direction: "recognition",
        rating: 3,
        reviewedAt: new Date(),
      },
      { over: true, inPlace, byWord: true },
    );
  }
  await settled();
  const graded = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded")
    .map((event) => [event.reading, event.reading_language]);
  expect(graded).toEqual([
    [undefined, undefined],
    ["cue", "uk"],
  ]);
});

it("says where a Tamil reading showed only for a grader that draws it over each word", async () => {
  const student = await learner(db, "analytics-word-since", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(ctx, { name: "தமிழ்", defaultLanguage: "ta" });
  const [song] = await addCards(ctx, [
    { deckId: deck.id, term: "பாடல்", meaning: "song", example: "இது ஒரு பாடல்." },
  ]);
  const cardId = song?.status === "added" ? song.card.id : "";
  // A 0.0.5 phone draws furigana and stress but nothing over a Tamil word; the web draws it.
  for (const draws of [
    { over: true, inPlace: { ru: true }, byWord: false },
    { over: true, inPlace: { ru: true }, byWord: true },
  ]) {
    await gradeCard(
      ctx,
      {
        cardId,
        direction: "recognition",
        rating: 1,
        reviewedAt: new Date(),
        ...(draws.byWord ? { readingsFaded: 0 } : {}),
      },
      draws,
    );
  }
  await settled();
  const graded = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded")
    .map((event) => [event.reading, event.reading_language, event.example_readings]);
  expect(graded).toEqual([
    [undefined, undefined, undefined],
    ["cue", "ta", 3],
  ]);
});

it("names Cantonese as yue, and leaves it out for a phone that shows its Jyutping as a line", async () => {
  const student = await learner(db, "analytics-jyutping-since", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(ctx, { name: "廣東話", defaultLanguage: "zh-yue" });
  const [bank, eat] = await addCards(ctx, [
    { deckId: deck.id, term: "銀行", meaning: "bank", pronunciation: "ngan4 hong4" },
    { deckId: deck.id, term: "食べる", meaning: "to eat", pronunciation: "たべる", language: "ja" },
  ]);
  const bankId = bank?.status === "added" ? bank.card.id : "";
  const eatId = eat?.status === "added" ? eat.card.id : "";
  const at = new Date();
  await gradeCard(ctx, { cardId: bankId, direction: "recognition", rating: 3, reviewedAt: at });
  // A 0.0.6 phone draws pinyin, furigana and Tamil but shows Jyutping as a line.
  const older = { over: true, inPlace: { ru: true }, byWord: true, jyutping: false };
  for (const cardId of [bankId, eatId]) {
    await gradeCard(
      ctx,
      { cardId, direction: "recognition", rating: 3, reviewedAt: new Date(at.getTime() + 1000) },
      older,
    );
  }
  await settled();
  const graded = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded")
    .map((event) => [event.reading, event.reading_language]);
  expect(graded).toEqual([
    ["cue", "yue"],
    [undefined, undefined],
    ["cue", "ja"],
  ]);
});

it("counts the example's readings and the ones that faded, never the example", async () => {
  const student = await learner(db, "analytics-example-readings", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(ctx, { name: "Japanese", defaultLanguage: "ja" });
  const added = await addCards(ctx, [
    {
      deckId: deck.id,
      term: "毎朝",
      meaning: "every morning",
      pronunciation: "まいあさ",
      example: "毎朝[まいあさ]パンを食[た]べます。",
    },
    { deckId: deck.id, term: "水", meaning: "water", pronunciation: "みず", example: "水です。" },
  ]);
  const [morning, water] = added.map((a) => (a.status === "added" ? a.card.id : ""));
  const grade = (cardId: string, readingsFaded?: number) =>
    gradeCard(ctx, {
      cardId,
      direction: "recognition",
      rating: 3,
      reviewedAt: new Date(),
      ...(readingsFaded === undefined ? {} : { readingsFaded }),
    });
  await grade(morning as string, 9);
  await grade(water as string, 0);
  await settled();
  const graded = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded");
  expect(graded.map((e) => [e.example_readings, e.readings_faded])).toEqual([
    [2, 2],
    [undefined, undefined],
  ]);
  expect(JSON.stringify(graded)).not.toContain("パン");
});

it("counts a Chinese example's pinyin one character at a time, as zh", async () => {
  const student = await learner(db, "analytics-example-pinyin", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(ctx, { name: "中文", defaultLanguage: "zh" });
  const [added] = await addCards(ctx, [
    {
      deckId: deck.id,
      term: "行长",
      meaning: "bank president",
      pronunciation: "hángzhǎng",
      example: "行长说不行[hángzhǎng shuō bù xíng]。",
    },
  ]);
  await gradeCard(ctx, {
    cardId: added?.status === "added" ? added.card.id : "",
    direction: "recognition",
    rating: 3,
    reviewedAt: new Date(),
    readingsFaded: 1,
  });
  await settled();
  const [graded] = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded");
  expect(graded).toMatchObject({
    reading: "cue",
    example_readings: 5,
    readings_faded: 1,
    reading_language: "zh",
  });
  expect(JSON.stringify(graded)).not.toContain("说");
});

it("says a right-to-left card's direction once, never its text", async () => {
  const student = await learner(db, "analytics-rtl", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(ctx, { name: "عربي", defaultLanguage: "ar" });
  const [book, cat] = await addCards(ctx, [
    { deckId: deck.id, term: "كتاب", meaning: "book" },
    { deckId: deck.id, term: "Katze", meaning: "cat", language: "de" },
  ]);
  const bookId = book?.status === "added" ? book.card.id : "";
  const catId = cat?.status === "added" ? cat.card.id : "";
  const at = new Date();
  const grade = { cardId: bookId, direction: "recognition" as const, rating: 3 as const };
  await gradeCard(ctx, { ...grade, reviewedAt: at });
  await gradeCard(ctx, { ...grade, reviewedAt: at });
  await gradeCard(ctx, { ...grade, cardId: catId, reviewedAt: at });
  await settled();
  const graded = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded");
  expect(graded.map((event) => event.text_direction)).toEqual(["rtl", undefined]);
  expect(JSON.stringify(graded)).not.toContain("كتاب");
});

it("says which scheduler graded a card and how likely recall was, once it has been reviewed", async () => {
  const student = await learner(db, "analytics-retrievability", "Learner");
  const { analytics, capture, settled } = writer();
  const ctx = { ...student, analytics };
  const deck = await createDeck(ctx, { name: "Recall" });
  const [added] = await addCards(ctx, [{ deckId: deck.id, term: "recall" }]);
  const cardId = added?.status === "added" ? added.card.id : "";
  const start = new Date().setUTCHours(12, 0, 0, 0) - 3 * 86_400_000;
  const grade = (rating: 1 | 3, at: number) =>
    gradeCard(ctx, { cardId, direction: "recognition", rating, reviewedAt: new Date(at) });
  await grade(1, start);
  await grade(3, start + 600_000);
  await grade(3, start + 600_000 + 86_400_000);
  await settled();
  const graded = capture.mock.calls
    .map((call) => call[0])
    .filter((event) => event.name === "review_graded");
  expect(graded.map((e) => [e.state, e.scheduler, e.retrievability])).toEqual([
    ["new", "default", undefined],
    ["learning", "default", 95],
    ["review", "default", 75],
  ]);
});

it("says a grade was tuned when adopted weights scheduled it, and schedules with them", async () => {
  const weights = [...default_w];
  weights[2] = 0.6;
  weights[20] = 0.5;
  const twins = await Promise.all(
    ["analytics-standard", "analytics-tuned"].map(async (id) => {
      const who = await learner(db, id, "Learner");
      const { analytics, capture, settled } = writer();
      const ctx = { ...who, analytics };
      const deck = await createDeck(ctx, { name: "Recall" });
      const [added] = await addCards(ctx, [{ deckId: deck.id, term: "recall" }]);
      return { ctx, capture, settled, cardId: added?.status === "added" ? added.card.id : "" };
    }),
  );
  const [standard, tuned] = twins as [(typeof twins)[0], (typeof twins)[0]];
  await db.insert(schema.learnerSchedulers).values({ userId: tuned.ctx.userId, weights });
  const start = new Date().setUTCHours(12, 0, 0, 0) - 5 * 86_400_000;
  const due = [];
  for (const twin of twins) {
    await gradeCard(twin.ctx, {
      cardId: twin.cardId,
      direction: "recognition",
      rating: 3,
      reviewedAt: new Date(start),
    });
    const result = await gradeCard(twin.ctx, {
      cardId: twin.cardId,
      direction: "recognition",
      rating: 3,
      reviewedAt: new Date(start + 2 * 86_400_000),
    });
    await twin.settled();
    due.push(new Date(result.due).getTime());
  }
  expect(due[1]).toBeLessThan(due[0] as number);
  const schedulers = (capture: typeof standard.capture) =>
    capture.mock.calls
      .map((call) => call[0])
      .filter((event) => event.name === "review_graded")
      .map((event) => event.scheduler);
  expect(schedulers(standard.capture)).toEqual(["default", "default"]);
  expect(schedulers(tuned.capture)).toEqual(["tuned", "tuned"]);
  await updateSettings(tuned.ctx, { tunedSchedule: false });
  await gradeCard(tuned.ctx, {
    cardId: tuned.cardId,
    direction: "recognition",
    rating: 3,
    reviewedAt: new Date(start + 4 * 86_400_000),
  });
  await tuned.settled();
  expect(schedulers(tuned.capture).at(-1)).toBe("default");
});
