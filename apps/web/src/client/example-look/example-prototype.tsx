import { clsx } from "clsx";
import { type ReactNode, useState } from "react";
import { Button } from "../components/button";
import { CardNotes } from "../components/card-notes";
import { ExampleAudioButton, useExampleAudio } from "../components/example-audio";
import { ExampleLines, type ExampleLook, ExampleLookContext } from "../components/example-lines";
import * as m from "../design/mock";
import type { Card } from "../lib/api";
import { ReviewCard } from "../views/review-view";
import { ReadField } from "../views/word-view";

export type Sample = "cost" | "cell" | "idempotent" | "italian";

const LOOKS: { value: ExampleLook; name: string; detail: string }[] = [
  {
    value: "today",
    name: "Today",
    detail: "The AI tags a subject card English, so it gets the box and a speaker.",
  },
  {
    value: "plain",
    name: "A  Plain",
    detail: "No box, no speaker: one line of text, quieter than the answer in review.",
  },
  {
    value: "label",
    name: "B  Labelled",
    detail: "Plain, with a small Example heading in review, where nothing else names it.",
  },
  {
    value: "rule",
    name: "C  Side rule",
    detail: "A thin rule along the start edge sets it apart without a filled box.",
  },
];

const base = m.queueItem.card;

function subject(p: Partial<Card> & Pick<Card, "id" | "term">): Card {
  return {
    ...base,
    pronunciation: null,
    exampleTranslation: null,
    exampleSource: "manual",
    meaningSource: "manual",
    notesSource: "manual",
    tags: [],
    language: null,
    ...p,
  };
}

type SampleCard = { value: Sample; name: string; deck: string; card: Card };

const SAMPLES: [SampleCard, ...SampleCard[]] = [
  {
    value: "cost",
    name: "Opportunity cost",
    deck: "Economics 101",
    card: subject({
      id: "p-cost",
      term: "Opportunity cost",
      meaning: "What you give up by choosing one option over the next best",
      example: "Taking a job instead of a degree gives up the degree’s later salary.",
      source: "Economics 101",
    }),
  },
  {
    value: "cell",
    name: "Mitochondrion",
    deck: "Cell biology",
    card: subject({
      id: "p-cell",
      term: "Mitochondrion",
      meaning: "The organelle that makes most of a cell’s energy",
      example: "Heart muscle cells hold thousands of mitochondria to keep beating.",
      notes: "Plural: *mitochondria*\nMakes ATP by cellular respiration",
      source: "Biology, chapter 4",
    }),
  },
  {
    value: "idempotent",
    name: "Idempotent",
    deck: "Software design",
    card: subject({
      id: "p-idem",
      term: "Idempotent",
      meaning: "Gives the same result however many times it runs",
      example: "Pressing a lift’s call button twice still brings one lift.",
      source: null,
    }),
  },
  {
    value: "italian",
    name: "sbrigarsi · language deck",
    deck: "Italian with Giulia",
    card: {
      ...base,
      exampleTranslation: "No rush, but hurry up if you want to catch the train.",
      exampleTranslationSource: "ai",
    },
  },
];

export type View = "compare" | "single";
export type Surface = "card" | "review";
type Theme = "light" | "dark";

interface Change {
  look?: ExampleLook;
  sample?: Sample;
  view?: View;
  surface?: Surface;
}

interface Props {
  view: View;
  surface: Surface;
  look: ExampleLook;
  sample: Sample;
  onChange: (next: Change) => void;
}

export function ExamplePrototype({ view, surface, look, sample, onChange }: Props) {
  const [theme, setTheme] = useState<Theme>("dark");
  if (view === "compare")
    return <Compare surface={surface} theme={theme} onTheme={setTheme} onChange={onChange} />;
  return (
    <Single look={look} sample={sample} theme={theme} onTheme={setTheme} onChange={onChange} />
  );
}

