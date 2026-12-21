import type { QueueItem } from "@lymi/client/api";
import { expect, it } from "vitest";
import { picturesAhead } from "./pictures-ahead";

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
