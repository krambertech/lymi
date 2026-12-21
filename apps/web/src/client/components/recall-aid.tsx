import type { MessageDescriptor } from "@lingui/core";
import { msg } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import type { ReviewAid } from "@lymi/core";
import { EASE_OUT } from "@lymi/design";
import { clsx } from "clsx";
import type { LucideIcon } from "lucide-react";
import { motion } from "motion/react";
import { type MouseEvent, useState } from "react";
import type { Card, CardImage } from "../lib/api";
import { useReduceMotion } from "../lib/use-reduce-motion";
import { Button } from "./button";
import { CardPicture } from "./card-picture";
import { HintIcon } from "./hint-icon";
import { FieldText } from "./notation";

/**
 * One step of help before the reveal. Steps come in the order review offers them, so a later
 * aid, such as the term's first letters, is one more entry after the hint, taken with the same control and key.
 */
export interface AidStep {
  aid: ReviewAid;
  text: string | null;
  image: CardImage | null;
}

/**
 * How each step is offered before the reveal and after it, what a screen reader hears before its
 * text, and its icon.
 */
const STEPS: Record<
  ReviewAid,
  { take: MessageDescriptor; show: MessageDescriptor; name: MessageDescriptor; icon: LucideIcon }
> = {
  hint: {
    take: msg`Peek at your hint`,
    show: msg`Show hint`,
    name: msg`Hint:`,
    icon: HintIcon,
  },
};

/** The key that takes the next step, matched by its place so every keyboard layout reaches it. */
export const AID_KEY = { code: "KeyH", label: "H" } as const;

export function aidSteps(card: Pick<Card, "hint" | "hintImage">): AidStep[] {
  const image = card.hintImage ?? null;
  return card.hint || image ? [{ aid: "hint", text: card.hint || null, image }] : [];
}

export const aidSpoken = (step: AidStep | undefined): string | undefined =>
  step ? (step.text ?? step.image?.description ?? undefined) : undefined;

function useLabel(step: AidStep, verb: "take" | "show") {
  const { i18n } = useLingui();
  const words = STEPS[step.aid];
  return { label: i18n._(words[verb]), Icon: words.icon };
}

/** The aid a grade records: the furthest step taken. */
export const aidTaken = (steps: readonly AidStep[], taken: number): ReviewAid | undefined =>
  steps[Math.min(taken, steps.length) - 1]?.aid;

interface NextProps {
  steps: readonly AidStep[];
  taken: number;
  onTake: (event: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * The quiet control at the foot of an unrevealed card that takes the next step, as quiet as Show
 * hint, since recall comes first; the card stacks it over its reveal button, so a tap on it never
 * turns the card. Once every step is taken it stays as an invisible, inert placeholder, so the cue
 * keeps its room and glides rather than jumps.
 */
export function RecallAidNext({ steps, taken, onTake }: NextProps) {
  const spent = taken >= steps.length;
  const step = steps[Math.min(taken, steps.length - 1)];
  if (!step) return null;
  return <NextPill step={step} spent={spent} onTake={onTake} />;
}

function NextPill({
  step,
  spent,
  onTake,
}: {
  step: AidStep;
  spent: boolean;
  onTake: NextProps["onTake"];
}) {
  const { label, Icon } = useLabel(step, "take");
  return (
    <div
      className={clsx("flex justify-center pt-3", spent && "invisible")}
      inert={spent}
      aria-hidden={spent || undefined}
    >
      {/* Wider than it looks, so a tap that just misses it peeks rather than reveals. */}
      <Button
        variant="ghost"
        size="sm"
        kbd={AID_KEY.label}
        data-aid=""
        className="before:-inset-x-3!"
        onClick={onTake}
      >
        <Icon data-icon="inline-start" aria-hidden="true" />
        {label}
      </Button>
    </div>
  );
}

interface ShowProps {
  steps: readonly AidStep[];
  /** Arrive with the answer's lines. Off after a key, which never animates the interface. */
  animate: boolean;
  onShow: (event: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * After a reveal without a peek, the quiet control in the aid's own place under the cue that shows
 * it. Seeing it once the answer is out is not help with recall, so it records nothing. It cannot be
 * pressed until it has arrived, so the tap that revealed the card, doubled, never lands on it.
 */
export function RecallAidShow({ steps, animate, onShow }: ShowProps) {
  const step = steps[0];
  if (!step) return null;
  return <ShowPill step={step} animate={animate} onShow={onShow} />;
}

function ShowPill({ step, animate, onShow }: { step: AidStep } & Omit<ShowProps, "steps">) {
  const reduce = useReduceMotion();
  const [ready, setReady] = useState(!animate);
  const { label, Icon } = useLabel(step, "show");
  return (
    <motion.div
      className={clsx("flex", !ready && "pointer-events-none")}
      inert={!ready}
      initial={animate ? (reduce ? { opacity: 0 } : { opacity: 0, y: 10 }) : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0.2 : 0.26, delay: 0.12, ease: EASE_OUT }}
      onAnimationComplete={() => setReady(true)}
    >
      {/* Pulled to the start edge, so its life buoy stands where the hint's will. */}
      <Button
        variant="ghost"
        size="sm"
        kbd={AID_KEY.label}
        data-aid=""
        className="-ms-2.5"
        onClick={onShow}
      >
        <Icon data-icon="inline-start" aria-hidden="true" />
        {label}
      </Button>
    </motion.div>
  );
}

interface ShownProps {
  steps: readonly AidStep[];
  taken: number;
  /** Focus in as it arrives. Off after a key, which never animates the interface. */
  animate: boolean;
}

/**
 * What the steps taken so far show under the cue, each arriving in focus from a slight blur with
 * a 4 px rise. Under reduced motion it only fades in.
 */
export function RecallAidShown({ steps, taken, animate }: ShownProps) {
  const reduce = useReduceMotion();
  const arrive = !animate
    ? false
    : reduce
      ? { opacity: 0 }
      : { opacity: 0, y: 4, filter: "blur(4px)" };
  return (
    // 5 px centres the first line in Show hint's 32 px, so the hint lands where the control stood.
    <div className="grid gap-2 pt-[5px]">
      {steps.slice(0, taken).map((step) => (
        // Blur settles to `none` rather than `blur(0)`, which Safari rasterises soft.
        <motion.div
          key={step.aid}
          initial={arrive}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)", transitionEnd: { filter: "none" } }}
          transition={{ duration: reduce ? 0.2 : 0.36, ease: EASE_OUT }}
        >
          <AidLine step={step} />
        </motion.div>
      ))}
    </div>
  );
}

/** One aid: its icon, what it says, and its picture under the words. Who wrote it is the card page's to say, not review's. */
function AidLine({ step }: { step: AidStep }) {
  const { i18n } = useLingui();
  const { name, icon: Icon } = STEPS[step.aid];
  const icon = <Icon className="mt-[3px] size-4 shrink-0 text-ink-muted" aria-hidden="true" />;
  return (
    <div className="flex items-start gap-2 text-md leading-snug text-ink-secondary">
      {icon}
      <div className="grid min-w-0 flex-1 justify-items-start gap-2">
        {step.text ? (
          <p className="[overflow-wrap:anywhere]">
            <span className="sr-only">{i18n._(name)} </span>
            <FieldText text={step.text} />
          </p>
        ) : (
          <span className="sr-only">{i18n._(name)}</span>
        )}
        {step.image && (
          <CardPicture image={step.image} maxHeight="min(16dvh, 7.5rem)" fallback="placeholder" />
        )}
      </div>
    </div>
  );
}