function Single({
  look,
  sample,
  theme,
  onTheme,
  onChange,
}: {
  look: ExampleLook;
  sample: Sample;
  theme: Theme;
  onTheme: (next: Theme) => void;
  onChange: (next: Change) => void;
}) {
  const chosen = SAMPLES.find((s) => s.value === sample) ?? SAMPLES[0];
  const card =
    look === "today" && !chosen.card.language ? { ...chosen.card, language: "en" } : chosen.card;
  return (
    <ExampleLookContext.Provider value={look}>
      <div data-theme={theme} className="min-h-dvh bg-canvas text-ink">
        <div className="mx-auto grid max-w-[1240px] gap-6 px-4 py-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:px-8">
          <aside className="grid content-start gap-5">
            <div className="grid gap-1">
              <h1 className="text-lg font-medium">Examples outside languages</h1>
              <p className="text-sm text-ink-secondary">
                Prototype. A card with no language: three looks and today’s.
              </p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => onChange({ view: "compare" })}>
              Compare every case
            </Button>
            <Group label="Look">
              {LOOKS.map((l) => (
                <Choice
                  key={l.value}
                  on={look === l.value}
                  onClick={() => onChange({ look: l.value })}
                  detail={l.detail}
                >
                  {l.name}
                </Choice>
              ))}
            </Group>
            <Group label="Card">
              {SAMPLES.map((s) => (
                <Choice
                  key={s.value}
                  on={sample === s.value}
                  onClick={() => onChange({ sample: s.value })}
                >
                  {s.name}
                </Choice>
              ))}
            </Group>
            <Group label="Theme">
              <ThemeSwitch theme={theme} onTheme={onTheme} />
            </Group>
          </aside>
          <div className="grid items-start gap-6 xl:grid-cols-[400px_minmax(0,1fr)]">
            <section aria-label="Review" className="grid gap-3">
              <Caption>Review, after the answer</Caption>
              <div className="flex h-[620px] flex-col">
                <ReviewCard
                  key={`${card.id}-${look}`}
                  item={{ ...m.queueItem, card }}
                  deck={{ name: chosen.deck, language: card.language }}
                  revealed
                  animateReveal={false}
                  onReveal={() => {}}
                />
              </div>
            </section>
            <section aria-label="Card page" className="grid gap-3">
              <Caption>Card page</Caption>
              <div className="edge grid gap-4 rounded-xl bg-plate p-5">
                <h2 className="text-2xl font-medium">{card.term}</h2>
                <CardPageFields key={`${card.id}-${look}`} card={card} />
              </div>
            </section>
          </div>
        </div>
      </div>
    </ExampleLookContext.Provider>
  );
}

type Case = {
  id: string;
  name: string;
  has: string;
  deck: string;
  card: Card;
  taggedToday?: boolean;
};

function make(p: Partial<Card> & Pick<Card, "id" | "term">): Card {
  return subject({ source: null, ...p });
}

const CASES: Case[] = [
  {
    id: "language",
    name: "Language deck",
    has: "Speech and a translation",
    deck: "Italian with Giulia",
    card: {
      ...base,
      exampleTranslation: "No rush, but hurry up if you want to catch the train.",
      exampleTranslationSource: "ai",
    },
  },
  {
    id: "language-alone",
    name: "Language deck",
    has: "Speech, no translation",
    deck: "Italian with Giulia",
    card: make({
      id: "p-magari",
      term: "magari",
      meaning: "maybe; if only",
      example: "Magari potessi venire anch’io!",
      language: "it",
      source: "Lesson 14",
    }),
  },
  {
    id: "untyped",
    name: "Deck with no type",
    has: "A foreign word: the AI tags it Spanish under the new rule, so speech and a translation",
    deck: "Words I collect",
    card: make({
      id: "p-madrugar",
      term: "madrugar",
      meaning: "to get up very early",
      example: "Mañana tengo que madrugar para el vuelo.",
      exampleTranslation: "Tomorrow I have to get up early for the flight.",
      language: "es",
    }),
  },
  {
    id: "subject-language",
    name: "Subject deck with a language",
    has: "German set on the deck: speech, no translation",
    deck: "Medical German",
    card: make({
      id: "p-blut",
      term: "der Blutdruck",
      meaning: "Blood pressure",
      example: "Nach dem Training ist der Blutdruck leicht erhöht.",
      language: "de",
      source: "Pflege B2",
    }),
  },
  {
    id: "recorded",
    name: "Imported with a recording",
    has: "No language, but its own recording and a translation",
    deck: "Spanish phrases (imported)",
    card: make({
      id: "p-rec",
      term: "echar de menos",
      meaning: "to miss (someone)",
      example: "Te echo de menos cada día.",
      exampleTranslation: "I miss you every day.",
      exampleRecorded: true,
    }),
  },
  {
    id: "imported",
    name: "Imported, not enriched",
    has: "No language, no recording, a translation",
    deck: "Spanish phrases (imported)",
    card: make({
      id: "p-ganas",
      term: "tener ganas de",
      meaning: "to feel like (doing)",
      example: "Tengo ganas de ir a la playa.",
      exampleTranslation: "I feel like going to the beach.",
    }),
  },
  {
    id: "subject",
    name: "Subject deck",
    has: "No language, no translation",
    deck: "Economics 101",
    taggedToday: true,
    card: make({
      id: "p-cost",
      term: "Opportunity cost",
      meaning: "What you give up by choosing one option over the next best",
      example: "Taking a job instead of a degree gives up the degree’s later salary.",
      source: "Economics 101",
    }),
  },
];

