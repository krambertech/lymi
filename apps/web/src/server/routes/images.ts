import {
  CardImageImportInput,
  CardImagePatch,
  CardImageUploadFields,
  CardImageVersionInput,
  CardOut,
  IMAGE_LIMITS,
} from "@lymi/core";
import type { Context } from "hono";
import { Hono } from "hono";
import { body, ctxOf, describe, reader, readForm } from "../http";
import type { AppEnv } from "../index";
import {
  archiveCardImage,
  cardImageFile,
  describeCardImage,
  importCardImage,
  type PictureRole,
  restoreCardImage,
  ServiceError,
  uploadCardImage,
} from "../services";

/** A card's one picture, mounted under /api/cards (ADR 0014). */
export const images = new Hono<AppEnv>();

const deps = (c: Context<AppEnv>) => ({ bucket: c.env.PRIVATE_IMAGES, images: c.env.IMAGES });

const readUpload = reader(CardImageUploadFields, "picture");

const VERSION_RULE =
  "Send the card's `imageVersion` as `version` to get 409 instead of overwriting a newer change. It changes with every picture write, the hint's included.";
const PRIVACY =
  "The picture is fetched or read once, checked by its bytes, normalized to a still WebP of at most 1600 pixels a side without metadata, and stored privately. " +
  "JPEG, PNG, WebP and still GIF are accepted up to 10 MB and 12,000 pixels a side; SVG and animation are refused. A failure leaves the current picture as it was.";
const DESCRIPTION_RULE =
  "`description` says what the picture shows without naming the term or meaning; picture review modes wait until the picture has one. " +
  "A description that contains either gets 400 with `code: description_reveals_answer`, and `issues` names the field and its text.";
const HINT_PICTURE =
  "A hint's picture is a memory scene that review shows with the hint when the learner peeks at it, apart from the card's own picture, which it never replaces and which picture review modes ask. " +
  "Like the hint, members who read the deck's own edition see it, a reader who sees the card in another edition's text gets `hintImage: null`, and a published deck's page never shows it.";
const HINT_DESCRIPTION_RULE =
  "`description` is optional and says what the scene shows, for a screen reader. It may name the meaning, since it shows only after a peek.";

const TEXT = {
  picture: {
    path: "/:id/image",
    the: "the picture",
    replaces: "Replaces the card's picture.",
    description: DESCRIPTION_RULE,
    removed: "Null removes it and pauses the picture modes.",
    archived: "Hides the picture; picture modes pause and keep their schedules until restore.",
    restored:
      "Brings back the picture archived last, and the picture modes with their schedules. 409 when the card already has a picture.",
    summaries: {
      upload: "Upload a picture",
      import: "Import a picture from a link",
      describe: "Describe the picture",
      archive: "Archive the picture",
      restore: "Restore the picture",
    },
  },
  hint: {
    path: "/:id/hint-image",
    the: "the hint's picture",
    replaces: `Replaces the hint's picture and leaves the card's own picture as it is. ${HINT_PICTURE}`,
    description: HINT_DESCRIPTION_RULE,
    removed: "Null removes it.",
    archived: "Hides the hint's picture until restore; the card's own picture stays.",
    restored:
      "Brings back the hint's picture archived last. 409 when the hint already has a picture.",
    summaries: {
      upload: "Upload a hint picture",
      import: "Import a hint picture from a link",
      describe: "Describe the hint picture",
      archive: "Archive the hint picture",
      restore: "Restore the hint picture",
    },
  },
} as const satisfies Record<PictureRole, unknown>;

