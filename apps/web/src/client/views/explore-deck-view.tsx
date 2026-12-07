import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { keyed } from "@lymi/client/keyed";
import { isImageMode, isolate, textDirection } from "@lymi/core";
import type { ExploreDeckOut, PublicDeckOut, PublicDeckSummary } from "@lymi/core/catalog";
import { previewMode, publisherAvatarPath, trayHue } from "@lymi/core/catalog";
import { clsx } from "clsx";
import { ArrowRight, Check, ChevronDown, Plus } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef } from "react";
import { Button } from "../components/button";
import { Chip } from "../components/chip";
import { DeckMeta, DeckTile, HAND_FANS, TrayCardFace } from "../components/deck-tray";
import { ErrorState } from "../components/empty-state";
import { Screen } from "../components/layout/screen";
import { NavLink } from "../components/nav-link";
import { FieldText } from "../components/notation";
import { PublisherMark } from "../components/publisher-mark";
import { Skeleton } from "../components/skeleton";
import { tagLabel } from "../lib/explore";

interface Props {
  data: ExploreDeckOut | undefined;
  failed?: boolean | undefined;
  missing?: boolean | undefined;
  busy?: boolean | undefined;
  onRetry?: (() => void) | undefined;
  onAdd: () => void;
  adding?: boolean | undefined;
  /** This page's own press added the deck, so its arrival plays rather than a refetch's. */
  added?: boolean | undefined;
}

type HandCard = NonNullable<PublicDeckSummary["card"]>;

// One card per section before a second from any, so three cards show the deck's range. Each is
// shown in its own review mode, stepping through them so a deck asked both ways shows both.
function handOf(deck: PublicDeckOut): HandCard[] {
  const hand: HandCard[] = [];
  const sections = deck.sections.map((section) => ({
    name: section.name,
    nameLanguage: section.nameLanguage,
    cards: section.cards.filter((card) => card.meaning),
  }));
  for (let round = 0; hand.length < 3; round++) {
    const taken = hand.length;
    for (const section of sections) {
      const card = section.cards[round];
      if (card && hand.length < 3) {
        const mode = previewMode(card, hand.length);
        hand.push({
          term: card.term,
          meaning: card.meaning ?? "",
          section: section.name,
          ...(section.nameLanguage ? { sectionLanguage: section.nameLanguage } : {}),
          mode,
          ...(card.image && isImageMode(mode) ? { image: card.image } : {}),
        });
      }
    }
    if (hand.length === taken) break;
  }
  return hand;
}

// The same cards squared into a stack once the deck is in Library.
const STACK: [number, number, number][] = [
  [0, 0, -1],
  [-7, 8, -3],
  [8, 6, 2.5],
];

