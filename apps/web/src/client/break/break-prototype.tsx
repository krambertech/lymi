import { type LanternDay, lanternFor, streakFlameFor } from "@lymi/design";
import { clsx } from "clsx";
import { CalendarCheck, CalendarRange, ChevronLeft, Pencil, Trophy } from "lucide-react";
import { type ReactNode, useState } from "react";
import { Button, IconButton } from "../components/button";
import { Flame } from "../components/flame";
import { Lantern } from "../components/lantern";
import { RollingNumber } from "../components/rolling-number";
import { addDays } from "../components/streak-calendar";
import { BreakCalendar } from "./break-calendar";
import {
  BreakIcon,
  BreakIconContext,
  BreakLights,
  type IconChoice,
  WelcomeBackBanner,
} from "./break-marks";
import {
  type Away,
  dayCount,
  initialAway,
  inAway,
  type Look,
  MAX_BREAK_DAYS,
  NEW_CARDS_LEAD_DAYS,
  range,
  type Scenario,
  type Scene,
  scenario as makeScenario,
  shortDate,
} from "./break-scenario";

const LOOKS: { value: Look; name: string; detail: string }[] = [
  {
    value: "a",
    name: "A  Rest stretched",
    detail: "The rest day’s dashed band runs across the break.",
  },
  {
    value: "b",
    name: "B  Its own band",
    detail: "A plain grey band of its own; rest stays dashed.",
  },
  {
    value: "c",
    name: "C  Set aside",
    detail: "Break days go quiet; a thin thread carries the run.",
  },
];

const ICON_CHOICES: { value: IconChoice; name: string }[] = [
  { value: "palm", name: "Palm" },
  { value: "plane", name: "Plane" },
  { value: "luggage", name: "Suitcase" },
  { value: "none", name: "None" },
];

const SCENES: { value: Scene; name: string }[] = [
  { value: "pick", name: "Picking dates · 15 Dec" },
  { value: "planned", name: "Break planned · 15 Dec" },
  { value: "during", name: "On the break · 27 Dec" },
  { value: "back", name: "First morning back · 3 Jan" },
];

interface Props {
  look: Look;
  scene: Scene;
  onChange: (next: { look?: Look; scene?: Scene }) => void;
}

export function BreakPrototype({ look, scene, onChange }: Props) {
  const [theme, setTheme] = useState<"light" | "dark">("dark");
  const [icon, setIcon] = useState<IconChoice>("palm");
  return (
    <BreakIconContext.Provider value={icon}>
      <div data-theme={theme} className="min-h-dvh bg-canvas text-ink">
        <div className="mx-auto grid max-w-[1240px] gap-6 px-4 py-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:px-8">
          <aside className="grid content-start gap-5">
            <div className="grid gap-1">
              <h1 className="text-lg font-medium">Plan a break</h1>
              <p className="text-sm text-ink-secondary">Prototype. Three looks, four moments.</p>
            </div>
            <Group label="Look">
              {LOOKS.map((l) => (
                <Choice
                  key={l.value}
                  on={look === l.value}
                  onClick={() => onChange({ look: l.value })}
                  detail={l.detail}
                >
                  {l.name}
                </Choice>
              ))}
            </Group>
            <Group label="Moment">
              {SCENES.map((s) => (
                <Choice
                  key={s.value}
                  on={scene === s.value}
                  onClick={() => onChange({ scene: s.value })}
                >
                  {s.name}
                </Choice>
              ))}
            </Group>
            <Group label="Break icon">
              {ICON_CHOICES.map((c) => (
                <Choice key={c.value} on={icon === c.value} onClick={() => setIcon(c.value)}>
                  {c.name}
                </Choice>
              ))}
            </Group>
            <Group label="Theme">
              <div className="flex gap-1">
                {(["dark", "light"] as const).map((t) => (
                  <Button
                    key={t}
                    size="sm"
                    variant={theme === t ? "secondary" : "ghost"}
                    aria-pressed={theme === t}
                    onClick={() => setTheme(t)}
                  >
                    {t === "dark" ? "Night" : "Day"}
                  </Button>
                ))}
              </div>
            </Group>
          </aside>
          <Stage key={scene} look={look} scene={scene} />
        </div>
      </div>
    </BreakIconContext.Provider>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-xs font-medium tracking-[0.08em] text-ink-muted uppercase">
        {label}
      </legend>
      <div className="flex flex-wrap gap-1 lg:grid">{children}</div>
    </fieldset>
  );
}

