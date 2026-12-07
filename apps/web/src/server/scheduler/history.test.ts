import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { default_w } from "ts-fsrs";
import { describe, expect, test, vi } from "vitest";
import {
  fitItems,
  holdoutSplit,
  logLoss,
  MIN_TARGETS,
  targetsOf,
  utcDay,
  weightsFrom,
} from "./history";
import { FORGETFUL_WEIGHTS, historyOf, syntheticReviews } from "./test-synthetic";

vi.hoisted(() => {
  Object.assign(globalThis, { self: new EventTarget() });
});

const { fsrsRsFitter } = await import("./fsrs-rs");

const wasm = readFileSync(
  createRequire(import.meta.url).resolve("fsrs-browser/fsrs_browser_bg.wasm"),
);

const at = (day: number, hour = 9) => Date.UTC(2026, 0, 1 + day, hour);

describe("targets", () => {
  const history = historyOf([
    { card: 0, rating: 3, at: at(0), aided: false },
    { card: 0, rating: 1, at: at(0, 10), aided: false },
    { card: 0, rating: 3, at: at(2), aided: true },
    { card: 0, rating: 3, at: at(5), aided: false },
    { card: 1, rating: 3, at: at(1, 23), aided: false },
    { card: 1, rating: 4, at: at(2, 1), aided: false },
  ]);

  test("leave out first grades, same-day grades and hinted grades", () => {
    expect([...targetsOf(history)].map((k) => history.at[k])).toEqual([at(2, 1), at(5)]);
  });

  test("count whole UTC calendar days, as ts-fsrs next() does", () => {
    expect(utcDay(at(2, 1)) - utcDay(at(1, 23))).toBe(1);
  });

  test("keep a hinted grade in the history a later target is predicted from", () => {
    const items = fitItems(history, targetsOf(history));
    expect([...items.lengths]).toEqual([2, 4]);
    expect([...items.ratings]).toEqual([3, 4, 3, 1, 3, 3]);
    expect([...items.deltaTs]).toEqual([0, 1, 0, 0, 2, 3]);
  });
});

describe("holdout", () => {
  test("score on the newest fifth of targets", () => {
    const targets = Uint32Array.from({ length: 10 }, (_, i) => i);
    const { train, test: held } = holdoutSplit(targets);
    expect([...train]).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect([...held]).toEqual([8, 9]);
  });
});

describe("weightsFrom", () => {
  test("rounds fsrs-rs single precision and keeps defaults intact", () => {
    expect(weightsFrom(Float32Array.from(default_w))).toEqual(
      default_w.map((w) => Math.round(w * 10_000) / 10_000),
    );
  });

  test("clips weights outside FSRS bounds", () => {
    const wild = [...default_w];
    wild[0] = 500;
    wild[20] = 3;
    const clipped = weightsFrom(wild)!;
    expect(clipped[0]).toBe(100);
    expect(clipped[20]).toBe(0.8);
  });

  test("migrates Anki's 19 FSRS-5 weights to 21", () => {
    const five = default_w.slice(0, 19);
    expect(weightsFrom(five)).toHaveLength(21);
  });

  test("refuses anything else", () => {
    expect(weightsFrom([1, 2, 3])).toBeNull();
    expect(weightsFrom([...default_w.slice(0, 20), Number.NaN])).toBeNull();
  });
});

describe("a fit", () => {
  test("predicts a forgetful learner's newest grades better than the defaults", async () => {
    const history = historyOf(syntheticReviews({ reviews: 5000 }));
    const targets = targetsOf(history);
    expect(targets.length).toBeGreaterThan(MIN_TARGETS);
    const { train, test: held } = holdoutSplit(targets);
    const fitted = weightsFrom(await fsrsRsFitter(wasm)(fitItems(history, train)))!;
    const defaults = logLoss(default_w, history, held);
    const tuned = logLoss(fitted, history, held);
    const truth = logLoss(FORGETFUL_WEIGHTS, history, held);
    expect(tuned).toBeLessThan(defaults);
    expect(tuned - truth).toBeLessThan((defaults - truth) / 2);
  }, 60_000);

  test("does not beat the defaults on a learner the defaults describe", async () => {
    const history = historyOf(syntheticReviews({ reviews: 400, weights: default_w, seed: 7 }));
    const { train, test: held } = holdoutSplit(targetsOf(history));
    const fitted = weightsFrom(await fsrsRsFitter(wasm)(fitItems(history, train)))!;
    expect(logLoss(fitted, history, held)).toBeGreaterThan(
      logLoss(default_w, history, held) - 0.01,
    );
  }, 60_000);
});
