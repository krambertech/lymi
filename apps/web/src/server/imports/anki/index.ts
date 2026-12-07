import {
  boldStress,
  cardRecordings,
  clozeRecordings,
  examplesCarryReadings,
  type FieldRole,
  fieldsFromRoles,
  fitFields,
  formatReadings,
  guessFieldRoles,
  htmlToText,
  type ImportedCard,
  type ImportedProgress,
  imageSources,
  importFieldText,
  importTags,
  isPitchField,
  isSentencePinyinField,
  noteRecordings,
  parseReadings,
  pitchIntoReading,
  type Rating,
  type ReviewModeKey,
  readingEngine,
  soundCount,
  soundSources,
} from "@lymi/core";
import { stripPinyin } from "@lymi/core/pinyin";
import { parseJson } from "../../parse";
import type { SourceAdapter, SourceNoteType, SourceSummary } from "../adapter";
import {
  decodeProto,
  ImportFileError,
  isZstd,
  opens,
  openZip,
  proto,
  type RandomAccess,
  readZipEntry,
  type ZipEntry,
  zipEntryStream,
  zstdDecompress,
  zstdDecompressBytes,
} from "../files";
import { SqliteFile, type SqlRow, type SqlValue } from "../sqlite";
import { ANKI_DAY_SECONDS, ANKI_SEPARATOR, ankiDueMoment } from "./model";
import {
  clozeAnswer,
  clozeNumbers,
  fieldLanguage,
  furiganaBase,
  furiganaReading,
  hasFurigana,
  inlinePinyin,
  isImageOcclusion,
  markedExample,
  pinyinLine,
  pinyinReading,
  plainReading,
  questionField,
  repeatsText,
  revealCloze,
  samePinyin,
  withoutOtherReadings,
} from "./text";

/**
 * The largest collection database a Worker can hold beside its own work. A 50 MB collection with
 * 480,000 reviews held its bytes plus 38 MB of cards and logs, so 64 MB stays under 128 MB.
 */
export const MAX_COLLECTION_BYTES = 64 * 1024 * 1024;

/** One Anki card of a note, as the server stores it between steps. */
export type AnkiCard = {
  ord: number;
  deck: string;
  suspended: boolean;
  /** Anki's card type: 0 new, 1 learning, 2 review, 3 relearning. */
  type: number;
  /** When Anki would next ask it, in ms. Null for a new card. */
  due: number | null;
  memory: { stability: number; difficulty: number; lastReview: number } | null;
  /** Grades as flat pairs of ms and ease, oldest first. */
  reviews: number[];
};

export type AnkiNote = {
  guid: string;
  type: string;
  fields: string[];
  tags: string[];
  cards: AnkiCard[];
};

const COLLECTIONS = ["collection.anki21b", "collection.anki21", "collection.anki2"];

const text = (value: SqlValue | undefined) => (typeof value === "string" ? value : "");
const int = (value: SqlValue | undefined) => Number(value ?? 0);
const blob = (value: SqlValue | undefined) =>
  value instanceof Uint8Array ? value : new Uint8Array();

async function openPackage(file: RandomAccess) {
  const zip = await openZip(file);
  const entry = COLLECTIONS.map((name) => zip.get(name)).find(Boolean);
  if (!entry) throw new ImportFileError("unrecognized", "The file holds no Anki collection");
  return { zip, entry };
}

async function readCollection(file: RandomAccess, entry: ZipEntry): Promise<SqliteFile> {
  // A zstd collection's size is unknown until it is decompressed; a plain one's is in the zip.
  if (entry.name === "collection.anki21b") {
    return new SqliteFile(
      await zstdDecompress(() => zipEntryStream(file, entry), MAX_COLLECTION_BYTES),
    );
  }
  if (entry.size > MAX_COLLECTION_BYTES) {
    throw new ImportFileError("too_large", "The collection is too large");
  }
  return new SqliteFile(await readZipEntry(file, entry, MAX_COLLECTION_BYTES));
}

type Model = { name: string; cloze: boolean; fields: string[]; templates: string[] };
type Deck = { name: string; description: string | null };

