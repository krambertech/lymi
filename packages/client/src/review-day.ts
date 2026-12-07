import { daySatisfied, drawableCount, type StreakOut, summariseStreak } from "@lymi/core";
import { type DrawData, type DrawState, drawCards, drawLog } from "./review-draw";

export type DayOutcome = "goal_met" | "exhausted" | "nothing_due";

export function dayOutcome(attempts: number, goal: number): DayOutcome {
  if (attempts >= goal) return "goal_met";
  return attempts > 0 ? "exhausted" : "nothing_due";
}

export function shownOutcome(
  outcome: StreakOut["today"]["outcome"],
  due: number,
): StreakOut["today"]["outcome"] {
  return outcome === "nothing_due" && due > 0 ? "open" : outcome;
}

export function streakWith(summary: StreakOut, attempts: number, counts: boolean): StreakOut {
  const { today } = summary;
  const already = daySatisfied(today.outcome);
  const now = already || counts;
  const outcome = already
    ? today.outcome
    : counts
      ? dayOutcome(attempts, today.goal) === "goal_met"
        ? "goal_met"
        : "exhausted"
      : today.outcome;
  const current = now && !already ? summary.current + 1 : summary.current;
  const day = {
    date: today.date,
    attempts,
    goal: today.goal,
    satisfied: now,
    outcome,
  };
  const listed = summary.days.some((d) => d.date === today.date);
  return {
    ...summary,
    current,
    longest: Math.max(summary.longest, current),
    today: { ...today, attempts, outcome },
    days: listed
      ? summary.days.map((d) =>
          d.date === today.date ? { ...d, attempts, satisfied: d.satisfied || now, outcome } : d,
        )
      : [...summary.days, day],
  };
}

export function streakToday(
  summary: StreakOut,
  state: Pick<DrawState, "day" | "attempts">,
): StreakOut {
  const date = state.day.date;
  const rolled: StreakOut =
    summary.today.date === date
      ? summary
      : {
          ...summary,
          ...summariseStreak(summary.days, date, summary.breaks),
          today: { date, attempts: 0, goal: summary.goal, outcome: "open" },
        };
  const attempts = Math.max(rolled.today.attempts, state.attempts);
  return streakWith(rolled, attempts, attempts >= rolled.today.goal);
}

export function drawableLeft(data: DrawData, state: DrawState, deckId: string | undefined): number {
  const cards = drawCards(data);
  const scope = { deckId };
  if (data.day.date !== state.day.date) return drawableCount(cards, state.log, state.day, scope);
  const log = drawLog(data, [], state.day);
  let behind = Math.max(0, data.total - drawableCount(cards, log, state.day, scope));
  behind = Math.max(0, data.total - drawableCount(cards, log, state.day, scope, behind));
  return drawableCount(cards, state.log, state.day, scope, behind) + behind;
}
