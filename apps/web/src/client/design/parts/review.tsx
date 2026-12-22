import { type Ending, reviewEnd, type Stretch, streakWith } from "@lymi/client/review-end";
import { LayoutGroup } from "motion/react";
import type { ReactNode } from "react";
import { useId, useState } from "react";
import { Button } from "../../components/button";
import { StaticNavProvider } from "../../components/nav-link";
import { PillNav } from "../../components/pill-nav";
import { aidSteps } from "../../components/recall-aid";
import { GradeBar, ReviewCard, ReviewComplete, ReviewHeader } from "../../views/review-view";
import { Rule } from "../do-dont";
import { type FrameTheme, Phone, useFrameTheme } from "../frame";
import * as m from "../mock";
import { type Group, noop } from "./types";

/** The deck `m.queueItem` and its siblings belong to. */
const reviewDeck = { name: "Italian with Giulia", language: "it" };

function Shot({
  caption,
  initial,
  children,
}: {
  caption: ReactNode;
  initial: FrameTheme;
  children: (t: FrameTheme) => ReactNode;
}) {
  const { theme, toggle } = useFrameTheme(initial);
  return (
    <figure className="grid gap-3">
      <div className="flex items-center justify-between gap-3 px-1">
        <figcaption className="text-sm text-ink-secondary">{caption}</figcaption>
        {toggle}
      </div>
      {children(theme)}
    </figure>
  );
}

function PhoneShot({
  caption,
  initial,
  path,
  children,
  bare,
}: {
  caption: ReactNode;
  initial: FrameTheme;
  path: string;
  children: ReactNode;
  bare?: boolean | undefined;
}) {
  return (
    <Shot caption={caption} initial={initial}>
      {(t) => (
        <Phone
          theme={t}
          bottom={
            bare ? undefined : (
              <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center pb-6">
                <StaticNavProvider path={path}>
                  <PillNav />
                </StaticNavProvider>
              </div>
            )
          }
        >
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">{children}</div>
        </Phone>
      )}
    </Shot>
  );
}

/**
 * The end of a review, replayable: the last card steps back, the lantern leaves the header and
 * the day lands. Each shot is its own layout group, so lanterns never fly between phones.
 */
function ReviewEndShot({
  caption,
  initial,
  stretch = "day",
  ending = "empty",
  from,
  attempts,
  left = 0,
  elsewhere = 0,
  forgotten = 0,
  deckName,
}: {
  caption: string;
  initial: "light" | "dark";
  stretch?: Stretch | undefined;
  ending?: Ending | undefined;
  from: number;
  attempts: number;
  left?: number | undefined;
  elsewhere?: number | undefined;
  forgotten?: number | undefined;
  deckName?: string | undefined;
}) {
  const group = useId();
  const [ended, setEnded] = useState(true);
  const [run, setRun] = useState(0);
  const goal = 10;
  const result = reviewEnd({
    stretch,
    ending,
    goal,
    from,
    attempts,
    satisfiedBefore: from >= goal,
    left,
    confirmed: true,
    elsewhere,
    forgotten,
  });
  const end = result === "unchecked" ? null : result;
  const past = m.history.slice(0, 6);
  const before = m.streakFrom([...past, from]);
  const after = streakWith(before, attempts, !!end?.satisfied);
  const toGoal = stretch === "day" && from < goal;
  const size = attempts - from + left;
  const round = toGoal ? undefined : { done: attempts - from, size };
  const replay = () => {
    setEnded(false);
    window.setTimeout(() => {
      setRun((n) => n + 1);
      setEnded(true);
    }, 900);
  };
  return (
    <PhoneShot
      caption={
        <span className="flex items-center gap-3">
          {caption}
          <Button size="sm" variant="ghost" onClick={replay}>
            Replay
          </Button>
        </span>
      }
      initial={initial}
      path="/review"
      bare
    >
      <LayoutGroup id={group}>
        <div className="relative flex min-h-0 flex-1 flex-col px-4 pb-3">
          <ReviewHeader
            attempts={ended ? attempts : from}
            goal={toGoal ? Math.min(goal, attempts + left) : goal}
            round={round && (ended ? round : { ...round, done: round.done - 1 })}
            streak={ended ? after : before}
            complete={ended && !!end}
          />
          {ended && end ? (
            <ReviewComplete
              key={run}
              end={end}
              attempts={attempts}
              from={from}
              scopeName={deckName}
              streak={after}
              streakBefore={before}
              done={(variant) => (
                <Button variant={variant} size="lg" className="w-full">
                  Done
                </Button>
              )}
              addCards={
                <Button size="lg" className="w-full">
                  Add cards
                </Button>
              }
            />
          ) : (
            <ReviewCard
              item={m.queueItem}
              deck={reviewDeck}
              revealed={false}
              onReveal={noop}
              className="mt-4"
            />
          )}
        </div>
      </LayoutGroup>
    </PhoneShot>
  );
}

function ReviewPhone({
  revealed: init,
  picture,
}: {
  revealed: boolean;
  picture?: boolean | undefined;
}) {
  const [revealed, setRevealed] = useState(init);
  const item = picture ? m.queueItemPicture : m.queueItem;
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-3">
      <ReviewHeader attempts={4} goal={20} />
      <ReviewCard
        item={item}
        deck={reviewDeck}
        section={picture ? undefined : "Lezione 3"}
        revealed={revealed}
        nudge={!revealed}
        onReveal={() => setRevealed(true)}
        onPlayAudio={noop}
        className="mt-4"
      />
      <GradeBar revealed={revealed} animateIn next={item.next} onGrade={() => setRevealed(false)} />
    </div>
  );
}

