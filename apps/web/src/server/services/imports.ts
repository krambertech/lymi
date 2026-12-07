import {
  type Actor,
  arrivesKnown,
  emptyImportCounts,
  guessLanguage,
  IMPORT_PART_BYTES,
  type ImportChoicesInput,
  type ImportCounts,
  ImportFailure,
  type ImportStartInput,
  newId,
  sourceOfFileName,
} from "@lymi/core";
import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "@lymi/core/db";
import type { Import } from "@lymi/core/schema";
import type { TextProviderFor } from "../ai";
import { type Db, schema } from "../db";
import type { ImportChoices, SourceAdapter } from "../imports/adapter";
import { anki } from "../imports/anki";
import type { CallBudget } from "../imports/call-budget";
import { ImportFileError, type RandomAccess, r2Source } from "../imports/files";
import { lymi } from "../imports/lymi";
import { mochi } from "../imports/mochi";
import { noji } from "../imports/noji";
import { pleco } from "../imports/pleco";
import { quizlet } from "../imports/quizlet";
import { log } from "../log";
import { importStatus, inState, moveState } from "../state-moves";
import {
  importNotesFolder,
  importNotesKey,
  newImportFileKey,
  type ObjectStore,
  putObject,
  startUpload,
} from "../storage";
import { aiConsentFor } from "./ai-consent";
import { type AnalyticsWriter, track } from "./analytics";
import { auditStatement, auditStatementWhen } from "./audit";
import type { CardImageStorage } from "./card-images";
import { notFound, type ServiceContext, ServiceError } from "./context";
import { detectDeckLanguages, TERMS_PER_DECK } from "./import-languages";
import {
  type AttachedMedia,
  attachPictures,
  type MediaTotals,
  ownedImport,
  type PendingPicture,
  prepareDecks,
  previewImport,
  type StoredSummary,
  writeChunk,
} from "./import-writer";
import { noteImportedLog } from "./scheduler";

export { archiveImport, ownedImport, restoreImport } from "./import-writer";

/** Every source Lymi can import, tried in order. */
// Quizlet claims text by its extension alone, so it stays last.
const ADAPTERS = [anki, mochi, noji, lymi, pleco, quizlet] as SourceAdapter<unknown>[];

/** Notes per stored chunk: one chunk is one Workflow step and one D1 batch. */
export const NOTES_PER_CHUNK = 500;

/** An import still waiting on the learner past this is given up and its file deleted. */
export const IMPORT_EXPIRY_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * A write with no step landing for this long has stalled. Every step moves `updated_at`, and the
 * longest a step can take is four ten-minute attempts with their backoff.
 */
export const IMPORT_STALL_MS = 60 * 60 * 1000;

/** Starts a Workflow run: `inspect` reads the file, `write` writes it after confirmation. */
export type StartRun = (params: ImportRunParams) => Promise<void>;
export type ImportRunParams = {
  importId: string;
  userId: string;
  actor: Actor;
  phase: "inspect" | "write";
  /** Started from the phone app, so its AI waits for the learner's yes. */
  fromPhone?: boolean | undefined;
  /** A write run that carries on from an earlier one: the next chunk, its pictures and totals. */
  resume?: ImportResume | undefined;
};

export type ImportResume = {
  chunk: number;
  pending: PendingPicture[];
  pictures: MediaTotals;
  /** Pictures and recordings handled so far; absent in a run handed over before it was kept. */
  handled?: number | undefined;
  /** This run's number in the write, from 1; absent in a run handed over before it was kept. */
  run?: number | undefined;
};

/** Pictures stored per Workflow step. */
export const PICTURES_PER_STEP = 50;

function adapterFor(source: string): SourceAdapter<unknown> {
  const adapter = ADAPTERS.find((a) => a.source === source);
  if (!adapter) throw new ServiceError("invalid", "This import's source is not supported");
  return adapter;
}

function partCount(byteSize: number) {
  return Math.max(1, Math.ceil(byteSize / IMPORT_PART_BYTES));
}

