import {
  CardInput,
  CardPatch,
  CONFIGURED_LANGUAGES,
  DECK_ENRICH_FIELDS,
  deckEnrichFields,
  deckPurpose,
  defaultEnrichFields,
  ENRICHMENT_STALLED_AFTER,
  emptyFields,
  fieldsToFill,
  needsEnrichment,
  newDeckEnrichFields,
} from "@lymi/core";
import { eq } from "@lymi/core/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { TextProvider, TextRequest } from "../ai";
import { type Db, schema } from "../db";
import { CARDS_PER_CALL, chunked } from "../enrichment/prompt";
import { searchCards } from "./card-search";
import {
  addCards,
  archiveCard,
  cardHistory,
  requestEnrichment,
  showCard,
  updateCard,
} from "./cards";
import { type ServiceContext, ServiceError } from "./context";
import { createDeck, updateDeck } from "./decks";
import {
  type EnrichmentQueue,
  enrichCards,
  enrichmentQueue,
  enrichmentWrite,
  failEnrichment,
  fillPitchAccents,
} from "./enrichment";
import { join } from "./members";
import { updateSettings } from "./settings";
import { learner, testDb } from "./test-db";
import { racedBy } from "./test-race";

const full = {
  meaning: "to hurry up",
  example: "Sbrigati, il treno parte!",
  notes: "*sbrigarsi · mi sbrigo*",
  pronunciation: "zbriˈgarsi",
  language: "it",
};

describe("emptyFields", () => {
  it("names every enrichable field with no text, treating whitespace as none", () => {
    expect(emptyFields({ ...full, meaning: null, example: "  " })).toEqual(["meaning", "example"]);
    expect(emptyFields(full)).toEqual([]);
    expect(needsEnrichment(full, DECK_ENRICH_FIELDS)).toBe(false);
    expect(needsEnrichment({ ...full, pronunciation: null }, DECK_ENRICH_FIELDS)).toBe(true);
  });

  it("asks only for a field the deck lets the AI fill, never for a missing language alone", () => {
    expect(needsEnrichment({ ...full, pronunciation: null }, ["meaning", "example"])).toBe(false);
    expect(needsEnrichment({ ...full, language: null }, DECK_ENRICH_FIELDS)).toBe(false);
    expect(needsEnrichment({ ...full, language: null, meaning: null }, ["meaning"])).toBe(true);
  });
});

describe("deck enrichment fields", () => {
  it("starts a deck from its language, and keeps an owner's choice", () => {
    expect(defaultEnrichFields(null)).toEqual(["meaning"]);
    expect(defaultEnrichFields("it")).toEqual(["meaning", "example", "exampleTranslation"]);
    expect(defaultEnrichFields("et")).toEqual([
      "meaning",
      "example",
      "exampleTranslation",
      "notes",
    ]);
    expect(defaultEnrichFields("zh-Hans")).toEqual([
      "meaning",
      "example",
      "exampleTranslation",
      "pronunciation",
    ]);
    expect(defaultEnrichFields("ko-KR")).toEqual([
      "meaning",
      "example",
      "exampleTranslation",
      "notes",
      "pronunciation",
    ]);
    expect(defaultEnrichFields("vi")).toEqual([
      "meaning",
      "example",
      "exampleTranslation",
      "pronunciation",
    ]);
    expect(defaultEnrichFields("ka")).toEqual([
      "meaning",
      "example",
      "exampleTranslation",
      "pronunciation",
    ]);
    expect(defaultEnrichFields("da")).toEqual([
      "meaning",
      "example",
      "exampleTranslation",
      "notes",
      "pronunciation",
    ]);
    for (const tag of ["fr", "es", "pt", "pt-BR", "hu", "cs"])
      expect(defaultEnrichFields(tag)).toEqual(["meaning", "example", "exampleTranslation"]);
    for (const tag of ["fi", "lv", "lt", "nb", "no", "nn", "sv", "is", "pl", "nl", "de"])
      expect(defaultEnrichFields(tag)).toEqual([
        "meaning",
        "example",
        "exampleTranslation",
        "notes",
      ]);
    expect(deckEnrichFields(null, "et")).toEqual([
      "meaning",
      "example",
      "exampleTranslation",
      "notes",
    ]);
    expect(deckEnrichFields(["notes", "meaning"], "it")).toEqual(["meaning", "notes"]);
    expect(deckEnrichFields([], "it")).toEqual([]);
  });

  it("starts a subject or other deck from the meaning alone, whatever its language", () => {
    expect(defaultEnrichFields("de", "subject")).toEqual(["meaning"]);
    expect(defaultEnrichFields("ja", "other")).toEqual(["meaning"]);
    expect(defaultEnrichFields("et", "language")).toEqual([
      "meaning",
      "example",
      "exampleTranslation",
      "notes",
    ]);
    expect(deckEnrichFields(null, "de", "subject")).toEqual(["meaning"]);
    expect(deckEnrichFields(["meaning", "example"], "de", "subject")).toEqual([
      "meaning",
      "example",
    ]);
  });

  it("reads a deck whose owner never said as a language deck when it has a language", () => {
    expect(deckPurpose(null, "et")).toBe("language");
    expect(deckPurpose(null, null)).toBe("other");
    expect(deckPurpose("subject", "et")).toBe("subject");
  });

  it("fills the unset fields the deck allows, and the language", () => {
    const card = { ...full, meaning: null, example: "", notes: null, language: null };
    expect(fieldsToFill(card, ["meaning", "example"])).toEqual(["meaning", "language"]);
  });
});

describe("enrichmentQueue", () => {
  const workflow: EnrichmentQueue = { create: async () => undefined };

  it("is null without an OpenAI key or without the binding, so no run is queued", () => {
    expect(enrichmentQueue({ OPENAI_API_KEY: "sk-test", ENRICH_WORKFLOW: workflow })).toBe(
      workflow,
    );
    expect(enrichmentQueue({ ENRICH_WORKFLOW: workflow })).toBeNull();
    expect(enrichmentQueue({ OPENAI_API_KEY: "  ", ENRICH_WORKFLOW: workflow })).toBeNull();
    expect(enrichmentQueue({ OPENAI_API_KEY: "sk-test" })).toBeNull();
  });
});

