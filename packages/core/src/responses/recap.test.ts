import { describe, expect, it } from "vitest";
import { recapTypeOf } from "./recap";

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
