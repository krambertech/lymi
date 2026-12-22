import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CardFormValues } from "../components/card-form";
import type { Card } from "./api";
import { cardPatch, hasChanges, landedBefore, savePicture, withPicturesOf } from "./card-writes";

const api = vi.hoisted(() => ({
  uploadCardImage: vi.fn(),
  importCardImage: vi.fn(),
  describeCardImage: vi.fn(),
  archiveCardImage: vi.fn(),
}));
vi.mock("./api", () => ({ api }));

const values = (p: Partial<CardFormValues> = {}): CardFormValues => ({
  deckId: "d1",
  term: "sbrigarsi",
  meaning: "",
  pronunciation: "",
  example: "",
  exampleTranslation: "",
  notes: "",
  hint: "",
  source: "",
  tags: [],
  language: "it",
  reviewModes: null,
  picture: { kind: "none" },
  description: "",
  hintPicture: { kind: "none" },
  sectionId: null,
  ...p,
});

const card: Card = {
  id: "c1",
  userId: "u1",
  deckId: "d1",
  term: "sbrigarsi",
  normalizedTerm: "sbrigarsi",
  meaning: "to hurry up",
  pronunciation: null,
  example: null,
  exampleTranslation: null,
  exampleTranslationSource: null,
  exampleTranslationStale: false,
  exampleTranslationStatus: null,
  notes: null,
  hint: null,
  hintSource: null,
  language: "it",
  tags: ["verbs"],
  source: "Lesson 14",
  sectionId: null,
  directions: null,
  reviewModes: null,
  image: null,
  imageVersion: null,
  importId: null,
  externalId: null,
  meaningSource: "ai",
  exampleSource: null,
  pronunciationSource: null,
  notesSource: null,
  enrichmentStatus: null,
  enrichmentFields: null,
  audioKey: null,
  audioSource: null,
  createdBy: "user",
  archivedAt: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
  important: false,
};

describe("cardPatch", () => {
  const unchanged = values({ meaning: "to hurry up", tags: ["verbs"], source: "Lesson 14" });

  it("is empty when nothing changed", () => {
    expect(cardPatch(card, unchanged)).toEqual({});
  });

  it("sends only what changed, and a changed meaning becomes the learner's", () => {
    expect(
      cardPatch(card, { ...unchanged, meaning: "to get a move on", tags: ["verbs", "lesson"] }),
    ).toEqual({ meaning: "to get a move on", meaningSource: "manual", tags: ["verbs", "lesson"] });
  });

  it("clears text with an empty string and follows the deck again with null", () => {
    const own: Card = { ...card, reviewModes: [{ cue: "term", target: "meaning" }] };
    expect(cardPatch(own, { ...unchanged, source: "" })).toEqual({
      source: "",
      reviewModes: null,
    });
  });

  it("makes a changed hint the learner's, even one the AI drafted", () => {
    const drafted: Card = { ...card, hint: "Hurry up the brigade", hintSource: "ai" };
    const kept = values({
      meaning: "to hurry up",
      tags: ["verbs"],
      source: "Lesson 14",
      hint: "Hurry up the brigade",
    });
    expect(cardPatch(drafted, kept)).toEqual({});
    expect(cardPatch(drafted, { ...kept, hint: "Brigade, hurry" })).toEqual({
      hint: "Brigade, hurry",
      hintSource: "manual",
    });
    // A cleared hint has no source to claim.
    expect(cardPatch(drafted, { ...kept, hint: "" })).toEqual({ hint: "" });
  });
});

describe("hasChanges", () => {
  const unchanged = values({ meaning: "to hurry up", tags: ["verbs"], source: "Lesson 14" });
  const file = new File(["x"], "sign.png", { type: "image/png" });

  it("is false for a form left as the card was", () => {
    expect(hasChanges(card, unchanged)).toBe(false);
  });

  it("counts a typed field and a chosen picture", () => {
    expect(hasChanges(card, { ...unchanged, notes: "reflexive" })).toBe(true);
    expect(hasChanges(card, { ...unchanged, picture: { kind: "file", file } })).toBe(true);
  });
});

