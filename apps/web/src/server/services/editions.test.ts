import { EDITION_IMPORT_CARDS, EditionImportInput, type PublicationInput } from "@lymi/core";
import { loadPublicDeck } from "@lymi/core/catalog/server";
import { and, eq, isNull, sql } from "@lymi/core/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../db";
import { schema } from "../db";
import { cardImageFile } from "./card-images";
import { addCards, updateCard } from "./cards";
import type { ServiceContext } from "./context";
import { createDeck, listDeckCards, listDecks, updateDeck } from "./decks";
import {
  approveEdition,
  importEdition,
  listEditions,
  publishEdition,
  withdrawEdition,
} from "./editions";
import { addPublishedDeck, previewPublication, publishDeck } from "./publications";
import { createSection, listSections } from "./sections";
import { createSeries } from "./series";
import { updateSettings } from "./settings";
import { learner, testDb } from "./test-db";
import { batchRacedBy } from "./test-race";

/** Localized editions of one published deck. ADR 0015. */
let db: Db;
let dispose: () => Promise<void>;
let lymi: ServiceContext;
let mari: ServiceContext;
let anna: ServiceContext;
let bohdan: ServiceContext;
const publishers = new Set(["lymi@lymi.test", "mari@lymi.test"]);

beforeAll(async () => {
  ({ db, dispose } = await testDb());
  lymi = await learner(db, "lymi", "Lymi Publisher Account");
  mari = await learner(db, "mari", "Mari, another publisher");
  anna = await learner(db, "anna", "Anna");
  bohdan = await learner(db, "bohdan", "Bohdan");
}, 60_000);

/** The same account calling with its own write-scoped key: actor `api`, named on every row. */
function withKey(ctx: ServiceContext, name = "Release key"): ServiceContext {
  return { ...ctx, actor: "api", client: `key-${ctx.userId}`, clientName: name };
}

/** Every audit row written against this deck, oldest first. */
async function auditRows(deckId: string) {
  return db
    .select()
    .from(schema.auditLog)
    .where(and(eq(schema.auditLog.entity, "deck"), eq(schema.auditLog.entityId, deckId)))
    .orderBy(schema.auditLog.createdAt);
}

afterAll(async () => {
  await dispose();
});

const publication = (slug: string): PublicationInput => ({
  slug,
  summary: "Words and phrases for your first weeks in Estonia.",
  publisher: "Lymi",
  meaningLanguage: "en",
  sources: [],
});

/** A published Estonian deck with one section and two cards, in its original English edition. */
async function estonian(slug: string) {
  const deck = await createDeckFor(slug);
  await publishDeck(lymi, deck.deckId, publication(slug), publishers);
  return deck;
}

async function createDeckFor(slug: string) {
  const deck = await createDeck(lymi, { name: `Everyday Estonian ${slug}`, defaultLanguage: "et" });
  const greetings = await createSection(lymi, deck.id, { name: "Greetings" });
  const outcomes = await addCards(lymi, [
    { deckId: deck.id, sectionId: greetings.id, term: `tere ${slug}`, meaning: "hello" },
    { deckId: deck.id, sectionId: greetings.id, term: `leib ${slug}`, meaning: "bread" },
  ]);
  const ids = outcomes.map((outcome) => {
    if (outcome.status !== "added") throw new Error("card not added");
    return outcome.card.id;
  });
  return { deckId: deck.id, sectionId: greetings.id, cardIds: ids as [string, string] };
}

function ukrainian(deck: Awaited<ReturnType<typeof estonian>>): EditionImportInput {
  return {
    deck: { provenance: "human", name: "Естонська на щодень", summary: "Перші тижні в Естонії." },
    sections: [{ sectionId: deck.sectionId, provenance: "human", name: "Вітання" }],
    cards: [
      { cardId: deck.cardIds[0], provenance: "human", meaning: "привіт" },
      { cardId: deck.cardIds[1], provenance: "human", meaning: "хліб" },
    ],
  };
}

/** Each card's meaning by its term, so the assertion does not depend on the list's order. */
function meanings(rows: { card: { term: string; meaning: string | null } }[]) {
  return Object.fromEntries(rows.map((row) => [row.card.term, row.card.meaning]));
}

