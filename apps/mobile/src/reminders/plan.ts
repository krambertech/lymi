import {
  localDateFormatter,
  QUIET_AFTER_DAYS,
  type Reminder,
  reminderFor,
  type StreakDay,
} from "@lymi/core";
import { type AnalyticsProperties, backlogOf } from "@lymi/core/analytics";

// When the daily reminder fires, worked out on the phone so it holds without a connection. #510.

/** Days scheduled ahead, so a learner who stays away still hears from Lymi for a week, then not. */
export const DAYS_AHEAD = QUIET_AFTER_DAYS;

export interface ReminderInput {
  /** The reminder's local time, `HH:MM`, on the phone's own clock. */
  time: string;
  now: Date;
  /** The learner's review zone, which decides which review day a reminder falls on. */
  zone: string;
  /** Cards still due today, as Today shows them. */
  left: number;
  /** Today already counts: the goal is met or nothing was left to review. */
  dayDone: boolean;
  /** Today's goal. */
  goal: number;
  /** The streak's days with today's grades in them, which choose each reminder's message. */
  days: readonly StreakDay[];
  /** Cards that fall due on each review day, by date; see `forecastFrom`. */
  forecast?: ReadonlyMap<string, number> | undefined;
  /** Until when the learner put today's reminder off, from its In an hour action. */
  snoozedUntil?: Date | undefined;
}

export interface PlannedReminder extends Reminder {
  at: Date;
  /** Cards ready then, which `count` can be fewer than when it names what is left of the goal. */
  due: number;
}

function atTime(day: Date, time: string, offset: number): Date {
  const [hour = 19, minute = 0] = time.split(":").map(Number);
  const at = new Date(day);
  at.setDate(at.getDate() + offset);
  at.setHours(hour, minute, 0, 0);
  return at;
}

/** Calendar arithmetic on a local YYYY-MM-DD, which no timezone can shift. */
function addDays(date: string, days: number): string {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/**
 * One reminder a day at the phone's own time, while something is due and the review day it falls
 * on is still open. Each reminder counts by that review day, which can differ from the phone's
 * date when the review zone does: what is left today, plus what falls due by then, since a learner
 * who does not open the app reviews none of it. The next launch plans again from the real numbers.
 * Each message is chosen now, reading the days ahead as days the learner stays away; a grade on the
 * phone replans them, and one made elsewhere is not known here until the next launch.
 */
export function planReminders({
  time,
  now,
  zone,
  left,
  dayDone,
  goal,
  days,
  forecast,
  snoozedUntil,
}: ReminderInput): PlannedReminder[] {
  const reviewDate = localDateFormatter(zone);
  const today = reviewDate.format(now);
  const planned: PlannedReminder[] = [];
  const snoozed = snoozedUntil && snoozedUntil > now ? snoozedUntil : undefined;
  // One more phone day than the week, so a zone running behind the phone still fills it.
  for (let offset = 0; offset <= DAYS_AHEAD; offset++) {
    const candidate = atTime(now, time, offset);
    const date = reviewDate.format(candidate);
    if (date < today) continue;
    if (date === today) {
      if (dayDone || left < 1) continue;
      const at = snoozed ?? candidate;
      const reminder = reminderFor({ date, days, due: left, goal });
      if (reminder && at > now) planned.push({ at, due: left, ...reminder });
      continue;
    }
    let due = left;
    // Without a forecast, later days know only what today leaves behind.
    for (let d = addDays(today, 1); d <= date; d = addDays(d, 1)) due += forecast?.get(d) ?? 0;
    const reminder = reminderFor({ date, days, due, goal });
    if (reminder) planned.push({ at: candidate, due, ...reminder });
    if (planned.length === DAYS_AHEAD) break;
  }
  return planned;
}

/**
 * Insights' forecast by review date, as long as it starts on or before the learner's `today`. The
 * plan reads only the days after today, by date, so one fetched on an earlier day still places
 * tomorrow's cards right while today's count comes from the live draw.
 */
export function forecastFrom(
  buckets: readonly { date: string; count: number }[] | undefined,
  today: string | undefined,
): Map<string, number> | undefined {
  const first = buckets?.[0]?.date;
  if (!buckets || !today || !first || first > today) return undefined;
  return new Map(buckets.map((b) => [b.date, b.count]));
}

/** Whether to plan again now: turning the reminder off always clears it; on, it waits for today's count. */
export function replans(on: boolean, due: number | undefined): boolean {
  return !on || due !== undefined;
}

const dayNumber = (at: Date) =>
  Math.floor(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()) / (24 * 60 * 60 * 1000));

export interface PlanReports {
  /** When the last reported plan's next reminder fires, in milliseconds. */
  reported(): number | undefined;
  remember(at: number): void;
  /** Answers whether the event went, since usage waits until the learner's settings are read. */
  send(report: AnalyticsProperties<"reminder_scheduled">): boolean;
}

/**
 * Sends `reminder_scheduled` for a plan iOS accepted. A plan is made on every return to the front
 * and every settled grade, so only a next reminder that moved since the last report is news, and
 * one that could not be sent yet goes with the next plan.
 */
export function reportPlan(plan: readonly PlannedReminder[], now: Date, reports: PlanReports) {
  const next = plan[0];
  if (!next) return;
  const at = next.at.getTime();
  if (at === reports.reported()) return;
  const report = {
    backlog: backlogOf(next.due),
    reminders: plan.length,
    days_ahead: dayNumber(next.at) - dayNumber(now),
  };
  if (reports.send(report)) reports.remember(at);
}
