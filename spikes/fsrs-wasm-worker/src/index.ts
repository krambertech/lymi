// DO NOT MERGE. Slice 2 spike: fit FSRS-6 weights inside workerd with two fsrs-rs WASM builds,
// score them on a holdout with ts-fsrs, and check the weights round-trip into ts-fsrs 5.4.2.
//
//   GET /fit?engine=wasi|browser&n=5000[&pages=983]
import wasiModule from "@open-spaced-repetition/binding-wasm32-wasip1/wasm.wasm";
import browserModule from "fsrs-browser/fsrs_browser_bg.wasm";
import { default_w } from "ts-fsrs";
import { fitBrowser, fitWasi, logLoss, roundTrip, simulate, split, targets, TRUE_W } from "./engines";

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname !== "/fit") return new Response("GET /fit?engine=wasi|browser&n=5000", { status: 404 });
    const engine = url.searchParams.get("engine") ?? "wasi";
    const n = Number(url.searchParams.get("n") ?? 5000);
    const pages = url.searchParams.has("pages") ? Number(url.searchParams.get("pages")) : undefined;

    const g0 = performance.now();
    const all = targets(simulate(n));
    const { train, test } = split(all);
    const generateMs = performance.now() - g0;

    try {
      const fit = engine === "browser" ? await fitBrowser(browserModule, train) : await fitWasi(wasiModule, train, test, pages);
      const s0 = performance.now();
      const score = {
        defaults: logLoss([...default_w], test),
        fitted: logLoss(fit.w, test),
        truth: logLoss(TRUE_W, test),
      };
      const scoreMs = performance.now() - s0;
      return Response.json({
        engine,
        reviews: n,
        targets: { train: train.length, test: test.length },
        ms: { generate: generateMs, fit: fit.fitMs, score: scoreMs },
        wasmMemoryMiB: +(fit.wasmMemoryBytes / 2 ** 20).toFixed(1),
        holdoutLogLoss: score,
        adopt: score.fitted < score.defaults,
        roundTrip: roundTrip(fit.w),
        weights: { fitted: fit.w.map((v) => +v.toFixed(4)), truth: TRUE_W },
        ...fit.extra,
      });
    } catch (error) {
      return Response.json({ engine, n, error: String(error), stack: (error as Error)?.stack }, { status: 500 });
    }
  },
};