/** Write, sign off and publish a whole Ukrainian edition. */
async function publishUkrainian(deck: Awaited<ReturnType<typeof estonian>>) {
  await importEdition(lymi, deck.deckId, "uk", ukrainian(deck), publishers);
  await approveEdition(lymi, deck.deckId, "uk", {}, publishers);
  return publishEdition(lymi, deck.deckId, "uk", publishers);
}

describe("an edition's own rows", () => {
  it("leaves an ordinary deck with none", async () => {
    await createDeckFor("ordinary");
    const rows = await db.select().from(schema.cardLocalizations);
    const editions = await db.select().from(schema.deckEditions);
    expect(rows).toEqual([]);
    expect(editions).toEqual([]);
  });

  it("lands as a draft and reports what is missing", async () => {
    const deck = await estonian("drafted");
    const report = await importEdition(lymi, deck.deckId, "uk", ukrainian(deck), publishers);
    expect(report).toMatchObject({ language: "uk", status: "draft", total: 4, missing: 4 });
    expect(report.blockers).toContain("The deck's name and summary are not signed off.");
    const [row] = await db
      .select()
      .from(schema.cardLocalizations)
      .where(eq(schema.cardLocalizations.cardId, deck.cardIds[0]));
    expect(row).toMatchObject({ status: "draft", provenance: "human", approvedBy: null });
  });

  it("refuses the deck's own language, and a card from another deck", async () => {
    const deck = await estonian("refusals");
    const other = await createDeckFor("elsewhere");
    await expect(
      importEdition(lymi, deck.deckId, "en", ukrainian(deck), publishers),
    ).rejects.toThrow(/original edition/);
    await expect(
      importEdition(
        lymi,
        deck.deckId,
        "uk",
        { sections: [], cards: [{ cardId: other.cardIds[0], provenance: "ai" }] },
        publishers,
      ),
    ).rejects.toThrow(/not an active card/);
  });
});

describe("a long edition", () => {
  it("writes, signs off and publishes a deck of 120 cards", async () => {
    const deck = await createDeck(lymi, { name: "Long", defaultLanguage: "et" });
    const outcomes = await addCards(
      lymi,
      Array.from({ length: 120 }, (_, i) => ({
        deckId: deck.id,
        term: `sona-${i}`,
        meaning: `word ${i}`,
      })),
    );
    const cardIds = outcomes.map((outcome) => {
      if (outcome.status !== "added") throw new Error("card not added");
      return outcome.card.id;
    });
    await publishDeck(lymi, deck.id, publication("long-edition"), publishers);
    await importEdition(
      lymi,
      deck.id,
      "uk",
      {
        deck: { provenance: "imported", name: "Довга", summary: "Довга колода." },
        sections: [],
        cards: cardIds.map((cardId, i) => ({
          cardId,
          provenance: "imported" as const,
          meaning: `слово ${i}`,
        })),
      },
      publishers,
    );
    await approveEdition(lymi, deck.id, "uk", {}, publishers);
    const published = await publishEdition(lymi, deck.id, "uk", publishers);
    expect(published).toMatchObject({ status: "published", total: 121, ready: 121, missing: 0 });

    await addPublishedDeck(bohdan, "long-edition", "uk");
    const read = await listDeckCards(bohdan, deck.id);
    expect(read).toHaveLength(120);
    expect(meanings(read)["sona-7"]).toBe("слово 7");
  }, 60_000);
});

/** A published deck of `count` cards spread over `sections` sections, each card already voiced. */
async function bigDeck(slug: string, count: number, sections: number) {
  const deck = await createDeck(lymi, { name: `Big ${slug}`, defaultLanguage: "et" });
  const sectionIds: string[] = [];
  for (let s = 0; s < sections; s++) {
    sectionIds.push((await createSection(lymi, deck.id, { name: `Part ${s + 1}` })).id);
  }
  const cardIds: string[] = [];
  for (let start = 0; start < count; start += 200) {
    const outcomes = await addCards(
      lymi,
      Array.from({ length: Math.min(200, count - start) }, (_, i) => ({
        deckId: deck.id,
        sectionId: sectionIds[(start + i) % sections],
        term: `${slug}-${start + i}`,
        meaning: `word ${start + i}`,
      })),
    );
    for (const outcome of outcomes) {
      if (outcome.status !== "added") throw new Error("card not added");
      cardIds.push(outcome.card.id);
    }
  }
  await db
    .update(schema.cards)
    .set({ audioKey: sql`'audio/' || ${schema.cards.id}` })
    .where(eq(schema.cards.deckId, deck.id));
  await publishDeck(lymi, deck.id, publication(slug), publishers);
  return { deckId: deck.id, sectionIds, cardIds };
}

