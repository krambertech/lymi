import type { YearRecapOut } from "@lymi/core";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Lantern } from "../components/lantern";
import { useReduceMotion } from "../lib/use-reduce-motion";
import {
  CardFace,
  DayBars,
  DeckBars,
  GradeRows,
  HourBars,
  LitYear,
  MonthBars,
  Piles,
  StateCards,
  WallCalendar,
} from "./recap-charts";
import {
  formatDay,
  formatHour,
  formatMonth,
  formatNumber,
  RECAP_NAME,
  TYPE_NAMES,
} from "./recap-format";
import { useCountUp } from "./use-count-up";

export interface Slide {
  id: string;
  ownLantern?: boolean;
  counts?: boolean;
  render: (land: () => void) => ReactNode;
}

const EASE = [0.2, 0.8, 0.2, 1] as const;

function Rise({
  delay,
  children,
  className,
}: {
  delay: number;
  children: ReactNode;
  className?: string;
}) {
  const reduce = useReduceMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay, ease: EASE }}
    >
      {children}
    </motion.div>
  );
}

function Headline({
  kick,
  value,
  unit,
  line,
  land,
}: {
  kick: string;
  value: number;
  unit: string;
  line?: string | undefined;
  land: () => void;
}) {
  const shown = useCountUp(value, land);
  return (
    <div className="flex flex-col items-center gap-2">
      <Rise delay={0}>
        <p className="text-[15px] text-ink-muted">{kick}</p>
      </Rise>
      <p className="text-[64px] leading-none font-bold tracking-[-0.015em]">
        {formatNumber(shown)}
      </p>
      <Rise delay={0.2}>
        <p className="text-xl font-semibold">{unit}</p>
      </Rise>
      {line && (
        <Rise delay={0.9}>
          <p className="max-w-72 text-base text-pretty text-ink-secondary">{line}</p>
        </Rise>
      )}
    </div>
  );
}

function Picture({ children }: { children: ReactNode }) {
  return (
    <Rise delay={0.5} className="mt-6 w-full">
      {children}
    </Rise>
  );
}

function Title({ kick, title, line }: { kick: string; title: string; line?: string | undefined }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <Rise delay={0}>
        <p className="text-[15px] text-ink-muted">{kick}</p>
      </Rise>
      <Rise delay={0.15}>
        <p className="text-[42px] leading-[1.05] font-bold text-balance">{title}</p>
      </Rise>
      {line && (
        <Rise delay={0.6}>
          <p className="max-w-72 text-base text-pretty text-ink-secondary">{line}</p>
        </Rise>
      )}
    </div>
  );
}

function ShareCard({ data }: { data: YearRecapOut }) {
  const numbers = [
    { n: formatNumber(data.cardsAdded.total), label: "cards added" },
    { n: formatNumber(data.reviews.total), label: "reviews" },
    { n: formatNumber(data.learned.known), label: "cards Known" },
    data.streak
      ? { n: formatNumber(data.streak.longest), unit: " days", label: "longest streak" }
      : { n: formatNumber(data.days.count), unit: " days", label: "you showed up" },
  ];
  const top = data.decks[0];
  return (
    <Rise delay={0.2} className="w-full">
      <div className="relative isolate overflow-hidden rounded-3xl bg-plate px-5 pt-6 pb-4 text-center ring-1 ring-inset ring-amber/25">
        <Lantern className="mx-auto size-11" progress={1} flicker glow />
        <p className="mt-3 text-xs font-medium text-amber-text">
          {RECAP_NAME} · {data.year}
        </p>
        {data.type && (
          <p className="mt-1 text-[28px] leading-tight font-bold">{TYPE_NAMES[data.type]}</p>
        )}
        {data.peakHour !== null && (
          <p className="text-xs text-ink-muted">Most reviews at {formatHour(data.peakHour)}</p>
        )}
        <div className="mt-4 grid grid-cols-2 border-t border-edge text-start">
          {numbers.map((x, i) => (
            <div
              key={x.label}
              className={i % 2 === 0 ? "border-e border-edge py-3 pe-3" : "py-3 ps-4"}
            >
              <b className="block text-2xl leading-tight font-semibold">
                {x.n}
                {x.unit && <small className="text-sm font-medium text-ink-muted">{x.unit}</small>}
              </b>
              <span className="text-xs text-ink-muted">{x.label}</span>
            </div>
          ))}
        </div>
        {top && (
          <div className="mt-2 flex justify-between gap-3 rounded-xl bg-veil px-3 py-2.5 text-xs">
            <span className="text-ink-muted">Top deck</span>
            <b className="truncate font-semibold">{top.name}</b>
          </div>
        )}
        <p className="mt-3 text-[11px] text-ink-faint">lymi.app</p>
      </div>
    </Rise>
  );
}

