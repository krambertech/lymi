import { ReviewForecastOut } from "@lymi/core";
import { beforeAll, describe, expect, it } from "vitest";
import { type Session, type TestApp, testApp } from "../test-app";

let app: TestApp;
let learner: Session;

beforeAll(async () => {
  app = await testApp();
  learner = await app.signUp("forecast");
});

describe("GET /api/review/forecast", () => {
  it("answers 30 days at each recall level beside the goal", async () => {
    const response = await app.fetch("/api/review/forecast?tz=Europe/Tallinn", { as: learner });
    expect(response.status).toBe(200);
    const forecast = ReviewForecastOut.parse(await response.json());
    expect(forecast).toMatchObject({ days: 30, recallLevel: 0.9, newPerDay: 0 });
    expect(forecast.levels.map((level) => level.recallLevel)).toEqual([0.85, 0.9, 0.95]);
    for (const level of forecast.levels) expect(level.reviews).toEqual(new Array(30).fill(0));
  });

  it("refuses a zone longer than any real one", async () => {
    const response = await app.fetch(`/api/review/forecast?tz=${"a".repeat(65)}`, {
      as: learner,
    });
    expect(response.status).toBe(400);
  });
});
