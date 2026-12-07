// The two fsrs-rs builds, given their compiled modules, so workerd and Node run the same code.
import { createInstance } from "@open-spaced-repetition/binding-wasm32-wasip1/workerd";
import initBrowser, { Fsrs } from "fsrs-browser";
import {
  CLAMP_PARAMETERS,
  default_w,
  fsrs,
  generatorParameters,
  type FSRSState,
} from "ts-fsrs";
import { simulate, targets, TRUE_W, type Review } from "./synthetic";

export { simulate, targets, TRUE_W };
export type Target = { reviews: Review[]; day: number };


/** Log loss of ts-fsrs's own predictions with weights `w`: the scheduler Lymi runs, not the fitter's. */
export function logLoss(w: number[], set: Target[]): number {
  const f = fsrs(generatorParameters({ w, enable_fuzz: false }));
  let sum = 0;
  for (const { reviews } of set) {
    let state: FSRSState | null = null;
    for (let i = 0; i < reviews.length - 1; i++) state = f.next_state(state, reviews[i]!.deltaT, reviews[i]!.rating);
    const last = reviews[reviews.length - 1]!;
    const p = Math.min(Math.max(f.forgetting_curve(last.deltaT, state!.stability), 1e-6), 1 - 1e-6);
    sum += last.rating > 1 ? -Math.log(p) : -Math.log(1 - p);
  }
  return sum / set.length;
}

/** Does ts-fsrs take the weights exactly as fitted, inside its own bounds? */
export function roundTrip(fitted: number[]) {
  const f = fsrs(generatorParameters({ w: fitted }));
  const kept = f.parameters.w.length === fitted.length && f.parameters.w.every((v, i) => Math.abs(v - fitted[i]!) < 1e-9);
  const bounds = CLAMP_PARAMETERS(2, true);
  const inBounds = fitted.every((v, i) => v >= bounds[i]![0]! - 1e-6 && v <= bounds[i]![1]! + 1e-6);
  return { length: fitted.length, keptExactly: kept, inBounds };
}

export function split(all: Target[]) {
  const sorted = [...all].sort((a, b) => a.day - b.day);
  const cut = Math.floor(sorted.length * 0.8);
  return { train: sorted.slice(0, cut), test: sorted.slice(cut) };
}

let browserReady: Promise<{ memory: WebAssembly.Memory }> | undefined;

export async function fitBrowser(browserModule: WebAssembly.Module, train: Target[]) {
  browserReady ??= initBrowser({ module_or_path: browserModule }) as Promise<{ memory: WebAssembly.Memory }>;
  const { memory } = await browserReady;
  const ratings: number[] = [];
  const deltas: number[] = [];
  const lengths: number[] = [];
  for (const { reviews } of train) {
    for (const r of reviews) {
      ratings.push(r.rating);
      deltas.push(r.deltaT);
    }
    lengths.push(reviews.length);
  }
  const model = new Fsrs();
  const t0 = performance.now();
  const w = Array.from(
    model.computeParameters(new Uint32Array(ratings), new Uint32Array(deltas), new Uint32Array(lengths), undefined, true),
  );
  const ms = performance.now() - t0;
  model.free();
  return { w, fitMs: ms, wasmMemoryBytes: memory.buffer.byteLength, extra: {} };
}

export async function fitWasi(wasiModule: WebAssembly.Module, train: Target[], test: Target[], pages: number | undefined) {
  const instance = await createInstance(wasiModule, pages ? { initialMemoryPages: pages } : {});
  try {
    const b = instance.exports;
    const items = (set: Target[]) =>
      set.map(({ reviews }) => new b.FSRSBindingItem(reviews.map((r) => new b.FSRSBindingReview(r.rating, r.deltaT))));
    const trainItems = items(train);
    const t0 = performance.now();
    const w = await b.computeParameters(trainItems, { modelVersion: "FSRS-6", enableShortTerm: true });
    const ms = performance.now() - t0;
    // fsrs-rs scoring the same holdout, to check that it and ts-fsrs agree on what the weights predict.
    const testItems = items(test);
    const fsrsRs = {
      fitted: new b.FSRSBinding(w).evaluate(testItems),
      defaults: new b.FSRSBinding([...default_w]).evaluate(testItems),
    };
    // Same history, same weights: the state fsrs-rs reaches against the one ts-fsrs reaches.
    const sample = test[0]!.reviews;
    const ts = fsrs(generatorParameters({ w, enable_fuzz: false }));
    let tsState: FSRSState | null = null;
    for (const r of sample) tsState = ts.next_state(tsState, r.deltaT, r.rating);
    const rsModel = new b.FSRSBinding(w);
    let rsState: InstanceType<typeof b.BindingMemoryState> | null = null;
    for (const r of sample) {
      const next = rsModel.nextStates(rsState, 0.9, r.deltaT);
      rsState = [next.again, next.hard, next.good, next.easy][r.rating - 1]!.memory;
    }
    return {
      w,
      fitMs: ms,
      wasmMemoryBytes: instance.memoryBytes,
      extra: {
        fsrsRsHoldout: fsrsRs,
        stateAgreement: {
          tsFsrs: { s: tsState!.stability, d: tsState!.difficulty },
          fsrsRs: { s: rsState!.stability, d: rsState!.difficulty },
        },
      },
    };
  } finally {
    await instance.dispose();
  }
}

