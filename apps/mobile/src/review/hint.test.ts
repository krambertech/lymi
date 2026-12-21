import type { CardImage } from "@lymi/client/api";
import { describe, expect, it } from "vitest";
import { hintOf, hintShows } from "./hint";

const scene: CardImage = {
  id: "scene",
  url: "/api/cards/c1/image/scene",
  contentType: "image/webp",
  width: 800,
  height: 600,
  byteSize: 1,
  description: "A maharaja at his door",
  source: "upload",
  sourceHost: null,
  createdBy: "mcp",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
};
const card = (hint: string | null, hintImage?: CardImage | null) => ({
  hint,
  hintSource: hint ? ("manual" as const) : null,
  hintImage,
});
const unseen = { revealed: false, peeked: false, shown: false };

describe("hintOf", () => {
  it("counts a picture alone as the card's hint", () => {
    expect(hintOf(card(null, scene))).toEqual({ text: null, source: null, image: scene });
  });

  it("finds no hint without words or a picture, and on a card kept before hints had pictures", () => {
    expect(hintOf(card(null, null))).toBeNull();
    expect(hintOf(card(null))).toBeNull();
    expect(hintOf(card("maharaja"))).toMatchObject({ text: "maharaja", image: null });
  });

  it("keeps the picture beside words written in this review", () => {
    expect(hintOf(card("old", scene), { text: "new", source: "ai" })).toEqual({
      text: "new",
      source: "ai",
      image: scene,
    });
  });
});

describe("hintShows", () => {
  it("keeps a picture out of sight until a peek or the reveal", () => {
    const hint = hintOf(card(null, scene));
    expect(hintShows(hint, unseen)).toBe(false);
    expect(hintShows(hint, { ...unseen, peeked: true })).toBe(true);
    expect(hintShows(hint, { ...unseen, revealed: true })).toBe(true);
  });

  it("leaves a hint in words alone waiting for Show hint after the reveal", () => {
    const hint = hintOf(card("maharaja", null));
    expect(hintShows(hint, { ...unseen, revealed: true })).toBe(false);
    expect(hintShows(hint, { ...unseen, revealed: true, shown: true })).toBe(true);
  });
});