function publicSummary(summary: StoredSummary | null) {
  if (!summary) return null;
  const { schedulerWeights: _, ...rest } = summary;
  return rest;
}

/** An import as the API and app see it: no object keys, no upload ids. */
export function presentImport(row: Import) {
  return {
    id: row.id,
    source: row.source,
    fileName: row.fileName,
    byteSize: row.byteSize,
    status: row.status,
    failure: row.failure,
    summary: publicSummary(row.summary as StoredSummary | null),
    choices: (row.choices as ImportChoices | null) ?? null,
    // Counts added since an import finished read as none.
    counts: row.counts ? { ...emptyImportCounts(), ...(row.counts as ImportCounts) } : null,
    progress: {
      written: row.written,
      chunks: row.chunks,
      media: { done: row.mediaDone, total: row.mediaTotal },
    },
    upload: {
      partBytes: IMPORT_PART_BYTES,
      parts: partCount(row.byteSize),
      received: new Set((row.parts ?? []).map((p) => p.partNumber)).size,
    },
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    finishedAt: row.finishedAt,
    archivedAt: row.archivedAt,
  };
}

export async function listImports(ctx: ServiceContext) {
  const rows = await ctx.db
    .select()
    .from(schema.imports)
    .where(eq(schema.imports.userId, ctx.userId))
    .orderBy(desc(schema.imports.createdAt))
    .limit(100);
  return rows.map(presentImport);
}

export async function getImport(ctx: ServiceContext, id: string) {
  return presentImport(await ownedImport(ctx, id));
}

/** Opens an upload. The file arrives in parts of `IMPORT_PART_BYTES`, each its own request. */
export async function startImport(
  ctx: ServiceContext,
  input: ImportStartInput,
  uploads: ObjectStore<"IMPORTS">,
) {
  const { db, userId, actor } = ctx;
  const id = newId();
  const objectKey = newImportFileKey();
  const upload = await startUpload(uploads, objectKey);
  await db.batch([
    db.insert(schema.imports).values({
      id,
      userId,
      source: input.source ?? sourceOfFileName(input.fileName),
      fileName: input.fileName,
      byteSize: input.byteSize,
      objectKey,
      uploadId: upload.uploadId,
      parts: [],
      createdBy: actor,
    }),
    auditStatement(ctx, { entity: "import", action: "create", id }),
  ]);
  return getImport(ctx, id);
}

/** Stores one part. Parts may repeat; the last copy of a part number wins. */
export async function uploadImportPart(
  ctx: ServiceContext,
  id: string,
  partNumber: number,
  body: ReadableStream | ArrayBuffer,
  length: number,
  uploads: ObjectStore<"IMPORTS">,
) {
  const row = await ownedImport(ctx, id);
  if (row.status !== "uploading" || !row.objectKey || !row.uploadId) {
    throw new ServiceError("conflict", "This import is not waiting for its file.");
  }
  const parts = partCount(row.byteSize);
  if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > parts) {
    throw new ServiceError("invalid", `Send parts numbered 1 to ${parts}.`);
  }
  const expected =
    partNumber < parts ? IMPORT_PART_BYTES : row.byteSize - IMPORT_PART_BYTES * (parts - 1);
  if (length !== expected) {
    throw new ServiceError("invalid", `Part ${partNumber} must be exactly ${expected} bytes.`);
  }
  const upload = uploads.resumeMultipartUpload(row.objectKey, row.uploadId);
  const part = await upload.uploadPart(partNumber, body).catch((error: unknown) => {
    log.warn("import_upload_part_refused", { importId: id, error });
    throw new ServiceError("unavailable", "That part didn’t arrive. Send it again.");
  });
  await ctx.db.run(sql`update imports
    set parts = json_insert(coalesce(parts, '[]'), '$[#]', json(${JSON.stringify({ partNumber: part.partNumber, etag: part.etag })})),
      updated_at = ${Date.now()}
    where id = ${id} and status = 'uploading'`);
  return getImport(ctx, id);
}

