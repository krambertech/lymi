// Attempt 1: fsrs-browser 6.6.0 (wasm-bindgen + wasm-bindgen-rayon) inside workerd.
import init, { Fsrs, initThreadPool } from "fsrs-browser";
import wasm from "fsrs-browser/fsrs_browser_bg.wasm";
import { simulate } from "./synthetic";

async function step<T>(name: string, log: unknown[], fn: () => T | Promise<T>): Promise<T | undefined> {
  try {
    const value = await fn();
    log.push({ step: name, ok: true });
    return value;
  } catch (error) {
    log.push({ step: name, ok: false, error: String(error), stack: (error as Error)?.stack?.split("\n").slice(0, 4) });
    return undefined;
  }
}

export default {
  async fetch(): Promise<Response> {
    const log: unknown[] = [];
    log.push({ sharedArrayBuffer: typeof SharedArrayBuffer, worker: typeof (globalThis as { Worker?: unknown }).Worker });
    await step("new WebAssembly.Memory({shared:true})", log, () => new WebAssembly.Memory({ initial: 18, maximum: 16384, shared: true }));
    await step("init({ module_or_path: compiled module })", log, () => init({ module_or_path: wasm }));
    await step("initThreadPool(1)", log, () => initThreadPool(1));
    await step("computeParameters without a pool", log, () => {
      const cards = simulate(500);
      const ratings: number[] = [];
      const deltas: number[] = [];
      const lengths: number[] = [];
      for (const h of cards) for (let k = 2; k <= h.length; k++) {
        for (const r of h.slice(0, k)) { ratings.push(r.rating); deltas.push(r.deltaT); }
        lengths.push(k);
      }
      const fsrs = new Fsrs();
      return Array.from(fsrs.computeParameters(new Uint32Array(ratings), new Uint32Array(deltas), new Uint32Array(lengths), undefined, true));
    });
    return Response.json(log);
  },
};
