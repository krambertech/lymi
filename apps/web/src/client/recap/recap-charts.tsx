import type { YearRecapOut } from "@lymi/core";
import { clsx } from "clsx";
import { motion } from "motion/react";
import { useReduceMotion } from "../lib/use-reduce-motion";
import {
  daysInMonth,
  formatDay,
  formatHour,
  formatMonth,
  formatMonthShort,
  formatNumber,
  previousMonth,
  weekday,
} from "./recap-format";

const EASE = [0.2, 0.8, 0.2, 1] as const;

function useGrow(axis: "x" | "y") {
  const reduce = useReduceMotion();
  return (delay: number) =>
    reduce
      ? {}
      : {
          initial: axis === "y" ? { scaleY: 0 } : { scaleX: 0 },
          animate: axis === "y" ? { scaleY: 1 } : { scaleX: 1 },
          transition: { duration: 0.8, delay, ease: EASE },
        };
}

function useAppear() {
  const reduce = useReduceMotion();
  return (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 12 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.6, delay, ease: EASE },
        };
}

export function Piles({ added }: { added: YearRecapOut["cardsAdded"] }) {
  const appear = useAppear();
  const tones = ["bg-amber", "bg-amber/60", "bg-amber/30", "bg-amber/20"];
  const byOrigin = [
    { label: "You wrote", n: added.wrote },
    { label: "From assistants", n: added.assistant },
    { label: "Imported", n: added.imported },
    { label: "Other ways", n: added.other },
  ].filter((p) => p.n > 0);
  const piles = (
    byOrigin.length > 1 ? byOrigin : added.decks.map((d) => ({ label: d.name, n: d.count }))
  ).map((p, i) => ({ ...p, tone: tones[i] ?? "bg-amber/30" }));
  const most = Math.max(1, ...piles.map((p) => p.n));
  return (
    <div className="flex w-full items-end justify-center gap-6">
      {piles.map((p, i) => {
        const layers = Math.max(2, Math.round((p.n / most) * 11));
        return (
          <div key={p.label} className="flex w-20 flex-col items-center gap-1">
            <div className="relative w-16" style={{ height: (layers - 1) * 8 + 44 }}>
              {Array.from({ length: layers }, (_, k) => (
                <motion.i
                  key={k}
                  {...appear(0.4 + (i * layers + k) * 0.035)}
                  className={clsx(
                    "absolute inset-x-0 block h-11 rounded-md border border-edge-strong",
                    k === layers - 1 ? clsx(p.tone, "border-transparent") : "bg-plate",
                  )}
                  style={{ bottom: k * 8 }}
                />
              ))}
            </div>
            <b className="mt-2 text-xl font-semibold">{formatNumber(p.n)}</b>
            <span className="w-full truncate text-center text-xs text-ink-muted">{p.label}</span>
          </div>
        );
      })}
    </div>
  );
}

export function MonthBars({ reviews }: { reviews: YearRecapOut["reviews"] }) {
  const grow = useGrow("y");
  const active = reviews.months.filter((m) => m.count > 0);
  const first = reviews.months.findIndex((m) => m.count > 0);
  const last = reviews.months.findLastIndex((m) => m.count > 0);
  const shown = reviews.months.slice(Math.max(0, Math.min(first, last - 2)), last + 1);
  const most = Math.max(1, ...active.map((m) => m.count));
  return (
    <div className="flex h-44 w-full items-end justify-center gap-2">
      {shown.map((m, i) => (
        <div key={m.month} className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-xs">
          <span className="h-4 font-semibold whitespace-nowrap text-ink">
            {m.month === reviews.busiestMonth ? formatNumber(m.count) : ""}
          </span>
          <motion.i
            {...grow(0.4 + i * 0.08)}
            className={clsx(
              "block w-full max-w-10 origin-bottom rounded-t-md rounded-b-sm",
              m.month === reviews.busiestMonth ? "bg-amber" : "bg-amber/40",
            )}
            style={{ height: Math.max(3, (m.count / most) * 120) }}
          />
          <span className="text-ink-muted">{formatMonthShort(m.month)}</span>
        </div>
      ))}
    </div>
  );
}

