import type { YearRecapOut } from "@lymi/core";
import { EASE_OUT } from "@lymi/design";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { Lantern } from "../components/lantern";
import { useReduceMotion } from "../lib/use-reduce-motion";
import {
  CardFace,
  DeckRows,
  GradeRows,
  MonthBars,
  MonthDays,
  OriginRows,
  StageChip,
  StateRows,
  StreakSheet,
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
  center?: boolean;
  counts?: boolean;
  render: (land: () => void) => ReactNode;
}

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
      initial={reduce ? false : { opacity: 0, y: 10, filter: "blur(4px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      transition={{ duration: 0.4, delay, ease: EASE_OUT }}
    >
      {children}
    </motion.div>
  );
}

function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="text-md text-ink-secondary">{children}</p>;
}

function Count({
  kick,
  value,
  unit,
  line,
  land,
}: {
  kick: string;
  value: number;
  unit: string;
  line?: ReactNode;
  land: () => void;
}) {
  const shown = useCountUp(value, land);
  return (
    <div className="grid justify-items-center gap-1">
      <Rise delay={0}>
        <Eyebrow>{kick}</Eyebrow>
      </Rise>
      <p className="mt-2 text-7xl font-medium leading-none tracking-[-0.04em] text-ink">
        {formatNumber(shown)}
      </p>
      <Rise delay={0.15}>
        <p className="text-md text-ink-secondary">{unit}</p>
      </Rise>
      {line && (
        <Rise delay={0.5} className="mt-3">
          <p className="max-w-[30ch] text-pretty text-lg text-ink">{line}</p>
        </Rise>
      )}
    </div>
  );
}

function Heading({ kick, title, line }: { kick?: string; title: string; line?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-2">
      {kick && (
        <Rise delay={0}>
          <Eyebrow>{kick}</Eyebrow>
        </Rise>
      )}
      <Rise delay={0.1}>
        <h2 className="text-balance text-5xl font-medium leading-[1.05] tracking-[-0.03em] text-ink">
          {title}
        </h2>
      </Rise>
      {line && (
        <Rise delay={0.35}>
          <p className="max-w-[30ch] text-pretty text-lg text-ink-secondary">{line}</p>
        </Rise>
      )}
    </div>
  );
}

function Figure({ children }: { children: ReactNode }) {
  return (
    <Rise delay={0.45} className="mt-8 w-full">
      {children}
    </Rise>
  );
}

function ShareCard({ data }: { data: YearRecapOut }) {
  const numbers = [
    { n: formatNumber(data.cardsAdded.total), label: "cards added" },
    { n: formatNumber(data.reviews.total), label: "reviews" },
    { n: formatNumber(data.learned.known), label: "cards Known" },
    data.streak
      ? { n: `${formatNumber(data.streak.longest)} days`, label: "longest streak" }
      : { n: `${formatNumber(data.days.count)} days`, label: "of reviews" },
  ];
  const top = data.decks[0];
  return (
    <Rise delay={0.1} className="w-full">
      <div className="edge lamplit rounded-2xl bg-plate p-6 text-start">
        <div className="flex items-center gap-3">
          <Lantern className="-my-2 -ms-2 size-14" progress={1} flicker glow />
          <div className="grid gap-0.5">
            <p className="text-sm text-ink-secondary">
              {RECAP_NAME} {data.year}
            </p>
            {data.type && (
              <p className="text-2xl font-medium tracking-[-0.02em] text-ink">
                {TYPE_NAMES[data.type]}
              </p>
            )}
          </div>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-x-4 gap-y-5">
          {numbers.map((x) => (
            <div key={x.label} className="grid gap-0.5">
              <dt className="order-2 text-sm text-ink-secondary">{x.label}</dt>
              <dd className="order-1 text-2xl font-medium tracking-[-0.02em] text-ink">{x.n}</dd>
            </div>
          ))}
        </dl>
        {top && (
          <p className="mt-6 border-t border-edge pt-4 text-sm text-ink-secondary">
            Most reviewed: <span className="font-medium text-ink">{top.name}</span>
          </p>
        )}
      </div>
    </Rise>
  );
}

