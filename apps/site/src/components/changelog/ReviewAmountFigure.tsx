import { Trans } from "@lingui/react/macro";
import { clsx } from "clsx";

const GOAL = 25;

const LEVELS = [
  { name: <Trans context="recall level">Fewer reviews</Trans>, perDay: 17 },
  { name: <Trans context="recall level">Balanced</Trans>, perDay: 22, chosen: true },
  { name: <Trans context="recall level">Remember more</Trans>, perDay: 34 },
];

export function ReviewAmountFigure() {
  return (
    <div aria-hidden="true" className="mx-auto max-w-[400px] rounded-xl bg-sheet p-5 edge-strong">
      <p className="text-lg font-medium text-ink">
        <Trans>How much to review</Trans>
      </p>
      <div className="mt-4 grid gap-2">
        {LEVELS.map(({ name, perDay, chosen }) => (
          <span
            key={perDay}
            className={clsx(
              "flex min-h-14 items-center gap-3 rounded-md bg-plate px-3.5",
              chosen ? "edge-strong" : "edge",
            )}
          >
            <span className="grid size-5 shrink-0 place-items-center rounded-full edge-strong">
              {chosen && <span className="size-2.5 rounded-full bg-ink" />}
            </span>
            <span className="flex-1 text-base font-medium text-ink">{name}</span>
            <span className="text-sm text-ink-secondary tabular-nums">
              <Trans>About {perDay} a day</Trans>
            </span>
          </span>
        ))}
      </div>
      <p className="mt-3 text-sm text-pretty text-ink-secondary">
        <Trans>You’ll remember about 90% of cards. Within your daily goal of {GOAL}.</Trans>
      </p>
    </div>
  );
}