function Choice({
  on,
  onClick,
  detail,
  children,
}: {
  on: boolean;
  onClick: () => void;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={clsx(
        "grid gap-0.5 rounded-md px-3 py-2 text-start text-sm transition-colors duration-150",
        on ? "bg-plate edge-strong text-ink" : "text-ink-secondary hoverable:hover:bg-plate-hover",
      )}
    >
      <span className="font-medium whitespace-pre">{children}</span>
      {detail && on && <span className="text-xs text-ink-muted">{detail}</span>}
    </button>
  );
}

function Stage({ look, scene }: { look: Look; scene: Scene }) {
  const [away, setAway] = useState<Away | null>(initialAway(scene));
  const [bannerShown, setBannerShown] = useState(true);
  const s = makeScenario(scene, away);
  return (
    <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
      <section aria-label="Today" className="@container grid gap-3">
        <p className="text-xs font-medium tracking-[0.08em] text-ink-muted uppercase">Today</p>
        {scene === "back" && bannerShown && (
          <WelcomeBackBanner
            look={look}
            current={s.current}
            onDismiss={() => setBannerShown(false)}
          />
        )}
        <div className="grid grid-cols-1 gap-3 @3xl:grid-cols-[1.55fr_1fr] @3xl:gap-4">
          <DueCard scenario={s} scene={scene} />
          <StreakCard scenario={s} look={look} />
        </div>
      </section>
      <section aria-label="Streak" className="grid gap-3">
        <p className="text-xs font-medium tracking-[0.08em] text-ink-muted uppercase">
          Streak, opened from the flame
        </p>
        <StreakModal look={look} scene={scene} scenario={s} onAway={setAway} />
      </section>
    </div>
  );
}

function DueCard({ scenario: s, scene }: { scenario: Scenario; scene: Scene }) {
  const onBreak = inAway(s.away, s.today);
  const back = scene === "back";
  const lantern = lanternFor(lanternDay(s));
  return (
    <div className="edge lamplit grid content-between gap-5 rounded-xl bg-plate p-5 @3xl:p-6">
      <div className="flex items-center gap-4">
        <Lantern
          className="-my-3 -ms-3 size-24 @3xl:size-28"
          {...lantern}
          flicker
          glow={!onBreak}
        />
        {onBreak ? (
          <h2 className="grid gap-1.5">
            <span className="flex items-center gap-2.5 text-2xl font-medium leading-tight">
              <BreakIcon className="size-6" />
              On a break
            </span>
            <span className="text-md text-ink-secondary">
              Back on {shortDate(addDays(s.away?.end ?? s.today, 1))}. {s.due} cards are here if you
              want them.
            </span>
          </h2>
        ) : back ? (
          <h2 className="grid gap-1.5">
            <span className="text-5xl font-medium leading-none tracking-[-0.03em] tabular-nums">
              <RollingNumber value={s.goal} />
            </span>
            <span className="text-md text-ink-secondary">cards for today</span>
          </h2>
        ) : (
          <h2 className="grid gap-1.5">
            <span className="text-5xl font-medium leading-none tracking-[-0.03em] tabular-nums">
              <RollingNumber value={s.due} />
            </span>
            <span className="text-md text-ink-secondary">cards due today</span>
          </h2>
        )}
      </div>
      <Button
        variant={onBreak ? "secondary" : "primary"}
        size="xl"
        className="-mx-3 -mb-3 w-[calc(100%+1.5rem)] @3xl:-mx-4 @3xl:-mb-4 @3xl:w-[calc(100%+2rem)]"
      >
        Review
      </Button>
    </div>
  );
}

function lanternDay(s: Scenario): LanternDay {
  return {
    current: s.current,
    today: { attempts: 0, goal: s.goal, outcome: "open" },
  };
}

function statusFor(s: Scenario): string {
  const left = `${s.goal} reviews to today’s goal`;
  if (inAway(s.away, s.today))
    return `On a break until ${shortDate(s.away?.end ?? s.today)}. Your streak is kept.`;
  if (s.away && s.away.start > s.today) return `${left}. Break from ${shortDate(s.away.start)}.`;
  return left;
}

