import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";
import { devApi } from "../dev/dev-api";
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

  return (
    <div data-theme="dark" className="fixed inset-0 grid place-items-center bg-canvas text-ink">
      <div className="relative h-dvh w-full overflow-hidden sm:h-[min(844px,calc(100dvh-3rem))] sm:w-[390px] sm:rounded-[2.75rem] sm:ring-1 sm:ring-edge-strong">
        {recap.data ? (
          recap.data.reviews.total > 0 ? (
            <RecapStory data={recap.data} onClose={close} />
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
