import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Check } from "lucide-react";
import { useCallback } from "react";
import { Button } from "../components/button";
import { NavLink } from "../components/nav-link";
import { devApi } from "../dev/dev-api";
import { RECAP_ENTRIES, useRecapEntry } from "./recap-entry";
import { RECAP_NAME } from "./recap-format";
import { RecapStory } from "./recap-story";

export function RecapPrototype({ year }: { year: number }) {
  const navigate = useNavigate();
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const recap = useQuery({
    queryKey: ["dev", "recap", year, zone],
    queryFn: () => devApi.recap(year, zone),
    staleTime: Number.POSITIVE_INFINITY,
    meta: { persist: false },
  });
  const close = useCallback(() => void navigate({ to: "/" }), [navigate]);
  const [entry, setEntry] = useRecapEntry();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone }).format(new Date());

  return (
    <div data-theme="dark" className="fixed inset-0 grid place-items-center bg-canvas text-ink">
      <aside className="absolute start-6 top-6 hidden w-60 gap-2 sm:grid">
        <p className="text-sm text-ink-secondary">How Today offers it</p>
        {[...RECAP_ENTRIES, { value: null, label: "Not on Today" }].map((e) => (
          <Button
            key={e.label}
            size="sm"
            variant={entry === e.value ? "secondary" : "ghost"}
            aria-pressed={entry === e.value}
            className="justify-start"
            onClick={() => setEntry(e.value)}
          >
            <Check aria-hidden="true" className={entry === e.value ? "" : "invisible"} />
            {e.label}
          </Button>
        ))}
        <Button size="sm" className="mt-2" render={<NavLink to="/" />}>
          Open Today
        </Button>
      </aside>
      <div className="relative h-dvh w-full transform-gpu overflow-hidden sm:h-[min(844px,calc(100dvh-3rem))] sm:w-[390px] sm:rounded-[2.75rem] sm:ring-1 sm:ring-edge-strong">
        {recap.data ? (
          recap.data.reviews.total > 0 ? (
            <RecapStory data={recap.data} today={today} onClose={close} />
          ) : (
            <p className="grid h-full place-items-center px-8 text-center text-ink-muted">
              {RECAP_NAME} needs at least one review in {year}.
            </p>
          )
        ) : (
          <p className="grid h-full place-items-center text-ink-muted">
            {recap.isError ? "The recap didn’t load." : "Lighting the lantern…"}
          </p>
        )}
      </div>
    </div>
  );
}
