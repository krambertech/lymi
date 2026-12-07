import { clsx } from "clsx";
import { RotateCcw } from "lucide-react";
import { useState } from "react";
import { Button } from "../components/button";
import { RadioCard } from "../components/radio-card";
import { Segmented } from "../components/segmented";
import { SettingsGroup } from "../components/settings-group";
import { RadioGroup } from "../components/ui/radio-group";
import {
  average,
  type Day,
  forecast,
  LEARNERS,
  LEVELS,
  type Learner,
  type Level,
  overGoal,
} from "./recall-level-forecast";

type Take = "rows" | "chart" | "tiles";

const TAKES: { value: Take; label: string }[] = [
  { value: "rows", label: "A Rows" },
  { value: "chart", label: "B Chart" },
  { value: "tiles", label: "C Tiles" },
];

export function RecallLevelPrototype() {
  const [take, setTake] = useState<Take>("rows");
  const [learnerId, setLearnerId] = useState("steady");
  const [level, setLevel] = useState<Level>("balanced");
  const learner = LEARNERS.find((l) => l.id === learnerId) ?? (LEARNERS[1] as Learner);
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-edge bg-plate px-5 py-3">
        <Segmented value={take} onValueChange={setTake} options={TAKES} label="Option" size="sm" />
        <Segmented
          value={learnerId}
          onValueChange={setLearnerId}
          options={LEARNERS.map((l) => ({ value: l.id, label: l.name }))}
          label="Learner"
          size="sm"
        />
        <span className="text-sm text-ink-muted">Prototype, made-up numbers</span>
      </div>
      <main className="mx-auto grid max-w-2xl px-5 py-8">
        <h1 className="mb-8 text-2xl font-semibold">Settings</h1>
        <SettingsGroup title="Theme">
          <Segmented
            value="system"
            onValueChange={() => {}}
            options={[
              { value: "system", label: "System" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
            label="Theme"
          />
        </SettingsGroup>
        <SettingsGroup
          id="review"
          title="How much to review"
          description="More reviews keep more cards in memory. Your choice applies to each card the next time you review it."
        >
          {take === "rows" && <Rows learner={learner} level={level} onLevel={setLevel} />}
          {take === "chart" && <Chart learner={learner} level={level} onLevel={setLevel} />}
          {take === "tiles" && <Tiles learner={learner} level={level} onLevel={setLevel} />}
          <StandardSchedule onReset={() => setLevel("balanced")} />
        </SettingsGroup>
        <SettingsGroup title="Notifications">
          <p className="text-sm text-ink-muted">…</p>
        </SettingsGroup>
      </main>
    </div>
  );
}

interface TakeProps {
  learner: Learner;
  level: Level;
  onLevel: (level: Level) => void;
}

function Rows({ learner, level, onLevel }: TakeProps) {
  return (
    <div className="grid gap-3">
      <RadioGroup<Level> value={level} onValueChange={onLevel} aria-label="How much to review">
        {LEVELS.map((l) => (
          <RadioCard key={l.value} value={l.value} className="items-center">
            <span className="grid flex-1 gap-0.5">
              <span className="text-base font-medium text-ink">{l.name}</span>
              <span className="text-sm text-ink-secondary">{l.line}</span>
            </span>
            <span className="grid justify-items-end">
              <span className="text-base font-medium tabular-nums text-ink">
                {average(forecast(learner, l.value))}
              </span>
              <span className="text-2xs text-ink-muted">a day</span>
            </span>
          </RadioCard>
        ))}
      </RadioGroup>
      <Summary learner={learner} level={level} />
    </div>
  );
}

function Chart({ learner, level, onLevel }: TakeProps) {
  const days = forecast(learner, level);
  return (
    <div className="grid gap-3">
      <Segmented
        value={level}
        onValueChange={onLevel}
        options={LEVELS.map((l) => ({ value: l.value, label: l.name }))}
        label="How much to review"
      />
      <p className="text-sm text-ink-secondary">{LEVELS.find((l) => l.value === level)?.line}</p>
      <figure className="edge grid gap-3 rounded-md bg-plate p-4">
        <figcaption className="flex items-baseline justify-between gap-3">
          <span className="text-sm font-medium text-ink">Next 30 days</span>
          <span className="text-sm tabular-nums text-ink-muted">
            About {average(days)} reviews a day
          </span>
        </figcaption>
        <Bars days={days} goal={learner.goal} height="h-36" />
        <Legend />
      </figure>
      <Summary learner={learner} level={level} />
    </div>
  );
}

function Tiles({ learner, level, onLevel }: TakeProps) {
  const top = Math.max(
    learner.goal * 1.25,
    ...LEVELS.flatMap((l) => forecast(learner, l.value).map((d) => d.count)),
  );
  return (
    <div className="grid gap-3">
      <RadioGroup<Level>
        value={level}
        onValueChange={onLevel}
        aria-label="How much to review"
        className="grid gap-2 sm:grid-cols-3"
      >
        {LEVELS.map((l) => {
          const days = forecast(learner, l.value);
          return (
            <RadioCard key={l.value} value={l.value} className="h-full">
              <span className="grid flex-1 gap-2">
                <span className="text-base font-medium text-ink">{l.name}</span>
                <span className="text-sm text-ink-secondary">Remember about {l.percent}%</span>
                <Bars days={days} goal={learner.goal} height="h-14" thin top={top} />
                <span className="text-sm tabular-nums text-ink">
                  About <span className="font-medium">{average(days)}</span> a day
                </span>
              </span>
            </RadioCard>
          );
        })}
      </RadioGroup>
      <Legend />
      <Summary learner={learner} level={level} />
    </div>
  );
}

function Bars({
  days,
  goal,
  height,
  thin,
  top: shared,
}: {
  days: Day[];
  goal: number;
  height: string;
  thin?: boolean;
  top?: number;
}) {
  const counts = days.map((d) => d.count);
  const top = shared ?? Math.max(goal * 1.25, ...counts);
  return (
    <div
      className={clsx(
        "relative flex items-end border-b border-edge",
        thin ? "gap-px" : "gap-1",
        height,
      )}
      role="img"
      aria-label={`Reviews a day for 30 days, from ${Math.min(...counts)} to ${Math.max(...counts)}, against a goal of ${goal}`}
    >
      {days.map(({ day, count: n }) => {
        const within = Math.min(n, goal);
        return (
          <div key={day} className="flex h-full flex-1 flex-col justify-end">
            {n > goal && (
              <i
                className="block w-full rounded-t-[3px] bg-ink/12 bg-[repeating-linear-gradient(135deg,transparent_0_3px,var(--color-ink)_3px_4px)] opacity-60"
                style={{ height: `${((n - goal) / top) * 100}%` }}
              />
            )}
            <i
              className={clsx("block w-full bg-ink/35", n <= goal && "rounded-t-[3px]")}
              style={{ height: `${(within / top) * 100}%` }}
            />
          </div>
        );
      })}
      <span
        className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink-muted"
        style={{ bottom: `${(goal / top) * 100}%` }}
        aria-hidden="true"
      />
    </div>
  );
}

function Legend() {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-2xs text-ink-muted">
      <span className="flex items-center gap-1.5">
        <i className="block w-4 border-t border-dashed border-ink-muted" aria-hidden="true" />
        Daily goal
      </span>
      <span className="flex items-center gap-1.5">
        <i
          className="block size-2.5 rounded-[2px] bg-[repeating-linear-gradient(135deg,transparent_0_2px,var(--color-ink)_2px_3px)] opacity-60"
          aria-hidden="true"
        />
        Above the goal: these cards can wait for another day
      </span>
    </p>
  );
}

function Summary({ learner, level }: { learner: Learner; level: Level }) {
  const days = forecast(learner, level);
  const avg = average(days);
  const busy = overGoal(days, learner.goal);
  return (
    <p className="text-sm text-ink-secondary">
      {busy === 0
        ? `About ${avg} reviews a day over the next month, within your daily goal of ${learner.goal}.`
        : busy === days.length
          ? `About ${avg} reviews a day over the next month, more than your daily goal of ${learner.goal} every day. Cards past your goal wait for another day.`
          : `About ${avg} reviews a day over the next month. On ${busy} days that’s more than your goal of ${learner.goal}, and the extra cards wait for another day.`}
    </p>
  );
}

function StandardSchedule({ onReset }: { onReset: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-edge pt-4">
      <p className="max-w-[44ch] text-sm text-ink-muted">
        Lymi times reviews from your own grades. The standard schedule uses Balanced and the timing
        every new learner starts with.
      </p>
      <Button variant="ghost" onClick={onReset}>
        <RotateCcw data-icon="inline-start" aria-hidden="true" />
        Use the standard schedule
      </Button>
    </div>
  );
}
