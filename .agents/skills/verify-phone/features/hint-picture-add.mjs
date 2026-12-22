import { hintPictureApi } from "./hint-picture.mjs";

export const title = "Add a hint picture";

const TERM = "maja";
const WORDS = "A maharaja waves from the door";
const MORE = " of his little house by the sea";
const REVIEWED = "aken";
let reviewed;

export async function env({ api }) {
  const { post, deckWith } = hintPictureApi(api);
  const added = await post("/api/decks", { name: "Eesti keel", defaultLanguage: "et" });
  const edited = await deckWith("Kodu", { term: "majake", meaning: "little house" }, WORDS);
  const scene = await deckWith("Toad", { term: "tuba", meaning: "room" });
  const review = await post("/api/decks", { name: "Aknad", defaultLanguage: "et" });
  const { card } = await post("/api/cards", {
    deckId: review.id,
    term: REVIEWED,
    meaning: "window",
    enrich: false,
  });
  reviewed = card.id;
  return {
    TERM,
    MEANING: "house",
    WORDS,
    MORE,
    ADD_DECK: added.id,
    EDIT_DECK: edited.deck,
    EDIT_CARD: edited.card,
    SCENE_DECK: scene.deck,
    SCENE_CARD: scene.card,
    REVIEW_DECK: review.id,
  };
}

export async function check({ api, poll }) {
  return poll(async () => {
    const { cards } = await api(`/api/cards?query=${encodeURIComponent(TERM)}`);
    const made = cards.find((c) => c.term === TERM);
    if (made?.hint !== WORDS + MORE || !made.hintImage)
      throw new Error("The new card lacks its hint's words or picture");
    if (made.image) throw new Error("The hint's picture became the card's own");
    const found = await api(`/api/cards?query=${encodeURIComponent(REVIEWED)}`);
    const hinted = found.cards.find((c) => c.id === reviewed);
    if (hinted?.hint !== WORDS || !hinted.hintImage)
      throw new Error("The hint written in review lacks its words or picture");
    return { made: made.hintImage.id, hinted: hinted.hintImage.id };
  });
}
