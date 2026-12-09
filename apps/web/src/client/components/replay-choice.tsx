import { Trans, useLingui } from "@lingui/react/macro";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MousePointerClick } from "lucide-react";
import { api, type Settings } from "../lib/api";
import { useFreshSettings } from "../lib/fresh-settings";
import { settingsQuery } from "../lib/queries";
import { InlineError } from "./inline-error";
import { Field, FieldContent, FieldDescription, FieldLabel } from "./ui/field";
import { Switch } from "./ui/switch";

/** Session replay on the web, on until the learner turns it off. docs/analytics.md. */
export function ReplayChoice() {
  const { t } = useLingui();
  const qc = useQueryClient();
  const { settings, fresh, unreachable } = useFreshSettings();
  const save = useMutation({
    meta: { failure: "inline" },
    mutationFn: (sessionReplay: boolean) => api.updateSettings({ sessionReplay }),
    onSuccess: (next) => qc.setQueryData<Settings>(settingsQuery.queryKey, next),
  });
  const on = save.isPending ? save.variables : settings.data?.sessionReplay !== false;

  return (
    <div className="grid">
      <div className="edge grid rounded-md bg-plate">
        <Field orientation="horizontal" disabled={!fresh} className="relative gap-3 px-4 py-3.5">
          <span
            className="grid size-9 shrink-0 place-items-center self-center rounded-full bg-plate-nested text-ink-secondary"
            aria-hidden="true"
          >
            <MousePointerClick className="size-4" />
          </span>
          <FieldContent className="gap-0.5">
            <FieldLabel className="text-base text-ink after:absolute after:inset-0 after:content-['']">
              <Trans>Help improve Lymi</Trans>
            </FieldLabel>
            <FieldDescription>
              {on
                ? t`Lets us see how you move through Lymi, so we can find what’s confusing. All text stays hidden.`
                : t`Off. We don’t see how you move through Lymi.`}
            </FieldDescription>
          </FieldContent>
          <Switch
            className="self-center"
            checked={on}
            onCheckedChange={(next) => save.mutate(next)}
          />
        </Field>
      </div>
      {unreachable && (
        <InlineError className="mt-2">
          <Trans>Couldn’t load this setting. Check your connection and try again.</Trans>
        </InlineError>
      )}
      {save.isError && (
        <InlineError className="mt-2">
          <Trans>Couldn’t save the choice. Check your connection and try again.</Trans>
        </InlineError>
      )}
    </div>
  );
}
