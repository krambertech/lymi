import { plural } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { shownOutcome } from "@lymi/client/review-day";
import { type Break, daySatisfied, runDates, type StreakOut } from "@lymi/core";
import { streakFlameFor } from "@lymi/design";
import { clsx } from "clsx";
import { CalendarCheck, Check, type LucideIcon, Pencil, Trophy } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { IconButton } from "./button";
import { Flame } from "./flame";
import { GoalPicker } from "./goal-picker";
import { InlineError } from "./inline-error";
import { PlaceBar } from "./layout/place-bar";
import {
  BreakIcon,
  BreakRow,
  currentBreak,
  onBreak,
  PlanBreakView,
  useShortDate,
} from "./planned-break";
import { RollingNumber } from "./rolling-number";
import { SevenLights } from "./seven-lights";
import { Skeleton } from "./skeleton";
import { addDays, StreakCalendar } from "./streak-calendar";
import { lastDays, StreakStart } from "./streak-week";
import { Dialog, DialogContent, usePlaceShape } from "./ui/dialog";

export type StreakSummary = StreakOut;

export { lastDays, StreakWeek } from "./streak-week";

/** Yesterday fell short and the run carried on through it: the morning after a rest day. */
export function restedYesterday(summary: StreakSummary): boolean {
  return summary.restDays.includes(addDays(summary.today.date, -1));
}

interface PillProps {
  summary: StreakSummary | undefined;
  /** "rail" sits on the sidebar's first line; "phone" in the top bar, beside capture. */
  variant: "rail" | "phone";
}

/** The pill in the chrome, or the card on Today. Every face opens the same panel. */
export type StreakFace = PillProps["variant"] | "card";

/** The flame and the run, always in the chrome. docs/design/streak.md. */
function PillFace({ summary, variant }: PillProps) {
  const flame = summary ? streakFlameFor(summary) : "lit";
  const current = summary?.current ?? 0;
  const rail = variant === "rail";
  return (
    <>
      <Flame
        className={rail ? "h-4 w-[13px]" : "h-5 w-4"}
        state={flame}
        flicker={flame === "full"}
      />
      <RollingNumber value={current} />
    </>
  );
}

/**
 * Today's attempts against the goal, in amber because it is the flame's own measure. It measures
 * the goal and nothing else: a day satisfied by running out of reviews stops where its attempts
 * stopped, and the line above it says the day counted.
 */
function GoalTrack({
  today,
  label,
  className,
}: {
  today: StreakSummary["today"];
  /** Omit inside a control that already says it, so the track is not announced twice. */
  label?: string | undefined;
  className?: string | undefined;
}) {
  const reached = Math.min(today.attempts, today.goal);
  return (
    <span
      {...(label
        ? {
            role: "progressbar",
            "aria-label": label,
            "aria-valuemin": 0,
            "aria-valuemax": today.goal,
            "aria-valuenow": reached,
          }
        : { "aria-hidden": true })}
      className={clsx("well block h-1.5 overflow-hidden rounded-full bg-plate-nested", className)}
    >
      <i
        className="streak-fill lit block h-full origin-left rounded-full bg-amber rtl:origin-right"
        style={{ transform: `scaleX(${today.goal > 0 ? reached / today.goal : 0})` }}
      />
    </span>
  );
}

