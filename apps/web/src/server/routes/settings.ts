import {
  AiConsentInput,
  AnalyticsConsentInput,
  DeviceTimezoneInput,
  OnboardingInput,
  ReviewTimezoneInput,
  SettingsOut,
  SettingsPatch,
} from "@lymi/core";
import { Hono } from "hono";
import { body, ctxOf, describe } from "../http";
import type { AppEnv } from "../index";
import {
  finishOnboarding,
  getSettings,
  reportDeviceTimezone,
  setReviewTimezone,
  updateSettings,
} from "../services";
import { updateAiConsent } from "../services/ai-consent";
import type { ServiceContext } from "../services/context";
import { reviewsUntilTuned } from "../services/scheduler";
import { updateAnalyticsConsent } from "../services/settings";

export const settings = new Hono<AppEnv>();

async function withTuning<T>(ctx: ServiceContext, read: Promise<T>) {
  const [row, reviews] = await Promise.all([read, reviewsUntilTuned(ctx.db, ctx.userId)]);
  return { ...row, reviewsUntilTuned: reviews };
}

settings.get(
  "/",
  describe({
    tags: ["Settings"],
    summary: "Get settings",
    description:
      "Defaults until the first change. `appLanguage` is null until the learner chooses; `meaningLanguage` follows it and defaults to `en`.",
    ok: { schema: SettingsOut, description: "Settings" },
  }),
  async (c) => c.json(await withTuning(ctxOf(c), getSettings(ctxOf(c)))),
);

settings.patch(
  "/",
  describe({
    tags: ["Settings"],
    summary: "Change settings",
    description:
      "Sets the app language, which also sets the language meanings are written in; the recall level each grade schedules for: 0.85, 0.9 (the standard schedule) or 0.95; and `tunedSchedule`, which turns scheduling with weights fitted to the learner's grades on or off. A new level reaches each card at its next grade; neither moves a due date at once. Needs the write scope. `dailyGoal` is learner-only: an API key or token that sends it gets 403.",
    ok: { schema: SettingsOut, description: "Settings after the change" },
    errors: [400],
  }),
  body(SettingsPatch, "settings"),
  async (c) => c.json(await withTuning(ctxOf(c), updateSettings(ctxOf(c), c.req.valid("json")))),
);

settings.put(
  "/onboarding",
  describe({
    tags: ["Settings"],
    summary: "Finish getting set up",
    learnerOnly: true,
    description:
      "Learner only. Records what the learner is learning and their daily goal from getting set up. Send every field null to skip: the goal becomes 25 unless the learner had already chosen one.",
    ok: { schema: SettingsOut, description: "Settings after getting set up" },
    errors: [400],
  }),
  body(OnboardingInput, "onboarding"),
  async (c) => c.json(await finishOnboarding(ctxOf(c), c.req.valid("json"))),
);

settings.put(
  "/timezone/device",
  describe({
    tags: ["Settings"],
    summary: "Report the device zone",
    learnerOnly: true,
    description:
      "Learner only; send it from a visible page. While the review zone is automatic it follows this device, which moves where today begins without rewriting completed days. A manual zone ignores it.",
    ok: { schema: SettingsOut, description: "Settings after the report" },
    errors: [400],
  }),
  body(DeviceTimezoneInput, "timezone"),
  async (c) => c.json(await reportDeviceTimezone(ctxOf(c), c.req.valid("json"))),
);

settings.put(
  "/timezone",
  describe({
    tags: ["Settings"],
    summary: "Choose the review zone",
    learnerOnly: true,
    description:
      "Learner only. `manual` keeps the given zone until the learner goes back to `automatic`, which follows the foregrounded device again.",
    ok: { schema: SettingsOut, description: "Settings after the change" },
    errors: [400],
  }),
  body(ReviewTimezoneInput, "timezone"),
  async (c) => c.json(await setReviewTimezone(ctxOf(c), c.req.valid("json"))),
);

settings.get(
  "/analytics-consent",
  describe({
    tags: ["Settings"],
    summary: "Read analytics consent",
    learnerOnly: true,
    ok: { schema: SettingsOut, description: "Account privacy preference" },
  }),
  async (c) => c.json(await getSettings(ctxOf(c))),
);

settings.put(
  "/analytics-consent",
  describe({
    tags: ["Settings"],
    summary: "Choose analytics consent",
    learnerOnly: true,
    description:
      "Saves a versioned privacy preference for product analytics, including connected apps and background work. Only the learner's session can change it.",
    ok: { schema: SettingsOut, description: "Settings after the choice" },
    errors: [400],
  }),
  body(AnalyticsConsentInput, "privacy preference"),
  async (c) => c.json(await updateAnalyticsConsent(ctxOf(c), c.req.valid("json"))),
);

settings.put(
  "/ai-consent",
  describe({
    tags: ["Settings"],
    summary: "Choose whether Lymi uses AI",
    learnerOnly: true,
    description:
      "Saves whether Lymi may send the learner's cards, lesson material and words to be spoken to AI services. " +
      "False stops every new AI request for the account; the phone app also waits for true. A newer `updated_at` wins. Only the learner's session can change it.",
    ok: { schema: SettingsOut, description: "Settings after the choice" },
    errors: [400],
  }),
  body(AiConsentInput, "AI choice"),
  async (c) => c.json(await updateAiConsent(ctxOf(c), c.req.valid("json"))),
);
