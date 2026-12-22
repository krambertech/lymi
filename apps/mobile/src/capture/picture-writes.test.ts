import { ApiError, api, type Card } from "@lymi/client/api";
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

const { addPictures, afterFailure, savePictures, seeing } = await import("./picture-writes");

const card = { id: "c1", imageVersion: "v1", image: null, hintImage: null } as unknown as Card;
const photo = (name: string, size?: Picture["size"]): Picture => ({
  uri: `file:///${name}.jpg`,
  name: `${name}.jpg`,
  type: "image/jpeg",
  description: "",
  ...(size ? { size } : {}),
});
const upload = vi.spyOn(api, "uploadCardImage");
const archive = vi.spyOn(api, "archiveCardImage");
const stored = vi.spyOn(api, "deckCards");
const sent = () =>
  upload.mock.calls.map(([, file, version, , role]) => ({
    uri: (file as unknown as { uri: string }).uri,
    version,
    role,
  }));

beforeEach(() => {
  upload.mockReset();
  archive.mockReset();
  archive.mockResolvedValue(card);
  stored.mockReset();
  stored.mockResolvedValue([{ card, state: null }]);
  resized.length = 0;
  let version = 1;
  upload.mockImplementation(async () => ({ ...card, imageVersion: `v${++version}` }));
});

describe("saving a card's pictures", () => {
  it("sends the hint's picture against the version the card's own picture left", async () => {
    await savePictures(card, card, { picture: photo("own"), hint: photo("scene") }, () => {});
    expect(sent()).toEqual([
      { uri: "file:///own.jpg", version: "v1", role: "picture" },
      { uri: "file:///scene.jpg", version: "v2", role: "hint" },
    ]);
  });

  it("keeps words still waiting to be sent, which the server's answer lacks", async () => {
    const cards: Card[] = [];
    const worded = { ...card, hint: "a maharaja" } as Card;
    await savePictures(worded, card, { hint: photo("scene") }, (saved) => cards.push(saved));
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
      card,
      { picture: photo("own"), hint: photo("scene") },
      (saved, role) => landed.push([saved.imageVersion, role]),
    );
    await expect(saving).rejects.toThrow("refused");
    expect(landed).toEqual([["v2", "picture"]]);
  });

  it("scales a full-size photo down, since the server takes 10 MB", async () => {
    await savePictures(
      card,
      card,
      { hint: photo("tall", { width: 6000, height: 8000 }) },
      () => {},
    );
    expect(resized).toEqual([{ height: 2048 }]);
    expect(sent()[0]?.uri).toBe("file:///smaller.jpg");
  });
});

describe("a picture changed elsewhere while the form was open", () => {
  const theirs = { ...card, imageVersion: "v9", hintImage: { id: "theirs" } } as unknown as Card;
  const conflict = new ApiError(409, "The picture changed since this card was read.");

  it("sends the version the learner saw, though saving the words returned a newer one", async () => {
    await savePictures(theirs, card, { hint: photo("mine") }, () => {});
    expect(sent()).toEqual([{ uri: "file:///mine.jpg", version: "v1", role: "hint" }]);
  });

  it("never archives a hint picture the learner has not seen", async () => {
    upload.mockResolvedValue(theirs);
    await savePictures(theirs, card, { picture: photo("own"), hint: null }, () => {});
    expect(archive).not.toHaveBeenCalled();
  });

  it("saves the learner's choice on the next try", async () => {
    stored.mockResolvedValue([{ card: theirs, state: null }]);
    const again = await afterFailure(conflict, card, card, { hint: photo("mine") });
    expect(again?.card.hintImage).toEqual({ id: "theirs" });
    await savePictures(card, again!.seen, { hint: photo("mine") }, () => {});
    expect(sent()).toEqual([{ uri: "file:///mine.jpg", version: "v9", role: "hint" }]);
  });

  it("archives a picture that arrived after another was chosen, once the learner saw it", async () => {
    const seen = seeing(seeing(null, card, "picture"), theirs, "hint");
    await savePictures(card, seen, { hint: null }, () => {});
    expect(archive).toHaveBeenCalledWith("c1", "v1", "hint");
  });

  it("can take off a picture that landed though its answer was lost", async () => {
    stored.mockResolvedValue([{ card: theirs, state: null }]);
    const after = await afterFailure(new ApiError(0, "No connection"), card, card, {
      hint: photo("mine"),
    });
    expect(after?.conflict).toBe(false);
    await savePictures(card, after!.seen, { hint: null }, () => {});
    expect(archive).toHaveBeenCalledWith("c1", "v1", "hint");
  });

  it("leaves a picture the learner never tried to add out of a retry", async () => {
    stored.mockResolvedValue([{ card: theirs, state: null }]);
    const changes = { picture: photo("own"), hint: null };
    const after = await afterFailure(new ApiError(0, "No connection"), card, card, changes);
    expect(after?.seen.hintImage).toBeNull();
  });

  it("rereads nothing when the server refused the picture itself", async () => {
    const refused = new ApiError(413, "Too large");
    expect(await afterFailure(refused, card, card, { hint: photo("mine") })).toBeNull();
    expect(stored).not.toHaveBeenCalled();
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
