import { api, type Card } from "@lymi/client/api";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Picture } from "./model";

const { resized } = vi.hoisted(() => ({ resized: [] as object[] }));
vi.mock("expo-file-system", () => ({
  File: class {
    constructor(public uri: string) {}
  },
}));
vi.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg", PNG: "png" },
  ImageManipulator: {
    manipulate: () => ({
      resize(to: object) {
        resized.push(to);
        return this;
      },
      renderAsync: async () => ({ saveAsync: async () => ({ uri: "file:///smaller.jpg" }) }),
    }),
  },
}));

const { addPictures, savePictures } = await import("./picture-writes");

const card = { id: "c1", imageVersion: "v1", image: null, hintImage: null } as unknown as Card;
const photo = (name: string, size?: Picture["size"]): Picture => ({
  uri: `file:///${name}.jpg`,
  name: `${name}.jpg`,
  type: "image/jpeg",
  description: "",
  ...(size ? { size } : {}),
});
const upload = vi.spyOn(api, "uploadCardImage");
const stored = vi.spyOn(api, "deckCards");
const sent = () =>
  upload.mock.calls.map(([, file, version, , role]) => ({
    uri: (file as unknown as { uri: string }).uri,
    version,
    role,
  }));

beforeEach(() => {
  upload.mockReset();
  stored.mockReset();
  stored.mockResolvedValue([{ card, state: null }]);
  resized.length = 0;
  let version = 1;
  upload.mockImplementation(async () => ({ ...card, imageVersion: `v${++version}` }));
});

describe("saving a card's pictures", () => {
  it("sends the hint's picture against the version the card's own picture left", async () => {
    await savePictures(card, { picture: photo("own"), hint: photo("scene") }, () => {});
    expect(sent()).toEqual([
      { uri: "file:///own.jpg", version: "v1", role: "picture" },
      { uri: "file:///scene.jpg", version: "v2", role: "hint" },
    ]);
  });

  it("keeps words still waiting to be sent, which the server's answer lacks", async () => {
    const cards: Card[] = [];
    const worded = { ...card, hint: "a maharaja" } as Card;
    await savePictures(worded, { hint: photo("scene") }, (saved) => cards.push(saved));
    expect(cards).toEqual([{ ...worded, imageVersion: "v2" }]);
  });

  it("reports the picture that landed before the hint's was refused", async () => {
    upload.mockImplementationOnce(async () => ({ ...card, imageVersion: "v2" }));
    upload.mockImplementationOnce(async () => {
      throw new Error("refused");
    });
    const landed: unknown[] = [];
    const saving = savePictures(
      card,
      { picture: photo("own"), hint: photo("scene") },
      (saved, role) => landed.push([saved.imageVersion, role]),
    );
    await expect(saving).rejects.toThrow("refused");
    expect(landed).toEqual([["v2", "picture"]]);
  });

  it("scales a full-size photo down, since the server takes 10 MB", async () => {
    await savePictures(card, { hint: photo("tall", { width: 6000, height: 8000 }) }, () => {});
    expect(resized).toEqual([{ height: 2048 }]);
    expect(sent()[0]?.uri).toBe("file:///smaller.jpg");
  });
});

describe("adding a new card's pictures", () => {
  it("still sends the hint's picture when the card's own is refused, and keeps the refused one", async () => {
    const own = photo("own");
    upload.mockImplementationOnce(async () => {
      throw new Error("refused");
    });
    const { card: after, missed } = await addPictures(card, { picture: own, hint: photo("scene") });
    expect(missed).toEqual({ picture: own });
    expect(after.imageVersion).toBe("v2");
  });

  it("goes on from the card as stored when a picture landed but its answer was lost", async () => {
    const landed = { ...card, imageVersion: "v7", image: { id: "own" } } as unknown as Card;
    stored.mockResolvedValue([{ card: landed, state: null }]);
    upload.mockImplementationOnce(async () => {
      throw new Error("lost");
    });
    const { missed } = await addPictures(card, { picture: photo("own"), hint: photo("scene") });
    expect(missed).toBeNull();
    expect(sent()[1]).toEqual({ uri: "file:///scene.jpg", version: "v7", role: "hint" });
  });
});
