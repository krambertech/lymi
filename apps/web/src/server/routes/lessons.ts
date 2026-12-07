import {
  ID_MAX,
  LESSON_READS_PER_DAY,
  LessonAccessOut,
  LessonAnswerInput,
  LessonAnswerOut,
  LessonEventOut,
} from "@lymi/core";
import { Hono } from "hono";
import { z } from "zod";
import { meteredFetch } from "../dependency-health";
import { operatorEmails } from "../env";
import { body, ctxOf, describe, reader, readForm } from "../http";
import type { AppEnv } from "../index";
import { decisionModel, termsAgainstAnswer } from "../lessons/keep";
import { pageMarkdown } from "../lessons/link";
import type { LessonMaterial } from "../lessons/reader";
import { createLessonReader, LessonReaderError } from "../lessons/reader";
import { log } from "../log";
import { posthogEnabled, reportServerException } from "../posthog";
import {
  assertCanCheckAnswers,
  assertCanReadLessons,
  type LessonEvent,
  lessonAccess,
  pastedTranscript,
  prepareLesson,
  readLink,
  ServiceError,
  streamLesson,
} from "../services";
import { aiConsentFor } from "../services/ai-consent";
import { normalizeBoundedImage } from "../services/images";

/**
 * Smart add: reading a lesson into a pick list, at /api/lesson-reads. App only: an assistant already
 * has a model to read with.
 */
export const lessonReads = new Hono<AppEnv>();

/** A page wider than this costs more to read and reads no better. */
const PAGE_SIDE = 1536;
const MAX_PAGES = 10;
const MAX_PDFS = 3;
/** All PDFs together, so the request to the reader stays under Anthropic's 32 MB once encoded. */
const MAX_PDF_BYTES = 20_000_000;
const MAX_TEXT = 100_000;
const MAX_LINK = 8_000;
const MAX_BODY = 60_000_000;

const readLesson = reader(
  z.object({
    text: z
      .string()
      .overwrite((text) => text.slice(0, MAX_TEXT))
      .max(MAX_TEXT)
      .default(""),
    deckId: z.string().max(ID_MAX).optional(),
    hint: z.string().max(ID_MAX).optional(),
    link: z.string().max(MAX_LINK).default(""),
    reads: z.coerce.number().int().min(1).max(LESSON_READS_PER_DAY).optional(),
  }),
  "lesson",
);

lessonReads.get(
  "/access",
  describe({
    hide: true,
    learnerOnly: true,
    summary: "Whether this account can read lessons, and its reads left today",
    ok: { schema: LessonAccessOut, description: "Access" },
  }),
  async (c) => c.json(await lessonAccess(ctxOf(c), operatorEmails(c.env))),
);

