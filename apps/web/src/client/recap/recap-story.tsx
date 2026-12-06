import type { YearRecapOut } from "@lymi/core";
import { endEmbers } from "@lymi/design";
import { clsx } from "clsx";
import { AnimatePresence, motion } from "motion/react";
import { type PointerEvent, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { Lantern } from "../components/lantern";
import { Embers, LanternLight } from "../components/lantern-light";
import { useReduceMotion } from "../lib/use-reduce-motion";
import { useShortcut } from "../lib/use-shortcut";
import { formatNumber, RECAP_NAME } from "./recap-format";
import { slidesFor } from "./recap-slides";

const SLIDE_MS = 7000;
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
    <div className="absolute inset-x-3.5 top-3.5 z-20 flex gap-1" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <span
          key={`bar-${i + 1}`}
          className="h-[3px] flex-1 overflow-hidden rounded-full bg-ink/20"
        >
          <i
            ref={i === index ? fill : undefined}
            className="block h-full origin-left bg-ink rtl:origin-right"
            style={{ transform: `scaleX(${i < index ? 1 : 0})` }}
          />
        </span>
      ))}
    </div>
  );
}

export function RecapStory({ data, onClose }: { data: YearRecapOut; onClose: () => void }) {
  const reduce = useReduceMotion();
  const [index, setIndex] = useState(0);
  const [pausedBy, setPausedBy] = useState<"hold" | "key" | null>(null);
  const [fed, setFed] = useState(0);
  const held = useRef<{ timer: number; holding: boolean } | null>(null);

  const slides = useMemo(
    () => slidesFor(data, { share: () => shareYear(data), close: onClose }),
    [data, onClose],
  );
  const slide = slides[index] ?? slides[0];
  const last = index === slides.length - 1;

  const go = (by: number) => setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + by)));
  const land = () => setFed((n) => n + 1);

  useEffect(() => {
    if (!slide || slide.counts) return;
    const timer = window.setTimeout(() => setFed((n) => n + 1), 800);
    return () => window.clearTimeout(timer);
  }, [slide]);

  useShortcut({ key: "ArrowRight" }, () => go(1));
  useShortcut({ key: "ArrowLeft" }, () => go(-1));
  useShortcut({ key: " " }, () => setPausedBy((p) => (p === "key" ? null : "key")));
  useShortcut({ key: "Escape" }, onClose);

  const down = () => {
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
    if ((e.target as HTMLElement).closest("button")) return;
    const box = e.currentTarget.getBoundingClientRect();
    const fromStart = document.dir === "rtl" ? box.right - e.clientX : e.clientX - box.left;
    go(fromStart < box.width / 3 ? -1 : 1);
  };

  if (!slide) return null;
  const embers = !reduce && fed > 0 ? endEmbers(slide.id === "end" ? 14 : LAND_EMBERS) : [];

  return (
    <section
      aria-label={`${RECAP_NAME}: your ${data.year}`}
      className="relative isolate h-full w-full overflow-hidden bg-canvas text-ink select-none"
    >
      <Progress
        count={slides.length}
        index={index}
        paused={pausedBy !== null || last}
        onEnd={() => go(1)}
      />
      {pausedBy === "key" && (
        <p className="absolute start-3.5 top-7 z-20 text-xs text-ink-muted">Paused</p>
      )}
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute end-3 top-6 z-20 grid size-9 place-items-center rounded-full text-ink-muted"
      >
        ✕
      </button>

      <motion.div
        className="absolute start-1/2 top-16 z-10 size-16 -translate-x-1/2 rtl:translate-x-1/2"
        animate={{ opacity: slide.ownLantern ? 0 : 1 }}
        transition={{ duration: 0.4 }}
      >
        <div className="relative isolate size-full">
          <LanternLight poolAt={0}>
            <Lantern className="size-full" progress={1} from="out" fed={fed} flicker glow />
          </LanternLight>
          <Embers key={fed} embers={embers} at={0} />
        </div>
      </motion.div>

      <div
        className="absolute inset-0"
        onPointerDown={down}
        onPointerUp={up}
        onPointerCancel={() => {
          if (held.current) window.clearTimeout(held.current.timer);
          held.current = null;
          setPausedBy((p) => (p === "hold" ? null : p));
        }}
      >
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={slide.id}
            className={clsx(
              "absolute inset-0 flex flex-col items-center justify-center px-6 pb-7 text-center",
              slide.ownLantern ? "pt-14" : "pt-36",
            )}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={reduce ? { opacity: 1 } : { opacity: 0 }}
            transition={{ duration: 0.25 }}
          >
            {slide.render(land)}
          </motion.div>
        </AnimatePresence>
      </div>

      <p className="sr-only" aria-live="polite">
        {`Slide ${index + 1} of ${slides.length}`}
      </p>
    </section>
  );
}