/** Note types and decks, from JSON columns in schema 11 or from tables in schema 18. */
function readModels(db: SqliteFile) {
  const models = new Map<string, Model>();
  const decks = new Map<string, Deck>();
  if (db.hasTable("notetypes")) {
    const fields = new Map<string, string[]>();
    for (const row of db.rows("fields")) {
      const list = fields.get(String(row.ntid)) ?? [];
      list[int(row.ord)] = text(row.name);
      fields.set(String(row.ntid), list);
    }
    const templates = new Map<string, string[]>();
    for (const row of db.rows("templates")) {
      const list = templates.get(String(row.ntid)) ?? [];
      list[int(row.ord)] = proto.text(decodeProto(blob(row.config)), 1) ?? "";
      templates.set(String(row.ntid), list);
    }
    for (const row of db.rows("notetypes")) {
      const id = String(row.id);
      models.set(id, {
        name: text(row.name),
        cloze: proto.varint(decodeProto(blob(row.config)), 1) === 1,
        fields: fields.get(id) ?? [],
        templates: templates.get(id) ?? [],
      });
    }
    for (const row of db.rows("decks")) {
      const normal = proto.message(decodeProto(blob(row.kind)), 1);
      decks.set(String(row.id), {
        name: text(row.name).split(ANKI_SEPARATOR).join("::"),
        description: normal ? (proto.text(normal, 4) ?? null) : null,
      });
    }
    return { models, decks };
  }

  const [col] = db.rows("col");
  const json = <T>(value: SqlValue | undefined): T => {
    const parsed = parseJson(text(value) || "{}");
    if (parsed === undefined) {
      throw new ImportFileError("damaged", "The collection's note types are damaged");
    }
    return parsed as T;
  };
  type LegacyModel = {
    name: string;
    type: number;
    flds: { name: string; ord: number }[];
    tmpls: { ord: number; qfmt: string }[];
  };
  for (const [id, model] of Object.entries(json<Record<string, LegacyModel>>(col?.models))) {
    const fields: string[] = [];
    for (const field of model.flds) fields[field.ord] = field.name;
    const templates: string[] = [];
    for (const template of model.tmpls) templates[template.ord] = template.qfmt;
    models.set(id, { name: model.name, cloze: model.type === 1, fields, templates });
  }
  type LegacyDeck = { name: string; desc?: string };
  for (const [id, deck] of Object.entries(json<Record<string, LegacyDeck>>(col?.decks))) {
    decks.set(id, { name: deck.name, description: deck.desc || null });
  }
  return { models, decks };
}

const FSRS_PARAMS_FIELDS = [6, 5, 3];
const MAX_WEIGHT_SETS = 10;

function fsrsWeights(db: SqliteFile): number[][] {
  if (!db.hasTable("deck_config")) return [];
  const found = new Map<string, number[]>();
  for (const row of db.rows("deck_config")) {
    const config = decodeProto(blob(row.config));
    const weights = FSRS_PARAMS_FIELDS.map((field) => proto.floats(config, field)).find(
      (list) => list.length > 0,
    );
    if (weights && found.size < MAX_WEIGHT_SETS) found.set(weights.join(","), weights);
  }
  return [...found.values()];
}

/** A card's due date in ms from Anki's mix of day numbers and timestamps. */
function dueOf(row: SqlRow, crt: number): number | null {
  // A card in a filtered deck keeps its home deck's due date in `odue`.
  return ankiDueMoment(int(row.type), int(row.odid) ? int(row.odue) : int(row.due), crt);
}

function memoryOf(row: SqlRow, due: number | null, reviews: number[]) {
  const type = int(row.type);
  if (type !== 2 && type !== 3) return null;
  const data = (parseJson(text(row.data) || "{}") ?? {}) as {
    s?: number;
    d?: number;
    lrt?: number;
  };
  const interval = Math.max(int(row.ivl), 1);
  const lastReview = data.lrt
    ? data.lrt * 1000
    : reviews.length >= 2
      ? (reviews[reviews.length - 2] as number)
      : (due ?? 0) - interval * ANKI_DAY_SECONDS * 1000;
  // A collection scheduled without FSRS has no memory state; its interval is the closest stand-in.
  return { stability: data.s ?? interval, difficulty: data.d ?? 5, lastReview };
}

