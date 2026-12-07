import { clsx } from "clsx";
import { Waves } from "lucide-react";
import { useState } from "react";
import { RadioCard } from "../components/radio-card";
import { Segmented } from "../components/segmented";
import { SettingsGroup } from "../components/settings-group";
import { Field, FieldContent, FieldDescription, FieldLabel } from "../components/ui/field";
import { RadioGroup } from "../components/ui/radio-group";
import { Switch } from "../components/ui/switch";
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

type Take = "rows" | "tiles" | "both";

const TAKES: { value: Take; label: string }[] = [
  { value: "rows", label: "A Rows" },
  { value: "tiles", label: "C Tiles" },
  { value: "both", label: "D Rows with charts" },
];

export function RecallLevelPrototype() {
  const [take, setTake] = useState<Take>("rows");
  const [learnerId, setLearnerId] = useState("steady");
  const [level, setLevel] = useState<Level>("balanced");
  const [adaptive, setAdaptive] = useState(true);
  const learner = LEARNERS.find((l) => l.id === learnerId) ?? (LEARNERS[1] as Learner);
  const props = { learner, level, onLevel: setLevel };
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
          title="Review"
          description="How many cards come up each day, and how Lymi times them."
        >
          <div className="grid gap-3">
            <div className="grid gap-0.5">
              <h3 className="text-base font-medium text-ink">How much to review</h3>
              <p className="text-sm text-ink-secondary">
                Remembering more takes more reviews. A change applies to each card the next time you
                review it, so your days shift over a few weeks.
              </p>
            </div>
            {take === "rows" && <Rows {...props} />}
            {take === "tiles" && <Tiles {...props} />}
            {take === "both" && <RowsWithCharts {...props} />}
            <Summary learner={learner} level={level} />
          </div>
          <Adaptive learner={learner} on={adaptive} onChange={setAdaptive} />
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

function sharedTop(learner: Learner) {
  return Math.max(
    learner.goal * 1.25,
    ...LEVELS.flatMap((l) => forecast(learner, l.value).map((d) => d.count)),
  );
}

function PerDay({ days }: { days: Day[] }) {
  return (
    <span className="text-sm text-ink-secondary">
      About <span className="font-medium tabular-nums text-ink">{average(days)}</span> reviews a day
    </span>
  );
}

function Rows({ learner, level, onLevel }: TakeProps) {
  return (
    <RadioGroup<Level> value={level} onValueChange={onLevel} aria-label="How much to review">
      {LEVELS.map((l) => (
        <RadioCard key={l.value} value={l.value}>
          <span className="grid flex-1 gap-0.5">
            <span className="text-base font-medium text-ink">{l.name}</span>
            <span className="text-sm text-ink-secondary">{l.line}</span>
            <PerDay days={forecast(learner, l.value)} />
          </span>
        </RadioCard>
      ))}
    </RadioGroup>
  );
}

function Tiles({ learner, level, onLevel }: TakeProps) {
  const top = sharedTop(learner);
  return (
    <div className="grid gap-2">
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
                <span className="grid gap-0.5">
                  <span className="text-base font-medium text-ink">{l.name}</span>
                  <span className="text-sm text-ink-secondary">Remember about {l.percent}%</span>
                </span>
                <Bars days={days} goal={learner.goal} height="h-14" top={top} />
                <PerDay days={days} />
              </span>
            </RadioCard>
          );
        })}
      </RadioGroup>
      <Legend />
    </div>
  );
}

function RowsWithCharts({ learner, level, onLevel }: TakeProps) {
  const top = sharedTop(learner);
  return (
    <div className="grid gap-2">
      <RadioGroup<Level> value={level} onValueChange={onLevel} aria-label="How much to review">
        {LEVELS.map((l) => {
          const days = forecast(learner, l.value);
          return (
            <RadioCard key={l.value} value={l.value} className="items-center">
              <span className="grid flex-1 gap-0.5">
                <span className="text-base font-medium text-ink">{l.name}</span>
                <span className="text-sm text-ink-secondary">{l.line}</span>
                <PerDay days={days} />
              </span>
              <span className="w-24 shrink-0 sm:w-36">
                <Bars days={days} goal={learner.goal} height="h-12" top={top} />
              </span>
            </RadioCard>
          );
        })}
      </RadioGroup>
      <Legend />
    </div>
  );
}

function Bars({
  days,
  goal,
  height,
  top,
}: {
  days: Day[];
  goal: number;
  height: string;
  top: number;
}) {
  const counts = days.map((d) => d.count);
  return (
    <span
      className={clsx("relative flex items-end gap-px border-b border-edge", height)}
      role="img"
      aria-label={`Reviews a day for the next 30 days, from ${Math.min(...counts)} to ${Math.max(...counts)}, against a goal of ${goal}`}
    >
      {days.map(({ day, count }) => (
        <span key={day} className="flex h-full flex-1 flex-col justify-end">
          {count > goal && (
            <i
              className="block w-full rounded-t-[2px] bg-ink/15"
              style={{ height: `${((count - goal) / top) * 100}%` }}
            />
          )}
          <i
            className={clsx("block w-full bg-ink/40", count <= goal && "rounded-t-[2px]")}
            style={{ height: `${(Math.min(count, goal) / top) * 100}%` }}
          />
        </span>
      ))}
      <span
        className="pointer-events-none absolute inset-x-0 border-t border-dashed border-ink-muted"
        style={{ bottom: `${(goal / top) * 100}%` }}
        aria-hidden="true"
      />
    </span>
  );
}

function Legend() {
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-muted">
      <span>Next 30 days</span>
      <span className="flex items-center gap-1.5">
        <i className="block w-4 border-t border-dashed border-ink-muted" aria-hidden="true" />
        Your daily goal
      </span>
      <span className="flex items-center gap-1.5">
        <i className="block size-2.5 rounded-[2px] bg-ink/15" aria-hidden="true" />
        More than your goal
      </span>
    </p>
  );
}

function Summary({ learner, level }: { learner: Learner; level: Level }) {
  const days = forecast(learner, level);
  const busy = overGoal(days, learner.goal);
  return (
    <p className="text-sm text-ink-secondary">
      {busy === 0
        ? `That fits within your daily goal of ${learner.goal}.`
        : busy === days.length
          ? `That’s more than your daily goal of ${learner.goal} every day. Cards past your goal wait for another day.`
          : `On ${busy} of the next 30 days that’s more than your daily goal of ${learner.goal}. Cards past your goal wait for another day.`}
    </p>
  );
}

function Adaptive({
  learner,
  on,
  onChange,
}: {
  learner: Learner;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const waiting = learner.reviewsToAdapt > 0;
  return (
    <div className="edge grid rounded-md bg-plate">
      <Field orientation="horizontal" className="relative gap-3 px-4 py-3.5">
        <span
          className="grid size-9 shrink-0 place-items-center self-center rounded-full bg-plate-nested text-ink-secondary"
          aria-hidden="true"
        >
          <Waves className="size-4" />
        </span>
        <FieldContent className="gap-0.5">
          <FieldLabel className="text-base text-ink after:absolute after:inset-0 after:content-['']">
            Adapt to my memory
          </FieldLabel>
          <FieldDescription>
            {!on
              ? "Off. Cards come up on the standard timing everyone starts with."
              : waiting
                ? `Lymi learns how quickly you forget from your grades. It starts after about ${learner.reviewsToAdapt} more reviews.`
                : "Lymi learns how quickly you forget from your grades and times each card to match."}
          </FieldDescription>
        </FieldContent>
        <Switch className="self-center" checked={on} onCheckedChange={onChange} />
      </Field>
    </div>
  );
}