/** A big deck's Ukrainian edition in parts of at most the cap; the deck and sections ride on the first. */
function bigEdition(deck: Awaited<ReturnType<typeof bigDeck>>): EditionImportInput[] {
  const parts: EditionImportInput[] = [];
  for (let start = 0; start < deck.cardIds.length; start += EDITION_IMPORT_CARDS) {
    parts.push({
      ...(start === 0
        ? {
            deck: { provenance: "imported" as const, name: "Велика", summary: "Велика колода." },
            sections: deck.sectionIds.map((sectionId, s) => ({
              sectionId,
              provenance: "imported" as const,
              name: `Частина ${s + 1}`,
            })),
          }
        : { sections: [] }),
      cards: deck.cardIds.slice(start, start + EDITION_IMPORT_CARDS).map((cardId, i) => ({
        cardId,
        provenance: "imported" as const,
        meaning: `слово ${start + i}`,
      })),
    });
  }
  return parts;
}

describe("an edition past the per-call cap", () => {
  it("refuses more than the cap in one call", () => {
    const parsed = EditionImportInput.safeParse({
      cards: Array.from({ length: EDITION_IMPORT_CARDS + 1 }, (_, i) => ({
        cardId: `card-${i}`,
        provenance: "imported",
        meaning: "x",
      })),
    });
    expect(parsed.success).toBe(false);
    expect(JSON.stringify(parsed.error?.issues)).toContain("at most 500 cards per call");
  });

  it("lands every part in one edition and publishes a 1,001-card deck with sections as one deck", async () => {
    const deck = await bigDeck("big-edition", 1001, 3);
    const key = withKey(lymi);
    const [first, ...rest] = bigEdition(deck);
    if (!first) throw new Error("no parts");
    expect([first, ...rest].map((part) => part.cards.length)).toEqual([500, 500, 1]);

    await importEdition(key, deck.deckId, "uk", first, publishers);
    // Half an edition cannot be published, even signed off.
    await approveEdition(key, deck.deckId, "uk", {}, publishers);
    await expect(publishEdition(key, deck.deckId, "uk", publishers)).rejects.toThrow(/not ready/);

    for (const part of rest) await importEdition(key, deck.deckId, "uk", part, publishers);
    await approveEdition(key, deck.deckId, "uk", {}, publishers);
    const published = await publishEdition(key, deck.deckId, "uk", publishers);
    expect(published).toMatchObject({ status: "published", total: 1 + 3 + 1001, missing: 0 });

    const page = await loadPublicDeck(db, "big-edition", "uk");
    if (page.status !== "published") throw new Error(page.status);
    expect(page.deck.sections.map((section) => section.name)).toEqual([
      "Частина 1",
      "Частина 2",
      "Частина 3",
    ]);
    const cards = page.deck.sections.flatMap((section) => section.cards);
    expect(cards).toHaveLength(1001);
    expect(cards.find((card) => card.term === "big-edition-1000")?.meaning).toBe("слово 1000");

    // Writing an edition never touches a card's clip, so nothing is voiced again.
    const clips = await db
      .select({ id: schema.cards.id, audioKey: schema.cards.audioKey })
      .from(schema.cards)
      .where(eq(schema.cards.deckId, deck.deckId));
    expect(clips.every((row) => row.audioKey === `audio/${row.id}`)).toBe(true);
  }, 180_000);

  it("writes nothing of a failed part, keeps the original live, and finishes on a retry", async () => {
    const deck = await bigDeck("failed-part", 501, 2);
    const other = await createDeckFor("failed-part-other");
    const key = withKey(lymi);
    const [first, second] = bigEdition(deck);
    if (!first || !second) throw new Error("no parts");
    await importEdition(key, deck.deckId, "uk", first, publishers);
    const broken = {
      ...second,
      cards: [
        ...second.cards,
        { cardId: other.cardIds[0], provenance: "imported" as const, meaning: "x" },
      ],
    };
    await expect(importEdition(key, deck.deckId, "uk", broken, publishers)).rejects.toThrow(
      /not an active card/,
    );
    const written = await db
      .select()
      .from(schema.cardLocalizations)
      .where(eq(schema.cardLocalizations.cardId, deck.cardIds[500] ?? ""));
    expect(written).toEqual([]);
    await approveEdition(key, deck.deckId, "uk", {}, publishers);
    await expect(publishEdition(key, deck.deckId, "uk", publishers)).rejects.toThrow(/not ready/);
    const page = await loadPublicDeck(db, "failed-part", "uk");
    if (page.status !== "published") throw new Error(page.status);
    expect(page.deck).toMatchObject({ meaningLanguage: "en", editions: ["en"] });

    await importEdition(key, deck.deckId, "uk", second, publishers);
    await approveEdition(key, deck.deckId, "uk", {}, publishers);
    await expect(publishEdition(key, deck.deckId, "uk", publishers)).resolves.toMatchObject({
      status: "published",
      missing: 0,
    });
  }, 180_000);
});

