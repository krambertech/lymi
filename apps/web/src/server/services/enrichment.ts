import {
  addsReadingsOnly,
  deckEnrichFields,
  ENRICHED_FIELDS,
  type EnrichedField,
  fieldsToFill,
  fitsExample,
  LanguageTag,
  missingReadings,
  newId,
  normalizeCardText,
  readingWithoutPitch,
  unsetFields,
  withPitch,
} from "@lymi/core";
import { eventLanguages } from "@lymi/core/analytics";
import { and, desc, eq, inArray, isNull, ne, notInArray, or, type SQL, sql } from "@lymi/core/db";
import type { Card } from "@lymi/core/schema";
import type { TextModel, TextProvider } from "../ai";
import { type Db, schema } from "../db";
import {
  PITCH_EFFORT,
  PITCH_INSTRUCTIONS,
  PITCH_PROMPT_VERSION,
  PITCH_REPLY_SCHEMA,
  pitchInput,
  readPitchReply,
} from "../enrichment/pitch";
import {
  cardBrief,
  chunked,
  type DeckBrief,
  deckBrief,
  ENRICHMENT_INSTRUCTIONS,
  ENRICHMENT_PROMPT_VERSION,
  enrichmentInput,
  type Filled,
  NOTES_READ_MAX,
  REPLY_SCHEMA,
  readReply,
  type Sample,
} from "../enrichment/prompt";
import { addsExampleReadings, enrichmentModel } from "../languages";
import { log } from "../log";
import { enrichmentStatus, moveState } from "../state-moves";
import { type AnalyticsWriter, track } from "./analytics";
import { auditStatement } from "./audit";
import { selectIn } from "./batch";
import type { ServiceContext } from "./context";
import { failTranslations } from "./example-translation";
import { getSettings } from "./settings";

/** The deck's own cards each call shows the model, so it follows the deck's pattern. */
export const SAMPLES_PER_DECK = 5;

/**
 * What a background enrichment run works on. One run per add, per Enrich on one card, or per edit
 * that leaves an example to translate.
 */
export type EnrichRunParams = {
  userId: string;
  cardIds: string[];
  /** Missing on a run queued before Enrich on one card was told apart. */
  trigger?: "add" | "card" | "edit" | undefined;
};

/** Enrichment acts as the AI, so every fill lands in Activity under that actor. */
export function enrichmentContext(
  db: Db,
  params: EnrichRunParams,
  analytics?: AnalyticsWriter,
): ServiceContext {
  return { db, userId: params.userId, actor: "ai", analytics };
}

type Fillable = Pick<Card, EnrichedField>;

/** The text fields enrichment writes, each with the column that records who wrote it. */
const SOURCE_COLUMN = {
  meaning: "meaningSource",
  example: "exampleSource",
  notes: "notesSource",
  pronunciation: "pronunciationSource",
} as const;
type TextField = keyof typeof SOURCE_COLUMN;
const TEXT_FIELDS = Object.keys(SOURCE_COLUMN) as TextField[];

/**
 * What enrichment writes to one card: the fields it filled, and the `ai` label on each text.
 * `readingsFor` is the example the new one only adds readings to, which stays the writer's.
 */
export type EnrichmentWrite = { [F in TextField]?: string } & {
  [F in TextField as (typeof SOURCE_COLUMN)[F]]?: "ai";
} & { language?: string; readingsFor?: string };

/**
 * The write for one card: only fields the run may fill that were never set, only values the
 * model gave, each text field labelled `ai`. Language carries no source, because nothing in the
 * interface reads a language tag as lesson content.
 */