function progressOf(card: AnkiCard, mode: ReviewModeKey): ImportedProgress {
  const reviews = [];
  for (let i = 0; i + 1 < card.reviews.length; i += 2) {
    reviews.push({
      at: new Date(card.reviews[i] as number),
      rating: card.reviews[i + 1] as Rating,
    });
  }
  return {
    mode,
    reviews,
    unstarted: card.type === 0,
    due: card.due === null ? undefined : new Date(card.due),
    memory: card.memory
      ? {
          stability: card.memory.stability,
          difficulty: card.memory.difficulty,
          lastReview: new Date(card.memory.lastReview),
        }
      : undefined,
  };
}

function withoutReadings(value: string | undefined): string | undefined {
  return value && hasFurigana(value) ? furiganaBase(value) : value;
}

/** The mode a card template asks: from the meaning when its question shows the meaning field. */
function modeOfTemplate(type: SourceNoteType, roles: readonly string[], ord: number) {
  const field = type.questions[ord] ?? null;
  return field !== null && roles[field] === "meaning" ? "meaning_to_term" : "term_to_meaning";
}

/** Anki's cloze note type keeps the meaning in Back Extra, which a name alone reads as notes. */
function guessRoles(model: Model) {
  const roles = guessFieldRoles(model.fields);
  if (model.cloze && !roles.includes("meaning")) {
    const extra = model.fields.findIndex((name, i) => roles[i] === "notes" && /extra/i.test(name));
    if (extra >= 0) roles[extra] = "meaning";
  }
  return roles;
}

/**
 * Which of a note's notes fields only repeat it: the term with markup added, such as Chinese
 * Support Redux's coloured copy, or the Reading in tone numbers. A field that does in every note
 * is guessed Skip, so the fields step shows what the cards will hold.
 */
function repeatedFields(type: SourceNoteType, fields: readonly string[]): (boolean | null)[] {
  const values = fields.map((field, i) => importFieldText(type.fields[i] ?? "", field));
  const first = (role: FieldRole) => values.find((value, i) => type.roles[i] === role && value);
  const term = withoutReadings(first("term")) ?? "";
  const reading = first("pronunciation");
  return type.roles.map((role, i) => {
    const value = values[i];
    if (role !== "notes" || !value) return null;
    return (
      (!!term && repeatsText(fields[i] ?? "", term)) || (!!reading && samePinyin(value, reading))
    );
  });
}

/**
 * A Chinese note's notes with lines that repeat the term or the example left out, as a
 * traditional form written alike does. Where examples draw pinyin, a sentence's pinyin goes
 * inline over the example when it fits one syllable a character; otherwise it stays a notes line
 * with tone marks. docs/proposals/chinese.md, Import.
 */
function pinyinFields(
  type: SourceNoteType,
  roles: readonly FieldRole[],
  values: readonly string[],
  inlineExample: boolean,
): { roles: FieldRole[]; values: string[]; example?: string } {
  const first = (role: FieldRole) => values.find((value, i) => roles[i] === role && value);
  const term = withoutReadings(first("term")) ?? "";
  const example = first("example");
  const out = [...values];
  let inline: string | undefined;
  const kept = roles.map((role, i) => {
    const value = values[i];
    if (role !== "notes" || !value) return role;
    if ((term && repeatsText(value, term)) || (example && repeatsText(value, example))) {
      return "skip";
    }
    if (!isSentencePinyinField(type.fields[i] ?? "")) return role;
    // A cloze's example is its revealed sentence, which the pinyin field may not read.
    if (inlineExample && type.kind === "basic" && example && !inline) {
      inline = inlinePinyin(stripPinyin(example), value) ?? undefined;
      if (inline) return "skip";
    }
    out[i] = pinyinLine(value);
    return role;
  });
  return inline ? { roles: kept, values: out, example: inline } : { roles: kept, values: out };
}