/** Joins the parts into the file and starts reading it. */
export async function completeImportUpload(
  ctx: ServiceContext,
  id: string,
  uploads: ObjectStore<"IMPORTS">,
  start: StartRun,
) {
  const row = await ownedImport(ctx, id);
  if (row.status !== "uploading") return getImport(ctx, id);
  if (!row.objectKey || !row.uploadId)
    throw new ServiceError("conflict", "This import has no upload.");
  const byNumber = new Map((row.parts ?? []).map((p) => [p.partNumber, p]));
  const parts = [...byNumber.values()].sort((a, b) => a.partNumber - b.partNumber);
  if (parts.length !== partCount(row.byteSize)) {
    throw new ServiceError("invalid", "Some parts of the file haven’t arrived yet.", {
      missing: Array.from({ length: partCount(row.byteSize) }, (_, i) => i + 1).filter(
        (n) => !byNumber.has(n),
      ),
    });
  }
  const refused = await uploads
    .resumeMultipartUpload(row.objectKey, row.uploadId)
    .complete(parts)
    .then(
      () => null,
      (error: unknown) => ({ error }),
    );
  // A second request can find the parts already joined by the first, which is not a failure.
  const head = await uploads.head(row.objectKey);
  if (refused && !head) {
    log.error("import_upload_complete_refused", { importId: id, error: refused.error });
    await failImport(ctx.db, id, "upload_incomplete", uploads, ctx.analytics);
    return getImport(ctx, id);
  }
  if (head?.size !== row.byteSize) {
    await failImport(ctx.db, id, "upload_incomplete", uploads, ctx.analytics);
    return getImport(ctx, id);
  }
  const moved = await moveState(ctx.db, importStatus, {
    from: "uploading",
    to: "inspecting",
    set: { uploadId: null, parts: null, updatedAt: new Date() },
    where: [eq(schema.imports.id, id)],
  });
  if (!moved.length) {
    await discardIfEnded(ctx, row, uploads);
    return getImport(ctx, id);
  }
  await start({
    importId: id,
    userId: ctx.userId,
    actor: ctx.actor,
    phase: "inspect",
    fromPhone: ctx.fromPhone,
  });
  return getImport(ctx, id);
}

/** The language most of the learner's active cards are in, for decks whose name says none. */
async function usualLanguage(ctx: ServiceContext): Promise<string | null> {
  const [row] = await ctx.db
    .select({ language: schema.cards.language, n: sql<number>`count(*)` })
    .from(schema.cards)
    .where(and(eq(schema.cards.userId, ctx.userId), isNull(schema.cards.archivedAt)))
    .groupBy(schema.cards.language)
    .orderBy(sql`count(*) desc`)
    .limit(1);
  return row?.language ?? null;
}

/**
 * The inspection step: finds the adapter, reads the file into a summary and stored note
 * chunks, and leaves the import ready for the learner's preview. Along the way it counts each
 * deck's Known cards and samples its terms, so a deck's language is read from its cards when
 * the file and the deck's name don't say.
 */