export function enrichmentWrite(
  card: Fillable,
  filled: Filled,
  allowed: readonly EnrichedField[] = ENRICHED_FIELDS,
  /** The language whose readings the run asked for in the card's example, or null. */
  readingsIn: string | null = null,
): EnrichmentWrite {
  const open = new Set(unsetFields(card).filter((field) => allowed.includes(field)));
  const write: EnrichmentWrite = {};
  for (const field of TEXT_FIELDS) {
    const value = filled[field]?.trim();
    if (!value || !open.has(field)) continue;
    // An example longer than one shown is not one the learner could save, so it is left empty.
    if (field === "example" && !fitsExample(value)) continue;
    write[field] = value;
    write[SOURCE_COLUMN[field]] = "ai";
  }
  const language = filled.language?.trim();
  if (language && open.has("language") && LanguageTag.safeParse(language).success) {
    write.language = language;
  }
  // The term is the learner's, so only the Reading the AI wrote is converted.
  if (write.pronunciation !== undefined) {
    const { fields } = normalizeCardText(write.language ?? card.language, {
      pronunciation: write.pronunciation,
    });
    write.pronunciation = fields.pronunciation ?? write.pronunciation;
  }
  // Compared untrimmed, in the language the card has after this write, which is what draws it:
  // pinyin on a card left without a language would show as brackets.
  if (
    readingsIn &&
    card.example &&
    filled.example &&
    addsReadingsOnly(card.example, filled.example, write.language ?? card.language)
  ) {
    write.example = filled.example;
    write.readingsFor = card.example;
  }
  return write;
}

/**
 * The language whose readings a run may add to the card's example, or null: the deck lets the AI
 * write examples, the language's examples carry readings, and characters in it have none.
 */
export function mayAddReadings(card: Card, deck: DeckRow | undefined): string | null {
  const fields = deckEnrichFields(deck?.enrichFields, deck?.defaultLanguage, deck?.purpose);
  const language = card.language ?? deck?.defaultLanguage ?? null;
  return fields.includes("example") &&
    card.example &&
    addsExampleReadings(language) &&
    missingReadings(card.example, language)
    ? language
    : null;
}

type DeckRow = Pick<
  typeof schema.decks.$inferSelect,
  | "id"
  | "name"
  | "description"
  | "defaultLanguage"
  | "purpose"
  | "enrichFields"
  | "enrichInstructions"
  | "enrichStyle"
>;

/** The text of one sample field: the learner's or the lesson's, "" for none, missing when the AI wrote it. */
function sampleText(card: Card, field: TextField): string | undefined {
  if (card[SOURCE_COLUMN[field]] === "ai") return undefined;
  const text = card[field]?.trim() ?? "";
  return field === "notes" ? text.slice(0, NOTES_READ_MAX) : text;
}

/**
 * The deck's most recently changed cards whose meaning a person wrote, outside this run. Only the
 * fields the deck lets the AI fill are shown, because the rest will not be written anyway.
 */
async function samplesFor(db: Db, deck: DeckRow, exclude: readonly string[]): Promise<Sample[]> {
  // The example's translation is its own call's, so this prompt never reads one.
  const fields = deckEnrichFields(deck.enrichFields, deck.defaultLanguage, deck.purpose).filter(
    (field): field is TextField => field in SOURCE_COLUMN,
  );
  const rows = await db
    .select()
    .from(schema.cards)
    .where(
      and(
        eq(schema.cards.deckId, deck.id),
        isNull(schema.cards.archivedAt),
        or(isNull(schema.cards.meaningSource), ne(schema.cards.meaningSource, "ai")),
        ne(schema.cards.meaning, ""),
        exclude.length ? notInArray(schema.cards.id, [...exclude]) : undefined,
      ),
    )
    .orderBy(desc(schema.cards.updatedAt), desc(schema.cards.id))
    .limit(SAMPLES_PER_DECK);
  return rows.map((card) => {
    const sample: Sample = { term: card.term };
    for (const field of fields) {
      const text = sampleText(card, field);
      if (text !== undefined) sample[field] = text;
    }
    return sample;
  });
}

/** The model's reply for a run of cards, or an empty list when it answers with nothing usable. */
async function askProvider(
  provider: TextProvider,
  input: string,
  model: TextModel | undefined,
): Promise<Filled[]> {
  return readReply(
    await provider.complete({
      instructions: ENRICHMENT_INSTRUCTIONS,
      input,
      schema: REPLY_SCHEMA,
      ...model,
    }),
  );
}

/** Only a card of this learner's that is still waiting on this run. */
function stillWorking(userId: string, cardId: string): SQL {
  return and(
    eq(schema.cards.id, cardId),
    eq(schema.cards.userId, userId),
    eq(schema.cards.enrichmentStatus, "working"),
  ) as SQL;
}

/** True in SQL when the field was never set, so a clear made at any point before the write stands. */
function unsetColumn(field: EnrichedField): SQL {
  return isNull(schema.cards[field]);
}

