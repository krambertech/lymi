import type { Break, BreakInput, StreakOut } from "@lymi/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { streakQuery } from "./queries";

export function withBreak(
  breaks: readonly Break[],
  today: string,
  change: { plan: Break } | { end: true },
): Break[] {
  const past = breaks.filter((b) => b.end < today);
  const current = breaks.find((b) => b.end >= today);
  if ("plan" in change) return [...past, change.plan];
  if (!current || current.start > today) return past;
  return [...past, { start: current.start, end: today }];
}

export function usePlannedBreak() {
  const qc = useQueryClient();
  const apply = async (change: { plan: Break } | { end: true }) => {
    await qc.cancelQueries({ queryKey: streakQuery.queryKey });
    const before = qc.getQueryData<StreakOut>(streakQuery.queryKey);
    qc.setQueryData<StreakOut>(
      streakQuery.queryKey,
      (s) => s && { ...s, breaks: withBreak(s.breaks ?? [], s.today.date, change) },
    );
    return { before };
  };
  const settle = {
    onError: (_e: unknown, _v: unknown, context: { before: StreakOut | undefined } | undefined) => {
      if (context?.before) qc.setQueryData(streakQuery.queryKey, context.before);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: streakQuery.queryKey }),
  };
  const plan = useMutation({
    meta: { failure: "inline" },
    scope: { id: "planned-break" },
    mutationFn: (input: BreakInput) => api.planBreak(input),
    onMutate: (input) => apply({ plan: input }),
    ...settle,
  });
  const end = useMutation({
    meta: { failure: "inline" },
    scope: { id: "planned-break" },
    mutationFn: () => api.endBreak(),
    onMutate: () => apply({ end: true }),
    ...settle,
  });
  return {
    plan: (input: BreakInput, onDone?: () => void) =>
      plan.mutate(input, onDone ? { onSuccess: onDone } : undefined),
    end: () => end.mutate(),
    stopWatching: () => {
      plan.reset();
      end.reset();
    },
    saving: plan.isPending || end.isPending,
    failed: plan.isError || end.isError,
  };
}