export async function inspectImport(
  ctx: ServiceContext,
  id: string,
  uploads: ObjectStore<"IMPORTS">,
  providerFor: TextProviderFor = () => null,
) {
  const row = await ownedImport(ctx, id);
  if (row.status !== "inspecting" || !row.objectKey) return;
  const file = await r2Source(uploads, row.objectKey);
  const adapter = await detect(file, row.fileName);
  if (!adapter) throw new ImportFileError("unrecognized", "No importer recognises the file");
  const { summary, notes } = await adapter.inspect(file);
  const guessed: ImportChoices = {
    languages: {},
    roles: Object.fromEntries(summary.noteTypes.map((type) => [type.key, type.roles])),
  };
  const now = new Date();
  const known = new Map<string, number>();
  const terms = new Map<string, Set<string>>();
  const typeDecks = new Map<string, Set<string>>();

  let chunk = 0;
  let batch: unknown[] = [];
  const flush = async () => {
    await putObject(
      uploads,
      importNotesKey(row.objectKey as string, chunk),
      JSON.stringify(batch),
      {
        httpMetadata: { contentType: "application/json" },
      },
    );
    chunk++;
    batch = [];
  };
  for (const note of notes) {
    batch.push(note);
    for (const card of adapter.cards(note, summary, guessed)) {
      if (arrivesKnown(card, now)) known.set(card.deckKey, (known.get(card.deckKey) ?? 0) + 1);
      const sample = terms.get(card.deckKey) ?? new Set<string>();
      if (sample.size < TERMS_PER_DECK) terms.set(card.deckKey, sample.add(card.fields.term));
      typeDecks.set(
        card.noteTypeKey,
        (typeDecks.get(card.noteTypeKey) ?? new Set<string>()).add(card.deckKey),
      );
    }
    if (batch.length === NOTES_PER_CHUNK) await flush();
  }
  if (batch.length > 0) await flush();

  // The file's own record wins, then the deck's name, then its cards, then the learner's usual language.
  const named = new Map(
    summary.decks.map((d) => [
      d.key,
      summary.languages?.[d.key] !== undefined
        ? (summary.languages[d.key] ?? null)
        : guessLanguage(d.name),
    ]),
  );
  const consent = await aiConsentFor(ctx);
  const detected = await detectDeckLanguages(
    summary.decks
      .filter((d) => named.get(d.key) === null && summary.languages?.[d.key] === undefined)
      .map((d) => ({ key: d.key, name: d.name, terms: [...(terms.get(d.key) ?? [])] })),
    consent && providerFor(consent),
  );
  const fallback = await usualLanguage(ctx);
  // A deck the cards join keeps its own language; one that isn't the learner's is ignored.
  const targets = await targetDecks(ctx, summary.decks);
  for (const [key, deck] of targets) named.set(key, deck.language);
  const stored: StoredSummary = {
    ...summary,
    decks: summary.decks.map((d) => {
      const { targetDeckId: _, ...rest } = d;
      const target = targets.get(d.key);
      return {
        ...rest,
        known: known.get(d.key) ?? 0,
        ...(target ? { targetDeckId: target.id } : {}),
      };
    }),
    noteTypes: summary.noteTypes.map((type) => ({
      ...type,
      decks: [...(typeDecks.get(type.key) ?? [])],
    })),
    languages: Object.fromEntries(
      summary.decks.map((d) => [
        d.key,
        summary.languages?.[d.key] !== undefined || targets.has(d.key)
          ? (named.get(d.key) ?? null)
          : (named.get(d.key) ?? detected[d.key] ?? fallback),
      ]),
    ),
  };
  const read = await moveState(ctx.db, importStatus, {
    from: "inspecting",
    to: "ready",
    set: { source: adapter.source, summary: stored, chunks: chunk, updatedAt: new Date() },
    where: [eq(schema.imports.id, id)],
  });
  if (!read.length) await discardIfEnded(ctx, row, uploads);
}

async function discardIfEnded(ctx: ServiceContext, row: Import, uploads: ObjectStore<"IMPORTS">) {
  const { status } = await ownedImport(ctx, row.id);
  if (status !== "cancelled" && status !== "failed") return;
  if (await deleteImportFiles(uploads, row)) return;
  await ctx.db
    .update(schema.imports)
    .set({ objectKey: row.objectKey, updatedAt: new Date() })
    .where(eq(schema.imports.id, row.id));
}

/** The learner's active decks an import names as its target, by the import's deck key. */
async function targetDecks(
  ctx: ServiceContext,
  decks: { key: string; targetDeckId?: string | undefined }[],
) {
  const wanted = decks.filter((d) => d.targetDeckId);
  const found = new Map<string, { id: string; language: string | null }>();
  if (wanted.length === 0) return found;
  const rows = await ctx.db
    .select({ id: schema.decks.id, language: schema.decks.defaultLanguage })
    .from(schema.decks)
    .where(
      and(
        eq(schema.decks.userId, ctx.userId),
        isNull(schema.decks.archivedAt),
        inArray(
          schema.decks.id,
          wanted.map((d) => d.targetDeckId as string),
        ),
      ),
    );
  const byId = new Map(rows.map((r) => [r.id, r]));
  for (const d of wanted) {
    const row = byId.get(d.targetDeckId as string);
    if (row) found.set(d.key, { id: row.id, language: row.language ?? null });
  }
  return found;
}

