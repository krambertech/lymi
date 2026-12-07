import {
  createEmptyCard,
  dateDiffInDays,
  type Card as FsrsCard,
  Rating as FsrsRating,
  type Grade,
  State,
} from "ts-fsrs";
import {
  type DrawLogEntry,
  drawKey,
  localDate,
  type ModeKey,
  owedReturns,
  startOfLocalDay,
} from "./draw";
import { type SchedulingProfile, schedulerFor } from "./fsrs";

export const FORECAST_DAYS = 30;

const DAY_MS = 86_400_000;
const NOON_MS = 12 * 3_600_000;
const RETURN_MS = 30 * 60_000;
const REFERENCE = Date.UTC(2000, 0, 3, 12);
const STABILITY_STEPS = 30;
const DIFFICULTY_STEPS = 5;
const EXACT_ELAPSED = 30;

const FIRST_GRADES: readonly (readonly [Grade, number])[] = [
  [FsrsRating.Again, 0.24],
  [FsrsRating.Hard, 0.094],
  [FsrsRating.Good, 0.495],
  [FsrsRating.Easy, 0.171],
];

const RECALLED_GRADES: readonly (readonly [Grade, number])[] = [
  [FsrsRating.Hard, 0.224],
  [FsrsRating.Good, 0.632],
  [FsrsRating.Easy, 0.144],
];

export interface ForecastCard {
  cardId: string;
  mode: ModeKey;
  state: FsrsCard;
}

export interface ForecastInput {
  cards: readonly ForecastCard[];
  log?: readonly DrawLogEntry[];
  newCards: number;
  newPerDay: number;
  profile: SchedulingProfile;
  now: Date;
  zone: string;
  days?: number;
}

interface Node {
  fresh: boolean;
  state: State;
  steps: number;
  stability: number;
  difficulty: number;
  elapsed: number;
  returned: boolean;
  key: string;
}

const roundElapsed = (days: number) =>
  days <= EXACT_ELAPSED
    ? days
    : Math.round(Math.exp(Math.round(Math.log(days) * STABILITY_STEPS) / STABILITY_STEPS));

function nodeOf(card: FsrsCard, elapsed: number, returned: boolean): Node {
  const s = Math.round(Math.log(Math.max(card.stability, 1e-3)) * STABILITY_STEPS);
  const d = Math.round(card.difficulty * DIFFICULTY_STEPS);
  const days = roundElapsed(elapsed);
  return {
    fresh: false,
    state: card.state,
    steps: card.learning_steps,
    stability: Math.exp(s / STABILITY_STEPS),
    difficulty: d / DIFFICULTY_STEPS,
    elapsed: days,
    returned,
    key: `${card.state}|${card.learning_steps}|${s}|${d}|${days}|${returned ? 1 : 0}`,
  };
}

const FRESH: Node = {
  fresh: true,
  state: State.New,
  steps: 0,
  stability: 0,
  difficulty: 0,
  elapsed: 0,
  returned: false,
  key: "new",
};

interface Edge {
  p: number;
  delay: number;
  to: Outlook;
}

interface Outlook {
  node: Node;
  span: number;
  edges: Edge[] | null;
  reviews: Float64Array | null;
}

