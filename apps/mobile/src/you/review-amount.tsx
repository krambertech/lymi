import type { MessageDescriptor } from "@lingui/core";
import { msg, plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { api, type Settings } from "@lymi/client/api";
import { forecastQuery, settingsQuery } from "@lymi/client/queries";
import {
  DESIRED_RETENTION,
  RECALL_LEVELS,
  type RecallLevel,
  type ReviewForecastOut,
} from "@lymi/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { View } from "react-native";
import { FieldError } from "../ui/field";
import { Text } from "../ui/primitives";
import { Row, RowFace } from "../ui/row";
import { Sheet, SheetError, SheetGroup, SheetNote, SheetRow } from "../ui/sheet";
import { Skeleton } from "../ui/skeleton";
import { Switch } from "../ui/switch";

const NAMES: Record<RecallLevel, MessageDescriptor> = {
  0.85: msg({ message: "Fewer reviews", context: "recall level" }),
  0.9: msg({ message: "Balanced", context: "recall level" }),
  0.95: msg({ message: "Remember more", context: "recall level" }),
};

const savedLevel = (settings: Settings | undefined) =>
  settings && ((settings.recallLevel ?? DESIRED_RETENTION) as RecallLevel);

export function ReviewAmountRow({ onPress }: { onPress: () => void }) {
  const { t, i18n } = useLingui();
  const level = savedLevel(useQuery(settingsQuery).data);
  return (
    <Row
      icon="modes"
      label={t`How much to review`}
      value={level === undefined ? undefined : i18n._(NAMES[level])}
      onPress={onPress}
    />
  );
}

export function ReviewAmountSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, i18n } = useLingui();
  const qc = useQueryClient();
  const settings = useQuery(settingsQuery);
  const forecast = useQuery({ ...forecastQuery, enabled: open });
  const save = useMutation({
    meta: { failure: "inline" },
    scope: { id: "recall-level" },
    networkMode: "always",
    mutationFn: (recallLevel: RecallLevel) => api.updateSettings({ recallLevel }),
    onSuccess: (next) => qc.setQueryData<Settings>(settingsQuery.queryKey, next),
  });
  const { refetch } = settings;
  useEffect(() => {
    if (open) void refetch();
  }, [open, refetch]);
  const level = save.isPending ? save.variables : savedLevel(settings.data);
  const ahead = forecast.data && hasReviews(forecast.data) ? forecast.data : undefined;
  const offline = forecast.fetchStatus === "paused";
  const loading = forecast.isPending && !offline;
  const perDay = (forecast: ReviewForecastOut, level: RecallLevel) => {
    const count = Math.round(forecast.levels.find((l) => l.recallLevel === level)?.average ?? 0);
    return count === 0 ? undefined : t`About ${count} a day`;
  };
  const outlook = (level: RecallLevel, forecast: ReviewForecastOut | undefined) => {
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
  };

  return (
    <Sheet
      title={t`How much to review`}
      description={t`Applies to each card at its next review.`}
      open={open}
      onOpenChange={(next) => {
        if (!next) save.reset();
        onOpenChange(next);
      }}
    >
      <SheetGroup>
        {RECALL_LEVELS.map((value) => (
          <SheetRow
            key={value}
            label={i18n._(NAMES[value])}
            detail={
              loading ? (
                <View className="py-1">
                  <Skeleton width={96} height={12} />
                </View>
              ) : (
                ahead && perDay(ahead, value)
              )
            }
            chosen={level === value}
            disabled={!settings.data}
            onPress={() => {
              if (value !== level) save.mutate(value);
            }}
          />
        ))}
      </SheetGroup>
      {level !== undefined && <SheetNote>{outlook(level, ahead)}</SheetNote>}
      {settings.isError && !settings.data && (
        <SheetError>{t`Couldn’t load this setting. Check your connection and try again.`}</SheetError>
      )}
      {!forecast.data && (forecast.isError || offline) && (
        <SheetError>
          {t`Couldn’t work out reviews a day. Check your connection and try again.`}
        </SheetError>
      )}
      {save.isError && (
        <SheetError>{t`Couldn’t save the choice. Check your connection and try again.`}</SheetError>
      )}
    </Sheet>
  );
}

function hasReviews(forecast: ReviewForecastOut): boolean {
  return forecast.levels.some((l) => l.average >= 0.5);
}

export function useTunedSchedule() {
  const qc = useQueryClient();
  const settings = useQuery(settingsQuery);
  const save = useMutation({
    meta: { failure: "inline" },
    scope: { id: "tuned-schedule" },
    networkMode: "always",
    mutationFn: (tunedSchedule: boolean) => api.updateSettings({ tunedSchedule }),
    onSuccess: (next) => {
      qc.setQueryData<Settings>(settingsQuery.queryKey, next);
      return qc.invalidateQueries({ queryKey: forecastQuery.queryKey });
    },
  });
  const on = save.isPending
    ? save.variables
    : settings.data && settings.data.tunedSchedule !== false;
  return {
    on,
    waiting: settings.data?.reviewsUntilTuned ?? 0,
    loadFailed: settings.isError && !settings.data,
    saveFailed: save.isError,
    set: (next: boolean) => save.mutate(next),
  };
}

type TunedSchedule = ReturnType<typeof useTunedSchedule>;

export function TunedScheduleSwitch({ tuned }: { tuned: TunedSchedule }) {
  const { t } = useLingui();
  return (
    <RowFace
      icon="memory"
      label={t`Adapt to my memory`}
      control={
        <Switch
          checked={tuned.on ?? false}
          disabled={tuned.on === undefined}
          onCheckedChange={tuned.set}
          accessibilityLabel={t`Adapt to my memory`}
        />
      }
    />
  );
}

export function TunedScheduleNote({ tuned }: { tuned: TunedSchedule }) {
  const { t } = useLingui();
  if (tuned.loadFailed || tuned.saveFailed)
    return (
      <View className="px-3">
        <FieldError>
          {tuned.loadFailed
            ? t`Couldn’t load this setting. Check your connection and try again.`
            : t`Couldn’t save the choice. Check your connection and try again.`}
        </FieldError>
      </View>
    );
  const waiting = tuned.waiting;
  if (tuned.on === undefined)
    return (
      <View className="px-4 py-1">
        <Skeleton width={192} height={12} />
      </View>
    );
  return (
    <Text className="px-4 text-sm text-ink-muted">
      {!tuned.on
        ? t`Off. Cards use the standard timing.`
        : waiting > 0
          ? plural(waiting, {
              one: "Starts after about # more review.",
              other: "Starts after about # more reviews.",
            })
          : t`Times each card to how fast you forget.`}
    </Text>
  );
}