async function detect(file: RandomAccess, fileName: string) {
  for (const adapter of ADAPTERS) if (await adapter.detect(file, fileName)) return adapter;
  return null;
}

/** The learner's choices checked against what the file holds. */
function checkChoices(summary: StoredSummary, input: ImportChoicesInput): ImportChoices {
  const roles: ImportChoices["roles"] = {};
  for (const type of summary.noteTypes) {
    const chosen = input.roles[type.key] ?? type.roles;
    if (chosen.length !== type.fields.length) {
      throw new ServiceError("invalid", `Give each field of ${type.name} one role.`);
    }
    if (chosen.filter((role) => role === "term").length !== 1) {
      throw new ServiceError("invalid", `Choose one field of ${type.name} as the term.`);
    }
    roles[type.key] = chosen;
  }
  const languages: ImportChoices["languages"] = {};
  for (const deck of summary.decks) {
    languages[deck.key] =
      input.languages[deck.key] !== undefined
        ? (input.languages[deck.key] ?? null)
        : (summary.languages[deck.key] ?? null);
  }
  const keys = new Set(summary.decks.map((deck) => deck.key));
  const skipDecks = [...new Set(input.skipDecks ?? [])].filter((key) => keys.has(key));
  if (keys.size > 0 && skipDecks.length === keys.size) {
    throw new ServiceError("invalid", "Choose at least one deck to import.");
  }
  return { roles, languages, skipDecks };
}

async function readyWork(
  ctx: ServiceContext,
  id: string,
  uploads: ObjectStore<"IMPORTS">,
  input?: ImportChoicesInput,
) {
  const row = await ownedImport(ctx, id);
  const summary = row.summary as StoredSummary | null;
  if (!summary) throw new ServiceError("conflict", "This import hasn’t been read yet.");
  const choices = input
    ? checkChoices(summary, input)
    : ((row.choices as ImportChoices | null) ??
      checkChoices(summary, { roles: {}, languages: {} }));
  return { row, summary, choices, adapter: adapterFor(row.source), bucket: uploads };
}

/** What confirming with these choices would write. */
export async function previewImportChoices(
  ctx: ServiceContext,
  id: string,
  input: ImportChoicesInput,
  uploads: ObjectStore<"IMPORTS">,
) {
  const work = await readyWork(ctx, id, uploads, input);
  if (work.row.status !== "ready") {
    throw new ServiceError("conflict", "This import is no longer waiting for a preview.");
  }
  return previewImport(ctx, work);
}

/** Saves the learner's choices and starts writing. */
export async function confirmImport(
  ctx: ServiceContext,
  id: string,
  input: ImportChoicesInput,
  uploads: ObjectStore<"IMPORTS">,
  start: StartRun,
) {
  const work = await readyWork(ctx, id, uploads, input);
  if (work.row.status !== "ready") return getImport(ctx, id);
  const [claimed] = await moveState(ctx.db, importStatus, {
    from: "ready",
    to: "importing",
    set: {
      choices: work.choices,
      written: 0,
      mediaTotal: 0,
      mediaDone: 0,
      counts: emptyImportCounts(),
      confirmedAt: new Date(),
      updatedAt: new Date(),
    },
    where: [eq(schema.imports.id, id)],
  });
  if (claimed) {
    await start({ importId: id, userId: ctx.userId, actor: ctx.actor, phase: "write" });
    track(ctx.analytics, {
      name: "import_started",
      adapter: work.row.source,
      source: work.row.source,
      card_count: work.summary.decks
        .filter((deck) => !work.choices.skipDecks?.includes(deck.key))
        .reduce((count, deck) => count + deck.cards, 0),
      outcome: "started",
    });
  }
  return getImport(ctx, id);
}