lessonReads.post(
  "/",
  describe({
    hide: true,
    learnerOnly: true,
    summary: "Read a lesson or an article's link into a pick list",
    description:
      "Newline-delimited JSON: a term event per term as the model writes it, then questions, then done. A `link` field reads an https article on its own, an Apple Podcasts episode through the transcript its feed publishes, or a YouTube video's transcript pasted in `text` beside it; a `text` that is a transcript copied with its times reads as one, each term with the time of its sentence in `at`. A link the site or service refuses, or an episode without a published transcript, is a 400 with code `link_refused`, and an article or episode over 15,000 words is a 409 with code `long_read` until `reads` repeats the count it gives.",
    ok: { schema: LessonEventOut, description: "One line of the stream" },
    errors: [400, 404, 409, 503],
  }),
  async (c) => {
    const deps = {
      reader: createLessonReader(c.env, meteredFetch(c.env, "anthropic")),
      ai: decisionModel(c.env),
      operators: operatorEmails(c.env),
    };
    await assertCanReadLessons(ctxOf(c), deps);
    const declared = Number(c.req.header("content-length") ?? Number.NaN);
    if (!Number.isFinite(declared) || declared > MAX_BODY) {
      throw new ServiceError("invalid", "Send at most 10 photos and 3 PDFs under 20 MB in all.");
    }
    const { files, fields } = await readForm(c, readLesson);
    if (!fields.success) throw new ServiceError("invalid", "Invalid lesson", fields.error.issues);
    const { text, deckId, hint, link, reads } = fields.data;
    let pdfBytes = 0;
    const material: LessonMaterial = { images: [], pdfs: [], text };
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (isPdf(bytes)) {
        pdfBytes += bytes.byteLength;
        if (material.pdfs.length >= MAX_PDFS || pdfBytes > MAX_PDF_BYTES)
          throw new ServiceError("invalid", "Send at most 3 PDFs under 20 MB in all.");
        material.pdfs.push(bytes);
        continue;
      }
      if (material.images.length >= MAX_PAGES)
        throw new ServiceError("invalid", "Send at most 10 photos at a time.");
      const page = await normalizeBoundedImage(c.env.IMAGES, bytes, PAGE_SIDE);
      material.images.push({ bytes: page.bytes, type: page.type });
    }
    // Refusals happen here, before the stream opens, so they arrive as ordinary errors.
    const client = c.get("phone") ? "phone" : "web";
    if (link.trim()) {
      if (material.images.length > 0 || material.pdfs.length > 0)
        throw new ServiceError("invalid", "Smart add reads a link on its own.");
      material.transcript = await readLink(
        ctxOf(c),
        link,
        { request: fetch, toMarkdown: (page, consent) => pageMarkdown(c.env, page, consent) },
        { client, deck: deckId ? "fixed" : "guessed" },
        material.text,
      );
      material.text = "";
    } else if (material.images.length === 0 && material.pdfs.length === 0) {
      material.transcript = pastedTranscript(material.text);
      if (material.transcript) material.text = "";
    }
    if (
      !material.text.trim() &&
      material.images.length === 0 &&
      material.pdfs.length === 0 &&
      !material.transcript
    ) {
      throw new ServiceError("invalid", "Paste the lesson or add a photo or PDF of it.");
    }
    const lesson = await prepareLesson(ctxOf(c), material, deps, {
      deckId: deckId || undefined,
      hint: hint || undefined,
      client,
      reads,
    });
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
    const writer = writable.getWriter();
    const encoder = new TextEncoder();
    const send = (event: LessonEvent) =>
      void writer.write(encoder.encode(`${JSON.stringify(event)}\n`));
    const reading = streamLesson(lesson, material, deps.ai, send)
      .catch((error: unknown) => {
        log.error("lesson_read_failed", { error });
        send({ type: "error", message: "The lesson could not be read. Try again." });
        // The stream has already answered 200, so the HTTP error handler never sees this; a vendor's
        // HTTP refusal is already in lymi_health.
        const refused = error instanceof LessonReaderError && error.status !== undefined;
        if (!refused && posthogEnabled(c.env)) {
          c.executionCtx.waitUntil(
            reportServerException(c.env, error, {
              method: "POST",
              route: "/api/lesson-reads",
              userId: c.get("user")?.id,
            }),
          );
        }
      })
      .finally(() => writer.close());
    c.executionCtx.waitUntil(reading);
    return new Response(readable, {
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  },
);

function isPdf(bytes: Uint8Array): boolean {
  return bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;
}

lessonReads.post(
  "/answers",
  describe({
    hide: true,
    learnerOnly: true,
    summary: "Check the pick list against a learner's own answer",
    ok: { schema: LessonAnswerOut, description: "The terms the answer leaves off" },
    errors: [400],
  }),
  body(LessonAnswerInput, "answer"),
  async (c) => {
    const ctx = ctxOf(c);
    await assertCanCheckAnswers(ctx, operatorEmails(c.env));
    const { question, answer, terms } = c.req.valid("json");
    return c.json({
      drop: await termsAgainstAnswer(decisionModel(c.env), question, answer, terms, () =>
        aiConsentFor(ctx),
      ),
    });
  },
);