function StreakCard({ scenario: s, look }: { scenario: Scenario; look: Look }) {
  const flame = streakFlameFor(lanternDay(s));
  return (
    <button
      type="button"
      className="edge grid w-full grid-cols-1 content-between gap-4 rounded-xl bg-plate p-5 text-start text-ink @xl:grid-cols-[minmax(0,1fr)_auto] @xl:items-center @xl:gap-x-6 @3xl:grid-cols-none @3xl:items-stretch"
    >
      <span className="grid gap-2">
        <span className="flex items-center gap-2.5">
          <Flame className="h-7 w-[22px]" state={flame} />
          <RollingNumber value={s.current} className="text-3xl font-medium leading-none" />
          <span className="text-md font-medium text-ink-secondary">days in a row</span>
        </span>
        <span className="flex items-center gap-1.5 text-sm text-ink-secondary tabular-nums">
          {s.away && s.today <= s.away.end && <BreakIcon className="size-4" />}
          {statusFor(s)}
        </span>
      </span>
      <BreakLights scenario={s} look={look} />
    </button>
  );
}

function StreakModal({
  look,
  scene,
  scenario: s,
  onAway,
}: {
  look: Look;
  scene: Scene;
  scenario: Scenario;
  onAway: (away: Away | null) => void;
}) {
  const [view, setView] = useState<"streak" | "plan">(scene === "pick" ? "plan" : "streak");
  const [month, setMonth] = useState(s.today.slice(0, 7));
  const flame = streakFlameFor(lanternDay(s));

  return (
    <div className="edge-strong grid gap-5 rounded-xl bg-plate p-5 text-ink">
      {view === "plan" ? (
        <PlanView
          look={look}
          scenario={s}
          month={month}
          onMonth={setMonth}
          onBack={() => setView("streak")}
          onPlan={(a) => {
            onAway(a);
            setMonth(s.today.slice(0, 7));
            setView("streak");
          }}
        />
      ) : (
        <>
          <header className="grid gap-1.5">
            <h2 className="flex items-center gap-3">
              <Flame className="h-11 w-[35px] shrink-0" state={flame} />
              <span className="flex items-baseline gap-2.5">
                <RollingNumber
                  value={s.current}
                  className="text-5xl font-semibold leading-none tracking-tight"
                />
                <span className="text-lg font-medium text-ink-secondary">days in a row</span>
              </span>
            </h2>
            <p className="text-sm text-ink-secondary">
              {inAway(s.away, s.today)
                ? `You’re on a break until ${shortDate(s.away?.end ?? s.today)}. Reviews still count if you want them.`
                : scene === "back"
                  ? "Your streak carried on through your break."
                  : "Every grade counts toward today’s goal."}
            </p>
          </header>

          <section className="grid rounded-lg bg-plate-nested" aria-label="Today">
            <div className="grid gap-2.5 px-4 py-3.5">
              <div className="flex items-center gap-2">
                <span className="flex-1 text-base font-medium tabular-nums">
                  0 of {s.goal} reviews
                </span>
                <IconButton label="Change daily goal" size="sm" className="-my-2 -me-2">
                  <Pencil aria-hidden="true" />
                </IconButton>
              </div>
              <span className="well block h-1.5 rounded-full bg-plate" />
            </div>
            <dl className="grid grid-cols-2 border-t border-edge">
              <Figure
                icon={<Trophy className="size-3.5" aria-hidden="true" />}
                label="Longest streak"
                value={s.longest}
              />
              <Figure
                icon={<CalendarCheck className="size-3.5" aria-hidden="true" />}
                label="Days reviewed"
                value={s.reviewedDays}
              />
            </dl>
          </section>

          <BreakCalendar scenario={s} look={look} month={month} onMonth={setMonth} shown={s.away} />

          <BreakRow
            scenario={s}
            onEdit={() => {
              setMonth((s.away?.start ?? s.today).slice(0, 7));
              setView("plan");
            }}
            onCancel={() => onAway(null)}
            onEnd={() => s.away && onAway({ start: s.away.start, end: addDays(s.today, -1) })}
            onPlan={() => setView("plan")}
          />
        </>
      )}
    </div>
  );
}

function Figure({ icon, label, value }: { icon: ReactNode; label: string; value: number }) {
  return (
    <div className="grid gap-0.5 px-4 py-3.5 not-first:border-s not-first:border-edge">
      <dt className="flex items-center gap-1.5 text-xs text-ink-muted">
        {icon}
        {label}
      </dt>
      <dd className="text-md font-medium">{value}</dd>
    </div>
  );
}

