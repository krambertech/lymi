import { recapTypeOf, type StreakDay } from "@lymi/core";
import { describe, expect, it } from "vitest";
import { longestRunIn } from "./recap";

const met = (date: string): StreakDay => ({
  date,
  attempts: 20,
  goal: 20,
  satisfied: true,
  outcome: "goal_met",
});
const short = (date: string): StreakDay => ({
  date,
  attempts: 3,
  goal: 20,
  satisfied: false,
  outcome: "open",
});

describe("longestRunIn", () => {
  it("names the dates of the longest run, not the latest one", () => {
    const days = [
      met("2026-03-01"),
      met("2026-03-02"),
      met("2026-03-03"),
      short("2026-03-04"),
      short("2026-03-05"),
      met("2026-03-06"),
      met("2026-03-07"),
    ];

    expect(longestRunIn(days)).toEqual({ longest: 3, from: "2026-03-01", to: "2026-03-03" });
  });

  it("draws a run across its rest day without counting it", () => {
    const days = [met("2026-05-01"), met("2026-05-02"), short("2026-05-03"), met("2026-05-04")];

    expect(longestRunIn(days)).toEqual({ longest: 3, from: "2026-05-01", to: "2026-05-04" });
  });

  it("has no streak to tell when no two days ran together", () => {
    expect(longestRunIn([met("2026-06-01"), short("2026-06-02"), short("2026-06-03")])).toBeNull();
  });
});

describe("recapTypeOf", () => {
  it.each([
    [6, "early-bird"],
    [10, "daylight"],
    [12, "lunch-break"],
    [15, "daylight"],
    [18, "golden-hour"],
    [21, "evening"],
    [22, "night-owl"],
    [2, "night-owl"],
  ] as const)("calls a learner busiest at %i:00 %s", (hour, type) => {
    expect(recapTypeOf(hour)).toBe(type);
  });
});
