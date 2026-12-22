import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const title = "Hint picture";

const root = resolve(fileURLToPath(new URL("../../../..", import.meta.url)));
const SCENE = "A maharaja in an orange turban waves from the door of a small house";
const HINT = "A maharaja waves from the door of his little house.";
const cards = {};

function scenePng() {
  const png = join(mkdtempSync(join(tmpdir(), "lymi-hint-picture-")), "scene.png");
  const svg = join(root, "apps/web/src/client/design/maja-scene.svg");
  execFileSync("sips", ["-s", "format", "png", svg, "--out", png], { stdio: "ignore" });
  return readFileSync(png);
}

export function hintPictureApi(api) {
  const post = (path, body) =>
    api(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const scene = scenePng();
  const deckWith = async (name, word, hint) => {
    const deck = await post("/api/decks", { name, defaultLanguage: "et" });
    const { card } = await post("/api/cards", {
      deckId: deck.id,
      ...word,
      enrich: false,
      ...(hint ? { hint } : {}),
    });
    const form = new FormData();
    form.append("file", new File([scene], "scene.png", { type: "image/png" }));
    form.append("description", SCENE);
    await api(`/api/cards/${card.id}/hint-image`, { method: "PUT", body: form });
    return { deck: deck.id, card: card.id };
  };
  return { post, deckWith };
}

export async function env({ api }) {
  const { deckWith } = hintPictureApi(api);
  const scene = await deckWith("Scene only", {
    term: "maja",
    meaning: "house",
    example: "See maja on vana.",
  });
  const both = await deckWith("Words and scene", { term: "majake", meaning: "little house" }, HINT);
  Object.assign(cards, { scene: scene.card, both: both.card });
  return {
    SCENE_DECK: scene.deck,
    BOTH_DECK: both.deck,
    SCENE_CARD: scene.card,
    BOTH_CARD: both.card,
  };
}

export async function check({ api, poll }) {
  return poll(async () => {
    const graded = async (id) => (await api(`/api/cards/${id}/history`)).reviews[0];
    const peeked = await graded(cards.scene);
    const unaided = await graded(cards.both);
    if (peeked?.aid !== "hint") throw new Error("The peek at the scene is not on its grade");
    if (!unaided || unaided.aid)
      throw new Error("The scene shown after the reveal counted as help");
    return { peeked, unaided };
  });
}