export function slidesFor(
  data: YearRecapOut,
  actions: { share: () => void; close: () => void },
): Slide[] {
  const slides: Slide[] = [];
  const graded = data.grades.hard + data.grades.good + data.grades.easy;

  slides.push({
    id: "intro",
    render: () => (
      <div className="flex flex-col items-center gap-2">
        <Rise delay={0.3}>
          <p className="text-[15px] text-ink-muted">{RECAP_NAME}</p>
        </Rise>
        <Rise delay={0.45}>
          <p className="text-[40px] leading-tight font-bold">Your {data.year}</p>
        </Rise>
        <Rise delay={0.9}>
          <p className="text-base text-ink-secondary">Told by lamplight.</p>
        </Rise>
      </div>
    ),
  });

  const first = data.firstCard;
  if (first) {
    const more = data.cardsAdded.total - 1;
    slides.push({
      id: "first",
      render: () => (
        <div className="flex w-full flex-col items-center gap-5">
          <Rise delay={0}>
            <p className="text-[15px] text-ink-muted">Your first card of {data.year}</p>
          </Rise>
          <CardFace card={first} meta={formatDay(first.addedOn)} />
          {more > 0 && (
            <Rise delay={0.9}>
              <p className="text-base text-ink-secondary">
                {more === 1
                  ? "1 more card followed."
                  : `${formatNumber(more)} more cards followed.`}
              </p>
            </Rise>
          )}
        </div>
      ),
    });
  }

  if (data.cardsAdded.total > 1) {
    slides.push({
      id: "cards",
      counts: true,
      render: (land) => (
        <>
          <Headline
            kick="This year you added"
            value={data.cardsAdded.total}
            unit="cards"
            land={land}
          />
          <Picture>
            <Piles added={data.cardsAdded} />
          </Picture>
        </>
      ),
    });
  }

  if (data.reviews.total > 0) {
    const busiest = data.reviews.busiestMonth;
    slides.push({
      id: "reviews",
      counts: true,
      render: (land) => (
        <>
          <Headline
            kick="You reviewed a card"
            value={data.reviews.total}
            unit={data.reviews.total === 1 ? "time" : "times"}
            line={busiest ? `${formatMonth(busiest)} was your busiest month.` : undefined}
            land={land}
          />
          <Picture>
            <MonthBars reviews={data.reviews} />
          </Picture>
        </>
      ),
    });
  }

  if (data.reviews.total >= 20) {
    slides.push({
      id: "grades",
      counts: true,
      render: (land) => (
        <>
          <Headline
            kick="You remembered a card"
            value={graded}
            unit="times"
            line={`That’s ${Math.round((graded / data.reviews.total) * 100)}% of your reviews.`}
            land={land}
          />
          <Picture>
            <GradeRows grades={data.grades} />
          </Picture>
        </>
      ),
    });
  }

  if (data.learned.known > 0) {
    slides.push({
      id: "learned",
      counts: true,
      render: (land) => (
        <>
          <Headline
            kick="You know"
            value={data.learned.known}
            unit={data.learned.known === 1 ? "card" : "cards"}
            line={
              data.learned.learning > 0
                ? `${formatNumber(data.learned.learning)} more are on their way.`
                : undefined
            }
            land={land}
          />
          <Picture>
            <StateCards learned={data.learned} />
          </Picture>
        </>
      ),
    });
  }

  if (data.days.count >= 2 && data.days.since) {
    const since = data.days.since;
    slides.push({
      id: "days",
      counts: true,
      render: (land) => (
        <>
          <Headline
            kick="You showed up on"
            value={data.days.count}
            unit="days"
            line={`Since ${formatDay(since)}.`}
            land={land}
          />
          <Picture>
            <LitYear days={data.days} />
          </Picture>
        </>
      ),
    });
  }

  if (data.type && data.peakHour !== null && data.days.count >= 5) {
    const type = data.type;
    const peak = data.peakHour;
    slides.push({
      id: "type",
      render: () => (
        <>
          <Title
            kick="You’re a"
            title={TYPE_NAMES[type]}
            line={`Most of your reviews happen between ${formatHour(peak)} and ${formatHour(peak + 1)}.`}
          />
          <Picture>
            <HourBars hours={data.hours} peak={peak} />
          </Picture>
        </>
      ),
    });
  }

  const streak = data.streak;
  if (streak) {
    slides.push({
      id: "streak",
      counts: true,
      render: (land) => (
        <>
          <Headline
            kick="Your longest streak"
            value={streak.longest}
            unit="days"
            line={`From ${formatDay(streak.from)} to ${formatDay(streak.to)}.`}
            land={land}
          />
          <Picture>
            <WallCalendar streak={streak} />
          </Picture>
        </>
      ),
    });
  }

  const stubborn = data.stubborn;
  if (stubborn) {
    slides.push({
      id: "stubborn",
      render: () => (
        <div className="flex w-full flex-col items-center gap-5">
          <Rise delay={0}>
            <p className="text-[15px] text-ink-muted">Your most stubborn card</p>
          </Rise>
          <CardFace
            card={stubborn}
            badge={stubborn.stage === "known" ? "Known" : undefined}
            large
          />
          <Rise delay={0.9}>
            <p className="max-w-72 text-base text-pretty text-ink-secondary">
              {stubborn.stage === "known"
                ? `You forgot it ${stubborn.forgot} times. Since ${formatDay(stubborn.lastForgot)}, it stays.`
                : `You forgot it ${stubborn.forgot} times. It keeps coming back.`}
            </p>
          </Rise>
        </div>
      ),
    });
  }

  const day = data.busiestDay;
  if (day && data.days.count >= 2) {
    slides.push({
      id: "busiest",
      counts: true,
      render: (land) => (
        <>
          <Headline
            kick={`Your biggest day was ${formatDay(day.date)}`}
            value={day.count}
            unit={day.count === 1 ? "review" : "reviews"}
            land={land}
          />
          <Picture>
            <DayBars day={day} />
          </Picture>
        </>
      ),
    });
  }

  const top = data.decks[0];
  if (top && data.decks.length >= 2) {
    slides.push({
      id: "deck",
      render: () => (
        <>
          <Title
            kick="Your deck of the year"
            title={top.name}
            line={`${formatNumber(top.reviews)} reviews.`}
          />
          <Picture>
            <DeckBars decks={data.decks} total={data.reviews.total} />
          </Picture>
        </>
      ),
    });
  }

  slides.push({
    id: "end",
    ownLantern: true,
    render: () => (
      <div className="flex w-full flex-col items-center">
        <ShareCard data={data} />
        <Rise delay={0.8} className="mt-4 grid w-full">
          <button
            type="button"
            onClick={actions.share}
            className="rounded-2xl bg-amber py-3 text-base font-semibold text-amber-ink"
          >
            Share
          </button>
          <button
            type="button"
            onClick={actions.close}
            className="py-3 text-base font-medium text-ink-muted"
          >
            Back to Today
          </button>
        </Rise>
      </div>
    ),
  });

  return slides;
}