describe("chunked", () => {
  it("keeps order, so the first cards fill before the last", () => {
    expect(chunked([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunked([], 10)).toEqual([]);
    expect(
      chunked(
        Array.from({ length: 40 }, (_, i) => i),
        CARDS_PER_CALL,
      ),
    ).toHaveLength(4);
  });
});

describe("enrichmentWrite", () => {
  const reply = {
    id: "c1",
    meaning: "AI meaning",
    example: "AI example",
    notes: "AI notes",
    pronunciation: "ˈaɪ",
    language: "it",
  };
  const blank = { meaning: null, example: null, notes: null, pronunciation: null, language: null };

  it("fills only empty fields and labels each filled text ai", () => {
    expect(enrichmentWrite(blank, reply)).toEqual({
      meaning: "AI meaning",
      meaningSource: "ai",
      example: "AI example",
      exampleSource: "ai",
      notes: "AI notes",
      notesSource: "ai",
      pronunciation: "ˈaɪ",
      pronunciationSource: "ai",
      language: "it",
    });
  });

  it("never overwrites text already on the card, whatever wrote it", () => {
    const write = enrichmentWrite(
      {
        meaning: "from the lesson",
        example: null,
        notes: "",
        pronunciation: "zbriˈgarsi",
        language: "it",
      },
      reply,
    );
    expect(write).toEqual({ example: "AI example", exampleSource: "ai" });
  });

  it("writes only the fields the run may fill", () => {
    expect(enrichmentWrite(blank, reply, ["meaning", "language"])).toEqual({
      meaning: "AI meaning",
      meaningSource: "ai",
      language: "it",
    });
  });

  it("adds readings to an example only when its text is otherwise unchanged", () => {
    const card = { ...blank, example: "毎朝パンを食べます。" };
    const withReadings = { ...reply, example: "毎朝[まいあさ]パンを食[た]べます。" };
    expect(enrichmentWrite(card, withReadings, ["meaning"], "ja")).toEqual({
      meaning: "AI meaning",
      meaningSource: "ai",
      example: "毎朝[まいあさ]パンを食[た]べます。",
      readingsFor: "毎朝パンを食べます。",
    });
    expect(
      enrichmentWrite(card, { ...reply, example: "毎朝[まいあさ]パンを食[た]べる。" }, [], "ja"),
    ).toEqual({});
    expect(enrichmentWrite(card, withReadings, [], null)).toEqual({});
  });

  it("adds pinyin to a Chinese example by the same rule, once the card is Chinese", () => {
    const card = { ...blank, language: "zh", example: "今天不行。" };
    const pinyin = { ...reply, example: "今天[jīntiān]不行[bù xíng]。" };
    expect(enrichmentWrite(card, pinyin, [], "zh")).toEqual({
      example: "今天[jīntiān]不行[bù xíng]。",
      readingsFor: "今天不行。",
    });
    expect(
      enrichmentWrite(card, { ...pinyin, example: "今天[jīntiān]行[xíng]。" }, [], "zh"),
    ).toEqual({});
    expect(enrichmentWrite({ ...card, language: "ja" }, pinyin, [], "ja")).toEqual({});
    // A card without a language would draw the brackets, unless this reply gives it one.
    const unset = { ...card, language: null };
    expect(enrichmentWrite(unset, { ...pinyin, language: null }, [], "zh")).toEqual({});
    expect(enrichmentWrite(unset, { ...pinyin, language: "zh" }, ["language"], "zh")).toEqual({
      language: "zh",
      example: "今天[jīntiān]不行[bù xíng]。",
      readingsFor: "今天不行。",
    });
  });

  it("adds stress to a Russian example, keeping the marks it had", () => {
    const card = { ...blank, language: "ru", example: "Я живу́ в Москве." };
    const marked = { ...reply, example: "Я живу́ в Москве́." };
    expect(enrichmentWrite(card, marked, [], "ru")).toEqual({
      example: "Я живу́ в Москве́.",
      readingsFor: "Я живу́ в Москве.",
    });
    expect(enrichmentWrite(card, { ...marked, example: "Я живу в Москве́." }, [], "ru")).toEqual({});
    expect(enrichmentWrite(card, { ...marked, example: "Мы живём в Москве́." }, [], "ru")).toEqual(
      {},
    );
  });

  it("adds stress to a Ukrainian example by the same rule", () => {
    const card = { ...blank, language: "uk", example: "Я працюю в банку." };
    const marked = { ...reply, example: "Я працю́ю в ба́нку." };
    expect(enrichmentWrite(card, marked, [], "uk")).toEqual({
      example: "Я працю́ю в ба́нку.",
      readingsFor: "Я працюю в банку.",
    });
    expect(enrichmentWrite(card, { ...marked, example: "Я рабо́таю в ба́нку." }, [], "uk")).toEqual(
      {},
    );
  });

  it("drops a value the model left out and a language tag that is not one", () => {
    expect(
      enrichmentWrite(blank, {
        ...reply,
        meaning: null,
        example: "   ",
        notes: null,
        pronunciation: null,
        language: "Italian",
      }),
    ).toEqual({});
  });
});

/** A provider that answers from a fixture and records what it was asked. */
function fakeProvider(reply: unknown): TextProvider & { asked: TextRequest[] } {
  const asked: TextRequest[] = [];
  return {
    provider: "openai",
    model: "test",
    asked,
    complete: async (request) => {
      asked.push(request);
      return reply;
    },
  };
}

describe("fillPitchAccents", () => {
  let db: Db;
  let dispose: () => Promise<void>;

  beforeAll(async () => {
    ({ db, dispose } = await testDb());
  }, 60_000);

  afterAll(async () => {
    await dispose();
  });

  const stored = async (id: string) =>
    (await db.select().from(schema.cards).where(eq(schema.cards.id, id)))[0];

  const set = async (id: string, pronunciation: string | null, source: "ai" | "manual" | null) =>
    db
      .update(schema.cards)
      .set({ pronunciation, pronunciationSource: source })
      .where(eq(schema.cards.id, id));

  const add = async (ctx: ServiceContext, deckId: string, term: string) => {
    const [outcome] = await addCards(ctx, [CardInput.parse({ deckId, term, enrich: false })]);
    if (outcome?.status !== "added") throw new Error(`${term} was not added`);
    return outcome.card.id;
  };

  it("adds an accent to the AI's Reading and to a kana term, and reads the kana alone", async () => {
    const ctx = await learner(db, "pitch-fill", "Kateryna");
    const deck = await createDeck(ctx, { name: "日本語", defaultLanguage: "ja" });
    const library = await add(ctx, deck.id, "図書館");
    const thanks = await add(ctx, deck.id, "ありがとう");
    await set(library, "としょかん", "ai");
    const provider = fakeProvider({
      words: [
        { id: library, accent: 2 },
        { id: thanks, accent: 2 },
      ],
    });

    expect(await fillPitchAccents(ctx, [library, thanks], provider)).toEqual({ filled: 2 });

    expect(provider.asked[0]?.effort).toBe("medium");
    expect(await stored(library)).toMatchObject({
      pronunciation: "としょかん [2]",
      pronunciationSource: "ai",
    });
    expect(await stored(thanks)).toMatchObject({
      pronunciation: "ありがとう [2]",
      pronunciationSource: "ai",
    });
  });

  it("leaves a learner's Reading, and asks nothing when no card needs it", async () => {
    const ctx = await learner(db, "pitch-own", "Kateryna");
    const deck = await createDeck(ctx, { name: "日本語", defaultLanguage: "ja" });
    const own = await add(ctx, deck.id, "図書館");
    await set(own, "としょかん", "manual");
    const provider = fakeProvider({ words: [] });

    expect(await fillPitchAccents(ctx, [own], provider)).toEqual({ filled: 0 });

    expect(provider.asked).toHaveLength(0);
    expect((await stored(own))?.pronunciation).toBe("としょかん");
  });

  it("asks nothing in a deck that does not let the AI fill the Reading", async () => {
    const ctx = await learner(db, "pitch-off", "Kateryna");
    const deck = await createDeck(ctx, {
      name: "日本語",
      defaultLanguage: "ja",
      enrichFields: ["meaning"],
    });
    const card = await add(ctx, deck.id, "図書館");
    await set(card, "としょかん", "ai");
    const provider = fakeProvider({ words: [] });

    expect(await fillPitchAccents(ctx, [card], provider)).toEqual({ filled: 0 });
    expect(provider.asked).toHaveLength(0);
  });

  it("skips a word the model could not recall, or an accent past the last mora", async () => {
    const ctx = await learner(db, "pitch-unknown", "Kateryna");
    const deck = await createDeck(ctx, { name: "日本語", defaultLanguage: "ja" });
    const unknown = await add(ctx, deck.id, "図書館");
    const past = await add(ctx, deck.id, "猫");
    await set(unknown, "としょかん", "ai");
    await set(past, "ねこ", "ai");

    await fillPitchAccents(
      ctx,
      [unknown, past],
      fakeProvider({
        words: [
          { id: unknown, accent: null },
          { id: past, accent: 9 },
        ],
      }),
    );

    expect((await stored(unknown))?.pronunciation).toBe("としょかん");
    expect((await stored(past))?.pronunciation).toBe("ねこ");
  });

  it("keeps a Reading the learner changed while the model answered", async () => {
    const ctx = await learner(db, "pitch-race", "Kateryna");
    const deck = await createDeck(ctx, { name: "日本語", defaultLanguage: "ja" });
    const card = await add(ctx, deck.id, "上手");
    await set(card, "じょうず", "ai");
    const provider = fakeProvider({ words: [{ id: card, accent: 3 }] });
    const complete = provider.complete;
    provider.complete = async (request) => {
      await set(card, "うわて", "manual");
      return complete(request);
    };

    expect(await fillPitchAccents(ctx, [card], provider)).toEqual({ filled: 0 });
    expect((await stored(card))?.pronunciation).toBe("うわて");
  });
});

describe("enrichCards", () => {
  let db: Db;
  let dispose: () => Promise<void>;

  beforeAll(async () => {
    ({ db, dispose } = await testDb());
  }, 60_000);

  afterAll(async () => {
    await dispose();
  });

  /** An add with a queue, so every card with an empty field starts at `working`. */
  const queue: EnrichmentQueue = { create: async () => undefined };

  it("stores a new deck's AI fields only below the bar, and always an owner's choice", async () => {
    const ctx = await learner(db, "enrich-gate", "Kateryna");
    const stored = async (id: string) =>
      (await db.select().from(schema.decks).where(eq(schema.decks.id, id)))[0]?.enrichFields;
    for (const tag of Object.keys(CONFIGURED_LANGUAGES)) {
      const deck = await createDeck(ctx, { name: tag, defaultLanguage: tag });
      expect(await stored(deck.id), tag).toEqual(newDeckEnrichFields(tag));
    }
    const chosen = await createDeck(ctx, {
      name: "Tagalog",
      defaultLanguage: "tl",
      enrichFields: ["meaning"],
    });
    expect(await stored(chosen.id)).toEqual(["meaning"]);
  });

  it("stores the gate on a deck that never chose and moves into a language below the bar", async () => {
    const ctx = await learner(db, "enrich-move", "Kateryna");
    const stored = async (id: string) =>
      (await db.select().from(schema.decks).where(eq(schema.decks.id, id)))[0]?.enrichFields;
    const unchosen = await createDeck(ctx, { name: "Words", defaultLanguage: "it" });
    const chosen = await createDeck(ctx, {
      name: "Chosen",
      defaultLanguage: "it",
      enrichFields: ["meaning", "notes"],
    });
    await updateDeck(ctx, unchosen.id, { defaultLanguage: "tl" });
    await updateDeck(ctx, chosen.id, { defaultLanguage: "tl" });
    expect(await stored(unchosen.id)).toEqual(newDeckEnrichFields("tl"));
    expect(await stored(chosen.id)).toEqual(["meaning", "notes"]);
  });

  it("fills empty fields, leaves the lesson's meaning alone and records one Activity row", async () => {
    const ctx = await learner(db, "enrich-1", "Kateryna");
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const outcomes = await addCards(
      ctx,
      [
        CardInput.parse({ deckId: deck.id, term: "sbrigarsi" }),
        CardInput.parse({
          deckId: deck.id,
          term: "magari",
          meaning: "if only",
          meaningSource: "lesson",
        }),
      ],
      queue,
    );
    const ids = outcomes.map((o) => (o.status === "added" ? o.card.id : ""));
    expect(
      outcomes.every((o) => o.status === "added" && o.card.enrichmentStatus === "working"),
    ).toBe(true);

    const provider = fakeProvider({
      cards: [
        {
          id: ids[0],
          meaning: "to hurry up",
          example: "Sbrigati!",
          pronunciation: "zbriˈgarsi",
          language: "it",
        },
        {
          id: ids[1],
          meaning: "overwritten",
          example: "Magari!",
          pronunciation: "maˈgari",
          language: "it",
        },
      ],
    });
    const { enriched } = await enrichCards({ ...ctx, actor: "ai" }, ids as string[], provider);
    expect(enriched).toBe(2);

    const first = await showCard(ctx, ids[0] as string);
    expect(first.meaning).toBe("to hurry up");
    expect(first.meaningSource).toBe("ai");
    expect(first.exampleSource).toBe("ai");
    // An Italian deck starts with meaning and example, so the pronunciation the model gave is dropped.
    expect(first.pronunciation).toBeNull();
    expect(first.enrichmentStatus).toBeNull();
    expect(first.enrichmentFields).toBeNull();

    const second = await showCard(ctx, ids[1] as string);
    expect(second.meaning).toBe("if only");
    expect(second.meaningSource).toBe("lesson");
    expect(second.example).toBe("Magari!");

    const history = await cardHistory(ctx, ids[0] as string);
    const enrichments = history.events.filter((e) => e.actor === "ai" && e.action === "enrich");
    expect(enrichments).toHaveLength(1);
    expect(Object.keys(enrichments[0]?.payload as object)).toContain("meaning");
  });

  describe("one model per call", () => {
    const provider = (fail?: (request: TextRequest) => boolean) => {
      const asked: TextRequest[] = [];
      const fake: TextProvider = {
        provider: "openai",
        model: "test",
        complete: async (request) => {
          asked.push(request);
          if (fail?.(request)) throw new Error("vendor down");
          const { cards } = JSON.parse(request.input) as { cards: { id: string; term: string }[] };
          return { cards: cards.map(({ id, term }) => ({ id, meaning: `meaning of ${term}` })) };
        },
      };
      return { fake, asked };
    };
    const inputOf = (request: TextRequest | undefined) =>
      JSON.parse(request?.input ?? "{}") as { decks: { id: string }[]; cards: { term: string }[] };

    it("splits a run of languages by model, each call with its own cards and decks", async () => {
      const ctx = await learner(db, "enrich-models", "Kateryna");
      const chinese = await createDeck(ctx, { name: "中文", defaultLanguage: "zh" });
      const italian = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
      const outcomes = await addCards(
        ctx,
        [
          CardInput.parse({ deckId: chinese.id, term: "书" }),
          CardInput.parse({ deckId: italian.id, term: "ciao" }),
          // The card's own language wins over its deck's.
          CardInput.parse({ deckId: italian.id, term: "дом", language: "ru" }),
        ],
        queue,
      );
      const ids = outcomes.map((o) => (o.status === "added" ? o.card.id : ""));
      const { fake, asked } = provider();
      expect(await enrichCards({ ...ctx, actor: "ai" }, ids, fake)).toEqual({ enriched: 3 });

      expect(asked).toHaveLength(2);
      const terra = asked.find((request) => request.model === "gpt-6.1-terra");
      const fallback = asked.find((request) => request.model === undefined);
      expect(terra?.effort).toBe("medium");
      expect(inputOf(terra).cards.map((card) => card.term)).toEqual(["书", "дом"]);
      expect(
        inputOf(terra)
          .decks.map((deck) => deck.id)
          .sort(),
      ).toEqual([chinese.id, italian.id].sort());
      expect(fallback?.effort).toBeUndefined();
      expect(inputOf(fallback).cards.map((card) => card.term)).toEqual(["ciao"]);
      expect(inputOf(fallback).decks.map((deck) => deck.id)).toEqual([italian.id]);
      expect((await showCard(ctx, ids[0] as string)).meaning).toBe("meaning of 书");
      expect((await showCard(ctx, ids[1] as string)).meaning).toBe("meaning of ciao");
    });

    it("makes one call for a run of one model", async () => {
      const ctx = await learner(db, "enrich-one-model", "Kateryna");
      const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
      const outcomes = await addCards(
        ctx,
        [
          CardInput.parse({ deckId: deck.id, term: "ciao" }),
          CardInput.parse({ deckId: deck.id, term: "grazie" }),
        ],
        queue,
      );
      const { fake, asked } = provider();
      await enrichCards(
        { ...ctx, actor: "ai" },
        outcomes.map((o) => (o.status === "added" ? o.card.id : "")),
        fake,
      );
      expect(asked).toHaveLength(1);
      expect(asked[0]).not.toHaveProperty("model");
    });

    it("keeps the call that answered and leaves the failed call's cards for the retry", async () => {
      const ctx = await learner(db, "enrich-model-fails", "Kateryna");
      const russian = await createDeck(ctx, { name: "Русский", defaultLanguage: "ru" });
      const italian = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
      const outcomes = await addCards(
        ctx,
        [
          CardInput.parse({ deckId: russian.id, term: "дом" }),
          CardInput.parse({ deckId: italian.id, term: "ciao" }),
        ],
        queue,
      );
      const [house = "", hello = ""] = outcomes.map((o) => (o.status === "added" ? o.card.id : ""));
      const { fake } = provider((request) => request.model === "gpt-6.1-terra");
      await expect(enrichCards({ ...ctx, actor: "ai" }, [house, hello], fake)).rejects.toThrow(
        "vendor down",
      );
      expect((await showCard(ctx, hello)).meaning).toBe("meaning of ciao");
      expect((await showCard(ctx, hello)).enrichmentStatus).toBeNull();
      expect((await showCard(ctx, house)).meaning).toBeNull();
      expect((await showCard(ctx, house)).enrichmentStatus).toBe("working");

      const retry = provider();
      await enrichCards({ ...ctx, actor: "ai" }, [house, hello], retry.fake);
      expect(retry.asked).toHaveLength(1);
      expect(inputOf(retry.asked[0]).cards.map((card) => card.term)).toEqual(["дом"]);
      expect((await showCard(ctx, house)).meaning).toBe("meaning of дом");
    });

    it("writes nothing when every call fails", async () => {
      const ctx = await learner(db, "enrich-models-fail", "Kateryna");
      const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
      const outcomes = await addCards(
        ctx,
        [CardInput.parse({ deckId: deck.id, term: "ciao" })],
        queue,
      );
      const id = outcomes[0]?.status === "added" ? outcomes[0].card.id : "";
      const { fake } = provider(() => true);
      await expect(enrichCards({ ...ctx, actor: "ai" }, [id], fake)).rejects.toThrow("vendor down");
      expect((await showCard(ctx, id)).enrichmentStatus).toBe("working");
    });
  });

  it("writes meanings in the learner's meaning language", async () => {
    const ctx = await learner(db, "enrich-2", "Kateryna");
    await updateSettings(ctx, { appLanguage: "uk" });
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "sbrigarsi" })],
      queue,
    );
    if (added?.status !== "added") throw new Error("not added");
    const provider = fakeProvider({
      cards: [
        {
          id: added.card.id,
          meaning: "поспішати",
          example: "Sbrigati!",
          pronunciation: null,
          language: "it",
        },
      ],
    });
    await enrichCards({ ...ctx, actor: "ai" }, [added.card.id], provider);
    expect(JSON.parse(provider.asked[0]?.input ?? "{}").meaningLanguage).toBe("uk");
    expect((await showCard(ctx, added.card.id)).meaning).toBe("поспішати");
  });

  it("leaves a card exactly as it arrived when no queue takes the add", async () => {
    const ctx = await learner(db, "enrich-3", "Kateryna");
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const [added] = await addCards(ctx, [CardInput.parse({ deckId: deck.id, term: "magari" })]);
    if (added?.status !== "added") throw new Error("not added");
    expect(added.card.enrichmentStatus).toBeNull();
  });

  it("leaves an integration's card unenriched unless the card asks", async () => {
    const ctx = await learner(db, "enrich-mcp", "Kateryna");
    const deck = await createDeck(ctx, { name: "Eesti", defaultLanguage: "et" });
    const statuses = async (actor: "mcp" | "api") =>
      (
        await addCards(
          { ...ctx, actor },
          [
            CardInput.parse({ deckId: deck.id, term: `pere ${actor}` }),
            CardInput.parse({ deckId: deck.id, term: `ema ${actor}`, enrich: true }),
          ],
          queue,
        )
      ).map((o) => (o.status === "added" ? o.card.enrichmentStatus : "skipped"));
    expect(await statuses("mcp")).toEqual([null, "working"]);
    expect(await statuses("api")).toEqual([null, "working"]);
  });

  it("lets the learner in the app turn enrichment off for one card", async () => {
    const ctx = await learner(db, "enrich-off", "Kateryna");
    const deck = await createDeck(ctx, { name: "Eesti", defaultLanguage: "et" });
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "isa", enrich: false })],
      queue,
    );
    if (added?.status !== "added") throw new Error("not added");
    expect(added.card.enrichmentStatus).toBeNull();
  });

  it("ends a card that gives up at failed rather than working", async () => {
    const ctx = await learner(db, "enrich-4", "Kateryna");
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "sbrigarsi" })],
      queue,
    );
    if (added?.status !== "added") throw new Error("not added");
    await failEnrichment(db, ctx.userId, [added.card.id]);
    expect((await showCard(ctx, added.card.id)).enrichmentStatus).toBe("failed");
  });

  it("settles a card the model answered nothing for, so nothing waits forever", async () => {
    const ctx = await learner(db, "enrich-5", "Kateryna");
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "sbrigarsi" })],
      queue,
    );
    if (added?.status !== "added") throw new Error("not added");
    const { enriched } = await enrichCards(
      { ...ctx, actor: "ai" },
      [added.card.id],
      fakeProvider({ cards: [] }),
    );
    expect(enriched).toBe(0);
    const card = await showCard(ctx, added.card.id);
    expect(card.enrichmentStatus).toBeNull();
    expect(card.meaning).toBeNull();
  });

  it("keeps what the learner typed while the model was thinking", async () => {
    const ctx = await learner(db, "enrich-7", "Kateryna");
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "sbrigarsi" })],
      queue,
    );
    if (added?.status !== "added") throw new Error("not added");

    // The provider stands in for a slow model: the learner saves a meaning mid-call.
    const provider: TextProvider = {
      provider: "openai",
      model: "test",
      complete: async () => {
        await updateCard(
          ctx,
          added.card.id,
          CardPatch.parse({ meaning: "mine", meaningSource: "manual" }),
        );
        return {
          cards: [
            {
              id: added.card.id,
              meaning: "the model's",
              example: "Sbrigati!",
              pronunciation: null,
              language: null,
            },
          ],
        };
      },
    };
    await enrichCards({ ...ctx, actor: "ai" }, [added.card.id], provider);

    const card = await showCard(ctx, added.card.id);
    expect(card.meaning).toBe("mine");
    expect(card.meaningSource).toBe("manual");
    // The field that was still empty is filled, and the card settles either way.
    expect(card.example).toBe("Sbrigati!");
    expect(card.enrichmentStatus).toBeNull();

    // Activity names what landed, not what was attempted.
    const history = await cardHistory(ctx, added.card.id);
    const enriched = history.events.filter((e) => e.actor === "ai" && e.action === "enrich");
    expect(enriched).toHaveLength(1);
    const { landedIn: _deck, ...fields } = (enriched[0]?.payload ?? {}) as Record<string, unknown>;
    expect(Object.keys(fields)).toEqual(["example"]);
  });

  it("keeps a field cleared while the model was thinking empty", async () => {
    const ctx = await learner(db, "enrich-clear", "Kateryna");
    const deck = await createDeck(ctx, { name: "Eesti", defaultLanguage: "et" });
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "pere" })],
      queue,
    );
    if (added?.status !== "added") throw new Error("not added");

    const provider: TextProvider = {
      provider: "openai",
      model: "test",
      complete: async () => {
        await updateCard(ctx, added.card.id, CardPatch.parse({ example: "" }));
        return {
          cards: [
            {
              id: added.card.id,
              meaning: "family",
              example: "Minu pere on suur.",
              pronunciation: null,
              language: null,
            },
          ],
        };
      },
    };
    await enrichCards({ ...ctx, actor: "ai" }, [added.card.id], provider);

    const card = await showCard(ctx, added.card.id);
    expect(card.example).toBeFalsy();
    expect(card.meaning).toBe("family");
    expect(card.enrichmentStatus).toBeNull();
  });

  it("keeps a field cleared before its wave started empty, and reopens it on request", async () => {
    const ctx = await learner(db, "enrich-wave", "Kateryna");
    const deck = await createDeck(ctx, { name: "Eesti", defaultLanguage: "et" });
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "ema", example: "Ema on kodus." })],
      queue,
    );
    if (added?.status !== "added") throw new Error("not added");
    // The agent clears the example long before the run reaches this card.
    await updateCard(ctx, added.card.id, CardPatch.parse({ example: "" }));
    const reply = {
      cards: [
        {
          id: added.card.id,
          meaning: "mother",
          example: "Minu ema on õpetaja.",
          pronunciation: null,
          language: null,
        },
      ],
    };
    await enrichCards({ ...ctx, actor: "ai" }, [added.card.id], fakeProvider(reply));
    expect((await showCard(ctx, added.card.id)).example).toBe("");

    // Asking for enrichment is changing their mind: the blank field is open to fill again.
    const asked = await requestEnrichment(ctx, added.card.id, queue);
    expect(asked.example).toBeNull();
    await enrichCards({ ...ctx, actor: "ai" }, [added.card.id], fakeProvider(reply));
    expect((await showCard(ctx, added.card.id)).example).toBe("Minu ema on õpetaja.");
  });

  it("marks the cards failed when the queue refuses the run, and the add still succeeds", async () => {
    const ctx = await learner(db, "enrich-6", "Kateryna");
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const refusing: EnrichmentQueue = {
      create: vi.fn().mockRejectedValue(new Error("no workflow here")),
    };
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "sbrigarsi" })],
      refusing,
    );
    if (added?.status !== "added") throw new Error("not added");
    expect(added.card.enrichmentStatus).toBe("failed");
    expect((await showCard(ctx, added.card.id)).enrichmentStatus).toBe("failed");
  });

  it("logs a run the queue refused and counts it as failed", async () => {
    const ctx = await learner(db, "enrich-refused", "Kateryna");
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const capture = vi.fn();
    await addCards(
      { ...ctx, analytics: { capture, writeDataPoint: vi.fn() } },
      [CardInput.parse({ deckId: deck.id, term: "sbrigarsi" })],
      { create: vi.fn().mockRejectedValue(new Error("no workflow here")) },
    );
    expect(logged).toHaveBeenCalledWith(
      JSON.stringify({ event: "enrichment_not_queued", trigger: "add", error: "Error" }),
    );
    expect(capture).toHaveBeenCalledWith({
      name: "enrichment_finished",
      outcome: "failed",
      count: 1,
      trigger: "add",
    });
    logged.mockRestore();
  });

  it("queues the run again when an add is replayed after it died between the save and the queue", async () => {
    const ctx = await learner(db, "enrich-6b", "Kateryna");
    const deck = await createDeck(ctx, { name: "Japanese", defaultLanguage: "ja" });
    const input = CardInput.parse({ id: "0stuckworking000001", deckId: deck.id, term: "煎餅" });
    // The first request saves the card, then is cut off while handing over its run: the
    // Worker is canceled when the client goes away, so the queue never hears of the card.
    let handedOver!: () => void;
    const reached = new Promise<void>((resolve) => {
      handedOver = resolve;
    });
    const cutOff: EnrichmentQueue = {
      create: () => {
        handedOver();
        return new Promise(() => {});
      },
    };
    void addCards(ctx, [input], cutOff);
    await reached;
    expect((await showCard(ctx, input.id as string)).enrichmentStatus).toBe("working");

    // The device sends the same add again with its id, and that must not leave it shimmering.
    const create = vi.fn().mockResolvedValue(undefined);
    const [again] = await addCards(ctx, [input], { create });
    expect(again).toMatchObject({ status: "added", id: input.id });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      params: { userId: ctx.userId, cardIds: [input.id], trigger: "add" },
    });
    if (again?.status !== "added") throw new Error("not added");
    expect(again.card.enrichmentStatus).toBe("working");
  });

  it("marks a replayed card failed when the queue refuses its second run", async () => {
    const ctx = await learner(db, "enrich-6c", "Kateryna");
    const deck = await createDeck(ctx, { name: "Japanese", defaultLanguage: "ja" });
    const input = CardInput.parse({ id: "0stuckworking000002", deckId: deck.id, term: "煎餅" });
    let handedOver!: () => void;
    const reached = new Promise<void>((resolve) => {
      handedOver = resolve;
    });
    const cutOff: EnrichmentQueue = {
      create: () => {
        handedOver();
        return new Promise(() => {});
      },
    };
    void addCards(ctx, [input], cutOff);
    await reached;
    expect((await showCard(ctx, input.id as string)).enrichmentStatus).toBe("working");
    const refusing: EnrichmentQueue = { create: vi.fn().mockRejectedValue(new Error("no")) };
    const [again] = await addCards(ctx, [input], refusing);
    if (again?.status !== "added") throw new Error("not added");
    expect(again.card.enrichmentStatus).toBe("failed");
    expect((await showCard(ctx, input.id as string)).enrichmentStatus).toBe("failed");
  });

  /** A workflow that remembers each run it took and reports it in `status` until told otherwise. */
  function workflow(status = "running") {
    const runs = new Set<string>();
    const create = vi.fn(async ({ id }: { id: string }) => {
      if (runs.has(id)) throw new Error("instance.already_exists");
      runs.add(id);
    });
    const queue: EnrichmentQueue = {
      create,
      get: async (id) => {
        if (!runs.has(id)) throw new Error("instance.not_found");
        return { status: async () => ({ status }) };
      },
    };
    return { queue, create, finish: () => (status = "complete") };
  }

  it("names an add's run after its first card, and a replay leaves a live run to finish", async () => {
    const ctx = await learner(db, "enrich-6g", "Kateryna");
    const deck = await createDeck(ctx, { name: "Japanese", defaultLanguage: "ja" });
    const inputs = ["0replaylive0000001", "0replaylive0000002"].map((id, index) =>
      CardInput.parse({ id, deckId: deck.id, term: ["煎餅", "団子"][index] }),
    );
    const { queue: running, create } = workflow();
    await addCards(ctx, inputs, running);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0]?.[0]).toMatchObject({ id: "enrich-add-0replaylive0000001" });

    // The device never saw the answer and sends the add again while the first run is working.
    const outcomes = await addCards(ctx, inputs, running);
    expect(create).toHaveBeenCalledTimes(1);
    expect(outcomes.map((o) => o.status === "added" && o.card.enrichmentStatus)).toEqual([
      "working",
      "working",
    ]);
  });

  it("starts a fresh run for a replay whose run has finished without settling its cards", async () => {
    const ctx = await learner(db, "enrich-6h", "Kateryna");
    const deck = await createDeck(ctx, { name: "Japanese", defaultLanguage: "ja" });
    const input = CardInput.parse({ id: "0replaydone0000001", deckId: deck.id, term: "煎餅" });
    const { queue: done, create, finish } = workflow();
    await addCards(ctx, [input], done);
    finish();
    await addCards(ctx, [input], done);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[1]?.[0].id).not.toBe("enrich-add-0replaydone0000001");
    expect((await showCard(ctx, input.id as string)).enrichmentStatus).toBe("working");
  });

  it("answers the same add sent twice at once with the one run that took its name", async () => {
    const ctx = await learner(db, "enrich-6i", "Kateryna");
    const deck = await createDeck(ctx, { name: "Japanese", defaultLanguage: "ja" });
    const input = CardInput.parse({ id: "0replayrace0000001", deckId: deck.id, term: "煎餅" });
    const { queue: racing, create } = workflow();
    // The other request took the name between this one's look and its create.
    await racing.create({
      id: "enrich-add-0replayrace0000001",
      params: { userId: ctx.userId, cardIds: [] },
    });
    const [added] = await addCards(ctx, [input], racing);
    expect(create).toHaveBeenCalledTimes(2);
    if (added?.status !== "added") throw new Error("not added");
    expect(added.card.enrichmentStatus).toBe("working");
  });

  it("does not queue a second run for a replayed card that is no longer working", async () => {
    const ctx = await learner(db, "enrich-6d", "Kateryna");
    const deck = await createDeck(ctx, { name: "Japanese", defaultLanguage: "ja" });
    const input = CardInput.parse({ id: "0stuckworking000003", deckId: deck.id, term: "煎餅" });
    await addCards(ctx, [input], queue);
    await failEnrichment(db, ctx.userId, [input.id as string]);
    const create = vi.fn().mockResolvedValue(undefined);
    const [again] = await addCards(ctx, [input], { create });
    expect(create).not.toHaveBeenCalled();
    if (again?.status !== "added") throw new Error("not added");
    expect(again.card.enrichmentStatus).toBe("failed");
  });

  /** A card left at `working` by an add whose run never started, last changed `ago` ms back. */
  async function stuck(ctx: ServiceContext, ago: number) {
    const deck = await createDeck(ctx, { name: "Japanese", defaultLanguage: "ja" });
    const [added] = await addCards(
      ctx,
      [CardInput.parse({ deckId: deck.id, term: "煎餅" })],
      queue,
    );
    if (added?.status !== "added") throw new Error("not added");
    expect(added.card.enrichmentStatus).toBe("working");
    await db
      .update(schema.cards)
      .set({ updatedAt: new Date(Date.now() - ago) })
      .where(eq(schema.cards.id, added.card.id));
    return added.card.id;
  }

  /** The ids a search for one enrichment status finds, as an agent looking for cards to retry. */
  async function statusSearch(ctx: ServiceContext, status: "working" | "failed") {
    const page = await searchCards(ctx, { filter: { enrichmentStatus: { eq: status } } });
    return page.cards.map((hit) => hit.card.id);
  }

  it("reads a card stuck at working past the cutoff as failed, and Enrich starts a new run", async () => {
    const ctx = await learner(db, "enrich-6e", "Kateryna");
    const id = await stuck(ctx, ENRICHMENT_STALLED_AFTER + 60_000);
    expect((await showCard(ctx, id)).enrichmentStatus).toBe("failed");
    expect(await statusSearch(ctx, "failed")).toEqual([id]);
    expect(await statusSearch(ctx, "working")).toEqual([]);

    const create = vi.fn().mockResolvedValue(undefined);
    const asked = await requestEnrichment(ctx, id, { create });
    expect(create).toHaveBeenCalledTimes(1);
    expect(asked.enrichmentStatus).toBe("working");
    expect((await showCard(ctx, id)).enrichmentStatus).toBe("working");
  });

  it("keeps a card working for as long as the slowest run can take, and Enrich does not queue twice", async () => {
    const ctx = await learner(db, "enrich-6f", "Kateryna");
    // Past the slowest 200-card run, about 7 hours, but inside the cutoff.
    const id = await stuck(ctx, 8 * 60 * 60_000);
    expect((await showCard(ctx, id)).enrichmentStatus).toBe("working");
    expect(await statusSearch(ctx, "working")).toEqual([id]);
    expect(await statusSearch(ctx, "failed")).toEqual([]);
    const create = vi.fn().mockResolvedValue(undefined);
    await requestEnrichment(ctx, id, { create });
    expect(create).not.toHaveBeenCalled();
  });
});