export function GradeRows({ grades }: { grades: YearRecapOut["grades"] }) {
  const grow = useGrow("x");
  const total = Math.max(1, grades.forgot + grades.hard + grades.good + grades.easy);
  const rows = [
    { label: "Forgot", n: grades.forgot, tone: "bg-ink/20" },
    { label: "Hard", n: grades.hard, tone: "bg-amber/35" },
    { label: "Good", n: grades.good, tone: "bg-amber/70" },
    { label: "Easy", n: grades.easy, tone: "bg-amber" },
  ];
  const most = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="flex w-full flex-col gap-4">
      {rows.map((r, i) => (
        <div
          key={r.label}
          className="grid grid-cols-[3.25rem_minmax(0,1fr)_2.75rem] items-center gap-3 text-sm text-ink-muted"
        >
          <span>{r.label}</span>
          <div className="flex h-8 rounded-md bg-veil">
            <motion.i
              {...grow(0.5 + i * 0.12)}
              className={clsx("block h-full origin-left rounded-md rtl:origin-right", r.tone)}
              style={{ width: `${Math.max(2, (r.n / most) * 100)}%` }}
            />
          </div>
          <b className="text-end text-base font-semibold text-ink">
            {Math.round((r.n / total) * 100)}%
          </b>
        </div>
      ))}
    </div>
  );
}

export function StateCards({ learned }: { learned: YearRecapOut["learned"] }) {
  const appear = useAppear();
  const states = [
    {
      label: "Known",
      n: learned.known,
      card: "bg-amber shadow-[0_0_18px_2px_var(--lantern-glow)]",
    },
    {
      label: "Learning",
      n: learned.learning,
      card: "bg-amber/15 ring-[1.5px] ring-inset ring-amber/70",
    },
    { label: "New", n: learned.new, card: "ring-[1.5px] ring-inset ring-edge-strong" },
  ];
  return (
    <div className="grid w-full grid-cols-3 gap-3">
      {states.map((s, i) => (
        <motion.div
          key={s.label}
          {...appear(0.4 + i * 0.12)}
          className="flex flex-col items-center gap-1"
        >
          <div className={clsx("mb-2 h-[74px] w-[54px] rounded-lg", s.card)} />
          <b className="text-2xl font-semibold">{formatNumber(s.n)}</b>
          <span className="text-sm text-ink-muted">{s.label}</span>
        </motion.div>
      ))}
    </div>
  );
}

