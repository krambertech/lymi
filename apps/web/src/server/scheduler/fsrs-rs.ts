import { LEARNING_STEPS } from "@lymi/core";
import initFsrs, { Fsrs } from "fsrs-browser/fsrs_browser.js";
import type { FitItems } from "./history";

export type Fitter = (items: FitItems) => Promise<Float32Array>;

const WASM_PAGE_BYTES = 65_536;
const FIT_MEMORY_BYTES = 96 * 1024 * 1024;

export function fsrsRsFitter(module: WebAssembly.Module | BufferSource): Fitter {
  let ready: Promise<unknown> | undefined;
  return async (items) => {
    ready ??= initFsrs({
      module_or_path: module,
      memory: new WebAssembly.Memory({
        initial: 18,
        maximum: FIT_MEMORY_BYTES / WASM_PAGE_BYTES,
        shared: true,
      }),
    }).catch((error: unknown) => {
      ready = undefined;
      throw error;
    });
    await ready;
    const model = new Fsrs();
    try {
      return model.computeParameters(
        items.ratings,
        items.deltaTs,
        items.lengths,
        undefined,
        true,
        undefined,
        LEARNING_STEPS.length,
      );
    } finally {
      model.free();
    }
  };
}