type HintStage = "before" | "peeked" | "revealed";

function HintPicturePhone({ stage, bare }: { stage: HintStage; bare?: boolean | undefined }) {
  const [revealed, setRevealed] = useState(stage === "revealed");
  const [taken, setTaken] = useState(stage === "peeked" ? 1 : 0);
  const [shown, setShown] = useState(false);
  const item = bare
    ? { ...m.queueItemHintPicture, card: { ...m.queueItemHintPicture.card, hint: null } }
    : m.queueItemHintPicture;
  const reset = () => {
    setRevealed(stage === "revealed");
    setTaken(stage === "peeked" ? 1 : 0);
    setShown(false);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 pb-3">
      <ReviewHeader attempts={4} goal={20} />
      <ReviewCard
        item={item}
        deck={{ name: "Everyday Estonian", language: "et" }}
        revealed={revealed}
        onReveal={() => setRevealed(true)}
        onPlayAudio={noop}
        aid={{
          steps: aidSteps(item.card),
          taken,
          shown,
          animate: true,
          onTake: () => setTaken((n) => n + 1),
          onShow: () => setShown(true),
        }}
        className="mt-4"
      />
      <GradeBar
        revealed={revealed}
        animateIn
        next={item.next}
        aid={taken > 0 ? "hint" : undefined}
        onGrade={reset}
      />
    </div>
  );
}

function HintPictureDemo() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 @3xl:grid-cols-2 @5xl:grid-cols-4">
      <PhoneShot caption="Before the peek" initial="light" path="/review" bare>
        <HintPicturePhone stage="before" />
      </PhoneShot>
      <PhoneShot caption="Peeked" initial="light" path="/review" bare>
        <HintPicturePhone stage="peeked" />
      </PhoneShot>
      <PhoneShot caption="Picture only, peeked" initial="light" path="/review" bare>
        <HintPicturePhone stage="peeked" bare />
      </PhoneShot>
      <PhoneShot caption="Revealed without a peek" initial="dark" path="/review" bare>
        <HintPicturePhone stage="revealed" />
      </PhoneShot>
    </div>
  );
}

export const review: Group = {
  slug: "review",
  title: "Review",
  lede: "The screen the learner spends their time on, and the only one whose ending is choreographed.",
  entries: [
    {
      slug: "card",
      name: "Card and grades",
      source: "views/review-view.tsx",
      note: "The card itself reveals the answer. Four equally weighted choices use icons and labels without exposing the scheduling algorithm; grading moves to the next card. A picture takes the place of the term when the card asks for it.",
      Demo: () => (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 @3xl:grid-cols-2 @5xl:grid-cols-3">
          <PhoneShot caption="Question" initial="dark" path="/review" bare>
            <ReviewPhone revealed={false} />
          </PhoneShot>
          <PhoneShot caption="Revealed" initial="light" path="/review" bare>
            <ReviewPhone revealed />
          </PhoneShot>
          <PhoneShot caption="Picture → meaning" initial="dark" path="/review" bare>
            <ReviewPhone revealed={false} picture />
          </PhoneShot>
        </div>
      ),
    },
    {
      slug: "hint-picture",
      name: "Hint picture",
      source: "components/recall-aid.tsx",
      note: "A hint can carry a memory scene, often with no words at all. It stays hidden until the learner peeks, and the peek control reads the same with or without one: no preview, since even a blurred one leaks shape and colour. Once the answer is out the scene shows under the cue without a press, like the card's own picture, kept small because a learner who remembered the word no longer needs it.",
      Demo: HintPictureDemo,
    },
    {
      slug: "session-end",
      name: "End of session",
      source: "views/review-view.tsx",
      note: "The lantern leaves the header for the middle and rises to full on the way. The count rolls up from where the last end left the day, and embers rise in proportion to what was added; only when the day turns, a spark drops from the flame into today’s light, which fills and throws a few flecks, then hops on to the run’s flame, which catches as the run rolls up by one. Each way on is a row that says what it holds; the primary sits last, Continue while the day is open and Done once it is met.",
      Demo: () => (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-8 @3xl:grid-cols-2">
          <ReviewEndShot
            caption="Daily goal reached"
            initial="dark"
            ending="goal"
            from={0}
            attempts={10}
            left={12}
            forgotten={3}
          />
          <ReviewEndShot
            caption="Left below the goal"
            initial="light"
            ending="left"
            from={0}
            attempts={4}
            left={12}
          />
        </div>
      ),
    },
  ],
  Rules: ReviewRules,
};

function ReviewRules() {
  return (
    <>
      <Rule
        kind="do"
        title="Make all four grades look the same."
        note="No grade is the right answer, so none stands out."
      >
        <div className="w-full max-w-96">
          <GradeBar revealed next={m.queueItem.next} onGrade={noop} />
        </div>
      </Rule>
      <Rule kind="dont" title="Make one grade amber.">
        <Button size="sm">Forgot</Button>
        <Button size="sm">Hard</Button>
        <Button size="sm" variant="primary">
          Good
        </Button>
        <Button size="sm">Easy</Button>
      </Rule>
    </>
  );
}
