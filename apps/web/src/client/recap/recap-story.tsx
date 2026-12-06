import type { YearRecapOut } from "@lymi/core";
import { endEmbers } from "@lymi/design";
import { clsx } from "clsx";
import { X } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { type PointerEvent, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Button, IconButton } from "../components/button";
import { Lantern } from "../components/lantern";
import { Embers, LanternLight, RoomLight } from "../components/lantern-light";
import { useReduceMotion } from "../lib/use-reduce-motion";
import { useShortcut } from "../lib/use-shortcut";
import { formatNumber, RECAP_NAME } from "./recap-format";
import { slidesFor } from "./recap-slides";

const SLIDE_MS = 8000;
const HOLD_MS = 220;
const MAX_FRAME_MS = 100;
const LAND_EMBERS = 6;

function shareYear(data: YearRecapOut) {
  const text = `My ${data.year} in Lymi: ${formatNumber(data.reviews.total)} reviews, ${formatNumber(data.learned.known)} cards Known.`;
  if (navigator.share) void navigator.share({ title: RECAP_NAME, text }).catch(() => undefined);
  else void navigator.clipboard?.writeText(text).catch(() => undefined);
}

function Progress({
  count,
  index,
  paused,
  onEnd,
}: {
  count: number;
  index: number;
  paused: boolean;
  onEnd: () => void;
}) {
  const fill = useRef<HTMLElement>(null);
  const elapsed = useRef(0);
  const ended = useEffectEvent(onEnd);

  useEffect(() => {
    elapsed.current = 0;
    if (fill.current) fill.current.style.transform = "scaleX(0)";
  }, [index]);

  useEffect(() => {
    if (paused) return;
    let frame = 0;
    let last = performance.now();
    const step = (now: number) => {
      elapsed.current += Math.min(MAX_FRAME_MS, now - last);
      last = now;
      const p = Math.min(1, elapsed.current / SLIDE_MS);
      if (fill.current) fill.current.style.transform = `scaleX(${p})`;
      if (p < 1) frame = requestAnimationFrame(step);
      else ended();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [paused, index]);

  return (
    <div className="flex flex-1 gap-1" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span key={`bar-${i + 1}`} className="well h-1 flex-1 overflow-hidden rounded-full">
          <i
            ref={i === index ? fill : undefined}
            className="block h-full origin-left rounded-full bg-ink rtl:origin-right"
            style={{ transform: `scaleX(${i < index ? 1 : 0})` }}
          />
        </span>
      ))}
    </div>
  );
}

export function RecapStory({
  data,
  today,
  onClose,
}: {
  data: YearRecapOut;
  today: string;
  onClose: () => void;
}) {
  const reduce = useReduceMotion();
  const [index, setIndex] = useState(0);
  const [pausedBy, setPausedBy] = useState<"hold" | "key" | null>(null);
  const [fed, setFed] = useState(0);
  const held = useRef<{ timer: number; holding: boolean } | null>(null);
  const lanternPlace = useRef<HTMLDivElement>(null);

  const slides = useMemo(() => slidesFor(data, today), [data, today]);
  const slide = slides[index] ?? slides[0];
  const last = index === slides.length - 1;

  const go = (by: number) => setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + by)));
  const land = () => setFed((n) => n + 1);

  useEffect(() => {
    if (!slide || slide.counts) return;
    const timer = window.setTimeout(() => setFed((n) => n + 1), 600);
    return () => window.clearTimeout(timer);
  }, [slide]);

  useShortcut({ key: "ArrowRight" }, () => go(1));
  useShortcut({ key: "ArrowLeft" }, () => go(-1));
  useShortcut({ key: " " }, () => setPausedBy((p) => (p === "key" ? null : "key")));
  useShortcut({ key: "Escape" }, onClose);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    const timer = window.setTimeout(() => {
      if (held.current) held.current.holding = true;
      setPausedBy((p) => p ?? "hold");
    }, HOLD_MS);
    held.current = { timer, holding: false };
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const h = held.current;
    held.current = null;
    if (!h) return;
    window.clearTimeout(h.timer);
    if (h.holding) {
      setPausedBy((p) => (p === "hold" ? null : p));
      return;
    }
    const box = e.currentTarget.getBoundingClientRect();
    const fromStart = document.dir === "rtl" ? box.right - e.clientX : e.clientX - box.left;
    go(fromStart < box.width / 3 ? -1 : 1);
  };
  const cancel = () => {
    if (held.current) window.clearTimeout(held.current.timer);
    held.current = null;
    setPausedBy((p) => (p === "hold" ? null : p));
  };

  if (!slide) return null;
  const embers = !reduce && fed > 0 ? endEmbers(LAND_EMBERS) : [];

  return (
    <section
      aria-label={`${RECAP_NAME}: your ${data.year}`}
      className="relative isolate flex h-full w-full flex-col overflow-hidden bg-canvas text-ink select-none"
    >
      <RoomLight anchor={lanternPlace} dim={slide.ownLantern} />

      <header className="relative z-20 flex items-center gap-3 ps-5 pe-3 pt-3">
        <Progress
          count={slides.length}
          index={index}
          paused={pausedBy !== null || last}
          onEnd={() => go(1)}
        />
        <IconButton label="Close" variant="ghost" size="sm" onClick={onClose}>
          <X aria-hidden="true" />
        </IconButton>
      </header>
      <p className="relative z-20 h-5 px-5 text-sm text-ink-muted" aria-live="polite">
        {pausedBy === "key" ? "Paused" : ""}
        <span className="sr-only">{`Slide ${index + 1} of ${slides.length}`}</span>
      </p>

      <motion.div
        ref={lanternPlace}
        className="relative mx-auto size-24 shrink-0"
        animate={{ opacity: slide.ownLantern ? 0 : 1 }}
        transition={{ duration: 0.3 }}
      >
        <div className="relative isolate size-full">
          <LanternLight dim={slide.ownLantern}>
            <Lantern className="size-full" progress={1} from="out" fed={fed} flicker glow />
          </LanternLight>
          <Embers key={fed} embers={embers} at={0} />
        </div>
      </motion.div>

      <div
        className="relative min-h-0 flex-1"
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={cancel}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={slide.id}
            className={clsx(
              "absolute inset-0 flex flex-col items-center overflow-y-auto px-6 text-center",
              slide.ownLantern
                ? "-mt-24 justify-center pb-4"
                : slide.center
                  ? "justify-center pb-24"
                  : "pt-4 pb-4",
            )}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduce ? { opacity: 1 } : { opacity: 0, transition: { duration: 0.14 } }}
            transition={{ duration: 0.2 }}
          >
            {slide.render(land)}
          </motion.div>
        </AnimatePresence>
      </div>

      <footer className="relative z-20 grid gap-2 px-5 pt-2 pb-5">
        {last ? (
          <>
            <Button variant="primary" size="xl" className="w-full" onClick={() => shareYear(data)}>
              Share your year
            </Button>
            <Button variant="ghost" size="lg" className="w-full" onClick={onClose}>
              Done
            </Button>
          </>
        ) : (
          <Button size="xl" className="w-full" onClick={() => go(1)}>
            Next
          </Button>
        )}
      </footer>
    </section>
  );
}
