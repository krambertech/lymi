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
  forecast,
  LEARNERS,
  LEVELS,
  type Learner,
  type Level,
  overGoal,
} from "./recall-level-forecast";

export function RecallLevelPrototype() {
  const [learnerId, setLearnerId] = useState("steady");
  const [level, setLevel] = useState<Level>("balanced");
  const [adaptive, setAdaptive] = useState(true);
  const learner = LEARNERS.find((l) => l.id === learnerId) ?? (LEARNERS[1] as Learner);
  const props = { learner, level, onLevel: setLevel };
  return (
    <div className="min-h-dvh bg-canvas text-ink">
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b border-edge bg-plate px-5 py-3">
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
          description="Remembering more takes more reviews. A change applies to each card the next time you review it, so your days shift over a few weeks."
        >
          <div className="grid gap-2">
            <Rows {...props} />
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

const row = "min-h-12 items-center py-0";

function Rows({ learner, level, onLevel }: TakeProps) {
  return (
    <RadioGroup<Level> value={level} onValueChange={onLevel} aria-label="How much to review">
      {LEVELS.map((l) => (
        <RadioCard key={l.value} value={l.value} className={row}>
          <span className="flex flex-1 items-baseline justify-between gap-3">
            <span className="text-base font-medium text-ink">{l.name}</span>
            <span className="text-sm tabular-nums text-ink-secondary">
              About {average(forecast(learner, l.value))} reviews a day
            </span>
          </span>
        </RadioCard>
      ))}
    </RadioGroup>
  );
}

function Summary({ learner, level }: { learner: Learner; level: Level }) {
  const days = forecast(learner, level);
  const busy = overGoal(days, learner.goal);
  const chosen = LEVELS.find((l) => l.value === level);
  const recall = `You’ll remember about ${chosen?.percent}% of cards when they come up.`;
  return (
    <p className="text-sm text-ink-secondary">
      {recall}{" "}
      {busy === 0
        ? `That fits within your daily goal of ${learner.goal}.`
        : busy === days.length
          ? `That’s more than your daily goal of ${learner.goal} every day, and cards past your goal wait for another day.`
          : `On ${busy} of the next 30 days that’s more than your daily goal of ${learner.goal}, and cards past your goal wait for another day.`}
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
