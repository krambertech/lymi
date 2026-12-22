import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import { type Break, keepsRun, MAX_BREAK_DAYS, type ReviewDayOutcome } from "@lymi/core";
import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { CSSProperties } from "react";
import { IconButton } from "./button";

/** Calendar arithmetic on a local YYYY-MM-DD, which no timezone can shift. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + n)).toISOString().slice(0, 10);
}

/** A local YYYY-MM moved by whole months. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1 + n, 1)).toISOString().slice(0, 7);
}

/**
 * The faint amber inside a ring and along the band. Opaque, so where the two overlap it stays one
 * colour instead of doubling, and a pixel of overlap between days hides the seam.
 */
const RUN_FILL = "bg-[color-mix(in_oklab,var(--amber)_16%,var(--plate))]";

/** A rest day's stretch of band: lighter than the run, edged in dashes so rest never rests on colour alone. */
const REST_FILL = "bg-[color-mix(in_oklab,var(--amber)_7%,var(--plate))]";
const REST_EDGE = "border-y-2 border-dashed border-amber";
const REST = `${REST_FILL} ${REST_EDGE}`;

const PLANNED = "bg-plate-nested border-y-2 border-dashed border-ink-muted/40";
const PICKED =
  "bg-[color-mix(in_oklab,var(--amber)_40%,var(--plate))] border-y-2 border-transparent";

/** A local date as a Date at noon UTC, so formatting it in UTC can never slip a day. */
const asDate = (date: string) => new Date(`${date}T12:00:00Z`);

interface Props {
  /** The days that had an attempt or a nothing-due confirmation. Missing days had neither. */
  days: Map<string, { attempts: number; satisfied: boolean; outcome: ReviewDayOutcome | null }>;
  today: string;
  /** The local YYYY-MM on show. */
  month: string;
  onMonth: (month: string) => void;
  /** The earliest month worth paging back to: the first review's. */
  firstMonth: string;
  /** The dates of the current run, drawn in from its first day when the panel opens. */
  run?: Set<string> | undefined;
  /** Past days that fell short but kept the run. */
  rest?: Set<string> | undefined;
  breaks?: readonly Break[] | undefined;
  picking?: Picking | undefined;
}

export interface Picking {
  start: string | null;
  end: string | null;
  startKept?: boolean | undefined;
  onPick: (date: string) => void;
}

const KEY_LINE = "flex items-center gap-3 ps-[calc(100%/14-1rem)] pt-1 text-sm text-ink-secondary";

const PICK_MONTHS_AHEAD = 12;

/**
 * A month of days, Monday first. A day that counted toward a streak is ringed in amber, and a
 * faint band joins it to the days beside it that kept the run, so a run is a length you can see.
 * A nothing-due day carries the band without a ring, because it kept the run without adding. A
 * rest day carries it too, lighter and between dashed edges, and an end with nothing beside it
 * rounds off in a dashed cap.
 */
