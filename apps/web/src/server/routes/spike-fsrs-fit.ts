// DO NOT MERGE. Slice 2 spike (docs/proposals/scheduler-tuned-to-the-learner.md): fit FSRS-6
// weights with fsrs-rs compiled to WebAssembly (fsrs-browser) inside the product Worker.
// Mounted unconditionally so the production build carries it and the bundle delta is real;
// it answers only where dev tools are on (loopback or an isolated preview).
import { Hono } from "hono";
import initFsrs, { Fsrs } from "fsrs-browser";
import fsrsModule from "fsrs-browser/fsrs_browser_bg.wasm?module";
import { default_w, type FSRSState, fsrs, generatorParameters } from "ts-fsrs";
import { devToolsEnabled } from "../env";
import type { AppEnv } from "../index";

const TRUE_W = (() => {
  const w = [...default_w];
  Object.assign(w, { 0: 0.12, 1: 0.9, 2: 1.8, 3: 12, 8: 1.4, 11: 2.2, 20: 0.25 });
  return w;
})();

type Review = { rating: number; deltaT: number; day: number };

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function simulate(total: number): Review[][] {
  const rand = mulberry32(42);
  const truth = fsrs(generatorParameters({ w: TRUE_W, enable_fuzz: false, enable_short_term: false }));
  const cards: Review[][] = [];
  let count = 0;
  for (let i = 0; count < total; i++) {
    const length = 3 + Math.floor(rand() * 10);
    const history: Review[] = [];
    let state: FSRSState | null = null;
    let day = Math.floor(i / 20);
    let elapsed = 0;
    for (let k = 0; k < length && count < total; k++) {
      let rating: number;
      if (state === null) {
        const u = rand();
        rating = u < 0.2 ? 1 : u < 0.35 ? 2 : u < 0.9 ? 3 : 4;
      } else if (rand() >= truth.forgetting_curve(elapsed, state.stability)) rating = 1;
      else {
        const u = rand();
        rating = u < 0.15 ? 2 : u < 0.9 ? 3 : 4;
      }
      history.push({ rating, deltaT: k === 0 ? 0 : elapsed, day });
      count++;
      state = truth.next_state(state, elapsed, rating);
      elapsed = Math.max(1, truth.next_interval(state.stability, elapsed) + Math.floor(rand() * 5) - 2);
      day += elapsed;
    }
    cards.push(history);
  }
  return cards;
}

function logLoss(w: number[], set: Review[][]): number {
  const f = fsrs(generatorParameters({ w, enable_fuzz: false }));
  let sum = 0;
  for (const reviews of set) {
    let state: FSRSState | null = null;
    for (const r of reviews.slice(0, -1)) state = f.next_state(state, r.deltaT, r.rating);
    const last = reviews.at(-1)!;
    const p = Math.min(Math.max(f.forgetting_curve(last.deltaT, state!.stability), 1e-6), 1 - 1e-6);
    sum += last.rating > 1 ? -Math.log(p) : -Math.log(1 - p);
  }
  return sum / set.length;
}

let ready: Promise<{ memory: WebAssembly.Memory }> | undefined;

export const spikeFsrsFit = new Hono<AppEnv>();

spikeFsrsFit.get("/", async (c) => {
  if (!devToolsEnabled(c.env)) return c.json({ error: "Not found" }, 404);
  const n = Number(c.req.query("n") ?? 5000);
  const all = simulate(n)
    .flatMap((h) => h.slice(1).map((_, k) => h.slice(0, k + 2)))
    .sort((a, b) => a.at(-1)!.day - b.at(-1)!.day);
  const cut = Math.floor(all.length * 0.8);
  const train = all.slice(0, cut);
  const test = all.slice(cut);

  ready ??= initFsrs({ module_or_path: fsrsModule }) as Promise<{ memory: WebAssembly.Memory }>;
  const { memory } = await ready;
  const t0 = performance.now();
  const model = new Fsrs();
  const fitted = Array.from(
    model.computeParameters(
      new Uint32Array(train.flatMap((h) => h.map((r) => r.rating))),
      new Uint32Array(train.flatMap((h) => h.map((r) => r.deltaT))),
      new Uint32Array(train.map((h) => h.length)),
      undefined,
      true,
    ),
  );
  model.free();
  const fitMs = performance.now() - t0;
  const scheduler = fsrs(generatorParameters({ w: fitted }));
  return c.json({
    reviews: n,
    targets: { train: train.length, test: test.length },
    fitMs: Math.round(fitMs),
    wasmMemoryMiB: +(memory.buffer.byteLength / 2 ** 20).toFixed(1),
    holdoutLogLoss: { defaults: logLoss([...default_w], test), fitted: logLoss(fitted, test) },
    tsFsrsKeptWeights: scheduler.parameters.w.every((v, i) => v === fitted[i]),
    fitted,
  });
});
