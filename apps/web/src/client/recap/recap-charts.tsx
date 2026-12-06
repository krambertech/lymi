import type { ReviewDayOutcome, YearRecapOut } from "@lymi/core";
import { EASE_OUT } from "@lymi/design";
import { clsx } from "clsx";
import { motion } from "motion/react";
import { type ReactNode, useState } from "react";
import { Chip } from "../components/chip";
import { GradeMark } from "../components/grade";
import { StateIcon, type StateKey } from "../components/state-mark";
import { StreakCalendar } from "../components/streak-calendar";
import { TermText } from "../components/term-text";
import { useReduceMotion } from "../lib/use-reduce-motion";
import { daysInMonth, formatMonthShort, formatNumber } from "./recap-format";

function useGrow() {
  const reduce = useReduceMotion();
  return (delay: number) =>
    reduce
      ? {}
      : {
          initial: { scaleY: 0 },
          animate: { scaleY: 1 },
          transition: { duration: 0.5, delay, ease: EASE_OUT },
        };
}

function useFill() {
  const reduce = useReduceMotion();
  return (delay: number) =>
    reduce
      ? {}
      : {
          initial: { scaleX: 0 },
          animate: { scaleX: 1 },
          transition: { duration: 0.5, delay, ease: EASE_OUT },
        };
}

const percent = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

export function Rows({ children }: { children: ReactNode }) {
  return (
    <ul className="edge w-full divide-y divide-edge overflow-hidden rounded-xl bg-plate text-start">
      {children}
    </ul>
  );
}

export function Row({
  lead,
  label,
  value,
  note,
}: {
  lead?: ReactNode;
  label: ReactNode;
  value: string;
  note?: string | undefined;
}) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      {lead}
      <span className="min-w-0 flex-1 truncate text-md text-ink">{label}</span>
      <span className="text-md font-medium text-ink">{value}</span>
      {note !== undefined && <span className="w-11 text-end text-sm text-ink-muted">{note}</span>}
    </li>
  );
}

export function OriginRows({ added }: { added: YearRecapOut["cardsAdded"] }) {
  const byOrigin = [
    { label: "You wrote", n: added.wrote },
    { label: "From an assistant", n: added.assistant },
    { label: "Imported", n: added.imported },
    { label: "Other ways", n: added.other },
  ].filter((p) => p.n > 0);
  const rows =
    byOrigin.length > 1 ? byOrigin : added.decks.map((d) => ({ label: d.name, n: d.count }));
  return (
    <Rows>
      {rows.map((r) => (
        <Row key={r.label} label={r.label} value={formatNumber(r.n)} />
      ))}
    </Rows>
  );
}

export function MonthBars({
  months,
  busiest,
}: {
  months: YearRecapOut["reviews"]["months"];
  busiest: string | null;
}) {
  const grow = useGrow();
  const most = Math.max(1, ...months.map((m) => m.count));
  return (
    <div className="grid w-full grid-cols-12 items-end gap-1.5" aria-hidden="true">
      {months.map((m, i) => (
        <div key={m.month} className="flex flex-col items-center gap-2">
          <div className="flex h-28 w-full items-end justify-center">
            <motion.div
              {...grow(0.3 + i * 0.03)}
              className={clsx(
                "w-full max-w-4 origin-bottom rounded-xs",
                m.month === busiest ? "bg-ink" : "bg-edge-strong",
              )}
              style={{ height: `${Math.max(4, (m.count / most) * 100)}%` }}
            />
          </div>
          <span
            className={clsx(
              "text-sm",
              m.month === busiest ? "font-medium text-ink" : "text-ink-muted",
            )}
          >
            {formatMonthShort(m.month).slice(0, 1)}
          </span>
        </div>
      ))}
    </div>
  );
}

export function GradeRows({ grades }: { grades: YearRecapOut["grades"] }) {
  const total = grades.forgot + grades.hard + grades.good + grades.easy;
  const rows = [
    { rating: 1, label: "Forgot", n: grades.forgot },
    { rating: 2, label: "Hard", n: grades.hard },
    { rating: 3, label: "Good", n: grades.good },
    { rating: 4, label: "Easy", n: grades.easy },
  ];
  return (
    <Rows>
      {rows.map((r) => (
        <Row
          key={r.label}
          lead={<GradeMark rating={r.rating} />}
          label={r.label}
          value={formatNumber(r.n)}
          note={`${percent(r.n, total)}%`}
        />
      ))}
    </Rows>
  );
}

