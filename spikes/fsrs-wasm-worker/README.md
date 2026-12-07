# DO NOT MERGE: fsrs-rs WebAssembly in a Worker

Slice 2 spike for [the tuned scheduler](../../docs/proposals/scheduler-tuned-to-the-learner.md). Findings are in that proposal's Evidence.

- `src/index.ts`: standalone Worker with the product Worker's compatibility date and flags. `GET /fit?engine=browser|wasi&n=5000` fits a synthetic learner with fsrs-browser 6.6.0 or `@open-spaced-repetition/binding-wasm32-wasip1` 0.6.3, scores the fit on the newest 20% with ts-fsrs, and checks the round trip.
- `src/browser.ts`: the fsrs-browser probe (thread pool refused, single-thread fit works).
- `src/node-measure.ts`: the same fit in Node, for V8 heap and WebAssembly memory, which local workerd does not report.
- `apps/web/src/server/routes/spike-fsrs-fit.ts`: fsrs-browser inside the product Worker's production build, at `/api/spike/fsrs-fit?n=`.

```bash
npm install && npx wrangler dev --port 8799
```

The binding needs `overrides` pinning `@emnapi/core` and `@emnapi/runtime` to 2.0.0-beta.3: npm otherwise gives `@napi-rs/wasm-runtime` its own 1.11 copies and instantiation fails with `this.bridge.setLastError is not a function`.
