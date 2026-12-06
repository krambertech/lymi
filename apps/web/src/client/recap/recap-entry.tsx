import { X } from "lucide-react";
import { useState } from "react";
import { Button, IconButton } from "../components/button";
import { Lantern } from "../components/lantern";
import { NavLink } from "../components/nav-link";
import { Go } from "../components/next-steps";
import { RECAP_ENTRY_KEY } from "../lib/storage-keys";
import { RECAP_NAME } from "./recap-format";

export const RECAP_ENTRIES = [
  { value: "banner", label: "Banner above Today" },
  { value: "plate", label: "Card under Review" },
] as const;
export type RecapEntry = (typeof RECAP_ENTRIES)[number]["value"];

function readEntry(): RecapEntry | null {
  if (!import.meta.env.DEV) return null;
  try {
    const value = localStorage.getItem(RECAP_ENTRY_KEY);
    return RECAP_ENTRIES.some((e) => e.value === value) ? (value as RecapEntry) : null;
  } catch {
    return null;
  }
}

export function useRecapEntry(): [RecapEntry | null, (entry: RecapEntry | null) => void] {
  const [entry, setEntry] = useState(readEntry);
  const choose = (next: RecapEntry | null) => {
    try {
      if (next) localStorage.setItem(RECAP_ENTRY_KEY, next);
      else localStorage.removeItem(RECAP_ENTRY_KEY);
    } catch {
      return;
    }
    setEntry(next);
  };
  return [entry, choose];
}

const year = () => new Date().getFullYear();

export function RecapBanner() {
  const [shown, setShown] = useState(true);
  if (!shown) return null;
  return (
    <div className="enter-fade flex items-center gap-2 rounded-xl bg-plate-nested pe-3">
      <NavLink
        to="/design/recap"
        className="group flex min-w-0 flex-1 items-center gap-3 rounded-xl py-3 ps-3 pe-2"
      >
        <Lantern className="-my-3 size-14 shrink-0" progress={1} flicker glow />
        <span className="grid min-w-0 flex-1 gap-0.5">
          <span className="text-md font-medium text-ink">Your {year()}, remembered</span>
          <span className="text-sm text-ink-secondary">A short look back at your year.</span>
        </span>
        <Go>Open</Go>
      </NavLink>
      <IconButton label="Dismiss" size="sm" onClick={() => setShown(false)}>
        <X aria-hidden="true" />
      </IconButton>
    </div>
  );
}

export function RecapPlate() {
  return (
    <section
      aria-labelledby="today-recap"
      className="edge lamplit grid gap-5 rounded-xl bg-plate p-5 @3xl:grid-cols-[1fr_auto] @3xl:items-center @3xl:p-6"
    >
      <div className="flex items-center gap-4">
        <Lantern className="-my-3 -ms-3 size-20 shrink-0" progress={1} flicker glow />
        <div className="grid gap-1">
          <p className="text-sm text-ink-secondary">{RECAP_NAME}</p>
          <h2 id="today-recap" className="text-2xl font-medium tracking-[-0.02em] text-ink">
            Your {year()} in Lymi
          </h2>
          <p className="text-md text-ink-secondary">
            Your cards, your longest streak and your biggest day.
          </p>
        </div>
      </div>
      <Button size="lg" className="w-full @3xl:w-auto" render={<NavLink to="/design/recap" />}>
        See your year
      </Button>
    </section>
  );
}