/**
 * Which fields a run actually landed: the card holds the value this run wrote, and the field
 * says the AI wrote it. A guarded write that lost its race leaves the learner's text and their
 * own source, so it is not named.
 */
function landed(after: Card | undefined, write: EnrichmentWrite): EnrichedField[] {
  if (!after) return [];
  return ENRICHED_FIELDS.filter((field) => {
    const value = write[field];
    if (value === undefined || after[field] !== value) return false;
    if (field === "example" && write.readingsFor !== undefined) return true;
    return field === "language" || after[SOURCE_COLUMN[field]] === "ai";
  });
}

/**
 * The fields a run may still fill on a card: those the run started with, less any written since.
 * A card queued before runs recorded their fields follows its deck.
 */
function mayFill(card: Card, deck: DeckRow | undefined): EnrichedField[] {
  const fields = deckEnrichFields(deck?.enrichFields, deck?.defaultLanguage, deck?.purpose);
  const unset = new Set(unsetFields(card));
  return (card.enrichmentFields ?? fieldsToFill(card, fields)).filter((field) => unset.has(field));
}

/**
 * Fill one run of cards and settle their status. The model reads each card's deck, its
 * instructions and a few of its own cards, and fills only the fields that suit the card. The
 * model takes seconds, so every write carries its own test that the field is still unset: a
 * learner who types into or clears a shimmering field before the write keeps what they did, and
 * the field stays theirs. Each card that gains a field gets one audit row naming the fields that
 * actually landed, which Activity renders as "Enriched …".
 */