/** The run and the week's lights: the streak card on Today. Today's own light shows its progress. */
function CardFace({ summary, status }: { summary: StreakSummary; status: string }) {
  const flame = streakFlameFor(summary);
  const { current } = summary;
  const week = lastDays(summary);
  return (
    <>
      <span className="grid gap-2">
        <span className="flex items-center gap-2.5">
          <Flame className="h-7 w-[22px]" state={flame} flicker={flame === "full"} />
          {current > 0 ? (
            <>
              <RollingNumber value={current} className="text-3xl font-medium leading-none" />
              <span className="text-md font-medium text-ink-secondary">
                <Plural value={current} one="day in a row" other="days in a row" />
              </span>
            </>
          ) : (
            <span className="text-xl font-medium tracking-[-0.01em] text-ink">
              <StreakStart summary={summary} />
            </span>
          )}
        </span>
        <span className="flex items-center gap-1.5 text-sm text-ink-secondary tabular-nums">
          {currentBreak(summary) && <BreakIcon className="size-4" />}
          {status}
        </span>
      </span>
      <SevenLights
        days={week.attempts}
        satisfied={week.satisfied}
        rest={week.rest}
        goals={week.goals}
        dates={week.dates}
        size="lg"
      />
    </>
  );
}

/** One line on where today stands against the streak: what is left, or that the day counts. */
export function useTodayStatus(summary: StreakSummary | undefined, due: number): string {
  const { t } = useLingui();
  const short = useShortDate();
  if (!summary) return "";
  const { today } = summary;
  const base = ((): string => {
    switch (shownOutcome(today.outcome, due)) {
      case "goal_met":
        return t`Daily goal reached.`;
      case "exhausted":
        return t`You’re done for today.`;
      case "nothing_due":
        return summary.current > 0
          ? t`Nothing due today, so your streak carries on.`
          : t`Nothing due today.`;
      default: {
        const left = Math.max(today.goal - today.attempts, 0);
        return t`${plural(left, { one: "# review", other: "# reviews" })} to today’s goal`;
      }
    }
  })();
  const planned = currentBreak(summary);
  if (!planned) return base;
  const until = short(planned.end);
  const from = short(planned.start);
  if (!onBreak(summary)) {
    if (shownOutcome(today.outcome, due) !== "open") return t`${base} Break from ${from}.`;
    const left = Math.max(today.goal - today.attempts, 0);
    return t`${plural(left, { one: "# review", other: "# reviews" })} to today’s goal. Break from ${from}.`;
  }
  return daySatisfied(today.outcome)
    ? t`${base} On a break until ${until}.`
    : t`On a break until ${until}. Your streak is kept.`;
}

/** One figure under today, with its icon and the words for it. */
function Figure({ icon: Icon, value, label }: { icon: LucideIcon; value: number; label: string }) {
  return (
    <div className="grid gap-0.5 px-4 py-3.5 not-first:border-s not-first:border-edge">
      <dt className="flex items-center gap-1.5 text-xs text-ink-muted">
        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
        {label}
      </dt>
      <dd className="text-md font-medium text-ink">
        <RollingNumber value={value} />
      </dd>
    </div>
  );
}

export interface StreakPanelProps {
  summary: StreakSummary;
  /** Cards due today, which make a day confirmed as nothing due read as open. */
  due?: number | undefined;
  onGoalChange?: ((goal: number) => void) | undefined;
  onPlanBreak?: ((plan: Break) => void) | undefined;
  onEndBreak?: (() => void) | undefined;
  breakFailed?: boolean | undefined;
  /** "Saved" after a goal change lands, or the error that stopped it. */
  goalStatus?: "saving" | "saved" | "error" | undefined;
  titleId?: string | undefined;
  className?: string | undefined;
  /** Given when the panel is a place, and it then opens with the place's bar. */
  onClose?: (() => void) | undefined;
  /** The screen under the place, which back names on a phone. */
  returnsTo?: string | undefined;
}

/**
 * What the flame opens: the run, today against the goal, the two figures that put it in context,
 * and the month it sits in. The goal is a second view inside the same panel, so changing it
 * never loses your place, and this is the only place it is changed.
 */