export function StateRows({ learned }: { learned: YearRecapOut["learned"] }) {
  const rows: { state: StateKey; label: string; n: number }[] = [
    { state: "known", label: "Known", n: learned.known },
    { state: "learning", label: "Learning", n: learned.learning },
    { state: "new", label: "New", n: learned.new },
  ];
  return (
    <Rows>
      {rows.map((r) => (
        <Row
          key={r.state}
          lead={<StateIcon state={r.state} className="size-5" />}
          label={r.label}
          value={formatNumber(r.n)}
        />
      ))}
    </Rows>
  );
}

export function MonthDays({
  year,
  lit,
  since,
  today,
}: {
  year: number;
  lit: string[];
  since: string;
  today: string;
}) {
  const fill = useFill();
  const byMonth = new Map<string, number>();
  for (const d of lit) byMonth.set(d.slice(0, 7), (byMonth.get(d.slice(0, 7)) ?? 0) + 1);
  const months = Array.from(
    { length: 12 },
    (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`,
  ).filter((m) => m >= since.slice(0, 7));
  return (
    <div className="grid w-full grid-cols-2 gap-x-6 gap-y-3" aria-hidden="true">
      {months.map((month, i) => {
        const days = month > today.slice(0, 7) ? 0 : daysInMonth(month);
        const n = byMonth.get(month) ?? 0;
        return (
          <div key={month} className="grid grid-cols-[2.25rem_1fr_1.5rem] items-center gap-2">
            <span className="text-start text-sm text-ink-secondary">{formatMonthShort(month)}</span>
            <span className="well h-2 overflow-hidden rounded-full">
              <motion.span
                {...fill(0.3 + i * 0.03)}
                className="lit block h-full origin-left rounded-full bg-amber rtl:origin-right"
                style={{ width: `${days > 0 ? (n / days) * 100 : 0}%` }}
              />
            </span>
            <span className="text-end text-sm text-ink-muted">{n || "–"}</span>
          </div>
        );
      })}
    </div>
  );
}

type CalendarDay = { attempts: number; satisfied: boolean; outcome: ReviewDayOutcome | null };

export function StreakSheet({
  streak,
  today,
}: {
  streak: NonNullable<YearRecapOut["streak"]>;
  today: string;
}) {
  const last = streak.to.slice(0, 7);
  const first = streak.from.slice(0, 7);
  const [month, setMonth] = useState(last);
  const days = new Map<string, CalendarDay>(streak.days.map((d) => [d.date, d]));
  const run = new Set<string>();
  for (const d of streak.days) if (d.date >= streak.from && d.date <= streak.to) run.add(d.date);
  for (const d of streak.rest) run.add(d);
  return (
    <div className="edge w-full rounded-xl bg-plate p-4 text-start">
      <StreakCalendar
        days={days}
        today={today}
        month={month}
        onMonth={(m) => setMonth(m < first ? first : m > last ? last : m)}
        firstMonth={first}
        run={run}
        rest={new Set(streak.rest)}
      />
    </div>
  );
}

export function CardFace({
  card,
  badge,
}: {
  card: { term: string; meaning: string | null; language: string | null; deck: string };
  badge?: ReactNode;
}) {
  return (
    <div className="edge w-full rounded-xl bg-plate p-5 text-start">
      <div className="flex items-center justify-between gap-3">
        <Chip size="sm" className="min-w-0">
          <span className="truncate">{card.deck}</span>
        </Chip>
        {badge}
      </div>
      <p className="mt-6 text-4xl font-medium tracking-[-0.02em] text-ink [overflow-wrap:anywhere]">
        <TermText card={{ term: card.term, language: card.language }} />
      </p>
      {card.meaning && <p className="mt-2 text-md text-ink-secondary">{card.meaning}</p>}
    </div>
  );
}

export function StageChip({ stage }: { stage: StateKey }) {
  const label = stage === "known" ? "Known" : stage === "learning" ? "Learning" : "New";
  return (
    <Chip size="sm">
      <StateIcon state={stage} className="size-3" />
      {label}
    </Chip>
  );
}

export function DeckRows({ decks, total }: { decks: YearRecapOut["decks"]; total: number }) {
  return (
    <Rows>
      {decks.map((d) => (
        <Row
          key={d.name}
          label={d.name}
          value={formatNumber(d.reviews)}
          note={`${percent(d.reviews, total)}%`}
        />
      ))}
    </Rows>
  );
}
