import { crc32, deflateSync } from "node:zlib";
import type { ReviewMode } from "@lymi/core";
import { and, eq } from "@lymi/core/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { type Db, schema } from "../db";
import type { AnalyticsWriter } from "./analytics";
import {
  archiveCardImage,
  cardImageFile,
  describeCardImage,
  importCardImage,
  importCardImageFile,
  restoreCardImage,
  storeImportedImage,
  uploadCardImage,
} from "./card-images";
import { addCards, showCard, updateCard } from "./cards";
import type { ServiceContext } from "./context";
import { createDeck, listDeckCards } from "./decks";
import { drawableCount } from "./draw";
import { join } from "./members";
import { gradeCard, reviewQueue } from "./review";
import { learner, type TestBindings, testDb } from "./test-db";

let db: Db;
let env: TestBindings;
let dispose: () => Promise<void>;
let owner: ServiceContext;
let member: ServiceContext;
let stranger: ServiceContext;

beforeAll(async () => {
  ({ db, env, dispose } = await testDb());
  owner = await learner(db, "owner", "Owner");
  member = await learner(db, "member", "Member");
  stranger = await learner(db, "stranger", "Stranger");
}, 60_000);
afterAll(async () => dispose());

/** A solid-colour RGBA PNG, built by hand so the test needs no image library. */
function png(width: number, height: number) {
  const row = [0, ...Array.from({ length: width }, () => [40, 90, 200, 255]).flat()];
  const raw = Buffer.from(Array.from({ length: height }, () => row).flat());
  const chunk = (kind: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(kind, "ascii"), data]);
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk("IHDR", header),
      chunk("IDAT", deflateSync(raw)),
      chunk("IEND", Buffer.alloc(0)),
    ]),
  );
}

const jpeg = png(2000, 1000);

function ascii(text: string) {
  return [...text].map((c) => c.charCodeAt(0));
}

/** An in-memory bucket that remembers what was put and deleted. */
function bucket() {
  const objects = new Map<string, Uint8Array>();
  const deleted: string[] = [];
  const fake = {
    objects,
    deleted,
    async put(key: string, value: Uint8Array) {
      objects.set(key, value);
    },
    async get(key: string) {
      const value = objects.get(key);
      return value
        ? { body: new Blob([value as Uint8Array<ArrayBuffer>]).stream(), size: value.length }
        : null;
    },
    async delete(key: string) {
      deleted.push(key);
      objects.delete(key);
    },
  };
  return fake as typeof fake & R2Bucket;
}

const processor = () => env.IMAGES;

const signModes: ReviewMode[] = [
  { cue: "term", target: "meaning" },
  { cue: "image", target: "meaning" },
];

async function signCard(term: string, modes = signModes) {
  const deck = await createDeck(owner, { name: `Signs ${term}` });
  const [added] = await addCards(owner, [
    { deckId: deck.id, term, meaning: `${term} meaning`, reviewModes: modes },
  ]);
  if (added?.status !== "added") throw new Error("card not added");
  return { deck, card: added.card };
}

const statesOf = (cardId: string, userId = "owner") =>
  db
    .select()
    .from(schema.cardStates)
    .where(and(eq(schema.cardStates.cardId, cardId), eq(schema.cardStates.userId, userId)));