function Compare({
  surface,
  theme,
  onTheme,
  onChange,
}: {
  surface: Surface;
  theme: Theme;
  onTheme: (next: Theme) => void;
  onChange: (next: Change) => void;
}) {
  return (
    <div data-theme={theme} className="min-h-dvh bg-canvas text-ink">
      <div className="grid gap-5 px-4 py-6 lg:px-8">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid gap-1">
            <h1 className="text-lg font-medium">Examples: every case, every look</h1>
            <p className="max-w-[72ch] text-sm text-ink-secondary">
              Prototype. Rows are cases, columns are looks. The looks differ only where an example
              has no language and no audio; a card with speech or a recording keeps the box.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex gap-1">
              {(["card", "review"] as const).map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={surface === s ? "secondary" : "ghost"}
                  aria-pressed={surface === s}
                  onClick={() => onChange({ surface: s })}
                >
                  {s === "card" ? "Card page" : "Review"}
                </Button>
              ))}
            </div>
            <ThemeSwitch theme={theme} onTheme={onTheme} />
            <Button size="sm" variant="ghost" onClick={() => onChange({ view: "single" })}>
              One card
            </Button>
          </div>
        </header>
        <div className="grid min-w-[1180px] grid-cols-[200px_repeat(4,minmax(0,1fr))] gap-x-4 gap-y-6">
          <div className="sticky top-0 z-10 col-span-full grid grid-cols-subgrid bg-canvas py-2">
            <span />
            {LOOKS.map((l) => (
              <div key={l.value} className="grid content-start gap-0.5">
                <span className="text-sm font-medium whitespace-pre">{l.name}</span>
                <span className="text-xs text-ink-muted">{l.detail}</span>
              </div>
            ))}
          </div>
          {CASES.map((c) => (
            <div key={c.id} className="col-span-full grid grid-cols-subgrid items-start">
              <div className="grid content-start gap-1 pt-1">
                <span className="text-sm font-medium">{c.name}</span>
                <span className="text-xs text-ink-secondary">{c.has}</span>
                <span className="text-xs text-ink-muted">{c.deck}</span>
              </div>
              {LOOKS.map((l) => {
                const card =
                  l.value === "today" && c.taggedToday ? { ...c.card, language: "en" } : c.card;
                return (
                  <ExampleLookContext.Provider key={l.value} value={l.value}>
                    {surface === "card" ? (
                      <div className="edge grid content-start gap-4 rounded-xl bg-plate p-4">
                        <h2 className="text-xl font-medium">{card.term}</h2>
                        <CardPageFields card={card} />
                      </div>
                    ) : (
                      <div className="flex h-[500px] flex-col">
                        <ReviewCard
                          item={{ ...m.queueItem, card }}
                          deck={{ name: c.deck, language: card.language }}
                          revealed
                          animateReveal={false}
                          onReveal={() => {}}
                        />
                      </div>
                    )}
                  </ExampleLookContext.Provider>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function ThemeSwitch({ theme, onTheme }: { theme: Theme; onTheme: (next: Theme) => void }) {
  return (
    <div className="flex gap-1">
      {(["dark", "light"] as const).map((t) => (
        <Button
          key={t}
          size="sm"
          variant={theme === t ? "secondary" : "ghost"}
          aria-pressed={theme === t}
          onClick={() => onTheme(t)}
        >
          {t === "dark" ? "Night" : "Day"}
        </Button>
      ))}
    </div>
  );
}

function CardPageFields({ card }: { card: Card }) {
  const sound = useExampleAudio(card, "card");
  return (
    <>
      <ReadField label="Meaning" value={card.meaning ?? ""} />
      {card.example && (
        <ReadField label="Example">
          <ExampleLines
            example={card.example}
            language={card.language}
            translation={card.exampleTranslation}
            speaker={sound && <ExampleAudioButton sound={sound} />}
            labelled
          />
        </ReadField>
      )}
      {card.notes && (
        <ReadField label="Notes">
          <CardNotes source={card.notes} className="text-md leading-relaxed text-ink" />
        </ReadField>
      )}
    </>
  );
}

function Caption({ children }: { children: ReactNode }) {
  return (
    <p className="text-xs font-medium tracking-[0.08em] text-ink-muted uppercase">{children}</p>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-xs font-medium tracking-[0.08em] text-ink-muted uppercase">
        {label}
      </legend>
      <div className="flex flex-wrap gap-1 lg:grid">{children}</div>
    </fieldset>
  );
}

function Choice({
  on,
  onClick,
  detail,
  children,
}: {
  on: boolean;
  onClick: () => void;
  detail?: string;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={clsx(
        "grid gap-0.5 rounded-md px-3 py-2 text-start text-sm transition-colors duration-150",
        on ? "bg-plate edge-strong text-ink" : "text-ink-secondary hoverable:hover:bg-plate-hover",
      )}
    >
      <span className="font-medium whitespace-pre">{children}</span>
      {detail && on && <span className="text-xs text-ink-muted">{detail}</span>}
    </button>
  );
}