describe("hint pictures", () => {
  const unchanged = values({ meaning: "to hurry up", tags: ["verbs"], source: "Lesson 14" });
  const file = new File(["x"], "scene.png", { type: "image/png" });
  const scene = {
    id: "i2",
    url: "/api/cards/c1/image/i2",
    width: 800,
    height: 600,
    description: null,
    createdBy: "mcp",
  } as Card["image"] & {};

  beforeEach(() => {
    for (const fn of Object.values(api)) fn.mockReset();
  });

  it("counts a chosen or removed hint picture as a change", () => {
    const withScene: Card = { ...card, hintImage: scene };
    const kept = { ...unchanged, hintPicture: { kind: "current", image: scene } as const };
    expect(hasChanges(withScene, kept)).toBe(false);
    expect(hasChanges(card, { ...unchanged, hintPicture: { kind: "file", file } })).toBe(true);
    expect(hasChanges(withScene, unchanged)).toBe(true);
  });

  it("keeps the description an app wrote until the picture is replaced, then drops it", async () => {
    const described = { ...scene, description: "A maharaja at a door" };
    const withScene: Card = { ...card, imageVersion: "v1", hintImage: described };
    const kept = { ...unchanged, hintPicture: { kind: "current", image: described } as const };
    expect(hasChanges(withScene, kept)).toBe(false);
    expect(await savePicture(withScene, kept)).toBeNull();
    expect(api.describeCardImage).not.toHaveBeenCalled();

    api.uploadCardImage.mockResolvedValueOnce({ ...card, imageVersion: "v2" });
    await savePicture(withScene, { ...unchanged, hintPicture: { kind: "file", file } });
    expect(api.uploadCardImage).toHaveBeenCalledExactlyOnceWith(
      "c1",
      file,
      "v1",
      undefined,
      "hint",
    );
  });

  it("sends the hint picture after the card's own, from the version that write left", async () => {
    api.uploadCardImage
      .mockResolvedValueOnce({ ...card, imageVersion: "v2" })
      .mockResolvedValueOnce({ ...card, imageVersion: "v3", hintImage: scene });
    const saved = await savePicture(
      { ...card, imageVersion: "v1" },
      { ...unchanged, picture: { kind: "file", file }, hintPicture: { kind: "file", file } },
    );
    expect(api.uploadCardImage).toHaveBeenNthCalledWith(1, "c1", file, "v1", undefined, "picture");
    expect(api.uploadCardImage).toHaveBeenNthCalledWith(2, "c1", file, "v2", undefined, "hint");
    expect(saved?.imageVersion).toBe("v3");
  });

  it("refused on the hint picture, hands back the card the picture moved on, for the next save", async () => {
    const refused = new Error("Not a picture");
    api.uploadCardImage
      .mockResolvedValueOnce({ ...card, imageVersion: "v2" })
      .mockRejectedValueOnce(refused);
    const both = {
      ...unchanged,
      picture: { kind: "file", file } as const,
      hintPicture: { kind: "file", file } as const,
    };
    const error = await savePicture({ ...card, imageVersion: "v1" }, both).catch((e: unknown) => e);
    expect(error).toBe(refused);
    expect(landedBefore(error)?.imageVersion).toBe("v2");
  });

  it("leaves nothing landed when the card's own picture is the one refused", async () => {
    const refused = new Error("Too large");
    api.uploadCardImage.mockRejectedValueOnce(refused);
    const error = await savePicture(
      { ...card, imageVersion: "v1" },
      { ...unchanged, picture: { kind: "file", file } },
    ).catch((e: unknown) => e);
    expect(landedBefore(error)).toBeNull();
  });

  it("leaves pictures added since the form opened, and sends a change with the version it saw", async () => {
    const seen: Card = { ...card, imageVersion: "v1" };
    const written: Card = { ...card, imageVersion: "v2", image: scene, hintImage: scene };
    expect(await savePicture(withPicturesOf(written, seen), unchanged)).toBeNull();
    expect(api.archiveCardImage).not.toHaveBeenCalled();

    api.uploadCardImage.mockResolvedValueOnce(written);
    const chosen = { ...unchanged, hintPicture: { kind: "file", file } as const };
    await savePicture(withPicturesOf(written, seen), chosen);
    expect(api.uploadCardImage).toHaveBeenCalledWith("c1", file, "v1", undefined, "hint");
  });

  it("archives a removed hint picture and leaves the card's own alone", async () => {
    api.archiveCardImage.mockResolvedValueOnce({ ...card, hintImage: null });
    await savePicture({ ...card, imageVersion: "v1", hintImage: scene }, unchanged);
    expect(api.archiveCardImage).toHaveBeenCalledExactlyOnceWith("c1", "v1", "hint");
  });
});
