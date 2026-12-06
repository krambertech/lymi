import { z } from "zod";
import { ReviewDayOutcome } from "./review";

const LocalDate = z.string().meta({ description: "Local YYYY-MM-DD in the learner's timezone" });

export const RECAP_TYPES = [
  "early-bird",
  "daylight",
  "lunch-break",
  "golden-hour",
  "evening",
  "night-owl",
] as const;
export const RecapType = z.enum(RECAP_TYPES);
export type RecapType = z.infer<typeof RecapType>;

export function recapTypeOf(hour: number): RecapType {
  if (hour >= 5 && hour < 9) return "early-bird";
  if (hour >= 12 && hour < 14) return "lunch-break";
  if (hour >= 17 && hour < 20) return "golden-hour";
  if (hour >= 20 && hour < 22) return "evening";
  if (hour >= 22 || hour < 5) return "night-owl";
  return "daylight";
}

const RecapCard = z.object({
  term: z.string(),
  meaning: z.string().nullable(),
  example: z.string().nullable(),
  language: z.string().nullable(),
  deck: z.string(),
});

export const YearRecapOut = z.object({
  year: z.number().int(),
  timezone: z.string(),
  firstCard: RecapCard.extend({ addedOn: LocalDate }).nullable(),
  cardsAdded: z.object({
    total: z.number().int(),
    wrote: z.number().int(),
    assistant: z.number().int(),
    imported: z.number().int(),
    other: z.number().int(),
    decks: z.array(z.object({ name: z.string(), count: z.number().int() })),
  }),
  reviews: z.object({
    total: z.number().int(),
    months: z.array(z.object({ month: z.string(), count: z.number().int() })),
    busiestMonth: z.string().nullable(),
  }),
  grades: z.object({
    forgot: z.number().int(),
    hard: z.number().int(),
    good: z.number().int(),
    easy: z.number().int(),
  }),
  learned: z.object({
    known: z.number().int(),
    learning: z.number().int(),
    new: z.number().int(),
  }),
  days: z.object({
    count: z.number().int(),
    since: LocalDate.nullable(),
    lit: z.array(LocalDate),
  }),
  hours: z.array(z.number().int()).length(24),
  peakHour: z.number().int().nullable(),
  type: RecapType.nullable(),
  streak: z
    .object({
      longest: z.number().int(),
      from: LocalDate,
      to: LocalDate,
      rest: z.array(LocalDate),
      days: z.array(
        z.object({
          date: LocalDate,
          attempts: z.number().int(),
          satisfied: z.boolean(),
          outcome: ReviewDayOutcome.nullable(),
        }),
      ),
    })
    .nullable(),
  stubborn: RecapCard.extend({
    forgot: z.number().int(),
    lastForgot: LocalDate,
    stage: z.enum(["new", "learning", "known"]),
  }).nullable(),
  busiestDay: z
    .object({ date: LocalDate, count: z.number().int(), month: z.array(z.number().int()) })
    .nullable(),
  decks: z.array(z.object({ name: z.string(), reviews: z.number().int() })),
});
export type YearRecapOut = z.infer<typeof YearRecapOut>;