export function forecastReviews(input: ForecastInput): number[] {
  const horizon = input.days ?? FORECAST_DAYS;
  const scheduler = schedulerFor(input.profile, false);
  const outlooks = new Map<string, Outlook>();
  const waiting: Outlook[][] = Array.from({ length: horizon + 1 }, () => []);

  const reach = (node: Node, span: number): Outlook => {
    const known = outlooks.get(node.key);
    if (known) {
      if (span > known.span) {
        known.span = span;
        waiting[span]!.push(known);
      }
      return known;
    }
    const outlook: Outlook = { node, span, edges: null, reviews: null };
    outlooks.set(node.key, outlook);
    waiting[span]!.push(outlook);
    return outlook;
  };

  const expand = (outlook: Outlook) => {
    const { node, span } = outlook;
    const last = new Date(REFERENCE);
    const at = new Date(REFERENCE + node.elapsed * DAY_MS + (node.returned ? RETURN_MS : 0));
    const card: FsrsCard = node.fresh
      ? createEmptyCard(at)
      : {
          ...createEmptyCard(last),
          due: at,
          state: node.state,
          learning_steps: node.steps,
          stability: node.stability,
          difficulty: node.difficulty,
          reps: 1,
          last_review: last,
        };
    const outcomes = scheduler.repeat(card, at);
    const recall = node.fresh
      ? 0
      : Math.min(1, Math.max(0, scheduler.forgetting_curve(node.elapsed, node.stability)));
    const grades: (readonly [Grade, number])[] = node.fresh
      ? [...FIRST_GRADES]
      : [
          [FsrsRating.Again, 1 - recall],
          ...RECALLED_GRADES.map(([grade, share]) => [grade, recall * share] as const),
        ];
    const edges: Edge[] = [];
    for (const [grade, p] of grades) {
      if (p <= 0) continue;
      const next = outcomes[grade].card;
      const days = dateDiffInDays(at, next.due);
      const returns = days <= 0 && grade === FsrsRating.Again && !node.returned;
      const delay = returns ? 0 : Math.max(1, days);
      if (delay >= span) continue;
      edges.push({ p, delay, to: reach(nodeOf(next, delay, returns), span - delay) });
    }
    outlook.edges = edges;
  };

  const today = localDate(input.now, input.zone);
  const [year, month, day] = today.split("-").map(Number);
  const starts = Array.from({ length: horizon + 1 }, (_, i) =>
    startOfLocalDay(
      new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + i)).toISOString().slice(0, 10),
      input.zone,
    ).getTime(),
  );
  const reviewAt = (d: number) => (d === 0 ? input.now : new Date((starts[d] as number) + NOON_MS));

  const starting = new Map<string, { outlook: Outlook; day: number; count: number }>();
  const begin = (state: FsrsCard, d: number, returned: boolean) => {
    const last = state.last_review as Date;
    const node = nodeOf(state, Math.max(0, dateDiffInDays(last, reviewAt(d))), returned);
    const key = `${node.key}@${d}`;
    const group = starting.get(key);
    if (group) group.count++;
    else starting.set(key, { outlook: reach(node, horizon - d), day: d, count: 1 });
  };
  const log = input.log ?? [];
  const reviewed = new Set(log.map((entry) => entry.cardId));
  const owed = owedReturns(log);
  const byCard = new Map<string, ForecastCard[]>();
  for (const card of input.cards) {
    if (card.state.state === State.New || !card.state.last_review) continue;
    const siblings = byCard.get(card.cardId);
    if (siblings) siblings.push(card);
    else byCard.set(card.cardId, [card]);
  }
  for (const [cardId, siblings] of byCard) {
    const taken = new Set<number>(reviewed.has(cardId) ? [0] : []);
    siblings.sort((a, b) => a.state.due.getTime() - b.state.due.getTime());
    for (const { mode, state } of siblings) {
      if (owed.has(drawKey(cardId, mode))) {
        begin(state, 0, true);
        continue;
      }
      const due = state.due.getTime();
      let d = 0;
      while (d < horizon && due >= (starts[d + 1] as number)) d++;
      while (d < horizon && taken.has(d)) d++;
      if (d >= horizon) continue;
      taken.add(d);
      begin(state, d, false);
    }
  }
  const pace = Math.max(0, input.newPerDay);
  const fresh = input.newCards > 0 && pace > 0 ? reach(FRESH, horizon) : null;

  const expanded: Outlook[] = [];
  for (let span = horizon; span > 0; span--) {
    const bucket = waiting[span]!;
    for (let i = 0; i < bucket.length; i++) {
      const outlook = bucket[i]!;
      if (outlook.edges || outlook.span !== span) continue;
      expand(outlook);
      expanded.push(outlook);
    }
  }
  for (const outlook of expanded) outlook.reviews = new Float64Array(outlook.span);
  const returning = expanded.filter((outlook) => outlook.node.returned);
  const others = expanded.filter((outlook) => !outlook.node.returned);
  for (let k = 0; k < horizon; k++) {
    for (const group of [returning, others]) {
      for (const outlook of group) {
        if (k >= outlook.span) continue;
        let sum = k === 0 ? 1 : 0;
        for (const { p, delay, to } of outlook.edges!) {
          if (delay <= k) sum += p * to.reviews![k - delay]!;
        }
        outlook.reviews![k] = sum;
      }
    }
  }

  const total = new Float64Array(horizon);
  for (const { outlook, day: d, count } of starting.values()) {
    const later = outlook.reviews!;
    for (let k = 0; k + d < horizon; k++) total[k + d]! += count * later[k]!;
  }
  if (fresh) {
    const later = fresh.reviews!;
    let left = input.newCards;
    for (let d = 0; d < horizon && left > 0; d++) {
      const intake = Math.min(pace, left);
      left -= intake;
      for (let k = 0; k + d < horizon; k++) total[k + d]! += intake * later[k]!;
    }
  }
  return Array.from(total);
}
