import { createSpeechProviders } from "./ai";
import { handleFetch } from "./app";
import { appleClientsOf } from "./apple-revoke";
import { runCanary } from "./canary";
import { JobFailed, job } from "./cron";
import { createDb } from "./db";
import type { Bindings } from "./env";
import { leadInDependencies } from "./lead-ins";
import { log } from "./log";
import { ownerAnalytics } from "./posthog";
import { dispatchReviewReminders } from "./push-delivery";
import { readwiseDeps } from "./readwise/deps";
import { dropUnstudiedFormerDecks } from "./services/account-deletion";
import { sweepAnkiConnectUploads } from "./services/anki-connect";
import { retryAppleRevocations } from "./services/apple-revocations";
import { purgeCardAudio } from "./services/audio";
import { purgeExpiredAuthRows } from "./services/auth-retention";
import { copyFormerDecks } from "./services/deck-copies";
import { expireExports } from "./services/exports";
import { expireImports } from "./services/imports";
import { dispatchLearningEmails } from "./services/learning-email";
import { voicePublishedDecks } from "./services/published-audio";
import { pullDueReadwise } from "./services/readwise";
import { queueScheduleFits } from "./services/scheduler";
import { runStressBackfill } from "./services/stress-backfill";

export type { AppEnv } from "./app";

const PRODUCTION_URL = "https://my.lymi.app";

/** The canary spends real provider calls, so it runs only on the production Worker. */
function runsCanary(env: Bindings): boolean {
  return Boolean(env.HEALTH) && env.PRODUCT_URL === PRODUCTION_URL && env.APP_PREVIEW !== "true";
}

// The app lives in app.ts so route tests can import it in Node: the Workflows exported below
// need `cloudflare:workers`, which only the Worker runtime provides. docs/testing.md.
export default {
  fetch: handleFetch,
  scheduled(controller: ScheduledController, env: Bindings, executionCtx: ExecutionContext) {
    const at = new Date(controller.scheduledTime);
    const run = (name: string, work: Promise<unknown>) =>
      executionCtx.waitUntil(job(env, name, work));
    run(
      "review-reminders",
      dispatchReviewReminders(env, at).then((result) => {
        if (result.failed > 0) throw new JobFailed(`${result.failed} review reminder sends failed`);
      }),
    );
    run(
      "learning-emails",
      dispatchLearningEmails(env, at).then(({ failed }) => {
        if (failed > 0) throw new JobFailed(`${failed} learning emails failed`);
      }),
    );
    {
      const db = createDb(env.DB);
      run(
        "expire-imports",
        expireImports(
          db,
          env.IMPORTS,
          at,
          ownerAnalytics(env, db, (work) => executionCtx.waitUntil(work)),
        ).then(({ stalled }) => {
          if (stalled > 0) throw new JobFailed(`${stalled} stalled imports were failed`);
        }),
      );
    }
    run("expire-exports", expireExports(createDb(env.DB), env.EXPORTS, at));
    run(
      "former-deck-copies",
      copyFormerDecks(createDb(env.DB), env.EVENTS).then(({ failed }) => {
        if (failed > 0) throw new JobFailed(`${failed} copies of a former owner's deck failed`);
      }),
    );
    run("anki-connect-uploads", sweepAnkiConnectUploads(env.IMPORTS, at));
    run(
      "former-decks",
      dropUnstudiedFormerDecks(createDb(env.DB), env.PRIVATE_IMAGES).then(({ failed }) => {
        if (failed > 0) throw new JobFailed(`${failed} former owners' decks kept their pictures`);
      }),
    );
    run(
      "purge-card-audio",
      purgeCardAudio(createDb(env.DB), env.AUDIO).then(({ failed }) => {
        if (failed > 0) throw new JobFailed(`${failed} deleted cards kept their audio`);
      }),
    );
    run(
      "apple-revocations",
      retryAppleRevocations(createDb(env.DB), {
        clients: appleClientsOf(env),
        events: env.EVENTS,
      }).then(({ failed }) => {
        if (failed > 0)
          throw new JobFailed(`${failed} deleted accounts' Apple grants were not revoked`);
      }),
    );
    run("purge-expired-auth", purgeExpiredAuthRows(createDb(env.DB), at));
    run(
      "schedule-fits",
      queueScheduleFits(createDb(env.DB), env.FIT_WORKFLOW, at, {
        sweep: at.getUTCHours() === 3 && at.getUTCMinutes() < 15,
      }).then(({ failed }) => {
        if (failed > 0) throw new JobFailed(`${failed} schedule fits were not queued`);
      }),
    );
    // Hourly: each run reads the next slice of published decks to find the cards their pages show first. #759.
    if (at.getUTCMinutes() < 15) {
      const db = createDb(env.DB);
      run(
        "published-audio",
        voicePublishedDecks(
          db,
          {
            bucket: env.AUDIO,
            leadIns: leadInDependencies(env),
            providers: (language) => createSpeechProviders(env, language),
            analytics: ownerAnalytics(env, db, (work) => executionCtx.waitUntil(work)),
          },
          { at },
        ),
      );
    }
    // Hourly until its log reports nothing written; remove it once production's has. docs/operations.md.
    if (at.getUTCMinutes() < 15) {
      run(
        "stress-backfill",
        runStressBackfill(createDb(env.DB), { dryRun: false }).then((counts) =>
          log.info("stress_backfill", { job: "stress-backfill", ...counts }),
        ),
      );
    }
    {
      const db = createDb(env.DB);
      const analytics = ownerAnalytics(env, db, (work) => executionCtx.waitUntil(work));
      run(
        "readwise",
        pullDueReadwise(
          db,
          (userId) => {
            const writer = analytics(userId);
            return { deps: readwiseDeps(env, writer), analytics: writer };
          },
          at,
        ).then(({ failed }) => {
          if (failed > 0) throw new JobFailed(`${failed} Readwise pulls failed`);
        }),
      );
    }
    if (runsCanary(env)) run("canary", runCanary(env, at));
  },
} satisfies ExportedHandler<Bindings>;

export { EnrichWorkflow } from "./enrichment/workflow";
export { ExportWorkflow } from "./exports/workflow";
export { FitWorkflow } from "./scheduler/workflow";
export { ImportWorkflow } from "./imports/workflow";
