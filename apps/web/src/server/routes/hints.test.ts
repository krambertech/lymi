// The HTTP contract of a card's hint and of a grade the hint helped; the rules are service tests.
import { AddCardOutcomeOut, CardHistoryOut, CardOut, DeckOut, GradeOut, UndoOut } from "@lymi/core";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { PICTURES } from "../dev/pictures";
import * as posthog from "../posthog";
import { json, type Session, type TestApp, testApp } from "../test-app";

let app: TestApp;
let learner: Session;

beforeAll(async () => {
  app = await testApp();
  learner = await app.signUp("hint-route");
}, 60_000);
afterEach(() => vi.restoreAllMocks());

async function hintedCard(term: string) {
  const deck = await app.fetch("/api/decks", {
    ...json({ name: `Hints ${term}`, defaultLanguage: "et" }),
    as: learner,
  });
  const deckId = DeckOut.parse(await deck.json()).id;
  const added = await app.fetch("/api/cards", {
    ...json({ deckId, term, meaning: "snow", hint: " A luminous street ", enrich: false }),
    as: learner,
  });
  const outcome = AddCardOutcomeOut.parse(await added.json());
  if (outcome.status !== "added") throw new Error("not added");
  return outcome.card;
}

const grade = (cardId: string, rating: number, extra: Record<string, unknown> = {}) =>
  app.fetch("/api/review/grade", {
    ...json({
      cardId,
      mode: { cue: "term", target: "meaning" },
      rating,
      timezone: "UTC",
      ...extra,
    }),
    as: learner,
  });

const history = async (cardId: string) =>
  CardHistoryOut.parse(
    await (await app.fetch(`/api/cards/${cardId}/history`, { as: learner })).json(),
  );

describe("hints", () => {
  it("takes a hint on add and edit, the learner's unless the caller names the lesson", async () => {
    const card = await hintedCard("lumi");
    expect(card).toMatchObject({ hint: "A luminous street", hintSource: "manual" });

    const patched = await app.fetch(`/api/cards/${card.id}`, {
      ...json({ hint: "Lumi lights the street", hintSource: "lesson" }, { method: "PATCH" }),
      as: learner,
    });
    expect(CardOut.parse(await patched.json())).toMatchObject({
      hint: "Lumi lights the street",
      hintSource: "lesson",
    });

    const cleared = await app.fetch(`/api/cards/${card.id}`, {
      ...json({ hint: "" }, { method: "PATCH" }),
      as: learner,
    });
    expect(CardOut.parse(await cleared.json())).toMatchObject({ hint: null, hintSource: null });

    const ai = await app.fetch(`/api/cards/${card.id}`, {
      ...json({ hint: "Mine", hintSource: "ai" }, { method: "PATCH" }),
      as: learner,
    });
    expect(ai.status).toBe(400);

    // A source alone says nothing about a hint that is not there.
    const sourceOnly = await app.fetch(`/api/cards/${card.id}`, {
      ...json({ hintSource: "lesson" }, { method: "PATCH" }),
      as: learner,
    });
    expect(CardOut.parse(await sourceOnly.json())).toMatchObject({ hint: null, hintSource: null });
  });

  it("records a peek with the grade, refuses Easy after one, and Undo takes both back", async () => {
    const card = await hintedCard("lumi2");
    const easy = await grade(card.id, 4, { aid: "hint" });
    expect(easy.status).toBe(400);
    expect((await history(card.id)).reviews).toEqual([]);

    const good = GradeOut.parse(await (await grade(card.id, 3, { aid: "hint" })).json());
    expect((await history(card.id)).reviews).toMatchObject([{ rating: 3, aid: "hint" }]);

    const undone = await app.fetch("/api/review/undo", {
      ...json({ reviewId: good.reviewId }),
      as: learner,
    });
    expect(undone.status).toBe(200);
    expect(UndoOut.parse(await undone.json()).day.attempts).toBe(0);

    // An unaided recall is unchanged: no aid, and Easy is allowed.
    await grade(card.id, 4, { reviewedAt: new Date(Date.now() + 60_000).toISOString() });
    expect((await history(card.id)).reviews[0]).toMatchObject({ rating: 4, aid: null });
  });
});

