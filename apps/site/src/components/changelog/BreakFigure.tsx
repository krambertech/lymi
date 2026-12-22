import { Trans, useLingui } from "@lingui/react/macro";
import { clsx } from "clsx";
import { TreePalm } from "lucide-react";

const DAY = 86_400_000;
const END = Date.UTC(2026, 11, 31);

function useUntil() {
  const { i18n } = useLingui();
  return new Intl.DateTimeFormat(i18n.locale, {
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(END));
}

function Palm({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 160 200"
      aria-hidden="true"
      className={clsx(
        "[--frond:oklch(0.6_0.13_152)] [--frond-back:oklch(0.48_0.11_156)] [--trunk:oklch(0.66_0.09_62)] [--trunk-ring:oklch(0.55_0.08_58)]",
        "in-data-[theme=dark]:[--frond:oklch(0.72_0.13_152)] in-data-[theme=dark]:[--frond-back:oklch(0.58_0.11_156)] in-data-[theme=dark]:[--trunk:oklch(0.62_0.08_62)] in-data-[theme=dark]:[--trunk-ring:oklch(0.5_0.07_58)]",
        className,
      )}
    >
      <path d="M62 198C64 150 74 102 92 62l10 3C86 104 78 150 76 198Z" fill="var(--trunk)" />
      {[178, 158, 138, 118, 99, 82].map((y, index) => (
        <path
          key={y}
          d={`M${63 + index * 3.6} ${y}q7 -3 14 1`}
          stroke="var(--trunk-ring)"
          strokeWidth="2.5"
          strokeLinecap="round"
          fill="none"
        />
      ))}
      <path d="M97 60C76 44 46 46 24 66c24-10 48-10 72-2Z" fill="var(--frond-back)" />
      <path d="M98 58C112 34 138 26 156 34c-22 2-40 12-54 28Z" fill="var(--frond-back)" />
      <path d="M96 62C70 62 46 80 38 108c14-20 34-34 60-42Z" fill="var(--frond)" />
      <path d="M99 62c26-6 50 6 58 34-14-16-34-26-58-30Z" fill="var(--frond)" />
      <path d="M97 58C88 32 66 16 40 18c24 8 42 22 54 44Z" fill="var(--frond)" />
      <path d="M100 60c4-26 22-46 46-52-18 12-32 30-42 54Z" fill="var(--frond)" />
      <circle cx="93" cy="68" r="6" fill="var(--trunk-ring)" />
      <circle cx="103" cy="69" r="5.5" fill="var(--trunk-ring)" />
    </svg>
  );
}

function Flame() {
  return (
    <svg viewBox="0 0 24 32" className="h-9 w-7" aria-hidden="true">
      <path d="M12 1C7 9 2 14 2 21a10 10 0 0 0 20 0c0-7-5-12-10-20Z" fill="var(--amber)" />
      <path
        d="M12 15c-2.5 3.5-5 5.5-5 8.5a5 5 0 0 0 10 0c0-3-2.5-5-5-8.5Z"
        fill="var(--lantern-flame)"
      />
    </svg>
  );
}

type Day = "lit" | "away" | "today" | "planned" | "later";

const WEEKS: Day[][] = [
  ["lit", "lit", "lit", "lit", "lit", "lit", "lit"],
  ["lit", "away", "away", "away", "away", "away", "away"],
  ["away", "today", "planned", "planned", "later", "later", "later"],
];

const BAND: Partial<Record<Day, string>> = {
  lit: "bg-[color-mix(in_oklab,var(--amber)_16%,var(--plate))]",
  away: "bg-[color-mix(in_oklab,var(--amber)_16%,var(--plate))]",
  today: "bg-[color-mix(in_oklab,var(--amber)_16%,var(--plate))]",
  planned: "bg-plate-nested",
};

function Weeks() {
  const { i18n } = useLingui();
  const monday = Date.UTC(2026, 11, 14);
  const weekdays = Array.from({ length: 7 }, (_, day) =>
    new Intl.DateTimeFormat(i18n.locale, { weekday: "narrow", timeZone: "UTC" }).format(
      new Date(monday + day * DAY),
    ),
  );
  return (
    <div className="grid grid-cols-7 gap-y-2 text-center">
      {weekdays.map((name, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- narrow weekday names repeat, so the index is the identity
        <span key={index} className="pb-1 text-xs text-ink-muted">
          {name}
        </span>
      ))}
      {WEEKS.flatMap((week, row) =>
        week.map((day, column) => {
          const band = BAND[day];
          const before = week[column - 1];
          const after = week[column + 1];
          const joinsBefore = !!band && !!before && BAND[before] === band;
          const joinsAfter = !!band && !!after && BAND[after] === band;
          return (
            <span
              // oxlint-disable-next-line react/no-array-index-key -- a fixed drawing, so the place is the identity
              key={`${row}-${column}`}
              className="relative flex h-10 items-center justify-center"
            >
              {band && (
                <span
                  className={clsx(
                    "absolute inset-y-1",
                    band,
                    joinsBefore ? "-start-px" : "start-1 rounded-s-full",
                    joinsAfter ? "-end-px" : "end-1 rounded-e-full",
                  )}
                />
              )}
              <span
                className={clsx(
                  "relative grid size-8 place-items-center rounded-full",
                  day === "lit" && "border-2 border-amber bg-plate",
                  day === "away" && "border-2 border-dashed border-amber bg-plate text-amber-mark",
                  day === "today" && "border-2 border-amber bg-amber text-amber-ink",
                  day === "planned" && "border-2 border-dashed border-ink-muted/45 text-ink-muted",
                  day === "later" && "border border-dashed border-edge-strong",
                )}
              >
                {(day === "away" || day === "today" || day === "planned") && (
                  <TreePalm className="size-4" strokeWidth={2.25} />
                )}
              </span>
            </span>
          );
        }),
      )}
    </div>
  );
}

export function BreakFigure() {
  const until = useUntil();
  return (
    <div aria-hidden="true" className="relative mx-auto h-[372px] w-[440px]">
      <span className="absolute end-[30px] top-[18px] size-20 rounded-full bg-amber-soft" />
      <span className="absolute end-[44px] top-[32px] size-[52px] rounded-full bg-amber" />
      <div className="absolute start-0 bottom-0 w-[310px] rounded-xl bg-plate p-5 edge">
        <div className="flex items-end gap-3">
          <Flame />
          <span className="text-5xl leading-none font-medium tracking-[-0.03em] text-ink">30</span>
          <span className="pb-1 text-base text-ink-secondary">
            <Trans>days in a row</Trans>
          </span>
        </div>
        <p className="mt-2 flex items-center gap-1.5 text-sm text-ink-secondary">
          <TreePalm className="size-4 shrink-0 text-amber-mark" />
          <Trans>On a break until {until}.</Trans>
        </p>
        <div className="mt-4">
          <Weeks />
        </div>
      </div>
      <Palm className="absolute -end-6 bottom-0 h-[330px] w-[264px] -scale-x-100" />
    </div>
  );
}
