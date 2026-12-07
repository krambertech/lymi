import { ApiKeyCreatedOut, Break, DeckOut, QueueOut, StreakOut } from "@lymi/core";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { schema } from "../db";
import { holdNoon } from "../services/test-clock";
import { json, type Session, type TestApp, testApp } from "../test-app";

let app: TestApp;
let people = 0;

const DAY = 24 * 60 * 60 * 1000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

async function seed(daysAgo: number[] = []) {
  people += 1;
  const who = await app.signUp(`away-${people}`);
  const send = (path: string, method: string, body: unknown) =>
    app.fetch(path, { ...json(body, { method }), as: who });
  await send("/api/settings/timezone", "PUT", { mode: "manual", timezone: "UTC" });
  await send("/api/settings", "PATCH", { dailyGoal: 1 });
  if (!daysAgo.length) return who;
  const deck = DeckOut.parse(
    await (await send("/api/decks", "POST", { name: "Lesson 14", defaultLanguage: "it" })).json(),
  );
  await send("/api/cards/batch", "POST", {
    cards: Array.from({ length: 12 }, (_, i) => ({
      deckId: deck.id,
      term: `parola ${i}`,
      meaning: `m${i}`,
    })),
  });
  const queue = QueueOut.parse(await (await app.fetch("/api/review/queue", { as: who })).json());
  for (const [i, back] of [...daysAgo].sort((a, b) => b - a).entries()) {
    const item = queue.items[i];
    if (!item) throw new Error("The queue is empty");
    const graded = await send("/api/review/grade", "POST", {
      cardId: item.card.id,
      mode: item.mode,
      rating: 3,
      reviewedAt: new Date(Date.now() - back * DAY - 60_000).toISOString(),
    });
    expect(graded.status, `day ${back}`).toBe(200);
  }
  return who;
}

const plan = (who: Session, start: string, end: string) =>
  app.fetch("/api/break", { ...json({ start, end }, { method: "PUT" }), as: who });
const end = (who: Session) => app.fetch("/api/break", { method: "DELETE", as: who });
const streakOf = async (who: Session) =>
  StreakOut.parse(await (await app.fetch("/api/stats/streak", { as: who })).json());

beforeAll(async () => {
  holdNoon();
  app = await testApp();
}, 60_000);

afterAll(() => {
  vi.useRealTimers();
});

describe("PUT /api/break", () => {
  it("plans a break the streak then shows", async () => {
    const who = await seed();
    const response = await plan(who, day(2), day(31));
    expect(response.status).toBe(200);
    expect(Break.parse(await response.json())).toEqual({ start: day(2), end: day(31) });
    expect((await streakOf(who)).breaks).toEqual([{ start: day(2), end: day(31) }]);
  });

  it("refuses a start in the past, an end before the start and more than 30 days", async () => {
    const who = await seed();
    expect((await plan(who, day(-1), day(3))).status).toBe(400);
    expect((await plan(who, day(3), day(2))).status).toBe(400);
    expect((await plan(who, day(0), day(30))).status).toBe(400);
    expect((await plan(who, "2026-02-30", day(3))).status).toBe(400);
    expect((await streakOf(who)).breaks).toEqual([]);
  });

  it("changes the planned break rather than adding a second", async () => {
    const who = await seed();
    await plan(who, day(5), day(9));
    const moved = await plan(who, day(3), day(4));
    expect(moved.status).toBe(200);
    expect((await streakOf(who)).breaks).toEqual([{ start: day(3), end: day(4) }]);
  });

  it("keeps a running break's start and lets its end move", async () => {
    const who = await seed();
    await app.db.insert(schema.breaks).values({
      id: `running-${who.userId}`,
      userId: who.userId,
      startsOn: day(-2),
      endsOn: day(3),
    });
    expect((await plan(who, day(0), day(3))).status).toBe(400);
    expect((await plan(who, day(-2), day(-1))).status).toBe(400);
    expect((await plan(who, day(-2), day(10))).status).toBe(200);
    expect((await streakOf(who)).breaks).toEqual([{ start: day(-2), end: day(10) }]);
  });

  it("is the learner's own: an API key gets 403 and can read the break", async () => {
    const who = await seed();
    await plan(who, day(1), day(2));
    const made = await app.fetch("/api/keys", {
      ...json({ name: "Lesson notes script", scope: "write" }),
      as: who,
    });
    const key = ApiKeyCreatedOut.parse(await made.json()).key;
    const headers = { "x-api-key": key };
    const planned = await app.fetch("/api/break", {
      ...json({ start: day(1), end: day(5) }, { method: "PUT", headers }),
    });
    expect(planned.status).toBe(403);
    expect((await app.fetch("/api/break", { method: "DELETE", headers })).status).toBe(403);
    const read = await app.fetch("/api/stats/streak", { headers });
    expect(StreakOut.parse(await read.json()).breaks).toEqual([{ start: day(1), end: day(2) }]);
  });
});

describe("DELETE /api/break", () => {
  it("cancels a break that has not started", async () => {
    const who = await seed();
    await plan(who, day(1), day(4));
    const response = await end(who);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect((await streakOf(who)).breaks).toEqual([]);
  });

  it("ends a running break today, keeping today covered", async () => {
    const who = await seed();
    await plan(who, day(0), day(6));
    expect((await end(who)).status).toBe(200);
    expect((await streakOf(who)).breaks).toEqual([{ start: day(0), end: day(0) }]);
  });

  it("finds nothing to end once a break is over", async () => {
    const who = await seed();
    await app.db.insert(schema.breaks).values({
      id: `over-${who.userId}`,
      userId: who.userId,
      startsOn: day(-5),
      endsOn: day(-1),
    });
    expect((await end(who)).status).toBe(404);
    expect((await streakOf(who)).breaks).toEqual([{ start: day(-5), end: day(-1) }]);
  });
});

describe("the streak across a break", () => {
  it("keeps the run through the break's days without growing it", async () => {
    const who = await seed([8, 7, 6, 5, 4]);
    expect((await streakOf(who)).current).toBe(0);
    await app.db.insert(schema.breaks).values({
      id: `kept-${who.userId}`,
      userId: who.userId,
      startsOn: day(-3),
      endsOn: day(-1),
    });
    const streak = await streakOf(who);
    expect(streak).toMatchObject({ current: 5, longest: 5, restDays: [] });
  });
});