function BreakRow({
  scenario: s,
  onEdit,
  onCancel,
  onEnd,
  onPlan,
}: {
  scenario: Scenario;
  onEdit: () => void;
  onCancel: () => void;
  onEnd: () => void;
  onPlan: () => void;
}) {
  const away = s.away;
  const upcoming = away && away.start > s.today;
  const current = away && inAway(away, s.today);
  if (!away || (!upcoming && !current)) {
    return (
      <Button variant="secondary" size="md" className="justify-self-start" onClick={onPlan}>
        <CalendarRange aria-hidden="true" />
        Plan a break
      </Button>
    );
  }
  const newCardsStop = addDays(away.start, -NEW_CARDS_LEAD_DAYS);
  return (
    <div className="flex items-center gap-3 rounded-lg bg-plate-nested py-3 ps-4 pe-2">
      <BreakIcon className="size-5" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="text-base font-medium">Break, {range(away)}</p>
        <p className="text-sm text-ink-secondary">
          {upcoming
            ? newCardsStop > s.today
              ? `New cards stop on ${shortDate(newCardsStop)}.`
              : "New cards have stopped until you’re back."
            : `Back on ${shortDate(addDays(away.end, 1))}. Reminders are off until then.`}
        </p>
      </div>
      {upcoming ? (
        <IconButton label="Change break" size="sm" onClick={onEdit}>
          <Pencil aria-hidden="true" />
        </IconButton>
      ) : null}
      <Button variant="ghost" size="sm" onClick={upcoming ? onCancel : onEnd}>
        {upcoming ? "Cancel" : "End break"}
      </Button>
    </div>
  );
}

function PlanView({
  look,
  scenario: s,
  month,
  onMonth,
  onBack,
  onPlan,
}: {
  look: Look;
  scenario: Scenario;
  month: string;
  onMonth: (m: string) => void;
  onBack: () => void;
  onPlan: (away: Away) => void;
}) {
  const [start, setStart] = useState<string | null>(s.away?.start ?? null);
  const [end, setEnd] = useState<string | null>(s.away?.end ?? null);
  const pick = (date: string) => {
    if (!start || end || date < start) {
      setStart(date);
      setEnd(null);
      return;
    }
    setEnd(date);
  };
  const chosen: Away | null = start ? { start, end: end ?? start } : null;
  const newCardsStop = start ? addDays(start, -NEW_CARDS_LEAD_DAYS) : null;
  return (
    <div className="enter-fade grid gap-4">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="sm" className="-ms-2" onClick={onBack}>
          <ChevronLeft aria-hidden="true" />
          Streak
        </Button>
      </div>
      <div className="grid gap-1">
        <h2 className="text-xl font-medium">Plan a break</h2>
        <p className="text-sm text-ink-secondary">
          {!start
            ? "Choose the first day you’ll be away."
            : !end
              ? `Now the last day, up to ${MAX_BREAK_DAYS} days from the first.`
              : "Choose another day to start again."}
        </p>
      </div>
      <BreakCalendar
        scenario={{ ...s, away: null }}
        look={look}
        month={month}
        onMonth={onMonth}
        shown={chosen}
        picking={{ start, end, onPick: pick }}
      />
      {chosen && end && (
        <div className="enter-fade grid gap-2 rounded-lg bg-plate-nested px-4 py-3.5">
          <p className="text-base font-medium">
            {range(chosen)} · {dayCount(chosen)} days
          </p>
          <ul className="grid gap-1 text-sm text-ink-secondary">
            <li>Your streak is kept on these days.</li>
            <li>Reminders stay quiet until you’re back.</li>
            <li>
              {newCardsStop && newCardsStop > s.today
                ? `New cards stop on ${shortDate(newCardsStop)}, so the ones you meet before you go get a second look.`
                : "New cards stop from today, so the ones you’ve met get a second look before you go."}
            </li>
          </ul>
        </div>
      )}
      <Button
        variant="primary"
        size="lg"
        aria-disabled={!(chosen && end) || undefined}
        onClick={() => chosen && end && onPlan(chosen)}
      >
        Plan break
      </Button>
    </div>
  );
}
