import { type CardPatch, modeKey, modeOf } from "@lymi/core";
import type { QueryClient } from "@tanstack/react-query";
import type { CardFormValues } from "../components/card-form";
import type { PictureDraft } from "../components/card-picture-field";
import { ApiError, api, type Card, type CardImage, type PictureRole } from "./api";

/** A new card as the add route takes it; shared with the phone so a new field reaches both. */
export { addInput } from "@lymi/client/card-input";

const same = (a: readonly string[] | null, b: readonly string[] | null) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));

/** Only what changed, so History names the fields the learner touched. A changed text becomes theirs. */
export function cardPatch(card: Card, values: CardFormValues): CardPatch {
  const patch: CardPatch = {};
  if (values.deckId !== card.deckId) patch.deckId = values.deckId;
  if (values.term !== card.term) patch.term = values.term;
  if (values.meaning !== (card.meaning ?? "")) {
    patch.meaning = values.meaning;
    patch.meaningSource = "manual";
  }
  if (values.example !== (card.example ?? "")) {
    patch.example = values.example;
    patch.exampleSource = "manual";
  }
  // Emptied beside a new example, the AI's translation is the AI's to write again, not a clear.
  if (values.exampleTranslation !== (card.exampleTranslation ?? "")) {
    const refresh =
      !values.exampleTranslation &&
      card.exampleTranslationSource === "ai" &&
      patch.example !== undefined;
    if (!refresh) {
      patch.exampleTranslation = values.exampleTranslation;
      if (values.exampleTranslation) patch.exampleTranslationSource = "manual";
    }
  }
  if (values.pronunciation !== (card.pronunciation ?? "")) {
    patch.pronunciation = values.pronunciation;
    patch.pronunciationSource = "manual";
  }
  if (values.notes !== (card.notes ?? "")) {
    patch.notes = values.notes;
    patch.notesSource = "manual";
  }
  if (values.hint !== (card.hint ?? "")) {
    patch.hint = values.hint;
    if (values.hint) patch.hintSource = "manual";
  }
  if (values.source !== (card.source ?? "")) patch.source = values.source;
  if (values.language !== card.language) patch.language = values.language;
  if (values.sectionId !== card.sectionId) patch.sectionId = values.sectionId;
  if (!same(values.tags, card.tags)) patch.tags = values.tags;
  const current = card.reviewModes?.map(modeKey) ?? null;
  if (!same(values.reviewModes, current)) {
    patch.reviewModes = values.reviewModes?.map(modeOf) ?? null;
  }
  return patch;
}

const pictureChanged = (
  draft: PictureDraft,
  description: string | undefined,
  current: CardImage | null,
) => {
  if (draft.kind === "file" || draft.kind === "link") return true;
  if (draft.kind === "none") return !!current;
  return description !== undefined && description !== (current?.description ?? "");
};

/** Whether the form holds anything a save would write, so closing it would lose work. */
export function hasChanges(card: Card, values: CardFormValues): boolean {
  if (Object.keys(cardPatch(card, values)).length) return true;
  return (
    pictureChanged(values.picture, values.description, card.image) ||
    pictureChanged(values.hintPicture, undefined, card.hintImage ?? null)
  );
}

async function writePicture(
  card: Card,
  draft: PictureDraft,
  text: string | undefined,
  current: CardImage | null,
  role: PictureRole,
): Promise<Card | null> {
  const description = text || undefined;
  if (draft.kind === "file") {
    return api.uploadCardImage(card.id, draft.file, card.imageVersion, description, role);
  }
  if (draft.kind === "link") {
    return api.importCardImage(
      card.id,
      { url: draft.url, description, version: card.imageVersion },
      role,
    );
  }
  if (draft.kind === "none") {
    return current ? api.archiveCardImage(card.id, card.imageVersion, role) : null;
  }
  if (text !== undefined && text !== (current?.description ?? "")) {
    return api.describeCardImage(
      card.id,
      { description: text || null, version: card.imageVersion },
      role,
    );
  }
  return null;
}

export const saveHintPicture = (card: Card, draft: PictureDraft) =>
  writePicture(card, draft, undefined, card.hintImage ?? null, "hint");

export const withPicturesOf = (written: Card, seen: Card): Card => ({
  ...written,
  image: seen.image,
  hintImage: seen.hintImage,
  imageVersion: seen.imageVersion,
});

export async function seenAfterConflict(error: unknown, seen: Card): Promise<Card | null> {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const rows = await api.deckCards(seen.deckId).catch(() => []);
  const fresh = rows.find((row) => row.card.id === seen.id)?.card;
  if (!fresh) return null;
  return {
    ...seen,
    image: seen.image && fresh.image,
    hintImage: seen.hintImage && fresh.hintImage,
    imageVersion: fresh.imageVersion,
  };
}

const landed = new WeakMap<object, Card>();

export const landedBefore = (error: unknown) =>
  (typeof error === "object" && error && landed.get(error)) || null;

/**
 * Sends the card's picture, then the hint's, after the card is written, since a new card has no id
 * until then. Resolves with the card as it stands afterwards, or null when neither changed.
 */
export async function savePicture(card: Card, values: CardFormValues): Promise<Card | null> {
  const picture = await writePicture(
    card,
    values.picture,
    values.description,
    card.image,
    "picture",
  );
  const after = { ...(picture ?? card), hintImage: card.hintImage };
  const hint = await saveHintPicture(after, values.hintPicture).catch((error: unknown) => {
    if (picture && typeof error === "object" && error) landed.set(error, picture);
    throw error;
  });
  return hint ?? picture;
}

/** Everything a card write can change on screen: the deck lists, reviews and the card's history. */
export function refreshAfterCardWrite(qc: QueryClient, cardId?: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["decks"] }),
    qc.invalidateQueries({ queryKey: ["queue"] }),
    qc.invalidateQueries({ queryKey: ["rounds"] }),
    // Activity lists the cards an app wrote, so an edit from there refreshes the terms it shows.
    qc.invalidateQueries({ queryKey: ["activity"] }),
    // A search or a duplicate check that ran before the write would miss or keep the card.
    qc.invalidateQueries({ queryKey: ["cards", "search"] }),
    ...(cardId ? [qc.invalidateQueries({ queryKey: ["cards", cardId, "history"] })] : []),
  ]);
}
