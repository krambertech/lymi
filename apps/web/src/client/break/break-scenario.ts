import { addDays } from "../components/streak-calendar";

export type Look = "a" | "b" | "c";
export type Scene = "pick" | "planned" | "during" | "back";

export interface Away {
  start: string;
  end: string;
}

export interface ProtoDay {
  attempts: number;
  satisfied: boolean;
}

export interface Scenario {
  today: string;
  goal: number;
  days: Map<string, ProtoDay>;
  rest: Set<string>;
  away: Away | null;
  current: number;
  longest: number;
  reviewedDays: number;
  due: number;
}

export const GOAL = 25;
export const MAX_BREAK_DAYS = 30;
export const NEW_CARDS_LEAD_DAYS = 3;

const RUN_START = "2026-11-22";
const REST_DAY = "2026-12-04";
const GOAL_DAY_ON_BREAK = "2026-12-24";
export const PLANNED: Away = { start: "2026-12-22", end: "2027-01-02" };

const TODAY: Record<Scene, string> = {
  pick: "2026-12-15",
  planned: "2026-12-15",
  during: "2026-12-27",
  back: "2027-01-03",
};

const DUE: Record<Scene, number> = {
  pick: 38,
  planned: 38,
  during: 41,
  back: 312,
};

export function inAway(away: Away | null, date: string): boolean {
  return !!away && date >= away.start && date <= away.end;
}

export function dayCount(away: Away): number {
  let n = 1;
  for (let d = away.start; d < away.end; d = addDays(d, 1)) n += 1;
  return n;
}

export function scenario(scene: Scene, away: Away | null): Scenario {
  const today = TODAY[scene];
  const days = new Map<string, ProtoDay>();
  const rest = new Set<string>([REST_DAY]);
  for (let d = "2026-11-02"; d < today; d = addDays(d, 1)) {
    if (d < RUN_START) {
      if (d.endsWith("3") || d.endsWith("7")) days.set(d, { attempts: 14, satisfied: false });
      continue;
    }
    if (d === REST_DAY) days.set(d, { attempts: 8, satisfied: false });
    else if (d === GOAL_DAY_ON_BREAK) days.set(d, { attempts: 27, satisfied: true });
    else if (inAway(away, d)) continue;
    else
      days.set(d, {
        attempts: GOAL + ((d.charCodeAt(9) * 7) % 16),
        satisfied: true,
      });
  }
  const satisfied = [...days].filter(([d, v]) => v.satisfied && d >= RUN_START).length;
  return {
    today,
    goal: GOAL,
    days,
    rest,
    away,
    current: satisfied,
    longest: Math.max(satisfied, 19),
    reviewedDays: days.size,
    due: DUE[scene],
  };
}

export function initialAway(scene: Scene): Away | null {
  return scene === "pick" ? null : PLANNED;
}

const short = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export function shortDate(date: string): string {
  return short.format(new Date(`${date}T12:00:00Z`));
}

export function range(away: Away): string {
  return `${shortDate(away.start)} – ${shortDate(away.end)}`;
}
