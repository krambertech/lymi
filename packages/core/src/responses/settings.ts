import { z } from "zod";
import { AppLanguage, LearningKind } from "../types";
import { OPEN, Timestamp } from "./common";

export const SettingsOut = z
  .object({
    userId: z.string(),
    analyticsConsent: z.boolean().nullable(),
    analyticsConsentUpdatedAt: Timestamp.nullable(),
    aiConsent: z.boolean().nullable().meta({
      description:
        "Whether Lymi may send the learner's cards, lesson material and words to be spoken to AI services. Null until they answer: the phone app asks first, and other callers proceed unless it is false.",
    }),
    aiConsentUpdatedAt: Timestamp.nullable(),
    sessionReplay: z.boolean().nullable().meta({
      description:
        "Whether the web app may record how the learner moves through it, with their cards, names and typing masked. Null means yes; only false stops it.",
    }),
    learningEmails: z.boolean().nullable().meta({
      description:
        "Whether Lymi may email the learner about the cards waiting for them. Null means yes; only false stops them.",
    }),
    tunedSchedule: z.boolean().meta({
      description:
        "Whether Lymi schedules with weights fitted to the learner's own grades once a fit predicts their recall better. True by default; false schedules with the standard weights.",
    }),
    reviewsUntilTuned: z.number().int().min(0).optional().meta({
      description:
        "About how many more reviews before Lymi can first fit the schedule to the learner: unaided grades of a card a day or more after its previous review, counted in the newest 2,000. 0 once weights are adopted or enough grades exist. Only GET and PATCH /settings send it.",
    }),
    appLanguage: AppLanguage.nullable().meta({
      ...OPEN,
      description:
        "The language of the interface and reminders. Null until the learner has chosen.",
    }),
    meaningLanguage: z
      .string()
      .meta({ description: "The language meanings are written in. Follows the app language." }),
    dailyGoal: z.number().int().meta({
      description:
        "Recall attempts that satisfy a day's streak goal. 50 until the learner chooses, or 25 once they skip choosing while getting set up.",
    }),
    dailyGoalChosenAt: Timestamp.nullable().meta({
      description: "When the learner chose the goal. Null means the first review should ask.",
    }),
    recallLevel: z.number().meta({
      description:
        "The chance of recalling a card when it comes up that each grade schedules for: 0.85, 0.9 (the standard schedule) or 0.95.",
    }),
    recallLevelChosenAt: Timestamp.nullable().meta({
      description: "When the learner last chose a recall level. Null while they never have.",
    }),
    reviewTimezone: z
      .string()
      .nullable()
      .meta({ description: "IANA zone that decides where a review day begins" }),
    reviewTimezoneMode: z.enum(["automatic", "manual"]).meta(OPEN),
    onboardedAt: Timestamp.nullable().meta({
      description: "When the learner finished or skipped getting set up. Null until then.",
    }),
    learningKind: LearningKind.nullable().meta({
      ...OPEN,
      description: "What the learner said they are learning while getting set up.",
    }),
    learningLanguage: z.string().nullable().meta({
      description: "The language the learner said they are learning: a BCP 47 tag or a typed name.",
    }),
    createdAt: Timestamp,
    updatedAt: Timestamp,
  })
  .meta({ id: "Settings" });