export function StreakPanel({
  summary,
  due = 0,
  onGoalChange,
  goalStatus,
  onPlanBreak,
  onEndBreak,
  breakFailed,
  titleId,
  onClose,
  returnsTo,
  className,
}: StreakPanelProps) {
  const { t } = useLingui();
  const short = useShortDate();
  const [view, setView] = useState<"streak" | "goal" | "break">("streak");
  const [month, setMonth] = useState(summary.today.date.slice(0, 7));
  const [drawRun, setDrawRun] = useState(true);
  const editRef = useRef<HTMLButtonElement>(null);
  const goalTitleRef = useRef<HTMLHeadingElement>(null);
  const { current, today } = summary;
  // A dialog or sheet names the view in its bar; a whole screen's bar is only the way back.
  const titleInBar = usePlaceShape() !== "screen";
  const done = daySatisfied(today.outcome);
  const flame = streakFlameFor(summary);
  const byDate = useMemo(() => new Map(summary.days.map((d) => [d.date, d])), [summary.days]);
  const rest = useMemo(() => new Set(summary.restDays), [summary.restDays]);
  const run = useMemo(
    () => runDates(summary.days, summary.restDays, today, summary.breaks),
    [summary.days, summary.restDays, today, summary.breaks],
  );
  const planned = currentBreak(summary);
  const breakEndedYesterday = (summary.breaks ?? []).some((b) => b.end === addDays(today.date, -1));
  const firstMonth = summary.days[0]?.date.slice(0, 7) ?? today.date.slice(0, 7);

  // Only a change of view moves focus; comparing views, not counting runs, survives StrictMode's double effect.
  const shownView = useRef(view);
  useLayoutEffect(() => {
    if (shownView.current === view) return;
    const from = shownView.current;
    shownView.current = view;
    if (view === "break" || from === "break") {
      if (titleId) document.getElementById(titleId)?.focus();
      return;
    }
    (view === "goal" ? goalTitleRef : editRef).current?.focus();
  }, [view, titleId]);

  if (view === "goal") {
    const goalTitle = (
      <h2 ref={goalTitleRef} id={titleId} tabIndex={-1} className="outline-none">
        <Trans>Daily goal</Trans>
      </h2>
    );
    return (
      <div className={clsx("enter-fade grid gap-4", className)}>
        <PlaceBar
          back={{ label: t`Streak`, name: t`Back to streak`, onClick: () => setView("streak") }}
          title={titleInBar ? goalTitle : undefined}
          onClose={onClose}
          status={
            <p className="min-h-5 text-sm text-ink-muted" role="status">
              {goalStatus === "saved" && (
                <span className="enter-fade inline-flex items-center gap-1.5">
                  <Check className="size-4" aria-hidden="true" />
                  <Trans>Saved</Trans>
                </span>
              )}
              {goalStatus === "error" && (
                <InlineError>
                  <Trans>Couldn’t save. Try again.</Trans>
                </InlineError>
              )}
            </p>
          }
        />
        {!titleInBar && <div className="text-xl font-medium text-ink">{goalTitle}</div>}
        <p className="text-sm text-ink-secondary">
          <Trans>Choose how many reviews to do each day. Every grade counts, even Forgot.</Trans>
        </p>
        <GoalPicker value={summary.goal} onValueChange={(n) => onGoalChange?.(n)} />
      </div>
    );
  }

  if (view === "break" && onPlanBreak) {
    return (
      <div className={clsx("grid gap-5", className)}>
        <PlanBreakView
          titleId={titleId}
          summary={summary}
          titleInBar={titleInBar}
          onBack={() => setView("streak")}
          onClose={onClose}
          onPlan={(plan) => {
            onPlanBreak(plan);
            setMonth(today.date.slice(0, 7));
            setView("streak");
          }}
        />
      </div>
    );
  }

  const until = planned ? short(planned.end) : "";
  const status =
    planned && onBreak(summary) && !done
      ? t`You’re on a break until ${until}. Reviews still count if you want them.`
      : today.outcome === "goal_met"
        ? t`Daily goal reached.`
        : today.outcome === "exhausted"
          ? t`You’re done for today.`
          : shownOutcome(today.outcome, due) === "nothing_due"
            ? current > 0
              ? t`Nothing due today, so your streak carries on.`
              : t`Nothing due today.`
            : breakEndedYesterday && current > 0
              ? t`Your streak carried on through your break. Every grade counts toward today’s goal.`
              : restedYesterday(summary)
                ? t`Yesterday was a rest day. Every grade counts toward today’s goal.`
                : current > 0
                  ? t`Every grade counts toward today’s goal.`
                  : t`Your streak starts when you reach your daily goal.`;

  return (
    <div className={clsx("grid gap-5", className)}>
      {onClose && (
        <PlaceBar
          parent={t`Streak`}
          title={titleInBar ? t`Streak` : undefined}
          returnsTo={returnsTo}
          onClose={onClose}
        />
      )}
      <header className="grid gap-1.5">
        {/* The flame sits on the number's line, the words on its baseline. */}
        <h2 id={titleId} tabIndex={-1} className="flex items-center gap-3 text-ink outline-none">
          <Flame className="h-11 w-[35px] shrink-0" state={flame} flicker={flame === "full"} />
          {current > 0 ? (
            <span className="flex items-baseline gap-2.5">
              <RollingNumber
                value={current}
                className="text-5xl font-semibold leading-none tracking-tight"
              />
              <span className="text-lg font-medium text-ink-secondary">
                <Plural value={current} one="day in a row" other="days in a row" />
              </span>
            </span>
          ) : (
            <span className="text-2xl font-semibold tracking-[-0.02em]">
              <StreakStart summary={summary} />
            </span>
          )}
        </h2>
        <p className="text-sm text-ink-secondary">{status}</p>
      </header>

      <section className="grid rounded-lg bg-plate-nested" aria-label={t`Today`}>
        <div className="grid gap-2.5 px-4 py-3.5">
          <div className="flex items-center gap-2">
            {/* The goal is named whether or not the day is done, so the bar below has a number to mean. */}
            <span className="flex flex-1 items-center gap-1.5 text-base font-medium tabular-nums text-ink">
              {done && <Check className="size-4 shrink-0 text-amber-mark" aria-hidden="true" />}
              {/* "of" only holds up to the goal; a round past it counts on and still names what it passed. */}
              {today.attempts > today.goal ? (
                <Plural
                  value={today.attempts}
                  one={`# review, goal ${today.goal}`}
                  other={`# reviews, goal ${today.goal}`}
                />
              ) : (
                <Plural
                  value={today.goal}
                  one={`${today.attempts} of # review`}
                  other={`${today.attempts} of # reviews`}
                />
              )}
            </span>
            {onGoalChange && (
              <IconButton
                ref={editRef}
                label={t`Change daily goal`}
                size="sm"
                onClick={() => setView("goal")}
                // Out of the row's height, and in to the box's 16 px inset like the text across from it.
                className="-my-2 -me-2"
              >
                <Pencil aria-hidden="true" />
              </IconButton>
            )}
          </div>
          <GoalTrack today={today} label={t`Today’s goal`} />
        </div>
        <dl className="grid grid-cols-2 border-t border-edge">
          <Figure icon={Trophy} value={summary.longest} label={t`Longest streak`} />
          <Figure icon={CalendarCheck} value={summary.reviewedDays} label={t`Days reviewed`} />
        </dl>
      </section>

      <StreakCalendar
        days={byDate}
        today={today.date}
        month={month}
        onMonth={(m) => {
          setDrawRun(false);
          setMonth(m);
        }}
        firstMonth={firstMonth}
        run={drawRun ? run : undefined}
        rest={rest}
        breaks={summary.breaks ?? []}
      />
      {onPlanBreak && onEndBreak && (
        <BreakRow
          summary={summary}
          failed={breakFailed}
          onPlan={() => setView("break")}
          onEnd={onEndBreak}
        />
      )}
    </div>
  );
}