export function StreakCalendar({
  days,
  today,
  month,
  onMonth,
  firstMonth,
  run,
  rest,
  breaks = [],
  picking,
}: Props) {
  const { t, i18n } = useLingui();
  const utc = { timeZone: "UTC" } as const;
  const first = `${month}-01`;
  const lead = (asDate(first).getUTCDay() + 6) % 7;
  const length = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  const cells: { key: string; date: string | null }[] = [
    ...Array.from({ length: lead }, (_, n) => ({ key: `lead-${n}`, date: null })),
    ...Array.from({ length }, (_, n) => {
      const date = addDays(first, n);
      return { key: date, date };
    }),
  ];
  while (cells.length % 7) cells.push({ key: `trail-${cells.length}`, date: null });
  const weeks = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));

  const weekday = new Intl.DateTimeFormat(i18n.locale, { weekday: "narrow", ...utc });
  const weekdayLong = new Intl.DateTimeFormat(i18n.locale, { weekday: "long", ...utc });
  const monday = "2026-09-07";
  const heads = Array.from({ length: 7 }, (_, i) => asDate(addDays(monday, i)));
  const title = i18n.date(asDate(first), { month: "long", year: "numeric", ...utc });
  const dayLabel = new Intl.DateTimeFormat(i18n.locale, { day: "numeric", month: "long", ...utc });
  const thisMonth = today.slice(0, 7);
  const lastBreakMonth = breaks.reduce(
    (m, b) => (b.end.slice(0, 7) > m ? b.end.slice(0, 7) : m),
    thisMonth,
  );
  const lastMonth = picking ? addMonths(thisMonth, PICK_MONTHS_AHEAD) : lastBreakMonth;
  const atStart = month <= (picking ? thisMonth : firstMonth);
  const atEnd = month >= lastMonth;
  const inBreak = (date: string | null | undefined) =>
    !!date && breaks.some((b) => date >= b.start && date <= b.end);
  const quiet = (date: string | null | undefined) =>
    !!date && (!!rest?.has(date) || (inBreak(date) && !days.get(date)?.satisfied));
  const ahead = (date: string | null | undefined) => !!date && date > today && inBreak(date);
  const band = (date: string | null | undefined) =>
    picking ? PICKED : ahead(date) ? PLANNED : REST;
  const keeps = (date: string | null | undefined) =>
    !!date && (quiet(date) || keepsRun(days.get(date)));
  const restInMonth = !!rest && [...rest].some((d) => d.startsWith(month));
  const breakInMonth = (from: string, to: string) =>
    breaks.some((b) => b.start <= to && b.end >= from && from <= to);
  const breakSeen = breakInMonth(`${month}-01`, `${month}-31` < today ? `${month}-31` : today);
  const breakAhead = breakInMonth(
    `${month}-01` > today ? `${month}-01` : addDays(today, 1),
    `${month}-31`,
  );
  const latest =
    picking?.start && (!picking.end || picking.startKept)
      ? addDays(picking.start, MAX_BREAK_DAYS - 1)
      : undefined;
  const runOrder = run ? [...run].sort() : [];

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-medium text-ink" aria-live="polite">
          {title}
        </h3>
        {/* Each chevron sits over a weekend column, so the header lines up with the days below, and out of the row's height. */}
        <div className="-my-1.5 grid w-[calc(200%/7)] shrink-0 grid-cols-2 justify-items-center [--hit-x:-1px]">
          <IconButton
            label={t`Previous month`}
            size="sm"
            aria-disabled={atStart || undefined}
            onClick={() => !atStart && onMonth(addMonths(month, -1))}
          >
            <ChevronLeft className="rtl:-scale-x-100" aria-hidden="true" />
          </IconButton>
          <IconButton
            label={t`Next month`}
            size="sm"
            aria-disabled={atEnd || undefined}
            onClick={() => !atEnd && onMonth(addMonths(month, 1))}
          >
            <ChevronRight className="rtl:-scale-x-100" aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      <table key={month} className="enter-fade w-full table-fixed border-collapse">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>
            {heads.map((d) => (
              <th
                key={d.toISOString()}
                scope="col"
                abbr={weekdayLong.format(d)}
                className="pb-1.5 text-center text-xs font-medium text-ink-muted"
              >
                {weekday.format(d)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0]?.key}>
              {week.map(({ key, date }, i) => {
                if (!date) return <td key={key} className="h-9" />;
                const entry = days.get(date);
                const count = entry?.attempts ?? 0;
                const on = !!entry?.satisfied;
                const kept = keeps(date);
                const isToday = date === today;
                const future = date > today;
                const away = inBreak(date);
                const resting = quiet(date);
                const joinsBefore = kept && keeps(week[i - 1]?.date);
                const joinsAfter = kept && keeps(week[i + 1]?.date);
                const restBefore = joinsBefore && quiet(week[i - 1]?.date);
                const restAfter = joinsAfter && quiet(week[i + 1]?.date);
                const ends = !!picking && (date === picking.start || date === picking.end);
                const pickable = !!picking && date >= today && (!latest || date <= latest);
                const drawAt = run?.has(date) ? runOrder.indexOf(date) : -1;
                const delay =
                  drawAt >= 0
                    ? ({ "--draw-delay": `${Math.min(drawAt, 14) * 28}ms` } as CSSProperties)
                    : undefined;
                const day = dayLabel.format(asDate(date));
                const reviews = plural(count, { one: "# review", other: "# reviews" });
                // Each way a day can end has its own sentence: only one of them met a goal.
                const label =
                  picking && date < today
                    ? day
                    : away && !on
                      ? isToday
                        ? t`Today, ${day}: on a break`
                        : count === 0
                          ? t`${day}: on a break`
                          : t`${day}: on a break, ${reviews}`
                      : future
                        ? t`${day}: not yet`
                        : resting
                          ? count === 0
                            ? t`${day}: rest day`
                            : t`${day}: rest day, ${reviews}`
                          : entry?.outcome === "nothing_due"
                            ? isToday
                              ? t`Today, ${day}: nothing due`
                              : t`${day}: nothing due`
                            : count === 0
                              ? isToday
                                ? t`Today, ${day}: no reviews yet`
                                : t`${day}: no reviews`
                              : entry?.outcome === "goal_met"
                                ? isToday
                                  ? t`Today, ${day}: goal reached, ${reviews}`
                                  : t`${day}: goal reached, ${reviews}`
                                : entry?.outcome === "exhausted"
                                  ? isToday
                                    ? t`Today, ${day}: all due cards reviewed, ${reviews}`
                                    : t`${day}: all due cards reviewed, ${reviews}`
                                  : isToday
                                    ? t`Today, ${day}: ${reviews}`
                                    : on
                                      ? t`${day}: ${reviews}`
                                      : t`${day}: ${reviews}, goal missed`;
                const marks = (
                  <>
                    {resting ? (
                      // Ends with no kept day beside them, such as yesterday before an open today, round off.
                      <i
                        aria-hidden="true"
                        className={clsx(
                          "absolute top-1/2 block h-8 -translate-y-1/2",
                          band(date),
                          joinsBefore
                            ? "-start-px"
                            : "start-[calc(50%-1rem)] rounded-s-full border-s-2",
                          joinsAfter ? "-end-px" : "end-[calc(50%-1rem)] rounded-e-full border-e-2",
                          drawAt >= 0 && "streak-draw",
                        )}
                        style={delay}
                      />
                    ) : (
                      // Each half runs from this circle's centre to the neighbour's, so the circles cap
                      // the band, and beside a rest day that half carries the dashes up to the ring.
                      <>
                        {joinsBefore && (
                          <i
                            aria-hidden="true"
                            className={clsx(
                              "absolute top-1/2 -start-px end-1/2 block h-8 -translate-y-1/2",
                              restBefore ? band(week[i - 1]?.date) : RUN_FILL,
                              drawAt >= 0 && "streak-draw",
                            )}
                            style={delay}
                          />
                        )}
                        {joinsAfter && (
                          <i
                            aria-hidden="true"
                            className={clsx(
                              "absolute top-1/2 start-1/2 -end-px block h-8 -translate-y-1/2",
                              restAfter ? band(week[i + 1]?.date) : RUN_FILL,
                              drawAt >= 0 && "streak-draw",
                            )}
                            style={delay}
                          />
                        )}
                      </>
                    )}
                    {on && (
                      <i
                        aria-hidden="true"
                        className={clsx(
                          "absolute top-1/2 left-1/2 block size-8 -translate-1/2 rounded-full shadow-[inset_0_0_0_2px_var(--amber)]",
                          RUN_FILL,
                          drawAt >= 0 && "streak-pop",
                        )}
                        style={delay}
                      />
                    )}
                    {ends && (
                      <i
                        aria-hidden="true"
                        className="absolute top-1/2 left-1/2 block size-8 -translate-1/2 rounded-full bg-amber"
                      />
                    )}
                    {isToday && !on && !ends && (
                      <i
                        aria-hidden="true"
                        className="absolute top-1/2 left-1/2 block size-8 -translate-1/2 rounded-full edge-strong"
                      />
                    )}
                    {/* Dashed is this system's mark for "not here yet", so a day still to come cannot
                          be read as a day that was missed, in any palette or in none. */}
                    {future && !away && !picking && (
                      <i
                        aria-hidden="true"
                        className="absolute top-1/2 left-1/2 block size-8 -translate-1/2 rounded-full border border-dashed border-edge-strong"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={clsx(
                        "relative text-sm tabular-nums",
                        ends
                          ? "font-semibold text-amber-ink"
                          : on || (picking && away)
                            ? "font-medium text-ink"
                            : "text-ink-muted",
                        isToday && "font-semibold",
                        picking && !pickable && "opacity-40",
                      )}
                    >
                      {asDate(date).getUTCDate()}
                    </span>
                  </>
                );
                return (
                  <td key={key} className="relative h-10 p-0 text-center">
                    {picking ? (
                      <button
                        type="button"
                        aria-label={label}
                        aria-pressed={ends}
                        aria-disabled={!pickable || undefined}
                        onClick={() => pickable && picking.onPick(date)}
                        className="relative grid h-10 w-full place-items-center rounded-full outline-offset-[-2px]"
                      >
                        {marks}
                      </button>
                    ) : (
                      <>
                        {marks}
                        <span className="sr-only">{label}</span>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {!picking && (restInMonth || breakSeen) && (
        <p className={KEY_LINE}>
          <RestGlyph />
          {restInMonth && breakSeen ? (
            <Trans>A rest day or a break keeps your streak going.</Trans>
          ) : breakSeen ? (
            <Trans>A break keeps your streak while you’re away.</Trans>
          ) : (
            <Trans>A rest day keeps the streak through one missed day a week.</Trans>
          )}
        </p>
      )}
      {!picking && breakAhead && !breakSeen && (
        <p className={KEY_LINE}>
          <RestGlyph planned />
          <Trans>A break keeps your streak while you’re away.</Trans>
        </p>
      )}
    </div>
  );
}

/**
 * Two counted days and the dashed bridge between them, in the month's proportions: the band is as
 * tall as the rings. The key to a rest day, and its banner's mark.
 */
export function RestGlyph({
  className,
  planned,
}: {
  className?: string | undefined;
  planned?: boolean | undefined;
}) {
  const ring = "size-4.5 shrink-0 rounded-full shadow-[inset_0_0_0_2px_var(--amber)]";
  return (
    <span aria-hidden="true" className={clsx("flex shrink-0 items-center", className)}>
      <i className={clsx("block", ring, RUN_FILL)} />
      <i className={clsx("-mx-px block h-4.5 w-4", planned ? PLANNED : REST)} />
      <i className={clsx("block", ring, RUN_FILL)} />
    </span>
  );
}