export async function enrichCards(
  ctx: ServiceContext,
  cardIds: readonly string[],
  provider: TextProvider,
  trigger?: Exclude<EnrichRunParams["trigger"], "edit">,
): Promise<{ enriched: number }> {
  const { db, userId } = ctx;
  const before = await workingCards(db, userId, cardIds);
  if (before.length === 0) return { enriched: 0 };
  const deckRows = await selectIn([...new Set(before.map((card) => card.deckId))], (ids) =>
    db
      .select({
        id: schema.decks.id,
        name: schema.decks.name,
        description: schema.decks.description,
        defaultLanguage: schema.decks.defaultLanguage,
        purpose: schema.decks.purpose,
        enrichFields: schema.decks.enrichFields,
        enrichInstructions: schema.decks.enrichInstructions,
        enrichStyle: schema.decks.enrichStyle,
      })
      .from(schema.decks)
      .where(inArray(schema.decks.id, ids)),
  );
  const decks = new Map(deckRows.map((deck) => [deck.id, deck]));
  const asks = before.map((card) => ({
    card,
    mayFill: mayFill(card, decks.get(card.deckId)),
    addReadings: mayAddReadings(card, decks.get(card.deckId)),
  }));

  const filled = new Map<string, Filled>();
  const briefs: DeckBrief[] = [];
  // A failed call's cards stay `working`, so the step's retry asks only for them.
  const retrying = new Set<string>();
  let failure: { reason: unknown } | undefined;
  const asked = (ask: (typeof asks)[number]) => ask.mayFill.length > 0 || ask.addReadings !== null;
  if (asks.some(asked)) {
    for (const deck of deckRows) {
      briefs.push(
        deckBrief({
          id: deck.id,
          name: deck.name,
          description: deck.description,
          language: deck.defaultLanguage,
          purpose: deck.purpose,
          instructions: deck.enrichInstructions,
          style: deck.enrichStyle,
          samples: await samplesFor(db, deck, cardIds),
        }),
      );
    }
    const { meaningLanguage } = await getSettings(ctx);
    // A run can mix languages, and one call has one model.
    const byModel = new Map<TextModel | undefined, typeof asks>();
    for (const ask of asks.filter(asked)) {
      const language = ask.card.language ?? decks.get(ask.card.deckId)?.defaultLanguage;
      const model = enrichmentModel(language);
      byModel.set(model, [...(byModel.get(model) ?? []), ask]);
    }
    const groups = [...byModel];
    const replies = await Promise.allSettled(
      groups.map(([model, group]) => {
        const deckIds = new Set(group.map((ask) => ask.card.deckId));
        const input = enrichmentInput(
          meaningLanguage,
          briefs.filter((brief) => deckIds.has(brief.id)),
          group.map((ask) => cardBrief(ask.card, ask.mayFill, ask.addReadings !== null)),
        );
        return askProvider(provider, input, model);
      }),
    );
    const lost = replies.flatMap((reply) => (reply.status === "rejected" ? [reply] : []));
    if (lost[0] && lost.length === replies.length) throw lost[0].reason;
    failure = lost[0];
    for (const [at, reply] of replies.entries()) {
      if (reply.status === "fulfilled") {
        for (const card of reply.value) filled.set(card.id, card);
      } else {
        for (const ask of groups[at]?.[1] ?? []) retrying.add(ask.card.id);
      }
    }
  }

  const now = new Date();
  const writes = [];
  const attempted = new Map<string, EnrichmentWrite>();
  let skipped = 0;
  let noLanguage = 0;
  for (const { card, mayFill: allowed, addReadings } of asks) {
    if (retrying.has(card.id)) continue;
    const reply = filled.get(card.id);
    const write = reply ? enrichmentWrite(card, reply, allowed, addReadings) : {};
    if (reply) {
      skipped += allowed.filter((field) => field !== "language" && !write[field]).length;
      if (allowed.includes("language") && !write.language) noLanguage += 1;
    }
    attempted.set(card.id, write);
    for (const field of ENRICHED_FIELDS) {
      const value = write[field];
      if (value === undefined) continue;
      if (field === "example" && write.readingsFor !== undefined) {
        // Only over the text the model read, so an edit made meanwhile is never overwritten.
        writes.push(
          db
            .update(schema.cards)
            .set({ example: value, revision: sql`revision + 1`, updatedAt: now })
            .where(and(stillWorking(userId, card.id), eq(schema.cards.example, write.readingsFor))),
        );
        continue;
      }
      const text: Partial<Pick<Card, EnrichedField>> = { [field]: value };
      const source: Partial<Pick<Card, (typeof SOURCE_COLUMN)[TextField]>> =
        field === "language" ? {} : { [SOURCE_COLUMN[field]]: "ai" };
      // Filling an empty field is text an edition translates, so its localization goes stale.
      // The write is guarded by `unsetColumn`, so the revision only moves when the fill lands.
      const stale = field === "language" ? {} : { revision: sql`revision + 1` };
      writes.push(
        db
          .update(schema.cards)
          .set({ ...text, ...source, ...stale, updatedAt: now })
          .where(and(stillWorking(userId, card.id), unsetColumn(field))),
      );
    }
    // After that card's fields, so each write still sees `working`.
    writes.push(
      moveState(db, enrichmentStatus, {
        from: "working",
        to: null,
        set: { enrichmentFields: null },
        where: [eq(schema.cards.id, card.id), eq(schema.cards.userId, userId)],
      }),
    );
  }
  const [firstWrite, ...restWrites] = writes;
  if (firstWrite) await db.batch([firstWrite, ...restWrites]);

  // Read back rather than trust the patch: a guarded write may have lost a race, and Activity
  // must name what the AI wrote, not what it tried to.
  const after = new Map(
    (
      await selectIn(
        before.map((card) => card.id),
        (ids) =>
          db
            .select()
            .from(schema.cards)
            .where(and(eq(schema.cards.userId, userId), inArray(schema.cards.id, ids))),
      )
    ).map((card) => [card.id, card]),
  );
  const rows = [];
  const languages = [];
  let readingsAdded = 0;
  for (const card of before) {
    const write = attempted.get(card.id) ?? {};
    const fields = landed(after.get(card.id), write);
    if (fields.length === 0) continue;
    languages.push(after.get(card.id)?.language);
    if (write.readingsFor !== undefined && fields.includes("example")) readingsAdded += 1;
    rows.push(
      auditStatement(ctx, {
        entity: "card",
        action: "enrich",
        id: card.id,
        deckId: card.deckId,
        details: Object.fromEntries(fields.map((field) => [field, after.get(card.id)?.[field]])),
      }),
    );
  }
  const [firstRow, ...restRows] = rows;
  if (firstRow) await db.batch([firstRow, ...restRows]);
  track(ctx.analytics, {
    name: "enrichment_finished",
    outcome: rows.length ? "enriched" : "empty",
    count: rows.length,
    ...(trigger ? { trigger } : {}),
    has_instructions: briefs.some((deck) => deck.instructions),
    samples: briefs.reduce((sum, deck) => sum + deck.samples.length, 0),
    skipped,
    ...(readingsAdded ? { readings_added: readingsAdded } : {}),
    ...(noLanguage ? { no_language: noLanguage } : {}),
    prompt_version: ENRICHMENT_PROMPT_VERSION,
    has_style: briefs.some((deck) => deck.style),
    ...(rows.length ? { languages: eventLanguages(languages) } : {}),
  });
  if (failure) throw failure.reason;
  return { enriched: rows.length };
}