/** Media file name to zip entry name, from a JSON map or Anki's protobuf list. */
async function mediaIndex(file: RandomAccess, zip: Map<string, ZipEntry>) {
  const index = new Map<string, string>();
  const entry = zip.get("media");
  if (!entry) return index;
  let bytes = await readZipEntry(file, entry, 32 * 1024 * 1024);
  if (isZstd(bytes)) bytes = await zstdDecompressBytes(bytes, 64 * 1024 * 1024);
  if (bytes[0] === 0x7b) {
    const names = parseJson(new TextDecoder().decode(bytes));
    if (!names) throw new ImportFileError("damaged", "The file's media list is damaged");
    for (const [zipName, name] of Object.entries(names)) {
      if (typeof name === "string") index.set(name, zipName);
    }
    return index;
  }
  proto.all(decodeProto(bytes), 1).forEach((raw, position) => {
    const fields = decodeProto(raw);
    const name = proto.text(fields, 1);
    if (name) index.set(name, String(proto.varint(fields, 255) ?? position));
  });
  return index;
}

export const anki: SourceAdapter<AnkiNote> = {
  source: "anki",

  async detect(file) {
    return opens(openPackage(file));
  },

  async inspect(file) {
    const { zip, entry } = await openPackage(file);
    const db = await readCollection(file, entry);
    const media = await mediaIndex(file, zip);
    const { models, decks } = readModels(db);
    const schedulerWeights = fsrsWeights(db);
    const crt = int([...db.rows("col")][0]?.crt);

    // Revlog ids are millisecond timestamps and its rows come in rowid order, so each card's
    // grades arrive oldest first and are kept as flat pairs without a per-review allocation.
    const reviewsByCard = new Map<string, number[]>();
    for (const row of db.rows("revlog")) {
      const ease = int(row.ease);
      // Ease 0 and types past 3 are manual reschedules, not recalls.
      if (ease < 1 || ease > 4 || int(row.type) > 3) continue;
      const key = String(row.cid);
      const list = reviewsByCard.get(key);
      if (list) list.push(int(row.id), ease);
      else reviewsByCard.set(key, [int(row.id), ease]);
    }

    const cardsByNote = new Map<string, AnkiCard[]>();
    for (const row of db.rows("cards")) {
      const reviews = reviewsByCard.get(String(row.id)) ?? [];
      const due = dueOf(row, crt);
      const list = cardsByNote.get(String(row.nid)) ?? [];
      list.push({
        ord: int(row.ord),
        deck: String(int(row.odid) || int(row.did)),
        suspended: int(row.queue) === -1,
        type: int(row.type),
        due,
        memory: memoryOf(row, due, reviews),
        reviews,
      });
      cardsByNote.set(String(row.nid), list);
    }
    reviewsByCard.clear();

    const noteTypes = new Map<string, SourceNoteType>();
    const deckCounts = new Map<string, number>();
    const deckTypes = new Map<string, Set<string>>();
    /** Per note type and notes field: notes that fill it, and of those, notes where it only repeats. */
    const repeats = new Map<string, { filled: number[]; repeated: number[] }>();
    const summary: SourceSummary = {
      decks: [],
      noteTypes: [],
      notes: 0,
      reviews: 0,
      pictures: 0,
      audio: 0,
      unsupported: 0,
      ...(schedulerWeights.length > 0 ? { schedulerWeights } : {}),
    };
    const supported = (row: SqlRow) => {
      const model = models.get(String(row.mid));
      const cards = cardsByNote.get(String(row.id));
      return model && cards && cards.length > 0 && !model.templates.some(isImageOcclusion)
        ? { model, cards: cards.sort((a, b) => a.ord - b.ord) }
        : null;
    };
    for (const row of db.rows("notes")) {
      const typeKey = String(row.mid);
      const found = supported(row);
      if (!found) {
        summary.unsupported++;
        continue;
      }
      const { model, cards } = found;
      const fields = text(row.flds).split(ANKI_SEPARATOR);
      let type = noteTypes.get(typeKey);
      if (!type) {
        type = {
          key: typeKey,
          name: model.name,
          kind: model.cloze ? "cloze" : "basic",
          fields: model.fields,
          roles: guessRoles(model),
          questions: model.templates.map((template) => questionField(template, model.fields)),
          notes: 0,
          samples: [],
        };
        noteTypes.set(typeKey, type);
      }
      type.notes++;
      if (type.samples.length < 3) type.samples.push(fields.map(htmlToText));
      if (!model.cloze) {
        const counts = repeats.get(typeKey) ?? { filled: [], repeated: [] };
        repeatedFields(type, fields).forEach((repeated, i) => {
          if (repeated === null) return;
          counts.filled[i] = (counts.filled[i] ?? 0) + 1;
          if (repeated) counts.repeated[i] = (counts.repeated[i] ?? 0) + 1;
        });
        repeats.set(typeKey, counts);
      }
      summary.notes++;
      for (const card of cards) summary.reviews += card.reviews.length / 2;
      // A deck counts Lymi cards: one per cloze number, otherwise one per note in its first card's deck.
      for (const deck of model.cloze
        ? cards.map((card) => card.deck)
        : [(cards[0] as AnkiCard).deck]) {
        deckCounts.set(deck, (deckCounts.get(deck) ?? 0) + 1);
        deckTypes.set(deck, (deckTypes.get(deck) ?? new Set()).add(typeKey));
      }
      if (fields.some((field) => imageSources(field).some((src) => media.has(src)))) {
        summary.pictures++;
      }
      summary.audio += fields.reduce((sum, field) => sum + soundCount(field), 0);
    }
    // A second pass hands notes out one at a time, so the collection is never held twice.
    function* notes(): Generator<AnkiNote> {
      for (const row of db.rows("notes")) {
        const found = supported(row);
        if (!found) continue;
        yield {
          guid: text(row.guid),
          type: String(row.mid),
          fields: text(row.flds).split(ANKI_SEPARATOR),
          tags: text(row.tags).split(/\s+/).filter(Boolean),
          cards: found.cards,
        };
      }
    }
    if (summary.notes === 0) {
      throw new ImportFileError("unrecognized", "The collection holds no cards Lymi can import");
    }

    for (const [key, { filled, repeated }] of repeats) {
      const type = noteTypes.get(key) as SourceNoteType;
      type.roles = type.roles.map((role, i) =>
        filled[i] && repeated[i] === filled[i] ? "skip" : role,
      );
    }
    summary.noteTypes = [...noteTypes.values()];
    // A deck whose note types all name pinyin is Chinese, whatever its name says.
    const languages: Record<string, string> = {};
    for (const [deck, types] of deckTypes) {
      const found = new Set(
        [...types].map((key) => fieldLanguage(noteTypes.get(key)?.fields ?? [])),
      );
      const [language] = found;
      if (found.size === 1 && language) languages[deck] = language;
    }
    if (Object.keys(languages).length > 0) summary.languages = languages;
    summary.decks = [...deckCounts]
      .map(([key, cards]) => {
        const deck = decks.get(key);
        return {
          key,
          name: deck?.name ?? "Default",
          description: deck?.description ? htmlToText(deck.description) || null : null,
          cards,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
    return { summary, notes: notes() };
  },

  cards(note, summary, choices) {
    const type = summary.noteTypes.find((t) => t.key === note.type);
    if (!type) return [];
    const chosen = choices.roles[type.key] ?? type.roles;
    const values = note.fields.map((field, i) =>
      importFieldText(type.fields[i] ?? "", field, (raw) => htmlToText(boldStress(raw))),
    );
    const language = choices.languages[note.cards[0]?.deck ?? ""];
    const pinyin = readingEngine(language) === "pinyin";
    // Chinese examples keep pinyin once they draw it (docs/proposals/chinese.md, slice 4).
    const examplePinyin = pinyin && examplesCarryReadings(language);
    const chinese = pinyin ? pinyinFields(type, chosen, values, examplePinyin) : null;
    const roles = chinese?.roles ?? chosen;
    const tags = importTags(note.tags);
    const picture = note.fields.flatMap(imageSources)[0];
    const clips = note.fields.map(soundSources);
    const sounds =
      type.kind === "cloze"
        ? clozeRecordings(type.fields, clips, roles.indexOf("term"))
        : noteRecordings(type.fields, roles, clips);
    const pitchLeftOut = type.fields.some(
      (name, i) =>
        roles[i] === "notes" && isPitchField(name) && !values[i] && !!note.fields[i]?.trim(),
    );
    const base = fieldsFromRoles(chinese?.values ?? values, roles);
    if (chinese?.example) base.example = chinese.example;

    const build = (
      externalId: string,
      cards: AnkiCard[],
      modes: ReviewModeKey[],
      raw: Partial<ReturnType<typeof fieldsFromRoles>>,
    ): ImportedCard[] => {
      const term = raw.term ?? "";
      const fitted = fitFields({
        meaning: withoutReadings(raw.meaning),
        ...pitchIntoReading(
          {
            term: withoutReadings(term) ?? "",
            // Tone numbers stay for `normalizeCardText`, which counts the Readings it converts.
            pronunciation: raw.pronunciation
              ? pinyin
                ? pinyinReading(plainReading(raw.pronunciation), withoutReadings(term) ?? "")
                : plainReading(raw.pronunciation)
              : hasFurigana(term)
                ? furiganaReading(term)
                : undefined,
            notes: raw.notes,
          },
          language,
        ),
        // Kana readings stay in Lymi's notation, and pinyin where examples draw it; others go.
        example:
          raw.example &&
          (examplePinyin
            ? markedExample(raw.example)
            : formatReadings(parseReadings(withoutOtherReadings(raw.example)))),
        exampleTranslation: raw.exampleTranslation,
      });
      if (!fitted.fields.term) return [];
      // A suspended template leaves its mode out unless every template is suspended.
      const active = cards.filter((card) => !card.suspended);
      const progress = new Map<ReviewModeKey, ImportedProgress>();
      for (const card of active.length > 0 ? active : cards) {
        const mode = modes[cards.indexOf(card)] as ReviewModeKey;
        if (!progress.has(mode)) progress.set(mode, progressOf(card, mode));
      }
      return [
        {
          externalId,
          deckKey: (cards[0] as AnkiCard).deck,
          noteTypeKey: type.key,
          fields: fitted.fields,
          tags: tags.tags,
          modes: [...progress.keys()],
          archived: active.length === 0,
          picture,
          ...cardRecordings(sounds, fitted.fields.example),
          pitchLeftOut,
          progress: [...progress.values()],
          shortened: fitted.shortened || tags.shortened,
        },
      ];
    };

    if (type.kind === "cloze") {
      const termField = roles.indexOf("term");
      const source = termField >= 0 ? (note.fields[termField] ?? "") : "";
      const numbers = new Set(clozeNumbers(source));
      return note.cards.flatMap((card) => {
        const number = card.ord + 1;
        if (!numbers.has(number)) return [];
        const { answers, hint } = clozeAnswer(source, number);
        const notes = [hint ? htmlToText(hint) : "", base.notes ?? ""].filter(Boolean);
        const raw = {
          ...base,
          term: answers.map(htmlToText).join(" … "),
          example: htmlToText(revealCloze(source)),
          notes: notes.length > 0 ? notes.join("\n\n") : undefined,
        };
        // A cloze asks for the word; without a meaning to cue it, the term is shown instead.
        const mode: ReviewModeKey = raw.meaning ? "meaning_to_term" : "term_to_meaning";
        return build(`anki:${note.guid}:c${number}`, [card], [mode], raw);
      });
    }

    const modes = note.cards.map((card) => modeOfTemplate(type, roles, card.ord));
    return build(`anki:${note.guid}`, note.cards, modes, base);
  },

  async media(file) {
    const { zip } = await openPackage(file);
    const index = await mediaIndex(file, zip);
    return async (name, limit) => {
      const entryName = index.get(name);
      const entry = entryName === undefined ? undefined : zip.get(entryName);
      if (!entry) return null;
      try {
        const bytes = await readZipEntry(file, entry, limit);
        return isZstd(bytes) ? await zstdDecompressBytes(bytes, limit) : bytes;
      } catch (err) {
        if (err instanceof ImportFileError && err.failure === "too_large") return null;
        throw err;
      }
    };
  },
};