describe("card pictures", () => {
  it("stores a normalized private copy and opens picture review only once it is described", async () => {
    const { deck, card } = await signCard("stop");
    const store = bucket();

    const bare = await uploadCardImage(
      owner,
      card.id,
      jpeg,
      { version: null },
      { bucket: store, images: processor() },
    );
    expect(bare.image).toMatchObject({
      width: 1600,
      height: 800,
      contentType: "image/webp",
      description: null,
    });
    expect(bare.image?.url).toBe(`/api/cards/${card.id}/image/${bare.image?.id}`);
    expect(JSON.stringify(bare)).not.toContain("users/");
    expect((await statesOf(card.id)).map((s) => s.mode)).toEqual(["term_to_meaning"]);

    const described = await describeCardImage(owner, card.id, {
      description: "A red octagon with white letters",
      version: bare.imageVersion,
    });
    expect((await statesOf(card.id)).map((s) => s.mode).sort()).toEqual([
      "image_to_meaning",
      "term_to_meaning",
    ]);

    // Two due modes of one card never share a session.
    const queue = await reviewQueue(owner, { deckId: deck.id });
    expect(queue.items.filter((item) => item.card.id === card.id)).toHaveLength(1);
    expect(queue.total).toBe(1);
    expect(described.image?.description).toBe("A red octagon with white letters");
  });

  it("refuses a description that gives the answer away, before any bytes are stored", async () => {
    const { card } = await signCard("yield");
    const store = bucket();
    await expect(
      uploadCardImage(
        owner,
        card.id,
        jpeg,
        { description: "The YIELD sign" },
        { bucket: store, images: processor() },
      ),
    ).rejects.toMatchObject({
      reason: "description_reveals_answer",
      details: [{ path: ["description"], field: "term", matched: "yield" }],
    });
    expect(store.objects.size).toBe(0);
  });

  it("keeps the current picture when a replacement fails, and refuses SVG and animation", async () => {
    const { card } = await signCard("merge");
    const store = bucket();
    const first = await uploadCardImage(
      owner,
      card.id,
      jpeg,
      { description: "Two lanes joining" },
      { bucket: store, images: processor() },
    );

    const broken = {
      input: () => {
        throw new Error("decoder said something about the picture");
      },
    } as unknown as ImagesBinding;
    const failure = await uploadCardImage(
      owner,
      card.id,
      jpeg,
      {},
      { bucket: store, images: broken },
    ).catch((e: Error) => e);
    expect(failure).toMatchObject({ code: "invalid" });
    expect(JSON.stringify(failure)).not.toContain("decoder said");
    const svg = Uint8Array.from(ascii("<svg/>"));
    await expect(
      uploadCardImage(owner, card.id, svg, {}, { bucket: store, images: processor() }),
    ).rejects.toThrow("JPEG, PNG");

    const now = await showCard(owner, card.id);
    expect(now.image?.id).toBe(first.image?.id);
    expect(now.imageVersion).toBe(first.imageVersion);
    expect(store.objects.size).toBe(1);
  });

  it("replaces a picture without touching schedules, and a stale write gets a conflict", async () => {
    const { card } = await signCard("roundabout", [
      { cue: "image", target: "meaning" },
      { cue: "term", target: "meaning" },
    ]);
    const store = bucket();
    const deps = { bucket: store, images: processor() };
    const first = await uploadCardImage(
      owner,
      card.id,
      jpeg,
      { description: "Three arrows in a circle" },
      deps,
    );
    await gradeCard(owner, {
      cardId: card.id,
      mode: { cue: "image", target: "meaning" },
      rating: 3,
      reviewedAt: new Date(Date.now() - 1_000),
    });
    const graded = (await statesOf(card.id)).find((s) => s.mode === "image_to_meaning");

    const second = await uploadCardImage(
      owner,
      card.id,
      jpeg,
      { version: first.imageVersion },
      deps,
    );
    expect(second.image?.id).not.toBe(first.image?.id);
    expect((await statesOf(card.id)).find((s) => s.mode === "image_to_meaning")).toEqual(graded);

    await expect(
      uploadCardImage(owner, card.id, jpeg, { version: first.imageVersion }, deps),
    ).rejects.toMatchObject({ code: "conflict" });
    const rows = await db
      .select()
      .from(schema.cardImages)
      .where(eq(schema.cardImages.cardId, card.id));
    expect(rows.map((r) => r.status).sort()).toEqual(["active", "replaced"]);
    // The replaced version keeps its bytes; the refused write left none behind.
    expect(store.objects.size).toBe(2);
  });

  it("lets only one of two concurrent changes from the same read land", async () => {
    const { card } = await signCard("detour");
    const store = bucket();
    const deps = { bucket: store, images: processor() };
    const results = await Promise.allSettled([
      uploadCardImage(owner, card.id, jpeg, {}, deps),
      uploadCardImage(owner, card.id, jpeg, {}, deps),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(store.objects.size).toBe(1);
    const active = await db
      .select()
      .from(schema.cardImages)
      .where(and(eq(schema.cardImages.cardId, card.id), eq(schema.cardImages.status, "active")));
    expect(active).toHaveLength(1);
  });

  it("pauses picture review on archive and resumes the same schedule on restore", async () => {
    const { deck, card } = await signCard("crossing", [
      { cue: "image", target: "term" },
      { cue: "meaning", target: "term" },
    ]);
    const deps = { bucket: bucket(), images: processor() };
    await uploadCardImage(
      owner,
      card.id,
      jpeg,
      { description: "Figures walking over stripes" },
      deps,
    );
    const pictureState = (await statesOf(card.id)).find((s) => s.mode === "image_to_term");
    // Graded yesterday: one mode of a card per day, so a grade today would hold the picture back.
    await gradeCard(owner, {
      cardId: card.id,
      mode: { cue: "meaning", target: "term" },
      rating: 4,
      reviewedAt: new Date(Date.now() - 86_400_000 - 1_000),
    });

    const archived = await archiveCardImage(owner, card.id, {});
    expect(archived.image).toBeNull();
    const queue = await reviewQueue(owner, { deckId: deck.id });
    expect(queue.items.map((item) => item.mode)).not.toContainEqual({
      cue: "image",
      target: "term",
    });
    expect(await statesOf(card.id)).toContainEqual(pictureState);

    const restored = await restoreCardImage(owner, card.id, { version: archived.imageVersion });
    expect(restored.image?.description).toBe("Figures walking over stripes");
    const after = await reviewQueue(owner, { deckId: deck.id });
    expect(after.items).toContainEqual(
      expect.objectContaining({
        stateId: pictureState?.id,
        mode: { cue: "image", target: "term" },
      }),
    );
    expect(after.items.find((i) => i.stateId === pictureState?.id)).not.toHaveProperty("direction");
    await expect(restoreCardImage(owner, card.id, {})).rejects.toMatchObject({ code: "conflict" });
  });

  it("asks a picture-only card by picture, and by its term until it has one", async () => {
    const { deck, card } = await signCard("sign-only", [{ cue: "image", target: "meaning" }]);
    const asked = async () =>
      (await reviewQueue(owner, { deckId: deck.id })).items.map((item) => item.mode);

    expect(await asked()).toEqual([{ cue: "term", target: "meaning" }]);

    const deps = { bucket: bucket(), images: processor() };
    await uploadCardImage(
      owner,
      card.id,
      jpeg,
      { description: "A blue square with a white P" },
      deps,
    );
    expect(await asked()).toEqual([{ cue: "image", target: "meaning" }]);
    expect((await drawableCount(owner, { zone: "UTC" })) >= 1).toBe(true);

    await archiveCardImage(owner, card.id, {});
    expect(await asked()).toEqual([{ cue: "term", target: "meaning" }]);
  });

  it("asks a card by text again when a picture it gained picture-only modes for is archived", async () => {
    const deck = await createDeck(owner, { name: "Signs later" });
    const [added] = await addCards(owner, [{ deckId: deck.id, term: "later", meaning: "Later" }]);
    if (added?.status !== "added") throw new Error("card not added");
    const deps = { bucket: bucket(), images: processor() };
    await uploadCardImage(owner, added.card.id, jpeg, { description: "A blue square" }, deps);
    await updateCard(owner, added.card.id, { reviewModes: [{ cue: "image", target: "term" }] });
    const asked = async () =>
      (await reviewQueue(owner, { deckId: deck.id })).items.map((item) => item.mode);
    expect(await asked()).toEqual([{ cue: "image", target: "term" }]);

    await archiveCardImage(owner, added.card.id, {});
    expect(await asked()).toEqual([{ cue: "meaning", target: "term" }]);
  });

  it("shows a picture card's picture-mode progress in the deck list", async () => {
    const { deck, card } = await signCard("listed", [{ cue: "image", target: "meaning" }]);
    const deps = { bucket: bucket(), images: processor() };
    await uploadCardImage(owner, card.id, jpeg, { description: "A green arrow" }, deps);
    await gradeCard(owner, {
      cardId: card.id,
      mode: { cue: "image", target: "meaning" },
      rating: 3,
      reviewedAt: new Date(Date.now() - 1_000),
    });

    const [row] = await listDeckCards(owner, deck.id);
    expect(row?.state?.mode).toEqual({ cue: "image", target: "meaning" });
    expect(row?.state?.state).not.toBe(0);
  });

  it("serves the picture to members, gives members their own picture states, and hides it from strangers", async () => {
    const { deck, card } = await signCard("parking");
    const store = bucket();
    const shown = await uploadCardImage(
      owner,
      card.id,
      jpeg,
      { description: "White letter on blue" },
      { bucket: store, images: processor() },
    );
    await join(member, deck.id);

    expect((await statesOf(card.id, "member")).map((s) => s.mode).sort()).toEqual([
      "image_to_meaning",
      "term_to_meaning",
    ]);
    const file = await cardImageFile(member, card.id, shown.image?.id ?? "", store);
    expect(file.image.contentType).toBe("image/webp");
    await expect(
      cardImageFile(stranger, card.id, shown.image?.id ?? "", store),
    ).rejects.toMatchObject({ code: "not_found" });
    await expect(
      uploadCardImage(member, card.id, jpeg, {}, { bucket: store, images: processor() }),
    ).rejects.toMatchObject({ code: "forbidden" });
    expect(await drawableCount(member, { zone: "UTC" })).toBeGreaterThan(0);
  });

  it("asks a captured picture's modes of its owner alone, and hides it from members", async () => {
    const { deck, card } = await signCard("platform");
    const store = bucket();
    const [row] = await db.select().from(schema.cards).where(eq(schema.cards.id, card.id));
    if (!row) throw new Error("card missing");
    await storeImportedImage(
      owner,
      row,
      jpeg,
      "A train at a station",
      { bucket: store, images: processor() },
      true,
    );
    await join(member, deck.id);

    expect((await statesOf(card.id)).map((s) => s.mode).sort()).toEqual([
      "image_to_meaning",
      "term_to_meaning",
    ]);
    expect((await statesOf(card.id, "member")).map((s) => s.mode)).toEqual(["term_to_meaning"]);
    expect((await showCard(member, card.id)).image).toBeNull();
    expect((await showCard(owner, card.id)).image).toMatchObject({
      description: "A train at a station",
    });
  });

  it("imports from a public link without keeping the link", async () => {
    const { card } = await signCard("bump");
    const fetcher = async () => new Response(jpeg);
    const imported = await importCardImage(
      owner,
      card.id,
      {
        url: "https://images.example.org/bump.jpg?sig=secret",
        description: "A small hill drawn in a triangle",
      },
      { bucket: bucket(), images: processor(), fetcher },
    );
    expect(imported.image).toMatchObject({ source: "url", sourceHost: "images.example.org" });
    const audit = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, card.id));
    expect(JSON.stringify(audit)).not.toContain("secret");
    expect(JSON.stringify(await db.select().from(schema.cardImages))).not.toContain("secret");
  });
});