export function slidesFor(data: YearRecapOut, today: string): Slide[] {
  const slides: Slide[] = [];
  const total = data.grades.forgot + data.grades.hard + data.grades.good + data.grades.easy;
  const remembered = data.grades.hard + data.grades.good + data.grades.easy;
  const share = total > 0 ? Math.round((remembered / total) * 100) : 0;

  slides.push({
    id: "intro",
    center: true,
    render: () => (
      <Heading
        kick={RECAP_NAME}
        title={`Your ${data.year}`}
        line="A look back at the cards you kept, and the evenings you spent with them."
      />
    ),
  });

  const first = data.firstCard;
  if (first) {
    slides.push({
      id: "first",
      render: () => (
        <>
          <Heading
            kick="It started with one card"
            title={formatDay(first.addedOn)}
            line="Your first card of the year."
          />
          <Figure>
            <CardFace card={first} />
          </Figure>
        </>
      ),
    });
  }

  if (data.cardsAdded.total > 1) {
    slides.push({
      id: "cards",
      counts: true,
      render: (land) => (
        <>
          <Count
            kick="This year you added"
            value={data.cardsAdded.total}
            unit="cards"
            land={land}
          />
          <Figure>
            <OriginRows added={data.cardsAdded} />
          </Figure>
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
          <Count
            kick="You reviewed"
            value={data.reviews.total}
            unit="cards"
            line={busiest ? `${formatMonth(busiest)} was your busiest month.` : undefined}
            land={land}
          />
          <Figure>
            <MonthBars months={data.reviews.months} busiest={busiest} />
          </Figure>
        </>
      ),
    });
  }

  if (total >= 20) {
    slides.push({
      id: "grades",
      counts: true,
      render: (land) => (
        <>
          <Count
            kick="You remembered the card"
            value={share}
            unit="percent of the time"
            land={land}
          />
          <Figure>
            <GradeRows grades={data.grades} />
          </Figure>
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
          <Count kick="Today you know" value={data.learned.known} unit="cards" land={land} />
          <Figure>
            <StateRows learned={data.learned} />
          </Figure>
        </>
      ),
    });
  }

  const since = data.days.since;
  if (data.days.count >= 2 && since) {
    slides.push({
      id: "days",
      counts: true,
      render: (land) => (
        <>
          <Count kick="You came back on" value={data.days.count} unit="days" land={land} />
          <Figure>
            <MonthDays year={data.year} lit={data.days.lit} since={since} today={today} />
          </Figure>
        </>
      ),
    });
  }

  if (data.type && data.peakHour !== null && data.days.count >= 5) {
    const type = data.type;
    const hour = data.peakHour;
    slides.push({
      id: "type",
      center: true,
      render: () => (
        <Heading
          kick="You’re a"
          title={TYPE_NAMES[type]}
          line={`Most of your reviews happened between ${formatHour(hour)} and ${formatHour(hour + 1)}.`}
        />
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
          <Count
            kick="Your longest streak"
            value={streak.longest}
            unit="days in a row"
            line={`${formatDay(streak.from)} to ${formatDay(streak.to)}.`}
            land={land}
          />
          <Figure>
            <StreakSheet streak={streak} today={today} />
          </Figure>
        </>
      ),
    });
  }

  const stubborn = data.stubborn;
  if (stubborn) {
    slides.push({
      id: "stubborn",
      render: () => (
        <>
          <Heading
            kick="The card that fought back"
            title={`Forgotten ${stubborn.forgot} times`}
            line={
              stubborn.stage === "known"
                ? `You kept at it. It’s Known now.`
                : `Last forgotten on ${formatDay(stubborn.lastForgot)}. It’ll come round again.`
            }
          />
          <Figure>
            <CardFace card={stubborn} badge={<StageChip stage={stubborn.stage} />} />
          </Figure>
        </>
      ),
    });
  }

  const day = data.busiestDay;
  if (day && data.days.count >= 2) {
    slides.push({
      id: "busiest",
      center: true,
      render: () => (
        <Heading
          kick="Your biggest day"
          title={formatDay(day.date)}
          line={`${formatNumber(day.count)} reviews in one day.`}
        />
      ),
    });
  }

  const top = data.decks[0];
  if (top && data.decks.length >= 2) {
    slides.push({
      id: "deck",
      render: () => (
        <>
          <Heading kick="Your deck of the year" title={top.name} />
          <Figure>
            <DeckRows decks={data.decks} total={data.reviews.total} />
          </Figure>
        </>
      ),
    });
  }

  slides.push({
    id: "end",
    ownLantern: true,
    render: () => <ShareCard data={data} />,
  });

  return slides;
}