describe("enrichment that follows the deck", () => {
  let db: Db;
  let dispose: () => Promise<void>;

  beforeAll(async () => {
    ({ db, dispose } = await testDb());
  }, 60_000);

  afterAll(async () => {
    await dispose();
  });

  const queue: EnrichmentQueue = { create: async () => undefined };

  async function added(ctx: Awaited<ReturnType<typeof learner>>, input: CardInput) {
    const [outcome] = await addCards(ctx, [input], queue);
    if (outcome?.status !== "added") throw new Error("not added");
    return outcome.card;
  }

  it("asks only for the fields the deck allows, and the language", async () => {
    const ctx = await learner(db, "deck-fields-1", "Kateryna");
    const subject = await createDeck(ctx, { name: "Cell biology" });
    const chosen = await createDeck(ctx, {
      name: "Italiano",
      defaultLanguage: "it",
      enrichFields: ["notes"],
    });
    expect(
      (await added(ctx, CardInput.parse({ deckId: subject.id, term: "osmosis" }))).enrichmentFields,
    ).toEqual(["meaning", "language"]);
    const card = await added(ctx, CardInput.parse({ deckId: chosen.id, term: "andare" }));
    expect(card.enrichmentStatus).toBe("working");
    expect(card.enrichmentFields).toEqual(["notes"]);
    // Nothing the deck allows is empty, so the add asks for nothing.
    const done = await added(
      ctx,
      CardInput.parse({ deckId: chosen.id, term: "venire", notes: "*vengo, venuto*" }),
    );
    expect(done.enrichmentStatus).toBeNull();
  });

  it("fills only the meaning of a subject deck and tells the model it is one", async () => {
    const ctx = await learner(db, "deck-fields-subject", "Kateryna");
    const deck = await createDeck(ctx, {
      name: "Anatomie",
      defaultLanguage: "de",
      purpose: "subject",
    });
    const card = await added(ctx, CardInput.parse({ deckId: deck.id, term: "die Leber" }));
    expect(card.enrichmentFields).toEqual(["meaning"]);

    const provider = fakeProvider({ cards: [] });
    await enrichCards({ ...ctx, actor: "ai" }, [card.id], provider);
    const input = JSON.parse(provider.asked[0]?.input ?? "{}");
    expect(input.decks).toEqual([expect.objectContaining({ id: deck.id, purpose: "subject" })]);
    expect(input.cards).toEqual([expect.objectContaining({ id: card.id, mayFill: ["meaning"] })]);
  });

  it("shows the model the deck, its guide, its instructions and the learner's own cards", async () => {
    const ctx = await learner(db, "deck-fields-2", "Kateryna");
    await updateSettings(ctx, { appLanguage: "ru" });
    const deck = await createDeck(ctx, {
      name: "Eesti A1",
      defaultLanguage: "et",
      enrichInstructions: "Значения одним словом.",
    });
    await addCards(ctx, [
      CardInput.parse({
        deckId: deck.id,
        term: "maja",
        meaning: "дом",
        notes: "*maja · maja · maja*",
      }),
      CardInput.parse({ deckId: deck.id, term: "pikk", meaning: "длинный", example: "" }),
    ]);
    const aiMeaning = await added(ctx, CardInput.parse({ deckId: deck.id, term: "kass" }));
    await enrichCards(
      { ...ctx, actor: "ai" },
      [aiMeaning.id],
      fakeProvider({
        cards: [
          {
            id: aiMeaning.id,
            meaning: "кошка",
            example: null,
            notes: null,
            pronunciation: null,
            language: null,
          },
        ],
      }),
    );
    const card = await added(ctx, CardInput.parse({ deckId: deck.id, term: "tulema" }));

    const provider = fakeProvider({ cards: [] });
    await enrichCards({ ...ctx, actor: "ai" }, [card.id], provider);
    const input = JSON.parse(provider.asked[0]?.input ?? "{}");
    expect(input.meaningLanguage).toBe("ru");
    expect(input.decks).toEqual([
      expect.objectContaining({
        id: deck.id,
        name: "Eesti A1",
        language: "et",
        purpose: "language",
        guide: expect.stringContaining("tulema · tulla · tulen"),
        instructions: "Значения одним словом.",
      }),
    ]);
    // The learner's cards, with only the fields the deck lets the AI fill; never the AI's own card,
    // nor the card being filled.
    expect(input.decks[0].samples).toHaveLength(2);
    expect(input.decks[0].samples).toEqual(
      expect.arrayContaining([
        { term: "pikk", meaning: "длинный", example: "", notes: "" },
        { term: "maja", meaning: "дом", example: "", notes: "*maja · maja · maja*" },
      ]),
    );
    expect(input.cards).toEqual([
      {
        id: card.id,
        deck: deck.id,
        term: "tulema",
        language: "et",
        mayFill: ["meaning", "example", "notes"],
      },
    ]);
  });

  it("writes notes as the AI's, and counts the fields it chose to leave", async () => {
    const ctx = await learner(db, "deck-fields-3", "Kateryna");
    const capture = vi.fn();
    const deck = await createDeck(ctx, { name: "Eesti", defaultLanguage: "et" });
    const card = await added(ctx, CardInput.parse({ deckId: deck.id, term: "tulema" }));
    await enrichCards(
      { ...ctx, actor: "ai", analytics: { capture, writeDataPoint: vi.fn() } },
      [card.id],
      fakeProvider({
        cards: [
          {
            id: card.id,
            meaning: "приходить",
            example: null,
            notes: "*tulema · tulla · tulen*",
            pronunciation: null,
            language: null,
          },
        ],
      }),
      "add",
    );
    const after = await showCard(ctx, card.id);
    expect(after).toMatchObject({
      notes: "*tulema · tulla · tulen*",
      notesSource: "ai",
      example: null,
      enrichmentStatus: null,
      enrichmentFields: null,
    });
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "enrichment_finished",
        outcome: "enriched",
        trigger: "add",
        has_instructions: false,
        samples: 0,
        skipped: 1,
        languages: ["et"],
      }),
    );
  });

  it("adds readings to a Japanese example and keeps it the learner's", async () => {
    const ctx = await learner(db, "deck-fields-readings", "Kateryna");
    const capture = vi.fn();
    const deck = await createDeck(ctx, { name: "日本語", defaultLanguage: "ja" });
    const card = await added(
      ctx,
      CardInput.parse({ deckId: deck.id, term: "食べる", example: "毎朝パンを食べます。" }),
    );
    const provider = fakeProvider({
      cards: [
        {
          id: card.id,
          meaning: "to eat",
          example: "毎朝[まいあさ]パンを食[た]べます。",
          notes: null,
          pronunciation: "たべる",
          language: null,
        },
      ],
    });
    await enrichCards(
      { ...ctx, actor: "ai", analytics: { capture, writeDataPoint: vi.fn() } },
      [card.id],
      provider,
    );
    const input = JSON.parse(provider.asked[0]?.input ?? "{}");
    expect(input.cards).toEqual([expect.objectContaining({ id: card.id, addReadings: true })]);
    expect(await showCard(ctx, card.id)).toMatchObject({
      example: "毎朝[まいあさ]パンを食[た]べます。",
      exampleSource: "manual",
      pronunciation: "たべる",
    });
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({ name: "enrichment_finished", readings_added: 1 }),
    );
  });

  it("leaves a subject card without a language when the AI gives none, and counts it", async () => {
    const ctx = await learner(db, "deck-fields-no-language", "Kateryna");
    const capture = vi.fn();
    const deck = await createDeck(ctx, { name: "Economics", purpose: "subject" });
    const card = await added(ctx, CardInput.parse({ deckId: deck.id, term: "Opportunity cost" }));
    const provider = fakeProvider({
      cards: [
        {
          id: card.id,
          meaning: "What you give up by choosing one option",
          example: null,
          notes: null,
          pronunciation: null,
          language: null,
        },
      ],
    });
    await enrichCards(
      { ...ctx, actor: "ai", analytics: { capture, writeDataPoint: vi.fn() } },
      [card.id],
      provider,
    );
    const after = await showCard(ctx, card.id);
    expect(after).toMatchObject({ language: null, meaningSource: "ai", enrichmentStatus: null });
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({ name: "enrichment_finished", no_language: 1 }),
    );
    await expect(requestEnrichment(ctx, card.id, queue)).rejects.toThrow(
      "This card has nothing left for the AI to fill in",
    );
  });

  it("adds pinyin to a Chinese example and keeps it the learner's", async () => {
    const ctx = await learner(db, "deck-fields-readings-zh", "Kateryna");
    const deck = await createDeck(ctx, { name: "中文", defaultLanguage: "zh" });
    const card = await added(
      ctx,
      CardInput.parse({ deckId: deck.id, term: "学习", example: "我在学校学习。" }),
    );
    const provider = fakeProvider({
      cards: [
        {
          id: card.id,
          meaning: "to study",
          example: "我[wǒ]在[zài]学校[xuéxiào]学习[xuéxí]。",
          notes: null,
          pronunciation: "xuéxí",
          language: null,
        },
      ],
    });
    await enrichCards({ ...ctx, actor: "ai" }, [card.id], provider);
    const input = JSON.parse(provider.asked[0]?.input ?? "{}");
    expect(input.cards).toEqual([expect.objectContaining({ id: card.id, addReadings: true })]);
    expect(await showCard(ctx, card.id)).toMatchObject({
      example: "我[wǒ]在[zài]学校[xuéxiào]学习[xuéxí]。",
      exampleSource: "manual",
      pronunciation: "xuéxí",
    });
  });

  it("adds stress to a Ukrainian example and keeps it the learner's", async () => {
    const ctx = await learner(db, "deck-fields-readings-uk", "Kateryna");
    const deck = await createDeck(ctx, { name: "Українська", defaultLanguage: "uk" });
    const card = await added(
      ctx,
      CardInput.parse({ deckId: deck.id, term: "працювати", example: "Я працюю в банку." }),
    );
    const provider = fakeProvider({
      cards: [
        {
          id: card.id,
          meaning: "to work",
          example: "Я працю́ю в ба́нку.",
          notes: null,
          pronunciation: "працюва́ти",
          language: null,
        },
      ],
    });
    await enrichCards({ ...ctx, actor: "ai" }, [card.id], provider);
    const input = JSON.parse(provider.asked[0]?.input ?? "{}");
    expect(input.cards).toEqual([expect.objectContaining({ id: card.id, addReadings: true })]);
    expect(await showCard(ctx, card.id)).toMatchObject({
      example: "Я працю́ю в ба́нку.",
      exampleSource: "manual",
    });
  });

  it("adds stress to a Russian example and keeps it the learner's", async () => {
    const ctx = await learner(db, "deck-fields-readings-ru", "Kateryna");
    const deck = await createDeck(ctx, { name: "Русский", defaultLanguage: "ru" });
    const card = await added(
      ctx,
      CardInput.parse({ deckId: deck.id, term: "работать", example: "Я работаю в банке." }),
    );
    const provider = fakeProvider({
      cards: [
        {
          id: card.id,
          meaning: "to work",
          example: "Я рабо́таю в ба́нке.",
          notes: null,
          pronunciation: "рабо́тать",
          language: null,
        },
      ],
    });
    await enrichCards({ ...ctx, actor: "ai" }, [card.id], provider);
    const input = JSON.parse(provider.asked[0]?.input ?? "{}");
    expect(input.cards).toEqual([expect.objectContaining({ id: card.id, addReadings: true })]);
    expect(await showCard(ctx, card.id)).toMatchObject({
      example: "Я рабо́таю в ба́нке.",
      exampleSource: "manual",
      pronunciation: "рабо́тать",
    });
  });

  it("never changes a Japanese example's text while adding readings", async () => {
    const ctx = await learner(db, "deck-fields-readings-2", "Kateryna");
    const deck = await createDeck(ctx, { name: "日本語", defaultLanguage: "ja" });
    const card = await added(
      ctx,
      CardInput.parse({ deckId: deck.id, term: "食べる", example: "毎朝パンを食べます。" }),
    );
    await enrichCards(
      { ...ctx, actor: "ai" },
      [card.id],
      fakeProvider({
        cards: [
          {
            id: card.id,
            meaning: "to eat",
            example: "毎朝[まいあさ]ご飯[はん]を食[た]べます。",
            notes: null,
            pronunciation: null,
            language: null,
          },
        ],
      }),
    );
    expect((await showCard(ctx, card.id)).example).toBe("毎朝パンを食べます。");
  });

  it("makes an edited AI note the learner's", async () => {
    const ctx = await learner(db, "deck-fields-4", "Kateryna");
    const deck = await createDeck(ctx, { name: "Eesti", defaultLanguage: "et" });
    const card = await added(ctx, CardInput.parse({ deckId: deck.id, term: "minema" }));
    await enrichCards(
      { ...ctx, actor: "ai" },
      [card.id],
      fakeProvider({
        cards: [
          {
            id: card.id,
            meaning: "идти",
            example: null,
            notes: "*minema · minna · lähen*",
            pronunciation: null,
            language: null,
          },
        ],
      }),
    );
    await updateCard(
      ctx,
      card.id,
      CardPatch.parse({ notes: "*minema · minna · lähen* — неправильный" }),
    );
    expect((await showCard(ctx, card.id)).notesSource).toBe("manual");
  });

  it("lets Enrich on one card follow the deck, leaving a field it does not allow cleared", async () => {
    const ctx = await learner(db, "deck-fields-5", "Kateryna");
    const deck = await createDeck(ctx, {
      name: "Italiano",
      defaultLanguage: "it",
      enrichFields: ["meaning"],
    });
    const [outcome] = await addCards(ctx, [
      CardInput.parse({ deckId: deck.id, term: "andare", meaning: "", example: "" }),
    ]);
    if (outcome?.status !== "added") throw new Error("not added");
    const queued: EnrichmentQueue = { create: vi.fn().mockResolvedValue(undefined) };
    const asked = await requestEnrichment(ctx, outcome.card.id, queued);
    expect(asked).toMatchObject({ meaning: null, example: "", enrichmentFields: ["meaning"] });

    await updateCard(ctx, outcome.card.id, CardPatch.parse({ meaning: "to go" }));
    await failEnrichment(db, ctx.userId, [outcome.card.id]);
    const refusal = await requestEnrichment(ctx, outcome.card.id, queued).then(
      () => "accepted",
      (error: unknown) => (error instanceof ServiceError ? error.code : String(error)),
    );
    expect(refusal).toBe("invalid");
  });
});