export interface StreakButtonProps {
  summary: StreakSummary | undefined;
  /** Cards due today, which make a day confirmed as nothing due read as open. */
  due?: number | undefined;
  variant: StreakFace;
  className?: string | undefined;
  /** Opens the app's one streak place. Without it the button opens a place of its own, as on the design page. */
  onOpen?: (() => void) | undefined;
}

/** The pill in the chrome, or the card on Today. Every face opens the same place. */
export function StreakButton({ summary, due = 0, variant, className, onOpen }: StreakButtonProps) {
  const { t } = useLingui();
  const [ownOpen, setOwnOpen] = useState(false);
  const rail = variant === "rail";
  const card = variant === "card";
  const status = useTodayStatus(summary, due);

  if (!summary) {
    return (
      <Skeleton
        className={clsx(
          card
            ? "h-40 w-full rounded-xl"
            : rail
              ? "h-8 w-12 rounded-full"
              : "h-10 w-16 rounded-full",
          className,
        )}
      />
    );
  }

  // The card's name starts with the words it shows, so a run of zero is named as the start it shows.
  const label =
    card && summary.current === 0
      ? summary.longest > 0
        ? t`Start a new streak`
        : t`Start your streak`
      : t`Streak: ${plural(summary.current, { one: "# day in a row", other: "# days in a row" })}`;
  const face = card
    ? clsx(
        // A wide single-column card puts the week beside the run; the desktop column stacks them again.
        "edge grid w-full grid-cols-1 content-between @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-center @xl:gap-x-6 @3xl:grid-cols-none @3xl:items-stretch gap-4 rounded-xl bg-plate p-5 text-start text-ink transition-[background-color,box-shadow,scale] duration-150 ease-out active:scale-[0.98] motion-reduce:active:scale-100 hoverable:hover:edge-strong hoverable:hover:veil",
        className,
      )
    : clsx(
        "relative inline-flex shrink-0 items-center rounded-full font-semibold text-ink transition-[background-color,box-shadow,scale] duration-150 ease-out active:scale-[0.97] motion-reduce:active:scale-100",
        rail
          ? "h-8 gap-1.5 px-2.5 text-sm before:absolute before:-inset-1.5 before:content-[''] hoverable:hover:bg-rail-hover"
          : "h-10 gap-2 px-2.5 text-base before:absolute before:inset-x-0 before:-inset-y-1 before:content-[''] hoverable:hover:bg-plate-hover",
        className,
      );

  return (
    <>
      <button
        type="button"
        aria-label={card ? `${label}. ${status}` : label}
        aria-haspopup="dialog"
        onClick={() => (onOpen ? onOpen() : setOwnOpen(true))}
        className={face}
      >
        {card ? (
          <CardFace summary={summary} status={status} />
        ) : (
          <PillFace summary={summary} variant={variant} />
        )}
      </button>
      {!onOpen && (
        <StreakPlace open={ownOpen} onOpenChange={setOwnOpen} summary={summary} due={due} />
      )}
    </>
  );
}

export interface StreakPlaceProps extends Omit<StreakPanelProps, "titleId" | "onClose"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * What the flame opens, as a place: centred over the page on a desktop, a page from the end edge on
 * touch. Each opening is a fresh panel: this month, the run drawing in, the streak view first.
 */
export function StreakPlace({ open, onOpenChange, ...panel }: StreakPlaceProps) {
  const titleId = useId();
  return (
    <Dialog kind="place" open={open} onOpenChange={onOpenChange}>
      <DialogContent
        // Top-anchored, so switching to the shorter goal view or paging months never moves back or close.
        className="mt-[max(1rem,calc(50dvh-20rem))] mb-auto w-[min(92vw,400px)]"
        aria-labelledby={titleId}
        // The run, not its first control: opened from a link, a focused control would show its tooltip at once.
        initialFocus={() => document.getElementById(titleId)}
      >
        <StreakPanel titleId={titleId} onClose={() => onOpenChange(false)} {...panel} />
      </DialogContent>
    </Dialog>
  );
}
