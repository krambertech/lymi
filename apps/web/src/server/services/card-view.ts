import { enrichmentStalled, type ReviewMode, termKey, translationStale } from "@lymi/core";
import { and, eq, inArray, isNull } from "@lymi/core/db";
import type { Card, CardImage, CardLocalization } from "@lymi/core/schema";
import { type Db, schema } from "../db";
import { selectIn } from "./batch";
import { pinnedEditions } from "./editions";
import { cardModes } from "./modes";

/** A picture as callers see it, without the storage key or source URL. */
export interface CardImageView {
  id: string;
  url: string;
  contentType: string;
  width: number;
  height: number;
  byteSize: number;
  description: string | null;
  source: CardImage["sourceKind"];
  sourceHost: string | null;
  createdBy: CardImage["createdBy"];
  createdAt: Date;
  updatedAt: Date;
}

/** A card as the API, MCP and app see it: its own review modes as objects, and its active pictures. */
export type CardView = Omit<
  Card,
  | "reviewModeKeys"
  | "revision"
  | "hintDraft"
  | "audioApprovedKey"
  | "exampleTranslationOf"
  | "exampleRecordingKey"
  | "exampleRecordingCaptured"
> & {
  reviewModes: ReviewMode[] | null;
  image: CardImageView | null;
  hintImage: CardImageView | null;
  /** The viewer's own mark, never the owner's. */
  important: boolean;
  exampleTranslationStale: boolean;
  exampleRecorded: boolean;
};

export function imageView(image: CardImage): CardImageView {
  return {
    id: image.id,
    url: `/api/cards/${image.cardId}/image/${image.id}`,
    contentType: image.contentType,
    width: image.width,
    height: image.height,
    byteSize: image.byteSize,
    description: image.description,
    source: image.sourceKind,
    sourceHost: image.sourceHost,
    createdBy: image.createdBy,
    createdAt: image.createdAt,
    updatedAt: image.updatedAt,
  };
}

/**
 * Whether the viewer may have the learner's own captured media: only the card's owner does, so a
 * member and a public page get generated speech and no picture. CONTEXT.md, Recording.
 */
export function seesCaptured(card: Pick<Card, "userId">, viewerId: string) {
  return card.userId === viewerId;
}

export interface CardPictures {
  picture?: CardImage | undefined;
  hint?: CardImage | undefined;
}

function view(
  card: Card,
  pictures: CardPictures | undefined,
  hintShown: boolean,
  important: boolean,
  viewerId: string,
): CardView {
  const visible = (image: CardImage | undefined) =>
    image && (!image.captured || seesCaptured(card, viewerId)) ? imageView(image) : null;
  // The draft is the owner's editor's, never shown on the card, so a member never reads it.
  const {
    reviewModeKeys,
    revision,
    hintDraft: _draft,
    audioApprovedKey: _approved,
    exampleTranslationOf: _of,
    // A client needs only whether there is one; the example's route finds the clip itself.
    exampleRecordingKey: _recording,
    exampleRecordingCaptured: _captured,
    ...rest
  } = card;
  return {
    ...rest,
    // A card waiting long past any run has lost its run: it reads as failed, so Enrich is offered.
    enrichmentStatus: enrichmentStalled(card) ? "failed" : card.enrichmentStatus,
    exampleTranslationStatus:
      card.exampleTranslationStatus === "working" &&
      enrichmentStalled({ enrichmentStatus: "working", updatedAt: card.updatedAt })
        ? "failed"
        : card.exampleTranslationStatus,
    exampleTranslationStale: translationStale(card),
    exampleRecorded:
      card.exampleRecordingKey !== null &&
      (!card.exampleRecordingCaptured || seesCaptured(card, viewerId)),
    reviewModes: cardModes({ directions: card.directions, reviewModeKeys }),
    image: visible(pictures?.picture),
    hintImage: hintShown ? visible(pictures?.hint) : null,
    important,
  };
}

/** Which of these cards the viewer marked important. */
export async function importantIds(db: Db, viewerId: string, cardIds: readonly string[]) {
  const rows = await selectIn([...new Set(cardIds)], (slice) =>
    db
      .select({ cardId: schema.importantCards.cardId })
      .from(schema.importantCards)
      .where(
        and(
          eq(schema.importantCards.userId, viewerId),
          inArray(schema.importantCards.cardId, slice),
        ),
      ),
  );
  return new Set(rows.map((row) => row.cardId));
}

/**
 * The text a pinned edition replaces on a card. The card's language, picture, audio and review
 * modes are canonical and shared by every edition; its tags are hidden until editions name them.
 * ADR 0015.
 */
const EDITION_TEXT = ["term", "meaning", "pronunciation", "example", "notes"] as const;

/** The cards the viewer reads in a pinned edition, with that edition's approved text where it has some. */
export interface EditionText {
  text: Map<string, CardLocalization>;
  /** Decks the viewer reads in another edition, by id, with that edition's language. */
  pinned: Map<string, string>;
}

