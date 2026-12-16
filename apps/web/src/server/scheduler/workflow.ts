import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep } from "cloudflare:workers";
import fsrsModule from "fsrs-browser/fsrs_browser_bg.wasm?module";
import { createDb } from "../db";
import type { Bindings } from "../env";
import { productAnalytics, reportServerException } from "../posthog";
import { track } from "../services/analytics";
import { analyticsContextFor } from "../services/analytics-context";
import {
  type FitResult,
  type FitRunParams,
  fitInputs,
  fitWeights,
  countedReviews,
  fittedEvent,
  readGradeHistory,
  recordFit,
} from "../services/scheduler";
import { fsrsRsFitter } from "./fsrs-rs";

const FIT_STEP = {
  retries: { limit: 2, delay: "30 seconds", backoff: "exponential" },
  timeout: "5 minutes",
} as const;

const RECORD_STEP = {
  retries: { limit: 5, delay: "10 seconds", backoff: "exponential" },
  timeout: "1 minute",
} as const;

const fitter = fsrsRsFitter(fsrsModule);

type Fitted = FitResult | { outcome: "off" };

export class FitWorkflow extends WorkflowEntrypoint<Bindings, FitRunParams> {
  async run(event: WorkflowEvent<FitRunParams>, step: WorkflowStep) {
    const run = event.payload;
    const { userId, trigger } = run;
    if (run.queuedAt === undefined) return { outcome: "superseded" as const };
    const inputsAt = event.timestamp;
    const db = createDb(this.env.DB);
    const analytics = () =>
      productAnalytics(this.env, userId, undefined, analyticsContextFor(db, userId));
    let fitted: Fitted;
    try {
      fitted = await step.do("fit", FIT_STEP, async (): Promise<Fitted> => {
        const inputs = await fitInputs(db, userId);
        if (!inputs.tuned) return { outcome: "off" };
        const history = await readGradeHistory(db, userId);
        return fitWeights(history, inputs.current, inputs.candidates, fitter);
      });
    } catch (error) {
      const saved = await step.do("failed", RECORD_STEP, async () => {
        const reviews = await countedReviews(db, userId);
        return recordFit(db, run, { outcome: "failed", reviews }, inputsAt, new Date());
      });
      await step.do("report failure", RECORD_STEP, async () => {
        if (saved) {
          const writer = analytics();
          track(writer, fittedEvent({ outcome: "failed" }, trigger));
          await writer.flush();
        }
        await reportServerException(this.env, error, {
          route: "schedule-fit",
          method: "WORKFLOW",
          userId,
        });
      });
      return { outcome: "failed" as const };
    }
    const saved = await step.do("record", RECORD_STEP, () =>
      recordFit(db, run, fitted, inputsAt, new Date()),
    );
    if (!saved) return { outcome: "superseded" as const };
    if (fitted.outcome === "off") return fitted;
    await step.do("report fit", RECORD_STEP, async () => {
      const writer = analytics();
      track(writer, fittedEvent(fitted, trigger));
      await writer.flush();
    });
    return "weights" in fitted ? { ...fitted, weights: undefined } : fitted;
  }
}