function pictureRoutes(role: PictureRole) {
  const text = TEXT[role];
  images.put(
    text.path,
    describe({
      tags: ["Pictures"],
      summary: text.summaries.upload,
      description: `Needs the write scope and the deck's owner. ${text.replaces} ${PRIVACY} ${text.description} ${VERSION_RULE} An empty \`version\` expects a card that never had a picture.`,
      requestBody: {
        required: true,
        content: {
          "multipart/form-data": {
            schema: {
              type: "object",
              required: ["file"],
              properties: {
                file: { type: "string", format: "binary" },
                description: { type: "string", maxLength: 300 },
                version: { type: "string" },
              },
            },
          },
        },
      },
      ok: { schema: CardOut, description: `The card with ${text.the}` },
      errors: [400, 404, 409, 503],
    }),
    async (c) => {
      const declared = Number(c.req.header("content-length") ?? Number.NaN);
      if (!Number.isFinite(declared)) {
        throw new ServiceError("invalid", "Send the picture with a Content-Length header.");
      }
      if (declared > IMAGE_LIMITS.maxBytes + 64_000) {
        throw new ServiceError("invalid", "Send a picture under 10 MB.");
      }
      if (!/^multipart\/form-data\b/i.test(c.req.header("content-type") ?? "")) {
        throw new ServiceError(
          "invalid",
          "Send the picture as multipart/form-data with a file field.",
        );
      }
      const {
        files: [file],
        fields,
      } = await readForm(c, readUpload);
      if (!file) throw new ServiceError("invalid", "Send the picture in a file field.");
      if (file.size > IMAGE_LIMITS.maxBytes)
        throw new ServiceError("invalid", "Send a picture under 10 MB.");
      if (!fields.success)
        throw new ServiceError("invalid", "Invalid picture", fields.error.issues);
      const bytes = new Uint8Array(await file.arrayBuffer());
      return c.json(
        await uploadCardImage(ctxOf(c), c.req.param("id"), bytes, fields.data, deps(c), role),
      );
    },
  );

  images.post(
    `${text.path}/import`,
    describe({
      tags: ["Pictures"],
      summary: text.summaries.import,
      description: `Needs the write scope and the deck's owner. ${text.replaces} It takes a copy of a public http or https link; Lymi never shows the link itself and keeps only its host. Private and internal addresses are refused at every redirect. ${PRIVACY} ${text.description} ${VERSION_RULE}`,
      ok: { schema: CardOut, description: `The card with ${text.the}` },
      errors: [400, 404, 409, 503],
    }),
    body(CardImageImportInput, "picture link"),
    async (c) =>
      c.json(
        await importCardImage(ctxOf(c), c.req.param("id"), c.req.valid("json"), deps(c), role),
      ),
  );

  images.patch(
    text.path,
    describe({
      tags: ["Pictures"],
      summary: text.summaries.describe,
      description: `Needs the write scope and the deck's owner. ${text.description} ${text.removed} ${VERSION_RULE}`,
      ok: { schema: CardOut, description: "The card after the change" },
      errors: [400, 404, 409],
    }),
    body(CardImagePatch, "picture description"),
    async (c) =>
      c.json(await describeCardImage(ctxOf(c), c.req.param("id"), c.req.valid("json"), role)),
  );

  images.post(
    `${text.path}/archive`,
    describe({
      tags: ["Pictures"],
      summary: text.summaries.archive,
      description: `Needs the write scope and the deck's owner. ${text.archived} ${VERSION_RULE}`,
      ok: { schema: CardOut, description: `The card without ${text.the}` },
      errors: [400, 404, 409],
    }),
    body(CardImageVersionInput, "picture version"),
    async (c) =>
      c.json(await archiveCardImage(ctxOf(c), c.req.param("id"), c.req.valid("json"), role)),
  );

  images.post(
    `${text.path}/restore`,
    describe({
      tags: ["Pictures"],
      summary: text.summaries.restore,
      description: `Needs the write scope and the deck's owner. ${text.restored} ${VERSION_RULE}`,
      ok: { schema: CardOut, description: `The card with ${text.the} back` },
      errors: [400, 404, 409],
    }),
    body(CardImageVersionInput, "picture version"),
    async (c) =>
      c.json(await restoreCardImage(ctxOf(c), c.req.param("id"), c.req.valid("json"), role)),
  );
}

pictureRoutes("picture");
pictureRoutes("hint");

images.get(
  "/:id/image/:imageId",
  describe({
    tags: ["Pictures"],
    summary: "Get the picture",
    description:
      "The active picture or hint picture as image/webp, for anyone who can read the card; a hint's picture is 404 to a reader of another edition. The path changes when the picture does, and a replaced or archived picture is 404. Responses are private and never cached by the browser.",
    errors: [404],
  }),
  async (c) => {
    const { image, object } = await cardImageFile(
      ctxOf(c),
      c.req.param("id"),
      c.req.param("imageId"),
      c.env.PRIVATE_IMAGES,
    );
    const headers = new Headers({
      "Content-Type": image.contentType,
      // As with avatars, the browser keeps nothing; the app holds pictures in its own per-learner cache.
      "Cache-Control": "private, no-store",
      "Content-Length": String(object.size),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    });
    return new Response(object.body, { headers });
  },
);