/**
 * Approved text for these cards in the editions the viewer pinned. Nothing runs for a learner
 * who pinned none, which is every owner and every member of an ordinary shared deck.
 */
export async function editionText(
  db: Db,
  viewerId: string,
  cards: readonly Pick<Card, "id" | "deckId">[],
): Promise<EditionText> {
  const pinned = await pinnedEditions(
    db,
    viewerId,
    cards.map((card) => card.deckId),
  );
  if (pinned.size === 0) return { text: new Map(), pinned };
  const wanted = cards.filter((card) => pinned.has(card.deckId)).map((card) => card.id);
  const languages = [...new Set(pinned.values())];
  const rows = await selectIn(
    wanted,
    (slice) =>
      db
        .select()
        .from(schema.cardLocalizations)
        .where(
          and(
            inArray(schema.cardLocalizations.cardId, slice),
            inArray(schema.cardLocalizations.language, languages),
            eq(schema.cardLocalizations.status, "approved"),
          ),
        ),
    // The languages and `approved` are bound too, so the id slice leaves room for them.
    Math.max(1, 95 - languages.length),
  );
  const byCard = new Map(cards.map((card) => [card.id, card.deckId]));
  const text = new Map(
    rows.flatMap((row) => {
      const deckId = byCard.get(row.cardId);
      return deckId && pinned.get(deckId) === row.language ? [[row.cardId, row]] : [];
    }),
  );
  return { text, pinned };
}

/** The card as a reader of its pinned edition sees it: that edition's text and no tags yet. */
export function seenIn<
  T extends Pick<Card, "id" | "deckId" | "normalizedTerm" | "tags" | "language">,
>(card: T, editions: EditionText): T {
  if (!editions.pinned.has(card.deckId)) return card;
  return { ...inEdition(card, editions.text.get(card.id)), tags: [] };
}

/**
 * Present many cards with one image lookup per 90 cards, keeping their order. `viewerId` is
 * required rather than optional: leaving it out would quietly read past a learner's pinned
 * edition and show them the deck's own words.
 */
export async function presentCards(
  db: Db,
  cards: readonly Card[],
  viewerId: string,
): Promise<CardView[]> {
  const ids = [...new Set(cards.map((card) => card.id))];
  const images = new Map<string, CardPictures>();
  for (let i = 0; i < ids.length; i += 90) {
    const rows = await db
      .select()
      .from(schema.cardImages)
      .where(
        and(
          inArray(schema.cardImages.cardId, ids.slice(i, i + 90)),
          eq(schema.cardImages.status, "active"),
        ),
      );
    for (const row of rows) images.set(row.cardId, { ...images.get(row.cardId), [row.role]: row });
  }
  const sectionIds = [
    ...new Set(cards.flatMap((card) => (card.sectionId ? [card.sectionId] : []))),
  ];
  const activeSections = new Set(
    (
      await selectIn(sectionIds, (slice) =>
        db
          .select({ id: schema.sections.id })
          .from(schema.sections)
          .where(and(inArray(schema.sections.id, slice), isNull(schema.sections.archivedAt))),
      )
    ).map((row) => row.id),
  );
  const [editions, important] = await Promise.all([
    editionText(db, viewerId, cards),
    importantIds(db, viewerId, ids),
  ]);
  return cards.map((card) => {
    const text = editions.text.get(card.id);
    // A card in an archived section reads as having none, as a deck in an archived series does.
    const placed =
      card.sectionId && !activeSections.has(card.sectionId) ? { ...card, sectionId: null } : card;
    // A hint is in the deck's own meaning language and no edition carries one, so a reader of
    // another edition gets none.
    const read = seenIn(placed, editions);
    const seen = text ? { ...read, hint: null, hintSource: null } : read;
    // A reader of another edition sees that edition's translation while it is current, never the original's.
    if (editions.pinned.has(card.deckId)) {
      const current = text && text.sourceRevision >= card.revision;
      Object.assign(seen, {
        exampleTranslation: (current && text.exampleTranslation) || null,
        exampleTranslationSource: null,
        exampleTranslationOf: null,
        exampleTranslationStatus: null,
      });
    }
    return view(seen, images.get(card.id), !text, important.has(card.id), viewerId);
  });
}

/**
 * A field the edition left empty keeps the card's own text, so a partial edition still reads.
 * A localized term carries its own folded key, so search matches the words the learner sees
 * rather than the deck's own. Nothing here is written back: the stored card is unchanged.
 */
export function inEdition<T extends Pick<Card, "normalizedTerm" | "language">>(
  card: T,
  text: CardLocalization | undefined,
): T {
  if (!text) return card;
  const replaced = Object.fromEntries(
    EDITION_TEXT.flatMap((field) => (text[field] ? [[field, text[field]]] : [])),
  );
  return {
    ...card,
    ...replaced,
    ...(text.term ? { normalizedTerm: termKey(card.language, text.term) } : {}),
  };
}

export async function presentCard(db: Db, card: Card, viewerId: string): Promise<CardView> {
  const [presented] = await presentCards(db, [card], viewerId);
  return presented as CardView;
}