describe("what an edition may change", () => {
  it("refuses a localized term unless the publication declares one", async () => {
    const deck = await estonian("shared-terms");
    await expect(
      importEdition(
        lymi,
        deck.deckId,
        "uk",
        {
          sections: [],
          cards: [{ cardId: deck.cardIds[0], provenance: "ai", term: "привіт", meaning: "привіт" }],
        },
        publishers,
      ),
    ).rejects.toThrow(/terms are shared by every edition/);
  });

  it("takes one when the publication asks its terms to be localized", async () => {
    const deck = await createDeckFor("own-terms");
    await publishDeck(
      lymi,
      deck.deckId,
      { ...publication("own-terms"), editionFields: ["term", "meaning"] },
      publishers,
    );
    await importEdition(
      lymi,
      deck.deckId,
      "uk",
      {
        deck: { provenance: "human", name: "Своя", summary: "Своя колода." },
        sections: [{ sectionId: deck.sectionId, provenance: "human", name: "Вітання" }],
        cards: deck.cardIds.map((cardId, i) => ({
          cardId,
          provenance: "human" as const,
          term: `термін-${i}`,
          meaning: `значення ${i}`,
        })),
      },
      publishers,
    );
    await approveEdition(lymi, deck.deckId, "uk", {}, publishers);
    await publishEdition(lymi, deck.deckId, "uk", publishers);
    await addPublishedDeck(bohdan, "own-terms", "uk");
    const read = await listDeckCards(bohdan, deck.deckId);
    expect(read.map((row) => row.card.term).sort()).toEqual(["термін-0", "термін-1"]);
  });

  it("keeps a republished publication's declared fields when they are left out", async () => {
    const deck = await createDeckFor("kept-fields");
    await publishDeck(
      lymi,
      deck.deckId,
      { ...publication("kept-fields"), editionFields: ["term", "meaning"] },
      publishers,
    );
    await publishDeck(lymi, deck.deckId, publication("kept-fields"), publishers);
    expect((await listEditions(lymi, deck.deckId)).editionFields).toEqual(["term", "meaning"]);
  });
});

describe("signing off an edition", () => {
  it("refuses an MCP client, an AI job and the system, and records who signed off", async () => {
    const deck = await estonian("approval");
    await importEdition(lymi, deck.deckId, "uk", ukrainian(deck), publishers);
    for (const actor of ["mcp", "ai", "system"] as const) {
      await expect(
        approveEdition({ ...lymi, actor }, deck.deckId, "uk", {}, publishers),
      ).rejects.toThrow(/Only a publisher/);
    }
    const report = await approveEdition(lymi, deck.deckId, "uk", {}, publishers);
    expect(report).toMatchObject({ missing: 0, stale: 0, ready: 4, blockers: [] });
    const [row] = await db
      .select()
      .from(schema.cardLocalizations)
      .where(eq(schema.cardLocalizations.cardId, deck.cardIds[0]));
    expect(row).toMatchObject({ status: "approved", approvedBy: "lymi" });
  });

  it("signs off the series name with the rest of the edition", async () => {
    const deck = await estonian("with-series");
    const made = await createSeries(lymi, { name: "Estonian", deckIds: [deck.deckId] });
    await importEdition(
      lymi,
      deck.deckId,
      "uk",
      { ...ukrainian(deck), series: { provenance: "human", name: "Естонська" } },
      publishers,
    );
    await approveEdition(lymi, deck.deckId, "uk", {}, publishers);
    const [row] = await db
      .select()
      .from(schema.seriesLocalizations)
      .where(eq(schema.seriesLocalizations.seriesId, made.id));
    expect(row).toMatchObject({ status: "approved", approvedBy: "lymi", name: "Естонська" });
  });

  it("refuses an id that names nothing in the deck", async () => {
    const deck = await estonian("unknown-id");
    await importEdition(lymi, deck.deckId, "uk", ukrainian(deck), publishers);
    await expect(
      approveEdition(lymi, deck.deckId, "uk", { cardIds: ["not-a-card"] }, publishers),
    ).rejects.toThrow(/is not in the deck/);
  });

  it("is refused to a learner who is not a publisher", async () => {
    const deck = await estonian("outsider");
    await expect(
      importEdition(anna, deck.deckId, "uk", ukrainian(deck), publishers),
    ).rejects.toThrow();
  });
});

