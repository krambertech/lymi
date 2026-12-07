import { default_w } from "ts-fsrs";
import { describe, expect, it } from "vitest";
import {
  STANDARD_PROFILE,
  deserializeState,
  emptyState,
  interval,
  preview,
  readFsrs,
  retrievability,
  retrievabilityBand,
  State,
  schedule,
  serializeState,
} from "./fsrs";

describe("fsrs", () => {
  const now = new Date("2026-09-05T20:00:00Z");

  it("orders the four outcomes: Again < Hard < Good < Easy", () => {
    const p = preview(emptyState(now), now);
    expect(p[1].getTime()).toBeLessThan(p[2].getTime());
    expect(p[2].getTime()).toBeLessThan(p[3].getTime());
    expect(p[3].getTime()).toBeLessThan(p[4].getTime());
  });

  it("previews a mode whose last review is ahead of the clock from that review", () => {
    const ahead = schedule(emptyState(now), 1, new Date(now.getTime() + 3_600_000)).card;
    expect(() => preview(ahead, now)).not.toThrow();
    expect(preview(ahead, now)[3].getTime()).toBeGreaterThan(now.getTime());
  });

  it("schedules Good further out on each successful review", () => {
    let s = emptyState(now);
    let t = now;
    const gaps: number[] = [];
    for (let i = 0; i < 4; i++) {
      const r = schedule(s, 3, t);
      gaps.push(r.card.due.getTime() - t.getTime());
      s = r.card;
      t = r.card.due;
    }
    for (let i = 1; i < gaps.length; i++) {
      expect(gaps[i]).toBeGreaterThanOrEqual(gaps[i - 1] as number);
    }
  });

  it("keeps a missed card in learning with one ten-minute step", () => {
    const missed = schedule(emptyState(now), 1, now).card;
    expect(missed.state).toBe(State.Learning);
    expect(missed.due.getTime() - now.getTime()).toBe(10 * 60_000);
    const later = new Date(now.getTime() + 15 * 60_000);
    expect(schedule(missed, 2, later).card.state).toBe(State.Learning);
    expect(schedule(missed, 3, later).card.state).toBe(State.Review);
  });

  it("maps a card on the old second step so Forgot does not graduate it", () => {
    const stale = { ...schedule(emptyState(now), 1, now).card, learning_steps: 1 };
    const card = deserializeState(serializeState(stale));
    expect(card.learning_steps).toBe(0);
    const later = new Date(now.getTime() + 10 * 60_000);
    expect(schedule(card, 1, later).card.state).toBe(State.Learning);
    expect(schedule(card, 3, later).card.state).toBe(State.Review);
  });

  it("gives intervals in the unit the grade buttons show them in", () => {
    expect(interval(now, new Date(now.getTime() + 60_000))).toEqual({ value: 1, unit: "minute" });
    expect(interval(now, new Date(now.getTime() + 2 * 86_400_000))).toEqual({
      value: 2,
      unit: "day",
    });
    expect(interval(now, new Date(now.getTime() + 90 * 86_400_000))).toEqual({
      value: 3,
      unit: "month",
    });
  });
});

describe("retrievabilityBand", () => {
  const now = new Date("2026-12-07T09:00:00Z");
  const day = 86_400_000;
  const reviewed = schedule(
    schedule(emptyState(now), 1, now).card,
    3,
    new Date(+now + 600_000),
  ).card;
  const last = reviewed.last_review as Date;

  it("has no band for a card never reviewed", () => {
    expect(retrievabilityBand(emptyState(now), now)).toBeNull();
  });

  it("tops out at 95 the day of the last review and falls with each whole day", () => {
    expect(retrievabilityBand(reviewed, new Date(+last + day / 2))).toBe(95);
    expect(retrievabilityBand(reviewed, new Date(+last + day))).toBe(75);
  });

  it("counts days as the grade does, by calendar date in UTC", () => {
    const evening = new Date("2026-12-07T20:00:00Z");
    const card = schedule(schedule(emptyState(evening), 1, evening).card, 3, evening).card;
    expect(retrievabilityBand(card, new Date("2026-12-07T23:59:00Z"))).toBe(95);
    expect(retrievabilityBand(card, new Date("2026-12-08T08:00:00Z"))).toBe(75);
  });

  it("only ever reports whole five-point bands that never rise with time", () => {
    let previous = 95;
    for (let days = 0; days < 4000; days += 13) {
      const band = retrievabilityBand(reviewed, new Date(+last + days * day)) as number;
      expect(band % 5).toBe(0);
      expect(band).toBeGreaterThanOrEqual(0);
      expect(band).toBeLessThanOrEqual(previous);
      previous = band;
    }
  });
});

describe("a learner's profile", () => {
  const now = new Date("2026-12-07T09:00:00Z");
  const forgetful = [...default_w];
  forgetful[2] = 0.8;
  forgetful[20] = 0.4;
  const profile = { ...STANDARD_PROFILE, weights: forgetful };

  it("schedules with the learner's weights", () => {
    const standard = schedule(emptyState(now), 3, now).card;
    const tuned = schedule(emptyState(now), 3, now, profile).card;
    expect(tuned.stability).toBeLessThan(standard.stability);
    expect(preview(emptyState(now), now, profile)[3].getTime()).toBeLessThanOrEqual(
      preview(emptyState(now), now)[3].getTime(),
    );
  });

  it("reads retrievability and its band with the learner's decay", () => {
    const card = schedule(emptyState(now), 3, now).card;
    const later = new Date(now.getTime() + 10 * 86_400_000);
    expect(retrievability(card, later, profile)).not.toBe(retrievability(card, later));
    expect(retrievabilityBand(card, later, profile)).not.toBe(retrievabilityBand(card, later));
  });

  it("leaves the standard schedule as it was", () => {
    const card = schedule(emptyState(now), 3, now, STANDARD_PROFILE).card;
    expect(card).toEqual(schedule(emptyState(now), 3, now).card);
  });
});

describe("scheduling at a recall level", () => {
  const now = new Date("2026-09-05T20:00:00Z");
  const day = 86_400_000;
  const known = schedule(emptyState(now), 3, now).card;
  const at = known.due;
  const days = (retention: number) =>
    (schedule(known, 3, at, { retention }).card.due.getTime() - at.getTime()) / day;

  it("schedules Good closer at a higher level and further at a lower one", () => {
    expect(days(0.85)).toBe(24);
    expect(days(0.9)).toBe(13);
    expect(days(0.95)).toBe(5);
  });

  it("keeps the standard schedule when no level is given", () => {
    expect((schedule(known, 3, at).card.due.getTime() - at.getTime()) / day).toBe(13);
  });

  it("previews the dates the grade then schedules at the same level", () => {
    for (const retention of [0.85, 0.9, 0.95]) {
      const next = preview(known, at, { retention });
      for (const rating of [1, 2, 3, 4] as const) {
        expect(next[rating]).toEqual(schedule(known, rating, at, { retention }).card.due);
      }
    }
  });
});

describe("readFsrs", () => {
  const fsrs = JSON.stringify(emptyState());

  it("reads a stored state", () => {
    expect(readFsrs({ fsrs })?.reps).toBe(0);
  });

  it("returns null when there is no state, or it can't be read", () => {
    expect(readFsrs(null)).toBeNull();
    expect(readFsrs({ fsrs: "not json" })).toBeNull();
    expect(readFsrs({ fsrs: "{}" })).toBeNull();
  });
});
