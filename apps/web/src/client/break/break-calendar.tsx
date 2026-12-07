import { clsx } from "clsx";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "../components/button";
import { addDays, addMonths, RestGlyph } from "../components/streak-calendar";
import { AWAY_FILL, AwayGlyph, REST_FILL, RUN_FILL } from "./break-marks";
import { type Away, inAway, type Look, MAX_BREAK_DAYS, type Scenario } from "./break-scenario";

const asDate = (date: string) => new Date(`${date}T12:00:00Z`);
const REST_EDGE = "border-y-2 border-dashed border-amber";

export interface Picking {
  start: string | null;
  end: string | null;
  onPick: (date: string) => void;
}

interface Props {
  scenario: Scenario;
  look: Look;
  month: string;
  onMonth: (month: string) => void;
  shown: Away | null;
  picking?: Picking | undefined;
}

export function BreakCalendar({ scenario, look, month, onMonth, shown, picking }: Props) {
  const { today, days, rest } = scenario;
  const first = `${month}-01`;
  const lead = (asDate(first).getUTCDay() + 6) % 7;
  const length = new Date(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0),
  ).getUTCDate();
  const cells: { key: string; date: string | null }[] = [
    ...Array.from({ length: lead }, (_, n) => ({ key: `lead-${n}`, date: null })),
    ...Array.from({ length }, (_, n) => {
      const date = addDays(first, n);
      return { key: date, date };
    }),
  ];
  while (cells.length % 7) cells.push({ key: `trail-${cells.length}`, date: null });
  const rows = Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7));
  const title = new Intl.DateTimeFormat("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(asDate(first));
  const heads = [
    ["mon", "M"],
    ["tue", "T"],
    ["wed", "W"],
    ["thu", "T"],
    ["fri", "F"],
    ["sat", "S"],
    ["sun", "S"],
  ] as const;

  const away = (date: string | null | undefined) => !!date && inAway(shown, date);
  const kept = (date: string | null | undefined) =>
    !!date &&
    date < today &&
    (!!days.get(date)?.satisfied || rest.has(date) || (away(date) && look !== "b"));
  const latest = picking?.start ? addDays(picking.start, MAX_BREAK_DAYS - 1) : null;
  const awayInMonth = !!shown && shown.start.slice(0, 7) <= month && shown.end.slice(0, 7) >= month;
  const restInMonth = [...rest].some((d) => d.startsWith(month));

  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-medium text-ink" aria-live="polite">
          {title}
        </h3>
        <div className="-my-1.5 -me-3 flex items-center gap-0.5">
          <IconButton
            label="Previous month"
            size="sm"
            onClick={() => onMonth(addMonths(month, -1))}
          >
            <ChevronLeft aria-hidden="true" />
          </IconButton>
          <IconButton label="Next month" size="sm" onClick={() => onMonth(addMonths(month, 1))}>
            <ChevronRight aria-hidden="true" />
          </IconButton>
        </div>
      </div>

      <table key={month} className="enter-fade w-full table-fixed border-collapse">
        <caption className="sr-only">{title}</caption>
        <thead>
          <tr>
            {heads.map(([key, h]) => (
              <th
                key={key}
                scope="col"
                className="pb-1.5 text-center text-xs font-medium text-ink-muted"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row[0]?.key}>
              {row.map(({ key, date }, i) => {
                const week = row.map((c) => c.date);
                if (!date) return <td key={key} className="h-10" />;
                const entry = days.get(date);
                const on = !!entry?.satisfied && date < today;
                const isToday = date === today;
                const future = date > today;
                const resting = rest.has(date);
                const isAway = away(date);
                const prev = week[i - 1];
                const next = week[i + 1];
                const pickable =
                  !!picking && date >= today && (!latest || !picking.start || date <= latest);
                const breakCell = isAway;
                const joinsBefore =
                  (kept(date) || breakCell) && (kept(prev) || (away(prev) && isAway));
                const joinsAfter =
                  (kept(date) || breakCell) && (kept(next) || (away(next) && isAway));
                const awayStart = isAway && !away(prev);
                const awayEnd = isAway && !away(next);

                const mark = breakCell ? (
                  <BreakBand
                    look={look}
                    future={future}
                    joinsBefore={look === "b" ? !awayStart : joinsBefore}
                    joinsAfter={look === "b" ? !awayEnd : joinsAfter}
                  />
                ) : resting ? (
                  <i
                    aria-hidden="true"
                    className={clsx(
                      "absolute top-1/2 block h-8 -translate-y-1/2",
                      REST_FILL,
                      REST_EDGE,
                      joinsBefore
                        ? "-start-px"
                        : "start-[calc(50%-1rem)] rounded-s-full border-s-2",
                      joinsAfter ? "-end-px" : "end-[calc(50%-1rem)] rounded-e-full border-e-2",
                    )}
                  />
                ) : (
                  <>
                    {joinsBefore && (
                      <HalfBand side="start" look={look} other={prev} away={away} rest={rest} />
                    )}
                    {joinsAfter && (
                      <HalfBand side="end" look={look} other={next} away={away} rest={rest} />
                    )}
                  </>
                );

                const label = `${new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(asDate(date))}${isAway ? ", on a break" : ""}${resting ? ", rest day" : ""}`;
                const content = (
                  <>
                    {mark}
                    {on && (
                      <i
                        aria-hidden="true"
                        className={clsx(
                          "absolute top-1/2 left-1/2 block size-8 -translate-1/2 rounded-full shadow-[inset_0_0_0_2px_var(--amber)]",
                          RUN_FILL,
                        )}
                      />
                    )}
                    {picking && (date === picking.start || date === picking.end) && (
                      <i
                        aria-hidden="true"
                        className="absolute top-1/2 left-1/2 block size-8 -translate-1/2 rounded-full bg-plate shadow-[inset_0_0_0_2px_var(--amber)]"
                      />
                    )}
                    {isToday && !on && (
                      <i
                        aria-hidden="true"
                        className="absolute top-1/2 left-1/2 block size-8 -translate-1/2 rounded-full edge-strong"
                      />
                    )}
                    {future && !isAway && (
                      <i
                        aria-hidden="true"
                        className="absolute top-1/2 left-1/2 block size-8 -translate-1/2 rounded-full border border-dashed border-edge-strong"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      className={clsx(
                        "relative text-sm tabular-nums",
                        on ? "font-medium text-ink" : "text-ink-muted",
                        isToday && "font-semibold text-ink",
                        picking && !pickable && "opacity-40",
                        isAway && look === "c" && !on && "rounded-sm bg-plate px-1",
                      )}
                    >
                      {asDate(date).getUTCDate()}
                    </span>
                  </>
                );
                return (
                  <td key={date} className="relative h-10 p-0 text-center">
                    {picking ? (
                      <button
                        type="button"
                        aria-label={label}
                        aria-pressed={date === picking.start || date === picking.end}
                        aria-disabled={!pickable || undefined}
                        onClick={() => pickable && picking.onPick(date)}
                        className="relative grid h-10 w-full place-items-center rounded-full outline-offset-[-2px]"
                      >
                        {content}
                      </button>
                    ) : (
                      <>
                        {content}
                        <span className="sr-only">{label}</span>
                      </>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {look === "a" && awayInMonth && restInMonth && !picking && (
        <p className="flex items-center gap-3 pt-1 text-sm text-ink-secondary">
          <RestGlyph />A rest day or a break keeps your streak going.
        </p>
      )}
      {awayInMonth && shown && !picking && !(look === "a" && restInMonth) && (
        <p className="flex items-center gap-3 pt-1 text-sm text-ink-secondary">
          <AwayGlyph look={look} />
          A break keeps your streak while you’re away.
        </p>
      )}
      {restInMonth && !picking && !(look === "a" && awayInMonth) && (
        <p className="flex items-center gap-3 pt-1 text-sm text-ink-secondary">
          <RestGlyph />A rest day keeps the streak through one missed day a week.
        </p>
      )}
    </div>
  );
}

function HalfBand({
  side,
  look,
  other,
  away,
  rest,
}: {
  side: "start" | "end";
  look: Look;
  other: string | null | undefined;
  away: (d: string | null | undefined) => boolean;
  rest: Set<string>;
}) {
  const towardAway = away(other) && look !== "b";
  const towardRest = !!other && rest.has(other);
  const position = side === "start" ? "-start-px end-1/2" : "start-1/2 -end-px";
  if (towardAway && look === "c") {
    return (
      <i
        aria-hidden="true"
        className={clsx("absolute top-1/2 block h-0.5 -translate-y-1/2 bg-amber", position)}
      />
    );
  }
  return (
    <i
      aria-hidden="true"
      className={clsx(
        "absolute top-1/2 block h-8 -translate-y-1/2",
        position,
        towardRest || towardAway ? `${REST_FILL} ${REST_EDGE}` : RUN_FILL,
      )}
    />
  );
}

function BreakBand({
  look,
  future,
  joinsBefore,
  joinsAfter,
}: {
  look: Look;
  future: boolean;
  joinsBefore: boolean;
  joinsAfter: boolean;
}) {
  if (look === "c") {
    return (
      <i
        aria-hidden="true"
        className={clsx(
          "absolute top-1/2 block -translate-y-1/2",
          future ? "h-0 border-t-2 border-dashed border-amber" : "h-0.5 bg-amber",
          joinsBefore ? "-start-px" : "start-1/2",
          joinsAfter ? "-end-px" : "end-1/2",
        )}
      />
    );
  }
  if (look === "b") {
    return (
      <i
        aria-hidden="true"
        className={clsx(
          "absolute top-1/2 block h-8 -translate-y-1/2",
          AWAY_FILL,
          joinsBefore ? "start-0" : "start-[calc(50%-1rem)] rounded-s-full",
          joinsAfter ? "end-0" : "end-[calc(50%-1rem)] rounded-e-full",
        )}
      />
    );
  }
  return (
    <i
      aria-hidden="true"
      className={clsx(
        "absolute top-1/2 block h-8 -translate-y-1/2",
        REST_FILL,
        REST_EDGE,
        joinsBefore ? "-start-px" : "start-[calc(50%-1rem)] rounded-s-full border-s-2",
        joinsAfter ? "-end-px" : "end-[calc(50%-1rem)] rounded-e-full border-e-2",
      )}
    />
  );
}
