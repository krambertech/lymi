import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { type Break, MAX_BREAK_DAYS, type StreakOut } from "@lymi/core";
import { clsx } from "clsx";
import { ChevronRight, Pencil, TreePalm } from "lucide-react";
import { useRef, useState } from "react";
import { Button, IconButton } from "./button";
import { InlineError } from "./inline-error";
import { PlaceBar } from "./layout/place-bar";
import { StreakCalendar } from "./streak-calendar";

export function currentBreak(summary: Pick<StreakOut, "breaks" | "today">): Break | null {
  return (summary.breaks ?? []).find((b) => b.end >= summary.today.date) ?? null;
}

export function onBreak(summary: Pick<StreakOut, "breaks" | "today">): boolean {
  const b = currentBreak(summary);
  return !!b && b.start <= summary.today.date;
}

export function BreakIcon({ className }: { className?: string | undefined }) {
  return <TreePalm aria-hidden="true" className={clsx("shrink-0 text-amber-mark", className)} />;
}

const asDate = (date: string) => new Date(`${date}T12:00:00Z`);

export function useShortDate() {
  const { i18n } = useLingui();
  return (date: string) =>
    i18n.date(asDate(date), { day: "numeric", month: "short", timeZone: "UTC" });
}

const length = (b: Break) =>
  Math.round((Date.parse(`${b.end}T00:00:00Z`) - Date.parse(`${b.start}T00:00:00Z`)) / 86_400_000) +
  1;

export function BreakRow({
  summary,
  failed,
  onPlan,
  onEnd,
}: {
  summary: StreakOut;
  failed?: boolean | undefined;
  onPlan: () => void;
  onEnd: () => void;
}) {
  const { t } = useLingui();
  const short = useShortDate();
  const b = currentBreak(summary);
  const today = summary.today.date;
  const error = failed && (
    <InlineError>
      <Trans>Couldn’t save. Try again.</Trans>
    </InlineError>
  );
  if (!b) {
    return (
      <div className="grid gap-2">
        <button
          type="button"
          onClick={onPlan}
          className="flex w-full items-center gap-3 rounded-lg bg-plate-nested py-3 ps-4 pe-3 text-start transition-colors duration-150 hoverable:hover:bg-plate-hover active:bg-plate-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <span className="grid min-w-0 flex-1 grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
            <BreakIcon className="size-5" />
            <span className="text-base font-medium text-ink">
              <Trans>Plan a break</Trans>
            </span>
            <span className="col-start-2 text-sm text-ink-secondary">
              <Trans>Keep your streak while you’re away.</Trans>
            </span>
          </span>
          <ChevronRight
            aria-hidden="true"
            className="size-5 shrink-0 text-ink-muted rtl:-scale-x-100"
          />
        </button>
        {error}
      </div>
    );
  }
  const upcoming = b.start > today;
  const range = `${short(b.start)} – ${short(b.end)}`;
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-3 rounded-lg bg-plate-nested py-3 ps-4 pe-2">
        <div className="grid min-w-0 flex-1 grid-cols-[auto_1fr] items-center gap-x-2.5 gap-y-0.5">
          <BreakIcon className="size-5" />
          <p className="text-base font-medium text-ink">
            <Trans>Break, {range}</Trans>
          </p>
          <p className="col-start-2 text-sm text-ink-secondary">
            <Trans>Streak kept, reminders off.</Trans>
          </p>
        </div>
        {upcoming && (
          <IconButton label={t`Change break`} size="sm" onClick={onPlan}>
            <Pencil aria-hidden="true" />
          </IconButton>
        )}
        {(upcoming || b.end > today) && (
          <Button variant="ghost" size="sm" onClick={onEnd}>
            {upcoming ? <Trans>Cancel</Trans> : <Trans>End break</Trans>}
          </Button>
        )}
      </div>
      {error}
    </div>
  );
}

export function PlanBreakView({
  titleId,
  summary,
  titleInBar,
  onBack,
  onClose,
  onPlan,
}: {
  titleId?: string | undefined;
  summary: StreakOut;
  titleInBar: boolean;
  onBack: () => void;
  onClose?: (() => void) | undefined;
  onPlan: (b: Break) => void;
}) {
  const { t } = useLingui();
  const short = useShortDate();
  const today = summary.today.date;
  const existing = currentBreak(summary);
  const started = !!existing && existing.start <= today;
  const [start, setStart] = useState<string | null>(existing?.start ?? null);
  const [end, setEnd] = useState<string | null>(existing?.end ?? null);
  const [month, setMonth] = useState((existing?.start ?? today).slice(0, 7));
  const titleRef = useRef<HTMLHeadingElement>(null);
  const pick = (date: string) => {
    if (started && start) {
      if (date >= today) setEnd(date);
      return;
    }
    if (!start || end || date < start) {
      setStart(date);
      setEnd(null);
      return;
    }
    setEnd(date);
  };
  const chosen = start && end ? { start, end } : null;
  const title = (
    <h2 ref={titleRef} id={titleId} tabIndex={-1} className="outline-none">
      <Trans>Plan a break</Trans>
    </h2>
  );
  return (
    <div className="enter-fade grid gap-4">
      <PlaceBar
        back={{ label: t`Streak`, name: t`Back to streak`, onClick: onBack }}
        title={titleInBar ? title : undefined}
        onClose={onClose}
      />
      {!titleInBar && <div className="text-xl font-medium text-ink">{title}</div>}
      <StreakCalendar
        days={new Map()}
        today={today}
        month={month}
        onMonth={setMonth}
        firstMonth={today.slice(0, 7)}
        breaks={chosen ? [chosen] : start ? [{ start, end: start }] : []}
        picking={{ start, end, startKept: started, onPick: pick }}
      />
      <div className="grid gap-1 rounded-lg bg-plate-nested px-4 py-3.5">
        <p className="text-base font-medium text-ink" aria-live="polite">
          {chosen ? (
            <>
              {short(chosen.start)} – {short(chosen.end)} ·{" "}
              <Plural value={length(chosen)} one="# day" other="# days" />
            </>
          ) : start ? (
            <Trans>Now the last day, up to {MAX_BREAK_DAYS} days.</Trans>
          ) : (
            <Trans>Choose the first day you’ll be away.</Trans>
          )}
        </p>
        <p className="text-sm text-ink-secondary">
          {started ? (
            <Trans>Choose a new last day.</Trans>
          ) : (
            <>
              <Trans>Streak kept, reminders off.</Trans> <Trans>Reviews still count.</Trans>
            </>
          )}
        </p>
      </div>
      <Button
        variant="primary"
        size="lg"
        aria-disabled={!chosen || undefined}
        onClick={() => chosen && onPlan(chosen)}
      >
        {existing ? <Trans>Save break</Trans> : <Trans>Plan break</Trans>}
      </Button>
    </div>
  );
}
