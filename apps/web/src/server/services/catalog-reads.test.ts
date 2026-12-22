import { listPublicCatalog, listRelatedDecks } from "@lymi/core/catalog/server";
import { beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../db";
import { editionText } from "./card-view";
import { learner, testDb } from "./test-db";

const DECKS = 200;
const CARDS_PER_DECK = 180;
const TRAY_CANDIDATES = 40;
const READS_PER_CANDIDATE = 8;

let raw: D1Database;

const upTo = (count: number) =>
  `with recursive n(i) as (select 0 union all select i + 1 from n where i < ${count - 1})`;

beforeAll(async () => {
  const test = await testDb();
  raw = test.raw;
  await learner(test.db, "library", "Library");
  await learner(test.db, "reader", "Reader");
  const cards = DECKS * CARDS_PER_DECK;
  for (const statement of [
    `insert into decks (id, user_id, name, default_language)
     ${upTo(DECKS)} select 'deck-' || i, 'library', 'Deck ' || i, 'et' from n`,
    `insert into deck_publications
       (id, deck_id, slug, status, summary, category, meaning_language, publisher, sources, published_at)
     ${upTo(DECKS)} select 'publication-' || i, 'deck-' || i, 'deck-' || i, 'published',
       'Summary ' || i, 'languages', 'en', 'Lymi', '[]', i from n`,
    `insert into deck_editions (id, deck_id, language, status)
     ${upTo(DECKS * 2)} select 'edition-' || i, 'deck-' || (i / 2),
       case i % 2 when 0 then 'uk' else 'ru' end, 'published' from n`,
    `insert into sections (id, deck_id, name)
     ${upTo(DECKS)} select 'section-' || i, 'deck-' || i, 'Section ' || i from n`,
    `insert into cards (id, user_id, deck_id, section_id, term, meaning, created_at)
     ${upTo(cards)} select 'card-' || i, 'library', 'deck-' || (i % ${DECKS}),
       'section-' || (i % ${DECKS}), 'term ' || i, 'meaning ' || i, ${cards} - i from n`,
    `insert into card_localizations
       (id, card_id, language, meaning, provenance, status, source_revision)
     ${upTo(cards * 2)} select 'text-' || i, 'card-' || (i / 2),
       case i % 2 when 0 then 'uk' else 'ru' end, 'переклад ' || (i / 2), 'human', 'approved', 1
       from n`,
    `insert into deck_members (id, deck_id, user_id, joined_at, meaning_language)
     values ('member', 'deck-0', 'reader', 0, 'uk')`,
  ]) {
    await raw.prepare(statement).run();
  }
}, 60_000);

function measured() {
  const sent: D1PreparedStatement[] = [];
  let inFlight = 0;
  let trips = 0;
  const run = async <T>(read: () => Promise<T>): Promise<T> => {
    if (inFlight++ === 0) trips++;
    try {
      return await read();
    } finally {
      inFlight--;
    }
  };
  const watch = (statement: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(statement, {
      get(target, key) {
        if (key === "bind") return (...values: unknown[]) => watch(target.bind(...values));
        if (key === "raw" || key === "all") {
          return (...options: []) => {
            sent.push(target);
            return run<unknown>(() => target[key](...options));
          };
        }
        return Reflect.get(target, key);
      },
    });
  const db = createDb(
    new Proxy(raw, {
      get: (target, key) =>
        key === "prepare"
          ? (query: string) => watch(target.prepare(query))
          : Reflect.get(target, key),
    }),
  );
  return {
    db,
    trips: () => trips,
    rowsRead: async () => {
      let rows = 0;
      for (const statement of sent) rows += (await statement.all()).meta.rows_read;
      return rows;
    },
  };
}

describe("reading a large public catalogue", () => {
  it("takes a few round trips however many decks are published", async () => {
    const { db, trips } = measured();
    const decks = await listPublicCatalog(db, "uk");
    expect(decks).toHaveLength(DECKS);
    expect(decks.every((deck) => deck.card?.meaning.startsWith("переклад"))).toBe(true);
    expect(trips()).toBeLessThanOrEqual(3);
  });

  it("reads each deck's first cards rather than all of them", async () => {
    const { db, rowsRead } = measured();
    await listPublicCatalog(db, "uk");
    const countingCards = DECKS * CARDS_PER_DECK;
    const readingTrays = DECKS * TRAY_CANDIDATES * READS_PER_CANDIDATE;
    expect(await rowsRead()).toBeLessThan(countingCards + readingTrays);
  });

  it("reads a few decks without walking every translation in their language", async () => {
    const { db, trips, rowsRead } = measured();
    expect(await listRelatedDecks(db, "deck-3", { language: "uk", limit: 4 })).toHaveLength(4);
    expect(trips()).toBeLessThanOrEqual(4);
    expect(await rowsRead()).toBeLessThan(DECKS * CARDS_PER_DECK * 0.25);
  });

  it("reads a learner's own cards without walking every translation in their language", async () => {
    const { db, rowsRead } = measured();
    const cards = [0, 1, 2, 3].map((at) => ({ id: `card-${at * DECKS}`, deckId: "deck-0" }));
    const { text } = await editionText(db, "reader", cards);
    expect(text.size).toBe(cards.length);
    expect(await rowsRead()).toBeLessThan(100);
  });
});