export async function prepareImportDecks(
  ctx: ServiceContext,
  id: string,
  uploads: ObjectStore<"IMPORTS">,
) {
  return prepareDecks(ctx, await readyWork(ctx, id, uploads));
}

export async function writeImportChunk(
  ctx: ServiceContext,
  id: string,
  chunk: number,
  decks: Record<string, string>,
  uploads: ObjectStore<"IMPORTS">,
) {
  return writeChunk(ctx, await readyWork(ctx, id, uploads), chunk, decks);
}

/**
 * Stores one step's pictures and recordings, then records `handled`, the run's count of them
 * once this step lands, as progress. A retried step records the same count again.
 */
export async function attachImportPictures(
  ctx: ServiceContext,
  id: string,
  pending: PendingPicture[],
  uploads: ObjectStore<"IMPORTS">,
  storage: Partial<CardImageStorage> & { audio?: ObjectStore<"AUDIO"> | undefined },
  handled: number,
): Promise<AttachedMedia> {
  const work = await readyWork(ctx, id, uploads);
  let attached: AttachedMedia;
  if (work.row.objectKey) {
    const file = await r2Source(uploads, work.row.objectKey);
    attached = await attachPictures(ctx, work, file, pending, storage);
  } else {
    const recordings = pending.filter((item) => item.kind === "recording").length;
    const exampleRecordings = pending.filter((item) => item.kind === "exampleRecording").length;
    attached = {
      stored: 0,
      skipped: pending.length - recordings - exampleRecordings,
      recordings: { stored: 0, skipped: recordings },
      exampleRecordings: { stored: 0, skipped: exampleRecordings },
    };
  }
  await ctx.db.run(sql`update imports set media_done = max(media_done, ${handled}),
      updated_at = ${Date.now()}
    where id = ${id} and status = 'importing'`);
  return attached;
}

/** Marks the import done with its picture totals and the runs it took, when known, and deletes the file. */
export async function finishImport(
  ctx: ServiceContext,
  id: string,
  pictures: MediaTotals,
  uploads: ObjectStore<"IMPORTS">,
  runs?: number,
) {
  const row = await ownedImport(ctx, id);
  if (row.status !== "importing") return;
  const counts = { ...emptyImportCounts(), ...((row.counts as ImportCounts | null) ?? {}) };
  counts.pictures = pictures.stored;
  counts.picturesSkipped = pictures.skipped;
  counts.recordings = pictures.recordings?.stored ?? 0;
  counts.recordingsSkipped = pictures.recordings?.skipped ?? 0;
  counts.exampleRecordings = pictures.exampleRecordings?.stored ?? 0;
  counts.exampleRecordingsSkipped = pictures.exampleRecordings?.skipped ?? 0;
  const now = new Date();
  const eligible = and(eq(schema.imports.id, id), eq(schema.imports.status, "importing"))!;
  const summary = row.summary as StoredSummary | null;
  const [, completed] = await ctx.db.batch([
    auditStatementWhen(
      ctx,
      {
        entity: "import",
        action: "complete",
        id,
        details: { added: counts.added, existing: counts.existing, duplicates: counts.duplicates },
      },
      schema.imports,
      eligible,
    ),
    moveState(ctx.db, importStatus, {
      from: "importing",
      to: "done",
      set: { counts, finishedAt: now, updatedAt: now },
      where: [eq(schema.imports.id, id)],
    }),
    ...(counts.reviews > 0
      ? [noteImportedLog(ctx.db, ctx.userId, summary?.schedulerWeights ?? [], now)]
      : []),
  ]);
  if (!completed.length) return;
  track(ctx.analytics, {
    name: "import_finished",
    adapter: row.source,
    source: row.source,
    card_count: counts.added,
    outcome: "done",
    recordings: counts.recordings,
    recordings_skipped: counts.recordingsSkipped,
    example_recordings: counts.exampleRecordings,
    example_recordings_skipped: counts.exampleRecordingsSkipped,
    sounds_left_out: counts.soundsLeftOut,
    pictures: counts.pictures,
    pictures_skipped: counts.picturesSkipped,
    ...(counts.readingsConverted !== undefined
      ? { readings_converted: counts.readingsConverted }
      : {}),
    ...(row.confirmedAt ? { write_seconds: secondsSince(row.confirmedAt, now) } : {}),
    ...(runs !== undefined ? { write_runs: runs } : {}),
  });
  await releaseImportFiles(ctx.db, uploads, row);
}

