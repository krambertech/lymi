import { lightLevel, lightReference } from "@lymi/design";
import { clsx } from "clsx";
import { Luggage, Plane, TreePalm, X } from "lucide-react";
import { createContext, useContext } from "react";
import { IconButton } from "../components/button";
import { LIGHT_FILL } from "../components/seven-lights";
import { addDays, RestGlyph } from "../components/streak-calendar";
import { inAway, type Look, type Scenario } from "./break-scenario";

export const RUN_FILL = "bg-[color-mix(in_oklab,var(--amber)_16%,var(--plate))]";
export const REST_FILL = "bg-[color-mix(in_oklab,var(--amber)_7%,var(--plate))]";
export type IconChoice = "palm" | "plane" | "luggage" | "none";

export const BreakIconContext = createContext<IconChoice>("palm");

const ICONS = { palm: TreePalm, plane: Plane, luggage: Luggage } as const;

export function BreakIcon({ className }: { className?: string | undefined }) {
  const choice = useContext(BreakIconContext);
  if (choice === "none") return null;
  const Icon = ICONS[choice];
  return <Icon aria-hidden="true" className={clsx("shrink-0 text-amber-mark", className)} />;
}

export function useBreakIcon(): boolean {
  return useContext(BreakIconContext) !== "none";
}

export const AWAY_FILL = "bg-[color-mix(in_oklab,var(--ink)_12%,transparent)]";

export function AwayGlyph({ look }: { look: Look }) {
  if (look === "a") return <RestGlyph />;
  const ring = "size-4.5 shrink-0 rounded-full shadow-[inset_0_0_0_2px_var(--amber)]";
  if (look === "b") {
    return (
      <span aria-hidden="true" className="flex shrink-0 items-center gap-0.5">
        <i className={clsx("block", ring, RUN_FILL)} />
        <i className={clsx("block h-4.5 w-7 rounded-full", AWAY_FILL)} />
        <i className={clsx("block", ring, RUN_FILL)} />
      </span>
    );
  }
  return (
    <span aria-hidden="true" className="flex shrink-0 items-center">
      <i className={clsx("block", ring, RUN_FILL)} />
      <i className="-mx-px block h-0.5 w-5 bg-amber" />
      <i className={clsx("block", ring, RUN_FILL)} />
    </span>
  );
}

export function BreakLights({
  scenario,
  look,
  size = "lg",
}: {
  scenario: Scenario;
  look: Look;
  size?: "sm" | "lg";
}) {
  const dates = Array.from({ length: 7 }, (_, i) => addDays(scenario.today, i - 6));
  const counts = dates.map((d) => scenario.days.get(d)?.attempts ?? 0);
  const reference = lightReference(counts);
  const weekday = new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    timeZone: "UTC",
  });
  const large = size === "lg";
  const label = dates
    .map((d, i) => {
      const day = weekday.format(new Date(`${d}T12:00:00Z`));
      if (inAway(scenario.away, d) && d < scenario.today) return `${day} on a break`;
      return `${day} ${counts[i] || "none"}`;
    })
    .join(", ");
  return (
    <span
      role="img"
      aria-label={`The last 7 days: ${label}.`}
      className={clsx(
        "inline-flex items-end",
        large ? "w-full max-w-71 justify-between gap-1.5 @sm:gap-2.5" : "gap-2",
      )}
    >
      {dates.map((d, i) => {
        const entry = scenario.days.get(d);
        const away = inAway(scenario.away, d) && d <= scenario.today;
        const resting = scenario.rest.has(d);
        const isToday = d === scenario.today;
        const l = lightLevel(counts[i] ?? 0, reference, scenario.goal, entry?.satisfied);
        const glass = large
          ? "aspect-[8/11] w-8 rounded-[6px_6px_8px_8px]"
          : "aspect-[13/18] w-[13px] rounded-[4px_4px_5px_5px]";
        const dashed = clsx(
          "border-dashed border-amber bg-[color-mix(in_oklab,var(--amber)_7%,var(--plate-nested))]",
          large ? "border-2" : "border",
        );
        const kind = away && !entry?.satisfied ? look : resting ? "rest" : "day";
        return (
          <span
            key={d}
            className={clsx("flex min-w-0 flex-col items-center", large ? "gap-2" : "gap-1.5")}
          >
            <i
              className={clsx(
                "relative block max-w-full overflow-hidden",
                glass,
                kind === "day" && "well bg-plate-nested",
                (kind === "rest" || kind === "a") && dashed,
                kind === "b" && AWAY_FILL,
                kind === "c" && "bg-plate-nested opacity-60",
                isToday && l === 0 && kind === "day" && "edge-strong",
              )}
            >
              {kind === "c" && (
                <i className="absolute inset-x-0 top-1/2 block h-0.5 -translate-y-1/2 bg-amber" />
              )}
              {(kind === "day" || kind === "rest") && (
                <i
                  className={clsx(
                    "absolute inset-0 block origin-bottom",
                    l > 0 && "lit",
                    LIGHT_FILL[l === 0 ? 1 : l],
                  )}
                  style={{ scale: `1 ${l / 3}` }}
                />
              )}
            </i>
            <span
              className={clsx(
                "tabular-nums",
                large ? "text-xs" : "text-2xs",
                isToday ? "font-medium text-ink-secondary" : "text-ink-muted",
              )}
            >
              {weekday.format(new Date(`${d}T12:00:00Z`))[0]}
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function WelcomeBackBanner({
  look,
  current,
  onDismiss,
}: {
  look: Look;
  current: number;
  onDismiss: () => void;
}) {
  const icon = useBreakIcon();
  return (
    <div className="enter-fade flex items-center gap-4 rounded-xl bg-plate-nested py-3.5 ps-5 pe-3 @3xl:ps-6">
      {icon ? <BreakIcon className="size-6" /> : <AwayGlyph look={look} />}
      <div className="grid min-w-0 flex-1 gap-0.5">
        <p className="text-md font-medium text-ink">Welcome back</p>
        <p className="text-sm text-ink-secondary">
          Your {current}-day streak carried on through your break.
        </p>
      </div>
      <IconButton label="Dismiss" size="sm" onClick={onDismiss}>
        <X aria-hidden="true" />
      </IconButton>
    </div>
  );
}