describe("the hint's old name", () => {
  it("takes a hook queued before the rename as the hint", async () => {
    const card = await hintedCard("lumi3");
    const patched = await app.fetch(`/api/cards/${card.id}`, {
      ...json({ hook: "Lumi lights the street", hookSource: "lesson" }, { method: "PATCH" }),
      as: learner,
    });
    expect(await patched.json()).toMatchObject({
      hint: "Lumi lights the street",
      hintSource: "lesson",
    });
  });

  it("keeps a queued grade that names its aid hook, stored as hint", async () => {
    const card = await hintedCard("lumi4");
    expect((await grade(card.id, 4, { aid: "hook" })).status).toBe(400);
    expect((await grade(card.id, 3, { aid: "hook" })).status).toBe(200);
    expect((await history(card.id)).reviews).toMatchObject([{ rating: 3, aid: "hint" }]);
  });
});

async function setScene(cardId: string) {
  const picture = PICTURES["la finestra"];
  if (!picture) throw new Error("picture fixture missing");
  const form = new FormData();
  form.append(
    "file",
    new File([Uint8Array.from(atob(picture.png), (c) => c.charCodeAt(0))], "scene.png"),
  );
  form.append("description", "A snowball rolling down a lit street");
  const encoded = new Response(form);
  const bytes = await encoded.arrayBuffer();
  return app.fetch(`/api/cards/${cardId}/hint-image`, {
    method: "PUT",
    body: bytes,
    headers: {
      "content-type": encoded.headers.get("content-type") ?? "",
      "content-length": String(bytes.byteLength),
    },
    as: learner,
  });
}

describe("hint pictures", () => {
  it("gives the hint a picture of its own, served to the learner and archived apart from the card's", async () => {
    const card = await hintedCard("lumepall");
    const set = await setScene(card.id);
    expect(set.status).toBe(200);
    const withScene = CardOut.parse(await set.json());
    expect(withScene.image).toBeNull();
    expect(withScene.hintImage).toMatchObject({
      description: "A snowball rolling down a lit street",
      contentType: "image/webp",
    });

    const file = await app.fetch(withScene.hintImage?.url ?? "", { as: learner });
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("image/webp");

    const archived = await app.fetch(`/api/cards/${card.id}/hint-image/archive`, {
      ...json({ version: withScene.imageVersion }),
      as: learner,
    });
    expect(CardOut.parse(await archived.json()).hintImage).toBeNull();
    const noPicture = await app.fetch(`/api/cards/${card.id}/image/archive`, {
      ...json({}),
      as: learner,
    });
    expect(noPicture.status).toBe(404);
  });

  it.each([
    ["ios", "1.0.1", undefined],
    ["ios", "1.0.2", true],
    ["android", "1.0.1", undefined],
    ["android", "1.0.2", true],
  ])("counts the picture in a peek on %s %s: %s", async (platform, version, counted) => {
    const card = await hintedCard(`lumi ${platform} ${version}`);
    expect((await setScene(card.id)).status).toBe(200);
    const capture = vi.fn();
    vi.spyOn(posthog, "productAnalytics").mockReturnValue({
      writeDataPoint: () => {},
      capture,
      flush: async () => {},
      run: (work) => work(),
    });

    const graded = await app.fetch("/api/review/grade", {
      ...json(
        { cardId: card.id, mode: { cue: "term", target: "meaning" }, rating: 3, aid: "hint" },
        { headers: { "x-lymi-client": `platform=${platform}; version=${version}; build=7` } },
      ),
      as: learner,
    });

    expect(graded.status).toBe(200);
    const events = capture.mock.calls.map(([event]) => event);
    const review = events.find((event) => event.name === "review_graded");
    expect(review).toMatchObject({ aid: "hint" });
    expect(review.hint_picture).toBe(counted);
  });
});