/** Whole seconds from `from` to `to`, within what an event's count holds. */
function secondsSince(from: Date, to: Date) {
  return Math.min(1_000_000, Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000)));
}

/** Stops an import with a reason and deletes its file. Cards a failed write already added stay. */
export async function failImport(
  db: Db,
  id: string,
  failure: ImportFailure,
  uploads: ObjectStore<"IMPORTS">,
  analytics?: AnalyticsWriter,
) {
  const [row] = await db.select().from(schema.imports).where(eq(schema.imports.id, id));
  if (!row || row.status === "done" || row.status === "failed" || row.status === "cancelled")
    return;
  const now = new Date();
  const failed = await moveState(db, importStatus, {
    from: row.status,
    to: "failed",
    set: { failure, finishedAt: now, updatedAt: now },
    where: [eq(schema.imports.id, id)],
  });
  if (!failed.length) return;
  const card_count = (row.counts as ImportCounts | null)?.added ?? 0;
  track(analytics, {
    name: "import_finished",
    adapter: row.source,
    source: row.source,
    card_count,
    outcome: "failed",
    failure,
  });
  track(analytics, { name: "import_failed", source: row.source, card_count, failure });
  await releaseImportFiles(db, uploads, row);
}

/** The learner's way out before anything is written. */
export async function cancelImport(
  ctx: ServiceContext,
  id: string,
  uploads: ObjectStore<"IMPORTS">,
) {
  const row = await ownedImport(ctx, id);
  if (row.status === "cancelled") return getImport(ctx, id);
  const started = () =>
    new ServiceError(
      "conflict",
      "An import that has started writing cards can be archived instead.",
    );
  if (!["uploading", "inspecting", "ready"].includes(row.status)) throw started();
  const now = new Date();
  const from = ["uploading", "inspecting", "ready"] as const;
  const waiting = and(eq(schema.imports.id, id), inState(importStatus, from))!;
  const [, cancelled] = await ctx.db.batch([
    auditStatementWhen(ctx, { entity: "import", action: "cancel", id }, schema.imports, waiting),
    moveState(ctx.db, importStatus, {
      from,
      to: "cancelled",
      set: { finishedAt: now, updatedAt: now },
      where: [eq(schema.imports.id, id)],
    }),
  ]);
  if (!cancelled.length) {
    if ((await ownedImport(ctx, id)).status !== "cancelled") throw started();
    return getImport(ctx, id);
  }
  await releaseImportFiles(ctx.db, uploads, row);
  return getImport(ctx, id);
}

/**
 * Deletes the upload, any unfinished multipart upload and the stored note chunks. False when R2
 * refused, so the caller keeps the key for the sweep.
 */