describe("hint pictures", () => {
  function recorded() {
    const capture = vi.fn();
    const analytics: AnalyticsWriter = { capture, writeDataPoint: vi.fn() };
    return { analytics, events: () => capture.mock.calls.map((call) => call[0]) };
  }

  it("keeps a file from the conversation as an upload, with no trace of its temporary link", async () => {
    const { card } = await signCard("ferry crossing");
    const { analytics, events } = recorded();
    const mcp: ServiceContext = { ...owner, actor: "mcp", analytics };
    const imported = await importCardImageFile(
      mcp,
      card.id,
      {
        downloadUrl: "https://files.example.org/file_123?sig=secret",
        description: "Three foxes chasing each other round a tree",
      },
      { bucket: bucket(), images: processor(), fetcher: async () => new Response(jpeg) },
      "hint",
    );

    expect(imported.image).toBeNull();
    expect(imported.hintImage).toMatchObject({ source: "upload", sourceHost: null });
    expect(events()).toEqual([{ name: "hint_picture_set", source: "file", channel: "mcp" }]);
    const audit = await db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, card.id));
    const stored = JSON.stringify([audit, await db.select().from(schema.cardImages), events()]);
    expect(stored).not.toContain("secret");
    expect(stored).not.toContain("files.example.org");
  });

  it("refuses a conversation file sent with a stale version, keeping the newer picture", async () => {
    const { card } = await signCard("tram stop");
    const deps = { bucket: bucket(), images: processor(), fetcher: async () => new Response(jpeg) };
    const first = await uploadCardImage(owner, card.id, jpeg, {}, deps, "hint");
    const newer = await uploadCardImage(owner, card.id, jpeg, {}, deps, "hint");

    await expect(
      importCardImageFile(
        owner,
        card.id,
        { downloadUrl: "https://files.example.org/file_123", version: first.imageVersion },
        deps,
        "hint",
      ),
    ).rejects.toMatchObject({ code: "conflict" });
    expect((await showCard(owner, card.id)).hintImage?.id).toBe(newer.hintImage?.id);
  });

  it("refuses a conversation file whose description names the term, without downloading it", async () => {
    const { card } = await signCard("level crossing");
    const fetcher = vi.fn(async () => new Response(jpeg));

    await expect(
      importCardImageFile(
        owner,
        card.id,
        {
          downloadUrl: "https://files.example.org/file_123",
          description: "A sign for a level crossing",
        },
        { bucket: bucket(), images: processor(), fetcher },
      ),
    ).rejects.toMatchObject({ reason: "description_reveals_answer" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("says a conversation file expired, not a link the assistant never sent", async () => {
    const { card } = await signCard("cattle grid");
    const fetcher = async () => new Response("expired", { status: 403 });

    await expect(
      importCardImageFile(
        owner,
        card.id,
        { downloadUrl: "https://files.example.org/file_123" },
        { bucket: bucket(), images: processor(), fetcher },
        "hint",
      ),
    ).rejects.toThrow("That file did not download as a picture.");
  });

  it("gives the hint its own picture beside the card's, replaced and archived on its own", async () => {
    const { card } = await signCard("give-way");
    const { analytics, events } = recorded();
    const mcp: ServiceContext = { ...owner, actor: "mcp", analytics };
    const deps = { bucket: bucket(), images: processor() };
    const own = await uploadCardImage(
      owner,
      card.id,
      jpeg,
      { description: "A white triangle with a red border" },
      deps,
    );

    const scene = await uploadCardImage(
      mcp,
      card.id,
      jpeg,
      { description: "A knight bowing to let give-way meaning pass first" },
      deps,
      "hint",
    );
    expect(scene.image?.id).toBe(own.image?.id);
    expect(scene.hintImage).toMatchObject({
      description: "A knight bowing to let give-way meaning pass first",
      width: 1600,
      height: 800,
    });
    expect(scene.hintImage?.id).not.toBe(own.image?.id);
    expect(events()).toEqual([{ name: "hint_picture_set", source: "upload", channel: "mcp" }]);

    const replaced = await uploadCardImage(owner, card.id, jpeg, {}, deps, "hint");
    expect(replaced.image?.id).toBe(own.image?.id);
    expect(replaced.hintImage?.id).not.toBe(scene.hintImage?.id);
    await expect(
      cardImageFile(owner, card.id, scene.hintImage?.id ?? "", deps.bucket),
    ).rejects.toMatchObject({ code: "not_found" });
    const file = await cardImageFile(owner, card.id, replaced.hintImage?.id ?? "", deps.bucket);
    expect(file.image.id).toBe(replaced.hintImage?.id);

    const archived = await archiveCardImage(owner, card.id, {}, "hint");
    expect(archived.hintImage).toBeNull();
    expect(archived.image?.id).toBe(own.image?.id);
    await expect(
      uploadCardImage(owner, card.id, jpeg, { version: scene.imageVersion }, deps, "hint"),
    ).rejects.toMatchObject({ code: "conflict" });
    const restored = await restoreCardImage(owner, card.id, {}, "hint");
    expect(restored.hintImage?.id).toBe(replaced.hintImage?.id);

    const actions = await db
      .select({ action: schema.auditLog.action })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.entityId, card.id));
    expect(actions.map((row) => row.action).filter((a) => a.endsWith("_image"))).toEqual([
      "set_image",
      "set_hint_image",
      "set_hint_image",
      "archive_hint_image",
      "restore_hint_image",
    ]);
  });

  it("keeps picture review paused while only the hint has a picture", async () => {
    const { deck, card } = await signCard("hint-only", [{ cue: "image", target: "meaning" }]);
    const deps = { bucket: bucket(), images: processor() };
    const asked = async () =>
      (await reviewQueue(owner, { deckId: deck.id })).items.map((item) => item.mode);
    await uploadCardImage(owner, card.id, jpeg, { description: "A blue square" }, deps);
    await archiveCardImage(owner, card.id, {});

    await uploadCardImage(owner, card.id, jpeg, { description: "A scene" }, deps, "hint");

    expect(await asked()).toEqual([{ cue: "term", target: "meaning" }]);
  });

  it("says when a peek showed the hint's picture", async () => {
    const { card } = await signCard("hairpin", [{ cue: "term", target: "meaning" }]);
    const deps = { bucket: bucket(), images: processor() };
    await uploadCardImage(owner, card.id, jpeg, {}, deps, "hint");
    const { analytics, events } = recorded();

    await gradeCard(
      { ...owner, analytics },
      { cardId: card.id, mode: { cue: "term", target: "meaning" }, rating: 3, aid: "hint" },
    );

    expect(events()).toContainEqual(
      expect.objectContaining({ name: "review_graded", aid: "hint", hint_picture: true }),
    );
  });
});
