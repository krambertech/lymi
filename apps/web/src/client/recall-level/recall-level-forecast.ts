export type Level = "fewer" | "balanced" | "more";

export const LEVELS: { value: Level; name: string; percent: number; line: string }[] = [
  {
    value: "fewer",
    name: "Fewer reviews",
    percent: 85,
    line: "Remember about 85%.",
  },
  {
    value: "balanced",
    name: "Balanced",
    percent: 90,
    line: "Remember about 90%. The default.",
  },
  {
    value: "more",
    name: "Remember more",
    percent: 95,
    line: "Remember about 95%.",
  },
];

export interface Learner {
  id: string;
  name: string;
  goal: number;
  balanced: number;
  reviewsToAdapt: number;
}

export const LEARNERS: Learner[] = [
  { id: "light", name: "New, goal 20", goal: 20, balanced: 14, reviewsToAdapt: 38 },
  { id: "steady", name: "Steady, goal 50", goal: 50, balanced: 46, reviewsToAdapt: 0 },
  { id: "heavy", name: "Big library, goal 60", goal: 60, balanced: 107, reviewsToAdapt: 0 },
];

const LOAD: Record<Level, number> = { fewer: 74 / 107, balanced: 1, more: 152 / 107 };

export interface Day {
  day: number;
  count: number;
}

export function forecast(learner: Learner, level: Level): Day[] {
  const target = learner.balanced * LOAD[level];
  return Array.from({ length: 30 }, (_, day) => {
    const settled = learner.balanced + (target - learner.balanced) * (1 - Math.exp(-day / 9));
    const wobble = 1 + 0.18 * Math.sin(day * 1.7 + learner.goal) + 0.08 * Math.cos(day * 0.6);
    return { day, count: Math.max(0, Math.round(settled * wobble)) };
  });
}

export function average(days: Day[]): number {
  return Math.round(days.reduce((sum, d) => sum + d.count, 0) / Math.max(1, days.length));
}

export function overGoal(days: Day[], goal: number): number {
  return days.filter((d) => d.count > goal).length;
}