export async function deleteImportFiles(
  uploads: ObjectStore<"IMPORTS">,
  row: Pick<Import, "objectKey" | "uploadId">,
): Promise<boolean> {
  if (!row.objectKey) return true;
  try {
    if (row.uploadId)
      await uploads
        .resumeMultipartUpload(row.objectKey, row.uploadId)
        .abort()
        .catch((error: unknown) => log.info("import_upload_abort_refused", { error }));
    const keys = [row.objectKey];
    let cursor: string | undefined;
    do {
      const page = await uploads.list({
        prefix: importNotesFolder(row.objectKey),
        ...(cursor ? { cursor } : {}),
      });
      keys.push(...page.objects.map((o) => o.key));
      cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    for (let i = 0; i < keys.length; i += 1000) await uploads.delete(keys.slice(i, i + 1000));
    return true;
  } catch (error) {
    log.error("import_files_not_deleted", { error });
    return false;
  }
}

/** Deletes an ended import's files and clears its key; a refused delete keeps it for the sweep. */
async function releaseImportFiles(
  db: Db,
  uploads: ObjectStore<"IMPORTS">,
  row: Pick<Import, "id" | "objectKey" | "uploadId">,
) {
  if (!row.objectKey) return;
  const [ended] = await db
    .select({ updatedAt: schema.imports.updatedAt })
    .from(schema.imports)
    .where(eq(schema.imports.id, row.id));
  if (!ended || !(await deleteImportFiles(uploads, row))) return;
  await db
    .update(schema.imports)
    .set({ objectKey: null, uploadId: null, updatedAt: new Date() })
    .where(and(eq(schema.imports.id, row.id), eq(schema.imports.updatedAt, ended.updatedAt)));
}

/**
 * Gives up on imports left waiting, so no upload stays in R2, fails writes that stalled, and
 * retries files an ended import could not delete. Run from the cron trigger, which reports any
 * stalled write.
 */
export async function expireImports(
  db: Db,
  uploads: ObjectStore<"IMPORTS">,
  now = new Date(),
  analytics?: AnalyticsWriter | ((userId: string) => AnalyticsWriter),
) {
  const before = (ms: number) => lt(schema.imports.updatedAt, new Date(now.getTime() - ms));
  const stale = await db
    .select()
    .from(schema.imports)
    .where(
      or(
        and(
          inArray(schema.imports.status, ["uploading", "inspecting", "ready"]),
          before(IMPORT_EXPIRY_MS),
        ),
        and(eq(schema.imports.status, "importing"), before(IMPORT_STALL_MS)),
      ),
    )
    .limit(50);
  let stalled = 0;
  for (const row of stale) {
    if (row.status === "importing") stalled++;
    await failImport(
      db,
      row.id,
      row.status === "importing" ? "internal" : "expired",
      uploads,
      typeof analytics === "function" ? analytics(row.userId) : analytics,
    );
  }
  const left = await db
    .select({
      id: schema.imports.id,
      objectKey: schema.imports.objectKey,
      uploadId: schema.imports.uploadId,
    })
    .from(schema.imports)
    .where(
      and(
        inArray(schema.imports.status, ["done", "failed", "cancelled"]),
        isNotNull(schema.imports.objectKey),
      ),
    )
    .limit(50);
  for (const row of left) await releaseImportFiles(db, uploads, row);
  return { expired: stale.length - stalled, stalled };
}

/** Turns a step's error into the failure the learner is shown. */
export function failureOf(err: unknown): ImportFailure {
  return err instanceof ImportFileError ? err.failure : "internal";
}

/**
 * Records a run's failure at once: the import is failed with its reason, `import_failed` is sent
 * and an internal failure is reported. A step's error keeps only its message, which names a file
 * failure. From here on the run's calls may use what its budget kept back, so events sent after this
 * returns are never refused.
 */
export async function failRun(
  db: Db,
  id: string,
  err: unknown,
  uploads: ObjectStore<"IMPORTS">,
  budget: CallBudget,
  analytics: AnalyticsWriter | undefined,
  report: (err: unknown) => Promise<void>,
): Promise<ImportFailure> {
  const failure: ImportFailure =
    err instanceof Error && ImportFailure.safeParse(err.message).success
      ? (err.message as ImportFailure)
      : failureOf(err);
  budget.startFailing();
  await failImport(db, id, failure, uploads, analytics);
  if (failure === "internal") await report(err);
  return failure;
}

/** The service context a background step acts in: the learner and actor that started the run. */
export function runContext(
  db: Db,
  params: ImportRunParams,
  analytics?: AnalyticsWriter,
): ServiceContext {
  if (!params.userId) throw notFound("Import");
  return { db, userId: params.userId, actor: params.actor, analytics, fromPhone: params.fromPhone };
}