describe("a publisher's API key", () => {
  it("signs off and publishes an edition, and names the key in the log", async () => {
    const deck = await estonian("key-release");
    const key = withKey(lymi, "Lymi release key");
    await importEdition(key, deck.deckId, "uk", ukrainian(deck), publishers);
    const approved = await approveEdition(key, deck.deckId, "uk", {}, publishers);
    expect(approved).toMatchObject({ status: "draft", missing: 0, stale: 0, blockers: [] });

    const published = await publishEdition(key, deck.deckId, "uk", publishers);
    expect(published).toMatchObject({ status: "published" });
    await addPublishedDeck(bohdan, "key-release", "uk");
    expect(meanings(await listDeckCards(bohdan, deck.deckId))["tere key-release"]).toBe("привіт");

    // The key's own name is copied onto the row, so a revoked key stays named in Activity.
    const rows = await auditRows(deck.deckId);
    const byAction = new Map(rows.map((row) => [row.action, row]));
    for (const action of ["approve_edition", "publish_edition"]) {
      expect(byAction.get(action)).toMatchObject({
        actor: "api",
        userId: "lymi",
        actorClient: "key-lymi",
        actorClientName: "Lymi release key",
      });
    }
    const [signedOff] = await db
      .select()
      .from(schema.cardLocalizations)
      .where(eq(schema.cardLocalizations.cardId, deck.cardIds[0]));
    expect(signedOff).toMatchObject({ status: "approved", approvedBy: "lymi" });
  });

  it("is refused to a learner who is not a publisher, and to a publisher who is not the owner", async () => {
    const deck = await estonian("key-boundaries");
    await importEdition(lymi, deck.deckId, "uk", ukrainian(deck), publishers);
    await expect(approveEdition(withKey(anna), deck.deckId, "uk", {}, publishers)).rejects.toThrow(
      /publishers/,
    );
    await expect(approveEdition(withKey(mari), deck.deckId, "uk", {}, publishers)).rejects.toThrow(
      /not found/i,
    );
    await approveEdition(lymi, deck.deckId, "uk", {}, publishers);
    await expect(publishEdition(withKey(anna), deck.deckId, "uk", publishers)).rejects.toThrow(
      /publishers/,
    );
    await expect(publishEdition(withKey(mari), deck.deckId, "uk", publishers)).rejects.toThrow(
      /not found/i,
    );
  });

  it("cannot republish text a re-import put back into draft", async () => {
    const deck = await estonian("key-reimport");
    const key = withKey(lymi);
    await importEdition(key, deck.deckId, "uk", ukrainian(deck), publishers);
    await approveEdition(key, deck.deckId, "uk", {}, publishers);
    await publishEdition(key, deck.deckId, "uk", publishers);

    const changed = ukrainian(deck);
    const reimported = await importEdition(
      key,
      deck.deckId,
      "uk",
      { ...changed, cards: changed.cards.map((card) => ({ ...card, meaning: "вітаю" })) },
      publishers,
    );
    expect(reimported.missing).toBeGreaterThan(0);
    await expect(publishEdition(key, deck.deckId, "uk", publishers)).rejects.toThrow(/not ready/);
  });
});