describe("requestEnrichment", () => {
  let db: Db;
  let dispose: () => Promise<void>;

  beforeAll(async () => {
    ({ db, dispose } = await testDb());
  }, 60_000);

  afterAll(async () => {
    await dispose();
  });

  /** A card with only a term, added without a queue, the way one added before enrichment existed is. */
  async function bareCard(who: string) {
    const ctx = await learner(db, who, "Kateryna");
    const deck = await createDeck(ctx, { name: "Italiano", defaultLanguage: "it" });
    const [added] = await addCards(ctx, [CardInput.parse({ deckId: deck.id, term: "sbrigarsi" })]);
    if (added?.status !== "added") throw new Error("not added");
    return { ctx, deck, card: added.card };
  }

  const code = async (run: Promise<unknown>) =>
    run.then(
      () => "no error",
      (error: unknown) => (error instanceof ServiceError ? error.code : String(error)),
    );

  it("keeps a meaning the learner wrote while the request was on the way", async () => {
    const { ctx, card } = await bareCard("ask-raced-edit");
    await updateCard(ctx, card.id, CardPatch.parse({ meaning: "" }));
    const asking = racedBy(ctx, schema.cards, () =>
      updateCard(ctx, card.id, CardPatch.parse({ meaning: "to hurry up" })),
    );
    await requestEnrichment(asking, card.id, { create: vi.fn().mockResolvedValue(undefined) });
    expect((await showCard(ctx, card.id)).meaning).toBe("to hurry up");
  });

  it("starts one run when two requests land together", async () => {
    const { ctx, card } = await bareCard("ask-raced-ask");
    const create = vi.fn().mockResolvedValue(undefined);
    const second = racedBy(ctx, schema.cards, () => requestEnrichment(ctx, card.id, { create }));
    expect((await requestEnrichment(second, card.id, { create })).enrichmentStatus).toBe("working");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("moves the card to working and hands the run over", async () => {
    const { ctx, card } = await bareCard("ask-1");
    const queue: EnrichmentQueue = { create: vi.fn().mockResolvedValue(undefined) };
    const asked = await requestEnrichment(ctx, card.id, queue);
    expect(asked.enrichmentStatus).toBe("working");
    expect((await showCard(ctx, card.id)).enrichmentStatus).toBe("working");
    expect(queue.create).toHaveBeenCalledWith(
      expect.objectContaining({
        params: { userId: ctx.userId, cardIds: [card.id], trigger: "card" },
      }),
    );
  });

  it("asking twice queues one run, because the outstanding one is the answer", async () => {
    const { ctx, card } = await bareCard("ask-2");
    const queue: EnrichmentQueue = { create: vi.fn().mockResolvedValue(undefined) };
    await requestEnrichment(ctx, card.id, queue);
    const again = await requestEnrichment(ctx, card.id, queue);
    expect(again.enrichmentStatus).toBe("working");
    expect(queue.create).toHaveBeenCalledTimes(1);
  });

  it("lifts a failed card back to working, so the quiet line's Try again works", async () => {
    const { ctx, card } = await bareCard("ask-3");
    await failEnrichment(db, ctx.userId, [card.id]);
    const queue: EnrichmentQueue = { create: vi.fn().mockResolvedValue(undefined) };
    expect((await requestEnrichment(ctx, card.id, queue)).enrichmentStatus).toBe("working");
  });

  it("refuses a card with no empty field rather than accepting it silently", async () => {
    const { ctx, card } = await bareCard("ask-4");
    await updateCard(
      ctx,
      card.id,
      CardPatch.parse({ ...full, exampleTranslation: "Hurry up, the train is leaving!" }),
    );
    expect(needsEnrichment(await showCard(ctx, card.id), DECK_ENRICH_FIELDS)).toBe(false);
    const queue: EnrichmentQueue = { create: vi.fn() };
    expect(await code(requestEnrichment(ctx, card.id, queue))).toBe("invalid");
    expect(queue.create).not.toHaveBeenCalled();
    expect((await showCard(ctx, card.id)).enrichmentStatus).toBeNull();
  });

  it("forbids a member of a shared deck who does not own the card", async () => {
    const { ctx, deck, card } = await bareCard("ask-5");
    const anna = await learner(db, "ask-5-anna", "Anna");
    await join(anna, deck.id);
    // Anna can read the card, which is what makes this forbidden rather than not found.
    expect(emptyFields(await showCard(anna, card.id))).toContain("meaning");
    const queue: EnrichmentQueue = { create: vi.fn() };
    expect(await code(requestEnrichment(anna, card.id, queue))).toBe("forbidden");
    expect(queue.create).not.toHaveBeenCalled();
    expect((await showCard(ctx, card.id)).enrichmentStatus).toBeNull();
  });

  it("is not found for a stranger, who cannot see the card at all", async () => {
    const { card } = await bareCard("ask-6");
    const marko = await learner(db, "ask-6-marko", "Marko");
    expect(await code(requestEnrichment(marko, card.id, { create: vi.fn() }))).toBe("not_found");
  });

  it("says the server cannot when no text vendor is configured", async () => {
    const { ctx, card } = await bareCard("ask-7");
    expect(await code(requestEnrichment(ctx, card.id, null))).toBe("unavailable");
    expect((await showCard(ctx, card.id)).enrichmentStatus).toBeNull();
  });

  it("refuses an archived card, which no run would reach", async () => {
    const { ctx, card } = await bareCard("ask-8");
    await archiveCard(ctx, card.id);
    expect(await code(requestEnrichment(ctx, card.id, { create: vi.fn() }))).toBe("invalid");
  });

  it("leaves the card failed when the queue refuses the run", async () => {
    const { ctx, card } = await bareCard("ask-9");
    const refusing: EnrichmentQueue = {
      create: vi.fn().mockRejectedValue(new Error("no workflow")),
    };
    expect((await requestEnrichment(ctx, card.id, refusing)).enrichmentStatus).toBe("failed");
    expect((await showCard(ctx, card.id)).enrichmentStatus).toBe("failed");
  });

  it("fills only what was still empty, so a hand-written meaning is kept", async () => {
    const { ctx, card } = await bareCard("ask-10");
    await updateCard(ctx, card.id, CardPatch.parse({ meaning: "mine", meaningSource: "manual" }));
    await requestEnrichment(ctx, card.id, { create: async () => undefined });
    await enrichCards(
      { ...ctx, actor: "ai" },
      [card.id],
      fakeProvider({ cards: [{ id: card.id, ...full, meaning: "the model\u2019s" }] }),
    );
    const after = await showCard(ctx, card.id);
    expect(after.meaning).toBe("mine");
    expect(after.meaningSource).toBe("manual");
    expect(after.example).toBe(full.example);
    expect(after.exampleSource).toBe("ai");
    expect(after.enrichmentStatus).toBeNull();
  });
});
