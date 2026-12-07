// Whole-isolate memory for one fit: V8 heap plus WebAssembly memory, which local workerd neither
// limits nor reports. Run: node --expose-gc dist-node/node-measure.mjs <engine> <reviews>
import { readFileSync } from "node:fs";
import { fitBrowser, fitWasi, simulate, split, targets } from "./engines";

const [engine = "wasi", n = "5000"] = process.argv.slice(2);
const gc = (globalThis as { gc?: () => void }).gc!;
const mib = (b: number) => +(b / 2 ** 20).toFixed(1);
const usage = () => {
  const m = process.memoryUsage();
  return { heapUsed: mib(m.heapUsed), arrayBuffers: mib(m.arrayBuffers), external: mib(m.external), rss: mib(m.rss) };
};
const path =
  engine === "browser"
    ? "node_modules/fsrs-browser/fsrs_browser_bg.wasm"
    : "node_modules/@open-spaced-repetition/binding-wasm32-wasip1/fsrs-binding.wasm32-wasip1.wasm";
const module = new WebAssembly.Module(readFileSync(path));
gc();
const before = usage();
const { train, test } = split(targets(simulate(Number(n))));
const afterData = usage();
const cpu0 = process.cpuUsage();
const t0 = performance.now();
let fit: { fitMs: number; wasmMemoryBytes: number };
let duringFit: ReturnType<typeof usage>;
let liveAfterGc: ReturnType<typeof usage>;
let buildMs = 0;
if (engine === "browser") {
  fit = await fitBrowser(module, train);
  duringFit = usage();
  gc();
  liveAfterGc = usage();
} else {
  // Measure before the instance is disposed, while its memory is still live.
  const { createInstance } = await import("@open-spaced-repetition/binding-wasm32-wasip1/workerd");
  const instance = await createInstance(module);
  const b = instance.exports;
  const c0 = performance.now();
  const items = train.map(({ reviews }) => new b.FSRSBindingItem(reviews.map((r) => new b.FSRSBindingReview(r.rating, r.deltaT))));
  buildMs = performance.now() - c0;
  const f0 = performance.now();
  await b.computeParameters(items, { modelVersion: "FSRS-6", enableShortTerm: true });
  fit = { fitMs: performance.now() - f0, wasmMemoryBytes: instance.memoryBytes };
  duringFit = usage();
  gc();
  liveAfterGc = usage();
  void items.length;
  await instance.dispose();
  void fitWasi;
}
const cpu = process.cpuUsage(cpu0);
console.log(JSON.stringify({ engine, reviews: Number(n), targets: train.length + test.length, fitMs: Math.round(fit.fitMs), cpuMs: Math.round((cpu.user + cpu.system) / 1000), wallMs: Math.round(performance.now() - t0), wasmMiB: mib(fit.wasmMemoryBytes), before, afterData, buildItemsMs: Math.round(buildMs), afterFit: duringFit, liveAfterGc: liveAfterGc! }));