describe("publishing an edition", () => {
  it("refuses one that is incomplete", async () => {
    const deck = await estonian("incomplete");
    await importEdition(lymi, deck.deckId, "uk", { ...ukrainian(deck), cards: [] }, publishers);
    await approveEdition(lymi, deck.deckId, "uk", {}, publishers);
    await expect(publishEdition(lymi, deck.deckId, "uk", publishers)).rejects.toThrow(/not ready/);
  });

  it("refuses one whose canonical text moved after it was signed off", async () => {
    const deck = await estonian("stale");
    await importEdition(lymi, deck.deckId, "uk", ukrainian(deck), publishers);
    await approveEdition(lymi, deck.deckId, "uk", {}, publishers);
    await updateCard(lymi, deck.cardIds[0], { meaning: "hi there" });
    const [edition] = (await listEditions(lymi, deck.deckId)).editions;
    expect(edition).toMatchObject({ stale: 1, ready: 3 });
    await expect(publishEdition(lymi, deck.deckId, "uk", publishers)).rejects.toThrow(/not ready/);

    // Signing off again reads the text as it stands now, so the edition is current.
    await approveEdition(lymi, deck.deckId, "uk", { cardIds: [deck.cardIds[0]] }, publishers);
    await expect(publishEdition(lymi, deck.deckId, "uk", publishers)).resolves.toMatchObject({
      status: "published",
      stale: 0,
    });
  });

  it("goes stale when the AI fills a field the edition was written without", async () => {
    const deck = await estonian("enriched");
    await publishUkrainian(deck);
    // The same write the enrichment run makes: an empty column filled, guarded by that emptiness.
    await db
      .update(schema.cards)
      .set({ example: "Tere, kuidas läheb?", revision: sql`revision + 1` })
      .where(and(eq(schema.cards.id, deck.cardIds[0]), isNull(schema.cards.example)));
    const [edition] = (await listEditions(lymi, deck.deckId)).editions;
    expect(edition).toMatchObject({ stale: 1 });
    expect(edition?.blockers).toContain("1 card changed after being signed off.");
  });

  it("leaves an edition alone when an edit touches nothing it translates", async () => {
    const deck = await estonian("untouched");
    await publishUkrainian(deck);
    await updateCard(lymi, deck.cardIds[0], { tags: ["greeting"] });
    await updateDeck(lymi, deck.deckId, { defaultLanguage: "et" });
    const [edition] = (await listEditions(lymi, deck.deckId)).editions;
    expect(edition).toMatchObject({ stale: 0, blockers: [] });
  });
});