export function LitYear({ days }: { days: YearRecapOut["days"] }) {
  const reduce = useReduceMotion();
  const lit = new Set(days.lit);
  const firstMonth = Number((days.since ?? days.lit[0] ?? "").slice(5, 7));
  const lastMonth = Number((days.lit.at(-1) ?? "").slice(5, 7));
  const year = (days.lit[0] ?? "").slice(0, 4);
  const from = Math.max(1, Math.min(firstMonth, lastMonth - 2));
  const months = Array.from(
    { length: lastMonth - from + 1 },
    (_, i) => `${year}-${String(from + i).padStart(2, "0")}`,
  );
  let order = 0;
  return (
    <div className="grid w-full gap-[3px]">
      {months.map((month) => (
        <div
          key={month}
          className="grid grid-cols-[2rem_repeat(31,minmax(0,1fr))] items-center gap-[2px]"
        >
          <span className="text-start text-[10px] text-ink-muted">{formatMonthShort(month)}</span>
          {Array.from({ length: daysInMonth(month) }, (_, d) => {
            const date = `${month}-${String(d + 1).padStart(2, "0")}`;
            const on = lit.has(date);
            const delay = on ? 0.4 + order++ * (1.2 / Math.max(1, days.count)) : 0;
            return (
              <motion.i
                key={date}
                initial={reduce || !on ? false : { opacity: 0.15 }}
                animate={{ opacity: 1 }}
                transition={{ delay, duration: 0.3 }}
                className={clsx("block aspect-square rounded-[2px]", on ? "bg-amber" : "bg-veil")}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function HourBars({ hours, peak }: { hours: number[]; peak: number }) {
  const grow = useGrow("y");
  const most = Math.max(1, ...hours);
  return (
    <div className="w-full">
      <div className="relative flex h-40 items-end gap-[3px]">
        {hours.map((n, h) => (
          <motion.i
            key={formatHour(h)}
            {...grow(0.4 + h * 0.03)}
            className={clsx(
              "block min-w-0 flex-1 origin-bottom rounded-t-sm",
              h === peak ? "bg-amber" : "bg-ink/25",
            )}
            style={{ height: Math.max(n > 0 ? 3 : 1, (n / most) * 140) }}
          />
        ))}
        <span
          className="absolute -top-1 -translate-x-1/2 text-[11px] font-semibold text-amber-text rtl:translate-x-1/2"
          style={{ insetInlineStart: `${((peak + 0.5) / 24) * 100}%` }}
        >
          {formatHour(peak)}
        </span>
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-faint">
        <span>0:00</span>
        <span>6:00</span>
        <span>12:00</span>
        <span>18:00</span>
        <span>24:00</span>
      </div>
    </div>
  );
}

function MonthGrid({
  month,
  from,
  to,
}: {
  month: string;
  from?: string | undefined;
  to?: string | undefined;
}) {
  const reduce = useReduceMotion();
  const count = daysInMonth(month);
  const lead = weekday(`${month}-01`);
  const inRun = (date: string) => !!from && !!to && date >= from && date <= to;
  let order = 0;
  return (
    <div className="grid grid-cols-7 gap-y-1">
      {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => (
        <span key={d} className="pb-1 text-center text-[10px] text-ink-faint">
          {d.slice(0, 1)}
        </span>
      ))}
      {lead > 0 && <span style={{ gridColumn: `span ${lead}` }} />}
      {Array.from({ length: count }, (_, i) => {
        const day = i + 1;
        const date = `${month}-${String(day).padStart(2, "0")}`;
        const col = (lead + i) % 7;
        const on = inRun(date);
        const starts = on && (date === from || col === 0 || day === 1);
        const ends = on && (date === to || col === 6 || day === count);
        const delay = on ? 1 + order++ * 0.045 : 0;
        return (
          <motion.b
            key={date}
            initial={reduce || !on ? false : { backgroundColor: "var(--veil)" }}
            animate={on ? { backgroundColor: "var(--amber)" } : {}}
            transition={{ delay, duration: 0.35 }}
            className={clsx(
              "grid h-6 place-items-center text-xs font-medium tabular-nums",
              on ? "bg-amber text-amber-ink" : "text-ink-muted",
              starts && "rounded-s-full",
              ends && "rounded-e-full",
            )}
          >
            {day}
          </motion.b>
        );
      })}
    </div>
  );
}

function Sheet({
  month,
  from,
  to,
  className,
}: {
  month: string;
  from?: string | undefined;
  to?: string | undefined;
  className?: string | undefined;
}) {
  return (
    <div
      className={clsx(
        "rounded-2xl bg-plate px-3 pt-3.5 pb-2.5 ring-1 ring-inset ring-edge",
        className,
      )}
    >
      <div className="mb-1.5 flex justify-between border-b border-edge px-1 pb-2 text-[13px]">
        <span className="font-semibold">{formatMonth(month)}</span>
        <span className="text-ink-faint">{month.slice(0, 4)}</span>
      </div>
      <MonthGrid month={month} from={from} to={to} />
    </div>
  );
}

export function WallCalendar({ streak }: { streak: NonNullable<YearRecapOut["streak"]> }) {
  const reduce = useReduceMotion();
  const month = streak.to.slice(0, 7);
  return (
    <div className="relative mx-auto w-[241px] perspective-[1100px]">
      <i className="absolute inset-x-3 -bottom-2.5 h-8 rounded-b-2xl bg-plate-nested/50" />
      <i className="absolute inset-x-1.5 -bottom-1.5 h-8 rounded-b-2xl bg-plate-nested" />
      <Sheet month={month} from={streak.from} to={streak.to} className="relative" />
      {!reduce && (
        <motion.div
          className="absolute inset-0 origin-top backface-hidden"
          initial={{ rotateX: 0, opacity: 1 }}
          animate={{ rotateX: 115, opacity: 0 }}
          transition={{ delay: 0.55, duration: 0.55, ease: [0.45, 0, 0.75, 1] }}
        >
          <Sheet month={previousMonth(month)} className="h-full [&_b]:text-ink-faint" />
        </motion.div>
      )}
      {["start-14", "end-14"].map((side) => (
        <i
          key={side}
          className={clsx(
            "absolute -top-2 z-10 block h-[18px] w-2 rounded-full bg-ink-faint",
            side,
          )}
        />
      ))}
    </div>
  );
}

export function CardFace({
  card,
  badge,
  meta,
  large = false,
}: {
  card: { term: string; meaning: string | null; example: string | null; deck: string };
  badge?: string | undefined;
  meta?: string | undefined;
  large?: boolean | undefined;
}) {
  const appear = useAppear();
  return (
    <motion.div {...appear(0.25)} className="relative w-full">
      <div className="absolute inset-0 translate-x-1.5 translate-y-1.5 rotate-[3deg] rounded-2xl bg-plate-nested/60 ring-1 ring-inset ring-edge rtl:-translate-x-1.5 rtl:-rotate-[3deg]" />
      <div className="relative rounded-2xl bg-plate p-5 text-start ring-1 ring-inset ring-edge">
        <div className="flex items-center justify-between text-xs text-ink-muted">
          <span>{card.deck}</span>
          {badge ? (
            <span className="rounded-full bg-amber px-2 py-px text-[11px] font-semibold text-amber-ink">
              {badge}
            </span>
          ) : (
            meta && <span>{meta}</span>
          )}
        </div>
        <div
          className={clsx(
            "mt-3 font-bold leading-tight break-words",
            large ? "text-[34px]" : "text-3xl",
          )}
        >
          {card.term}
        </div>
        {card.meaning && <div className="mt-1 text-base text-ink-secondary">{card.meaning}</div>}
        {card.example && (
          <div className="mt-4 border-t border-edge pt-3 text-sm text-ink-muted">
            {card.example}
          </div>
        )}
      </div>
    </motion.div>
  );
}

export function DayBars({ day }: { day: NonNullable<YearRecapOut["busiestDay"]> }) {
  const grow = useGrow("y");
  const most = Math.max(1, ...day.month);
  const peak = Number(day.date.slice(8, 10)) - 1;
  const month = day.date.slice(0, 7);
  return (
    <div className="w-full">
      <div className="relative flex h-36 items-end gap-[2px]">
        {day.month.map((n, d) => (
          <motion.i
            key={`${month}-${d + 1}`}
            {...grow(0.4 + d * 0.02)}
            className={clsx(
              "block min-w-0 flex-1 origin-bottom rounded-t-sm",
              d === peak ? "bg-amber" : "bg-ink/25",
            )}
            style={{ height: Math.max(n > 0 ? 3 : 1, (n / most) * 120) }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-faint">
        <span>{formatDay(`${month}-01`)}</span>
        <span>Every day in {formatMonth(month)}</span>
        <span>{formatDay(`${month}-${String(day.month.length).padStart(2, "0")}`)}</span>
      </div>
    </div>
  );
}

export function DeckBars({ decks, total }: { decks: YearRecapOut["decks"]; total: number }) {
  const grow = useGrow("x");
  return (
    <div className="flex w-full flex-col gap-3.5 text-start">
      {decks.map((d, i) => (
        <div key={d.name}>
          <div className="mb-1.5 flex justify-between gap-3 text-sm">
            <span className="truncate">{d.name}</span>
            <span className="text-ink-muted tabular-nums">
              {Math.round((d.reviews / Math.max(1, total)) * 100)}%
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-veil">
            <motion.i
              {...grow(0.4 + i * 0.12)}
              className={clsx(
                "block h-full origin-left rounded-full rtl:origin-right",
                i === 0 ? "bg-amber" : "bg-amber/40",
              )}
              style={{ width: `${(d.reviews / Math.max(1, total)) * 100}%` }}
            />
          </div>
        </div>
      ))}
      <span className="text-center text-xs text-ink-faint">
        Share of your {formatNumber(total)} reviews
      </span>
    </div>
  );
}
