import type { Card, QueueItem } from "@lymi/client/api";
import { expect, it } from "vitest";
import { picturesAhead, picturesPast } from "./pictures-ahead";

const item = (id: string, pictures: { image?: string; hintImage?: string }) =>
  ({
    card: {
      id,
      image: pictures.image ? { id: pictures.image } : null,
      hintImage: pictures.hintImage ? { id: pictures.hintImage } : null,
    },
  }) as unknown as QueueItem;

it("takes both pictures of the card on screen and the three after it", () => {
  const ahead = picturesAhead(item("a", { image: "a-own", hintImage: "a-hint" }), [
    item("b", { hintImage: "b-hint" }),
    item("c", {}),
    item("d", { image: "d-own" }),
    item("e", { image: "e-own" }),
  ]);
  expect(ahead.map((image) => image.id)).toEqual(["a-own", "a-hint", "b-hint", "d-own"]);
});

it("takes the pictures a card was given during the review over the ones it arrived with", () => {
  const given = item("a", { hintImage: "a-new" }).card as Card;
  const ahead = picturesAhead(item("a", { hintImage: "a-old" }), [], new Map([["a", given]]));
  expect(ahead.map((image) => image.id)).toEqual(["a-new"]);
});

it("drops the oldest pictures past the limit, but none the review is about to show", () => {
  const files = [
    { name: "oldest.webp", lastModified: 1 },
    { name: "newest.webp", lastModified: 4 },
    { name: "old.webp", lastModified: 2 },
    { name: "new.webp", lastModified: 3 },
  ];
  const past = picturesPast(2, files, new Set(["oldest"]));
  expect(past.map((file) => file.name)).toEqual(["old.webp"]);
});