describe("a learner's pinned edition", () => {
  it("shares the deck's terms and ordering, and changes only the meaning side", async () => {
    const deck = await estonian("pinned");
    await publishUkrainian(deck);
    await addPublishedDeck(anna, "pinned", "uk");
    await addPublishedDeck(bohdan, "pinned");

    const [ukrainianCards, englishCards] = await Promise.all([
      listDeckCards(anna, deck.deckId),
      listDeckCards(bohdan, deck.deckId),
    ]);
    expect(ukrainianCards.map((row) => row.card.term)).toEqual(
      englishCards.map((row) => row.card.term),
    );
    expect(meanings(ukrainianCards)).toEqual({
      "tere pinned": "привіт",
      "leib pinned": "хліб",
    });
    expect(meanings(englishCards)).toEqual({ "tere pinned": "hello", "leib pinned": "bread" });

    const [ukrainianSections, englishSections] = await Promise.all([
      listSections(anna, deck.deckId),
      listSections(bohdan, deck.deckId),
    ]);
    expect(ukrainianSections.sections.map((s) => s.name)).toEqual(["Вітання"]);
    expect(englishSections.sections.map((s) => s.name)).toEqual(["Greetings"]);
  });

  it("shows the deck's own hints and their pictures to a reader of the original, and none in another edition", async () => {
    const deck = await estonian("hinted");
    await publishUkrainian(deck);
    await db
      .update(schema.cards)
      .set({ hint: "Tere sounds like 'there'", hintSource: "manual" })
      .where(eq(schema.cards.deckId, deck.deckId));
    await db.insert(schema.cardImages).values({
      id: "hint-scene",
      cardId: deck.cardIds[0],
      userId: lymi.userId,
      role: "hint",
      objectKey: "test/editions/hint-scene",
      contentType: "image/webp",
      width: 640,
      height: 480,
      byteSize: 3,
      description: "A friend waving from over there",
      sourceKind: "upload",
      createdBy: "mcp",
    });
    const bucket = {
      get: async () => ({ body: new Blob([new Uint8Array([1, 2, 3])]).stream(), size: 3 }),
    } as unknown as R2Bucket;
    await addPublishedDeck(anna, "hinted", "uk");
    await addPublishedDeck(bohdan, "hinted");
    const hints = async (ctx: ServiceContext) =>
      (await listDeckCards(ctx, deck.deckId)).map((row) => [
        row.card.hint,
        row.card.hintSource,
        row.card.hintImage?.id ?? null,
      ]);
    expect(await hints(anna)).toEqual([
      [null, null, null],
      [null, null, null],
    ]);
    expect(await hints(bohdan)).toEqual([
      ["Tere sounds like 'there'", "manual", "hint-scene"],
      ["Tere sounds like 'there'", "manual", null],
    ]);
    await expect(cardImageFile(anna, deck.cardIds[0], "hint-scene", bucket)).rejects.toMatchObject({
      code: "not_found",
    });
    expect((await cardImageFile(bohdan, deck.cardIds[0], "hint-scene", bucket)).image.id).toBe(
      "hint-scene",
    );
  });

  it("shows each edition's own translation of the example, never another's or one gone stale", async () => {
    const deck = await estonian("translated");
    for (const [id, example, translation] of [
      [deck.cardIds[0], "Tere hommikust!", "Good morning!"],
      [deck.cardIds[1], "Leib on laual.", "The bread is on the table."],
    ] as const) {
      await updateCard(lymi, id, { example, exampleTranslation: translation });
    }
    const edition = ukrainian(deck);
    edition.cards = [
      { ...edition.cards[0], exampleTranslation: "Доброго ранку!" },
      // Left without one, so a reader of this edition sees none rather than the English.
      ...edition.cards.slice(1),
    ] as typeof edition.cards;
    await importEdition(lymi, deck.deckId, "uk", edition, publishers);
    await approveEdition(lymi, deck.deckId, "uk", {}, publishers);
    await publishEdition(lymi, deck.deckId, "uk", publishers);
    await addPublishedDeck(anna, "translated", "uk");
    await addPublishedDeck(bohdan, "translated");
    const translations = async (ctx: ServiceContext) =>
      Object.fromEntries(
        (await listDeckCards(ctx, deck.deckId)).map((row) => [
          row.card.term,
          [row.card.exampleTranslation, row.card.exampleTranslationSource],
        ]),
      );
    expect(await translations(anna)).toEqual({
      "tere translated": ["Доброго ранку!", null],
      "leib translated": [null, null],
    });
    expect(await translations(bohdan)).toEqual({
      "tere translated": ["Good morning!", "manual"],
      "leib translated": ["The bread is on the table.", "manual"],
    });

    // A new example makes the edition's translation of the old one stale until it is signed off again.
    await updateCard(lymi, deck.cardIds[0], { example: "Tere õhtust!" });
    expect((await translations(anna))["tere translated"]).toEqual([null, null]);
  });

  it("does not move when the app language changes", async () => {
    const deck = await estonian("settled");
    await publishUkrainian(deck);
    await addPublishedDeck(anna, "settled", "uk");
    await updateSettings(anna, { appLanguage: "en" });
    expect(meanings(await listDeckCards(anna, deck.deckId))).toEqual({
      "tere settled": "привіт",
      "leib settled": "хліб",
    });
  });

  it("is refused a language the deck is not published in", async () => {
    const deck = await estonian("unpublished-edition");
    await importEdition(lymi, deck.deckId, "uk", ukrainian(deck), publishers);
    await expect(addPublishedDeck(anna, "unpublished-edition", "uk")).rejects.toThrow(
      /not published in that language/,
    );
  });

  it("admits a held sign-in to the original when its edition went away meanwhile", async () => {
    const deck = await estonian("held-edition");
    await publishUkrainian(deck);
    await withdrawEdition(lymi, deck.deckId, "uk", publishers);
    // What the sign-in hint does with a day-old cookie: the deck, rather than nothing.
    const added = await addPublishedDeck(bohdan, "held-edition", "uk", {
      fallBackToOriginal: true,
    });
    const [joined] = (await listDecks(bohdan)).filter((row) => row.id === added.deckId);
    expect(joined).toMatchObject({ meaningLanguage: null, name: "Everyday Estonian held-edition" });
  });

  it("keeps reading a withdrawn edition, which nobody new can add", async () => {
    const deck = await estonian("withdrawn-edition");
    await publishUkrainian(deck);
    await addPublishedDeck(anna, "withdrawn-edition", "uk");
    await withdrawEdition(lymi, deck.deckId, "uk", publishers);
    expect(meanings(await listDeckCards(anna, deck.deckId))).toEqual({
      "tere withdrawn-edition": "привіт",
      "leib withdrawn-edition": "хліб",
    });
    await expect(addPublishedDeck(bohdan, "withdrawn-edition", "uk")).rejects.toThrow();
  });
});

