import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  DESIRED_RETENTION,
  RECALL_LEVELS,
  type RecallLevel,
  type ReviewForecastOut,
} from "@lymi/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { api, type Settings } from "../lib/api";
import { forecastQuery, settingsQuery } from "../lib/queries";
import { InlineError } from "./inline-error";
import { RadioCard } from "./radio-card";
import { SettingsGroup } from "./settings-group";
import { Skeleton } from "./skeleton";
import { RadioGroup } from "./ui/radio-group";

const NAMES: Record<RecallLevel, MessageDescriptor> = {
  0.85: msg({ message: "Fewer reviews", context: "recall level" }),
  0.9: msg({ message: "Balanced", context: "recall level" }),
  0.95: msg({ message: "Remember more", context: "recall level" }),
};

const row = "min-h-12 items-center py-0";

export function ReviewAmountSection() {
  const { t, i18n } = useLingui();
  const qc = useQueryClient();
  const settings = useQuery({ ...settingsQuery, refetchOnMount: "always" });
  const forecast = useQuery(forecastQuery);
  const save = useMutation({
    meta: { failure: "inline" },
    scope: { id: "recall-level" },
    mutationFn: (recallLevel: RecallLevel) => api.updateSettings({ recallLevel }),
    onSuccess: (next) => qc.setQueryData<Settings>(settingsQuery.queryKey, next),
  });
  const level = save.isPending
    ? save.variables
    : settings.data && ((settings.data.recallLevel ?? DESIRED_RETENTION) as RecallLevel);
  const ahead = forecast.data && hasReviews(forecast.data) ? forecast.data : undefined;
  const offline = forecast.fetchStatus === "paused";
  const outlookId = useId();

  return (
    <SettingsGroup
      id="review"
      title={t`How much to review`}
      description={t`Applies to each card at its next review.`}
    >
      <div className="grid gap-2">
        <RadioGroup<string>
          aria-label={t`How much to review`}
          aria-describedby={outlookId}
          value={level === undefined ? "" : String(level)}
          disabled={!settings.data}
          onValueChange={(choice) => {
            const next = Number(choice) as RecallLevel;
            if (next !== level) save.mutate(next);
          }}
        >
          {RECALL_LEVELS.map((value) => (
            <RadioCard key={value} value={String(value)} className={row}>
              <span className="flex flex-1 items-baseline justify-between gap-3">
                <span className="text-base font-medium text-ink">{i18n._(NAMES[value])}</span>
                {forecast.isPending && !offline ? (
                  <Skeleton className="h-4 w-24 rounded-sm" />
                ) : (
                  ahead && <PerDay forecast={ahead} level={value} />
                )}
              </span>
            </RadioCard>
          ))}
        </RadioGroup>
        {level !== undefined && (
          <p id={outlookId} aria-live="polite" className="text-sm text-ink-secondary">
            <Outlook level={level} forecast={ahead} />
          </p>
        )}
        {!forecast.data && (forecast.isError || offline) && (
          <InlineError>
            <Trans>Couldn’t work out reviews a day. Check your connection and try again.</Trans>
          </InlineError>
        )}
        {save.isError && (
          <InlineError>
            <Trans>Couldn’t save the choice. Check your connection and try again.</Trans>
          </InlineError>
        )}
      </div>
    </SettingsGroup>
  );
}

function Outlook({
  level,
  forecast,
}: {
  level: RecallLevel;
  forecast: ReviewForecastOut | undefined;
}) {
  const { t } = useLingui();
  const percent = Math.round(level * 100);
  const remember = t`You’ll remember about ${percent}% of cards.`;
  const days = forecast?.levels.find((l) => l.recallLevel === level)?.reviews;
  if (!forecast || !days) return remember;
  const goal = forecast.goal;
  const busy = days.filter((n) => Math.round(n) > goal).length;
  const total = days.length;
  const against =
    busy === 0
      ? t`Within your daily goal of ${goal}.`
      : busy === total
        ? t`Over your daily goal of ${goal} every day.`
        : t`Over your daily goal of ${goal} on ${busy} of the next ${total} days.`;
  return `${remember} ${against}`;
}

function PerDay({ forecast, level }: { forecast: ReviewForecastOut; level: RecallLevel }) {
  const { t } = useLingui();
  const count = Math.round(forecast.levels.find((l) => l.recallLevel === level)?.average ?? 0);
  if (count === 0) return null;
  return <span className="text-sm tabular-nums text-ink-secondary">{t`About ${count} a day`}</span>;
}

function hasReviews(forecast: ReviewForecastOut): boolean {
  return forecast.levels.some((l) => l.average >= 0.5);
}
