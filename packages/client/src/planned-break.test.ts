import { describe, expect, it } from "vitest";
import { withBreak } from "./planned-break";

const past = { start: "2026-10-01", end: "2026-10-05" };

describe("the breaks after a change", () => {
  it("replaces the break still to come and keeps past ones", () => {
    const planned = { start: "2026-12-22", end: "2027-01-02" };
    const moved = { start: "2026-12-23", end: "2027-01-03" };
    expect(withBreak([past, planned], "2026-12-15", { plan: moved })).toEqual([past, moved]);
  });

  it("drops a break that has not started when it is ended", () => {
    const planned = { start: "2026-12-22", end: "2027-01-02" };
    expect(withBreak([past, planned], "2026-12-15", { end: true })).toEqual([past]);
  });

  it("ends a running break today, so today stays covered", () => {
    const running = { start: "2026-12-22", end: "2027-01-02" };
    expect(withBreak([past, running], "2026-12-27", { end: true })).toEqual([
      past,
      { start: "2026-12-22", end: "2026-12-27" },
    ]);
  });
});