describe("two publishers at once", () => {
  const edition = async (deckId: string) => {
    const [row] = await db
      .select()
      .from(schema.deckEditions)
      .where(eq(schema.deckEditions.deckId, deckId));
    return row;
  };
  const actions = async (deckId: string) => (await auditRows(deckId)).map((row) => row.action);

  it("withdraws an edition once", async () => {
    const deck = await estonian("raced-withdrawal");
    const published = await publishUkrainian(deck);
    const second = batchRacedBy(lymi, () => withdrawEdition(lymi, deck.deckId, "uk", publishers));
    await withdrawEdition(second, deck.deckId, "uk", publishers);
    expect((await edition(deck.deckId))?.revision).toBe(published.revision + 1);
    expect((await actions(deck.deckId)).filter((a) => a === "withdraw_edition")).toHaveLength(1);
  });

  it("dates an edition published over a withdrawal as a new publication", async () => {
    const deck = await estonian("raced-republish");
    await publishUkrainian(deck);
    const first = await edition(deck.deckId);
    const updating = batchRacedBy(lymi, () => withdrawEdition(lymi, deck.deckId, "uk", publishers));
    await publishEdition(updating, deck.deckId, "uk", publishers);
    const after = await edition(deck.deckId);
    expect(after?.status).toBe("published");
    expect(after?.publishedAt?.getTime()).toBeGreaterThan(first?.publishedAt?.getTime() ?? 0);
    expect((await actions(deck.deckId)).filter((a) => a === "publish_edition")).toHaveLength(2);
  });
});

describe("the public page", () => {
  it("shows the edition asked for, and the original for a language with none", async () => {
    const deck = await estonian("public-edition");
    await publishUkrainian(deck);
    const uk = await loadPublicDeck(db, "public-edition", "uk");
    const en = await loadPublicDeck(db, "public-edition", "en");
    const ru = await loadPublicDeck(db, "public-edition", "ru");
    if (uk.status !== "published" || en.status !== "published" || ru.status !== "published") {
      throw new Error("the deck is not published");
    }
    expect(uk.deck).toMatchObject({
      name: "Естонська на щодень",
      summary: "Перші тижні в Естонії.",
      meaningLanguage: "uk",
      originalMeaningLanguage: "en",
      editions: ["en", "uk"],
      language: "et",
    });
    expect(uk.deck.sections).toEqual([
      {
        name: "Вітання",
        cards: [
          {
            term: "tere public-edition",
            meaning: "привіт",
            modes: ["term_to_meaning"],
            audio: { cardId: expect.any(String) },
          },
          {
            term: "leib public-edition",
            meaning: "хліб",
            modes: ["term_to_meaning"],
            audio: { cardId: expect.any(String) },
          },
        ],
      },
    ]);
    expect(en.deck.sections[0]?.cards.map((card) => card.meaning)).toEqual(["hello", "bread"]);
    expect(ru.deck).toMatchObject({
      meaningLanguage: "en",
      name: "Everyday Estonian public-edition",
    });
  });

  it("never shows a draft or withdrawn edition", async () => {
    const drafted = await estonian("draft-page");
    await importEdition(lymi, drafted.deckId, "uk", ukrainian(drafted), publishers);
    await approveEdition(lymi, drafted.deckId, "uk", {}, publishers);
    const draft = await loadPublicDeck(db, "draft-page", "uk");
    if (draft.status !== "published") throw new Error(draft.status);
    expect(draft.deck).toMatchObject({ meaningLanguage: "en", editions: ["en"] });
    expect(JSON.stringify(draft)).not.toContain("привіт");

    const gone = await estonian("gone-page");
    await publishUkrainian(gone);
    await withdrawEdition(lymi, gone.deckId, "uk", publishers);
    const after = await loadPublicDeck(db, "gone-page", "uk");
    if (after.status !== "published") throw new Error(after.status);
    expect(after.deck).toMatchObject({ meaningLanguage: "en", editions: ["en"] });
  });

  it("offers every published edition on the add page", async () => {
    const deck = await estonian("add-editions");
    await publishUkrainian(deck);
    const preview = await previewPublication(db, "add-editions", null);
    expect(preview.editions).toEqual(["en", "uk"]);
  });
});