// Hidden from a screen reader, which reads the same cards in the list below.
function DeckHand({
  deck,
  cards,
  gathered,
  className,
}: {
  deck: PublicDeckOut;
  cards: HandCard[];
  gathered: boolean;
  className?: string | undefined;
}) {
  const fan = HAND_FANS[cards.length - 1] ?? [];
  return (
    <div
      className={clsx("deck-hand", className)}
      data-gathered={gathered || undefined}
      aria-hidden="true"
    >
      {cards.map((card, at) => {
        const [step, drop, tilt] = fan[at] ?? [0, 0, 0];
        const [x, y, r] = STACK[at] ?? [0, 0, 0];
        const style = {
          "--step": step,
          "--drop": `${drop}px`,
          "--tilt": `${tilt}deg`,
          "--sx": `${x}px`,
          "--sy": `${y}px`,
          "--sr": `${r}deg`,
          zIndex: cards.length - at,
          transitionDelay: `${at * 40}ms`,
        } as CSSProperties;
        return (
          // oxlint-disable-next-line react/no-array-index-key -- a fixed hand; a term can repeat.
          <div key={at} className="deck-hand-card" style={style}>
            <TrayCardFace
              card={card}
              language={deck.language}
              meaningLanguage={deck.meaningLanguage}
            />
            {at === 0 && (
              <span className="deck-hand-seal">
                <Check strokeWidth={2.5} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** How the deck's sections open for a learner, in the deck's own setting. */
function SectionOrder({ progression }: { progression: PublicDeckOut["sectionProgression"] }) {
  switch (progression) {
    case "open":
      return <Trans>Every section is open, so any card can come up in review.</Trans>;
    case "manual":
      return (
        <Trans>
          You start with the first section. When you know most of it, you choose when to start the
          next.
        </Trans>
      );
    default:
      return <Trans>You start with the first section. The next opens as you learn this one.</Trans>;
  }
}

export function ExploreDeckView({
  data,
  failed,
  missing,
  busy,
  onRetry,
  onAdd,
  adding,
  added,
}: Props) {
  const { i18n, t } = useLingui();
  const deckId = data?.deckId;
  // The refetch that brings the deck in lands before the press settles, so either state counts.
  const arrived = (adding || added) === true && !!deckId;
  const open = useRef<HTMLAnchorElement>(null);
  // The pressed button is gone, so focus moves to the press that replaces it.
  useEffect(() => {
    if (arrived) open.current?.focus({ preventScroll: true });
  }, [arrived]);

  // Kept on a desktop too: the rail marks Explore, but a deck page has no other way back.
  const back = { label: t`Explore`, to: "/explore" };

  if (missing || failed) {
    return (
      <Screen back={back} backOnDesktop ownTitle>
        <ErrorState
          title={
            missing ? (
              <Trans>This deck is not published</Trans>
            ) : (
              <Trans>Couldn’t load the deck</Trans>
            )
          }
          body={
            missing ? (
              <Trans>It may have been withdrawn. Find other decks in Explore.</Trans>
            ) : undefined
          }
          onRetry={missing ? undefined : onRetry}
          retrying={busy}
          action={
            missing ? (
              <Button variant="primary" render={<NavLink to="/explore" />}>
                <Trans>Back to Explore</Trans>
              </Button>
            ) : undefined
          }
        />
      </Screen>
    );
  }

  if (!data) {
    return (
      <Screen title={undefined} back={back} backOnDesktop>
        <Skeleton className="h-12 w-52 rounded-md" />
      </Screen>
    );
  }

  const { deck } = data;
  const { name } = deck;
  const sections = deck.sections.filter((section) => section.name !== null);
  const hand = handOf(deck);

  // The deck's colour runs under its whole header, back included. docs/design/explore.md.
  const cover = (bar: ReactNode) => (
    <div className="deck-cover" data-hue={trayHue(deck.slug)}>
      {/* The ground under the Mac's title bar while the cover is in view, so its title scrolls under it and the shell's strip takes over after. */}
      <div
        aria-hidden="true"
        className="pointer-events-none sticky top-0 z-(--z-sticky) -mb-(--inset-top) h-(--inset-top) mac:bg-(--ground)"
      />
      <div className="mx-auto w-full max-w-(--column) px-5 pt-[calc(var(--inset-top)+1.25rem)] pb-9 @3xl/shell:px-8 @3xl/shell:pt-[calc(var(--inset-top)+2rem)] @3xl/shell:pb-11">
        {bar}
        <div className="grid items-center gap-6 @4xl:grid-cols-[minmax(0,1fr)_auto] @4xl:gap-10">
          {/* Centred while it stacks under the hand, level with the column once they sit side by side. */}
          <div className="grid justify-items-center text-center @4xl:justify-items-start @4xl:text-start">
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-ink-secondary @4xl:justify-start">
              <p className="flex items-center gap-2">
                {/* Served by the deck's slug rather than the account. ADR 0016. */}
                <PublisherMark
                  name={deck.publisher}
                  src={
                    deck.publisherAvatar
                      ? publisherAvatarPath(deck.slug, deck.publisherAvatar)
                      : null
                  }
                  size={20}
                />
                <Trans>By {deck.publisher}</Trans>
              </p>
              <span aria-hidden="true" className="text-ink-faint">
                ·
              </span>
              <DeckMeta
                deck={{ cardCount: deck.cardCount, sectionCount: sections.length }}
                size="sm"
              />
            </div>
            <h1
              dir="auto"
              lang={deck.meaningLanguage}
              className="mt-3 text-2xl font-medium tracking-[-0.02em] text-balance text-ink @4xl:text-3xl"
            >
              {deck.name}
            </h1>
            <p
              lang={deck.meaningLanguage}
              className="mt-2.5 max-w-[52ch] text-md text-pretty text-ink-secondary"
            >
              {deck.summary}
            </p>
            {deck.tags.length > 0 && (
              // Plain chips: they lead nowhere until a tag has a page of its own.
              <ul
                aria-label={t`Tags`}
                className="mt-3.5 flex flex-wrap justify-center gap-1.5 @4xl:justify-start"
              >
                {deck.tags.map((tag) => (
                  <li key={tag}>
                    <Chip className="deck-cover-tag">{tagLabel(i18n, tag)}</Chip>
                  </li>
                ))}
              </ul>
            )}
            {/* The check that says so is drawn in the hand, which a screen reader skips. */}
            {deckId && (
              <p className="sr-only">
                <Trans>In Library</Trans>
              </p>
            )}
            <div className="mt-6 flex w-full justify-center @4xl:justify-start">
              {deckId ? (
                <Button
                  size="lg"
                  className="deck-cover-action w-full @md:w-auto"
                  render={<NavLink ref={open} to="/library/$deckId" params={{ deckId }} />}
                >
                  <span
                    className={clsx(
                      "inline-flex items-center gap-2",
                      arrived && "deck-cover-enter",
                    )}
                  >
                    <Trans>Open in Library</Trans>
                    <ArrowRight aria-hidden="true" className="rtl:-scale-x-100" />
                  </span>
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  size="lg"
                  onClick={onAdd}
                  loading={adding}
                  className="deck-cover-action w-full @md:w-auto"
                >
                  <Plus data-icon="inline-start" aria-hidden="true" />
                  <Trans>Add to Library</Trans>
                </Button>
              )}
            </div>
            <p role="status" className="sr-only">
              {arrived && <Trans>Added “{{ name: isolate(name) }}” to Library</Trans>}
            </p>
          </div>
          {hand.length > 0 && (
            <DeckHand
              deck={deck}
              cards={hand}
              gathered={!!deckId}
              className="-order-1 @4xl:order-none"
            />
          )}
        </div>
      </div>
    </div>
  );

  return (
    <Screen back={back} backOnDesktop ownTitle cover={cover}>
      <div className="@3xl/shell:-mt-1">
        {sections.length > 0 && (
          <section aria-labelledby="deck-path" className="pb-9">
            <h2 id="deck-path" className="text-lg font-medium text-ink">
              <Trans>What you learn, in order</Trans>
            </h2>
            <ol className="edge mt-4 grid gap-px overflow-hidden rounded-md bg-edge">
              {keyed(sections, (section) => section.name ?? "").map(
                ({ item: section, key }, at) => (
                  <li key={key} className="flex items-center gap-3 bg-plate px-4 py-3 text-base">
                    <span className="w-5 shrink-0 text-sm text-ink-muted tabular-nums">
                      {at + 1}
                    </span>
                    <span
                      lang={section.nameLanguage ?? deck.meaningLanguage}
                      className="min-w-0 flex-1 truncate text-ink"
                    >
                      {section.name}
                    </span>
                    <span className="shrink-0 text-sm text-ink-muted tabular-nums">
                      <Plural value={section.cards.length} one="# card" other="# cards" />
                    </span>
                  </li>
                ),
              )}
            </ol>
            <p className="mt-3 text-sm text-ink-muted">
              <SectionOrder progression={deck.sectionProgression} />
            </p>
          </section>
        )}

        {/* The full list is what a learner checks before committing, so it is here and closed. */}
        <section aria-labelledby="deck-cards">
          <h2 id="deck-cards" className="text-lg font-medium text-ink">
            <Trans>Every card</Trans>
          </h2>
          <div className="mt-4 grid gap-2">
            {keyed(deck.sections, (section) => section.name ?? "loose").map(
              ({ item: section, key }) => (
                <details key={key} className="group edge overflow-hidden rounded-md bg-plate">
                  <summary className="flex cursor-pointer list-none items-center gap-3 px-4 py-3 text-base text-ink transition-colors duration-150 hoverable:hover:veil focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring">
                    {/* The fallback label is interface copy, so only a named section carries a lang. */}
                    <span
                      lang={
                        section.name === null
                          ? undefined
                          : (section.nameLanguage ?? deck.meaningLanguage)
                      }
                      className="min-w-0 flex-1 truncate"
                    >
                      {section.name ?? <Trans>Cards outside a section</Trans>}
                    </span>
                    <span className="shrink-0 text-sm text-ink-muted tabular-nums">
                      <Plural value={section.cards.length} one="# card" other="# cards" />
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className="size-[18px] shrink-0 text-ink-muted transition-transform duration-150 group-open:rotate-180"
                    />
                  </summary>
                  <ul className="grid gap-px border-t border-edge bg-edge">
                    {keyed(section.cards, (card) => card.term).map(({ item: card, key }) => (
                      <li
                        key={key}
                        className="grid gap-0.5 bg-plate px-4 py-2.5 @md:grid-cols-2 @md:gap-4"
                      >
                        <span
                          lang={deck.language ?? undefined}
                          dir={textDirection(deck.language)}
                          className="whitespace-pre-line text-base text-ink [overflow-wrap:anywhere]"
                        >
                          <FieldText text={card.term} />
                        </span>
                        <span
                          lang={deck.meaningLanguage}
                          className="whitespace-pre-line text-base text-ink-secondary [overflow-wrap:anywhere]"
                        >
                          <FieldText text={card.meaning} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </details>
              ),
            )}
          </div>
        </section>

        {data.related.length > 0 && (
          <section aria-labelledby="deck-related" className="pt-10">
            <h2 id="deck-related" className="text-lg font-medium text-ink">
              <Trans>More like this</Trans>
            </h2>
            <ul className="deck-shelf pt-4!">
              {data.related.map((related) => (
                <li key={related.slug}>
                  <DeckTile deck={related} />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Screen>
  );
}
