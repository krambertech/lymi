import { useEffect, useEffectEvent, useState } from "react";
import { useReduceMotion } from "../lib/use-reduce-motion";

const DELAY_MS = 350;
const DURATION_MS = 1400;

export function useCountUp(target: number, onLanded?: () => void): number {
  const reduce = useReduceMotion();
  const [value, setValue] = useState(reduce ? target : 0);
  const landed = useEffectEvent(() => onLanded?.());

  useEffect(() => {
    if (reduce) {
      setValue(target);
      return;
    }
    let frame = 0;
    const start = performance.now() + DELAY_MS;
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / DURATION_MS));
      setValue(Math.round(target * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(step);
      else landed();
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, reduce]);

  return value;
}