/**
 * Adds a pitch accent to the AI's Readings on Japanese cards a run just filled, in a deck that lets
 * the AI fill the Reading, and to a term written only in kana, which then gains one. A Reading the
 * learner, a lesson or an import wrote stays theirs. The model takes seconds, so each write
 * carries its own test that the Reading is still the one it read. docs/card-writing.md.
 */
export async function fillPitchAccents(
  ctx: ServiceContext,
  cardIds: readonly string[],
  provider: TextProvider,
): Promise<{ filled: number }> {
  const { db, userId } = ctx;
  const cards = await selectIn(cardIds, (ids) =>
    db
      .select()
      .from(schema.cards)
      .where(and(eq(schema.cards.userId, userId), inArray(schema.cards.id, ids))),
  );
  const deckRows = await selectIn([...new Set(cards.map((card) => card.deckId))], (ids) =>
    db
      .select({
        id: schema.decks.id,
        defaultLanguage: schema.decks.defaultLanguage,
        purpose: schema.decks.purpose,
        enrichFields: schema.decks.enrichFields,
      })
      .from(schema.decks)
      .where(inArray(schema.decks.id, ids)),
  );
  const decks = new Map(deckRows.map((deck) => [deck.id, deck]));
  const asks = cards.flatMap((card) => {
    const deck = decks.get(card.deckId);
    const fields = deckEnrichFields(deck?.enrichFields, deck?.defaultLanguage, deck?.purpose);
    if (!fields.includes("pronunciation")) return [];
    if (card.pronunciation && card.pronunciationSource !== "ai") return [];
    const reading = readingWithoutPitch(card);
    return reading === null ? [] : [{ card, reading }];
  });
  if (asks.length === 0) return { filled: 0 };
  const accents = readPitchReply(
    await provider.complete({
      instructions: PITCH_INSTRUCTIONS,
      input: pitchInput(
        asks.map(({ card, reading }) => ({ id: card.id, term: card.term, reading })),
      ),
      schema: PITCH_REPLY_SCHEMA,
      effort: PITCH_EFFORT,
    }),
  );
  const now = new Date();
  const writes = asks.flatMap(({ card, reading }) => {
    const accent = accents.get(card.id);
    if (accent === undefined) return [];
    const pronunciation = withPitch(reading, accent);
    if (pronunciation === reading) return [];
    return [
      db
        .update(schema.cards)
        .set({
          pronunciation,
          pronunciationSource: "ai",
          revision: sql`revision + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.cards.id, card.id),
            eq(schema.cards.userId, userId),
            card.pronunciation === null
              ? isNull(schema.cards.pronunciation)
              : eq(schema.cards.pronunciation, card.pronunciation),
          ),
        )
        .returning({
          id: schema.cards.id,
          deckId: schema.cards.deckId,
          pronunciation: schema.cards.pronunciation,
        }),
    ];
  });
  const [firstWrite, ...restWrites] = writes;
  const landed = firstWrite ? (await db.batch([firstWrite, ...restWrites])).flat() : [];
  const [firstRow, ...restRows] = landed.map(({ id, deckId, pronunciation }) =>
    auditStatement(ctx, {
      entity: "card",
      action: "enrich",
      id,
      deckId,
      details: { pronunciation },
    }),
  );
  if (firstRow) await db.batch([firstRow, ...restRows]);
  track(ctx.analytics, {
    name: "pitch_accent_filled",
    outcome: landed.length ? "filled" : "empty",
    count: landed.length,
    asked: asks.length,
    prompt_version: PITCH_PROMPT_VERSION,
  });
  return { filled: landed.length };
}

/** A card whose run gives up ends at `failed`, so the screen stops waiting on it. */
export function failEnrichment(db: Db, userId: string, cardIds: readonly string[]) {
  return settle(db, userId, cardIds, "failed");
}

/** Clear the status without a fill, for a run that never reached a vendor. */
export function settleEnrichment(db: Db, userId: string, cardIds: readonly string[]) {
  return settle(db, userId, cardIds, null);
}

/** Only a card still waiting moves, so a fill that already landed is never undone. */
async function settle(db: Db, userId: string, cardIds: readonly string[], status: "failed" | null) {
  let settled = 0;
  for (const slice of chunked(cardIds, 90)) {
    const moved = await moveState(db, enrichmentStatus, {
      from: "working",
      to: status,
      set: { enrichmentFields: null },
      where: [eq(schema.cards.userId, userId), inArray(schema.cards.id, slice)],
    });
    settled += moved.length;
  }
  return settled;
}

/** The learner's own active cards from the run that are still waiting on it. */
async function workingCards(db: Db, userId: string, cardIds: readonly string[]): Promise<Card[]> {
  return selectIn([...cardIds], (ids) =>
    db
      .select()
      .from(schema.cards)
      .where(
        and(
          eq(schema.cards.userId, userId),
          inArray(schema.cards.id, ids),
          isNull(schema.cards.archivedAt),
          eq(schema.cards.enrichmentStatus, "working"),
        ),
      ),
  );
}

/** The workflow binding, narrowed to what an add needs from it. */
export type EnrichmentQueue = {
  create(options: { id: string; params: EnrichRunParams }): Promise<unknown>;
  /** The run with this id; throws when there is none. */
  get?(id: string): Promise<{ status(): Promise<{ status: string }> }>;
};

/** The name of the run an add starts: its first card's, so the same add sent again can find it. */
export function addRunId(firstCardId: string): string {
  return `enrich-add-${firstCardId}`;
}

/** Workflow states after which a run will never write to its cards again. */
const FINISHED_RUN = new Set(["complete", "errored", "terminated"]);

/** Whether the run with this id is still going, has finished, or was never started. */
export async function runState(
  queue: EnrichmentQueue,
  id: string,
): Promise<"live" | "finished" | "none"> {
  if (!queue.get) return "none";
  let instance: Awaited<ReturnType<NonNullable<EnrichmentQueue["get"]>>>;
  try {
    instance = await queue.get(id);
  } catch (error) {
    log.info("enrichment_run_not_found", { error });
    return "none";
  }
  try {
    return FINISHED_RUN.has((await instance.status()).status) ? "finished" : "live";
  } catch (error) {
    // The run exists but will not say how it is doing: its name is taken, and it may still write.
    log.warn("enrichment_run_status_unknown", { error });
    return "live";
  }
}

/**
 * Hand one run to the workflow. True when it took it; false when it refused, in which case
 * the cards and their translations end at `failed` rather than shimmering for a run that will
 * never start.
 */
export async function queueEnrichment(
  { db, userId, analytics }: ServiceContext,
  cardIds: string[],
  queue: EnrichmentQueue,
  trigger: NonNullable<EnrichRunParams["trigger"]> = "add",
  id: string = `enrich-${newId()}`,
): Promise<boolean> {
  try {
    await queue.create({ id, params: { userId, cardIds, trigger } });
    return true;
  } catch (error) {
    // The same add sent twice at once can race for the run's name; the one that lost is answered.
    if ((await runState(queue, id)) === "live") return true;
    log.error("enrichment_not_queued", { trigger, error });
    // An edit's run was only to translate; a fill under way belongs to another run.
    if (trigger !== "edit") {
      await failEnrichment(db, userId, cardIds);
      track(analytics, {
        name: "enrichment_finished",
        outcome: "failed",
        count: cardIds.length,
        trigger,
      });
    }
    const failed = await failTranslations(db, userId, cardIds);
    if (failed > 0) {
      track(analytics, { name: "example_translated", outcome: "failed", count: failed, trigger });
    }
    return false;
  }
}

/**
 * The queue, or null where no text vendor is configured, so an add on a Worker without an
 * OpenAI key leaves its cards exactly as they arrived.
 */
export function enrichmentQueue(env: {
  OPENAI_API_KEY?: string | undefined;
  ENRICH_WORKFLOW?: EnrichmentQueue | undefined;
}): EnrichmentQueue | null {
  return env.OPENAI_API_KEY?.trim() && env.ENRICH_WORKFLOW ? env.ENRICH_WORKFLOW : null;
}
