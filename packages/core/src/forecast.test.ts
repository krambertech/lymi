import { describe, expect, it } from "vitest";
import type { DrawLogEntry } from "./draw";
import { type ForecastCard, forecastReviews } from "./forecast";
import { emptyState, type FsrsCard, State, schedule } from "./fsrs";

const now = new Date("2026-12-07T09:00:00Z");
const day = 86_400_000;
const zone = "Europe/Tallinn";

function reviewed(daysAgo: number, grades: readonly (1 | 2 | 3 | 4)[]): FsrsCard {
  let at = new Date(now.getTime() - daysAgo * day);
  let card = emptyState(at);
  for (const grade of grades) {
    card = schedule(card, grade, at).card;
    at = new Date(Math.max(card.due.getTime(), at.getTime() + day));
  }
  return card;
}

const as = (state: FsrsCard, cardId = "tere", mode = "recognition"): ForecastCard => ({
  cardId,
  mode,
  state,
});

const graded = (cardId: string, rating: 1 | 2 | 3 | 4, at: Date): DrawLogEntry => ({
  cardId,
  mode: "recognition",
  rating,
  stateBefore: State.New,
  at,
});

const sum = (days: readonly number[]) => days.reduce((total, n) => total + n, 0);

function library(size: number): ForecastCard[] {
  let seed = 7;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  return Array.from({ length: size }, (_, i) => {
    const grades = Array.from({ length: 1 + Math.floor(next() * 6) }, () =>
      next() < 0.1 ? (1 as const) : (3 as const),
    );
    return as(reviewed(1 + Math.floor(next() * 120), grades), `card${i}`);
  });
}

describe("forecastReviews", () => {
  const base = { newCards: 0, newPerDay: 0, profile: { retention: 0.9 }, now, zone };

  it("counts a card already overdue into today and leaves one due after the window out", () => {
    const overdue = { ...reviewed(60, [3]), due: new Date(now.getTime() - 3 * day) };
    const later = { ...reviewed(1, [3]), due: new Date(now.getTime() + 45 * day) };
    const days = forecastReviews({ ...base, cards: [as(overdue, "kass"), as(later, "koer")] });
    expect(days).toHaveLength(30);
    expect(days[0]).toBeCloseTo(1.3969, 4);
    expect(forecastReviews({ ...base, cards: [as(later)] })).toEqual(new Array(30).fill(0));
  });

  it("asks one direction of a card a day, as the draw does", () => {
    const overdue = { ...reviewed(60, [3]), due: new Date(now.getTime() - 3 * day) };
    const apart = forecastReviews({ ...base, cards: [as(overdue, "kass"), as(overdue, "koer")] });
    const together = forecastReviews({
      ...base,
      cards: [as(overdue, "kass", "recognition"), as(overdue, "kass", "production")],
    });
    expect(apart[0]).toBeCloseTo(2 * 1.3969, 4);
    expect(together[0]).toBeCloseTo(1.3969, 4);
    expect(together[1]).toBeGreaterThan(apart[1] as number);
  });

  it("holds a card reviewed today until tomorrow unless it owes its return", () => {
    const at = new Date(now.getTime() - 3_600_000);
    const hard = schedule(emptyState(at), 2, at).card;
    expect(hard.due.getTime()).toBeLessThan(now.getTime() + 3_600_000);
    const held = forecastReviews({ ...base, cards: [as(hard)], log: [graded("tere", 2, at)] });
    expect(held[0]).toBe(0);
    expect(held[1]).toBeGreaterThan(0);

    const forgot = schedule(emptyState(at), 1, at).card;
    const owed = forecastReviews({ ...base, cards: [as(forgot)], log: [graded("tere", 1, at)] });
    expect(owed[0]).toBe(1);
  });

  it("starts new cards at the learner's pace, a forgotten one coming back the same day, until they run out", () => {
    expect(forecastReviews({ ...base, newCards: 1000, newPerDay: 10, cards: [] })[0]).toBeCloseTo(
      12.4,
      9,
    );
    expect(forecastReviews({ ...base, newCards: 5, newPerDay: 10, cards: [] })[0]).toBeCloseTo(
      6.2,
      9,
    );
  });

  it("asks for more reviews at a higher recall level, from the same due dates", () => {
    const cards = library(300);
    const at = (retention: number) =>
      forecastReviews({ ...base, newCards: 200, newPerDay: 5, cards, profile: { retention } });
    const [fewer, balanced, more] = [at(0.85), at(0.9), at(0.95)];
    expect(fewer[0]).toBe(balanced[0]);
    expect(more[0]).toBe(balanced[0]);
    expect(sum(fewer)).toBeLessThan(sum(balanced));
    expect(sum(balanced)).toBeLessThan(sum(more));
  });

  it("forecasts 20,000 cards at three levels inside a request's time", () => {
    const cards = library(20_000);
    const started = performance.now();
    for (const retention of [0.85, 0.9, 0.95]) {
      forecastReviews({ ...base, newCards: 500, newPerDay: 10, cards, profile: { retention } });
    }
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
