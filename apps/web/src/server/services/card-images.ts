import type { CardImageImportInput, CardImagePatch, CardImageVersionInput } from "@lymi/core";
import { newId, revealedAnswer } from "@lymi/core";
import { and, desc, eq, type SQL, sql } from "@lymi/core/db";
import type { Card, CardImage } from "@lymi/core/schema";
import { type Db, schema } from "../db";
import { log, logFailure } from "../log";
import { moveState, pictureStatus } from "../state-moves";
import { newCardPictureKey, type ObjectStore, putObject } from "../storage";
import { track } from "./analytics";
import { type AuditAction, auditStatementWhen, insertWhen } from "./audit";
import { editionText, seesCaptured } from "./card-view";
import { getCard, ownedCard, showCard } from "./cards";
import { type ServiceContext, ServiceError } from "./context";
import { type Fetcher, fetchRemoteImage } from "./image-import";
import { normalizeBoundedImage } from "./images";
import { stateStatementsForCard } from "./modes";

/** The longest side a stored card picture keeps. */
export const CARD_IMAGE_SIDE = 1600;

export type PictureRole = CardImage["role"];

const ACTIONS = {
  picture: {
    set: "set_image",
    update: "update_image",
    archive: "archive_image",
    restore: "restore_image",
  },
  hint: {
    set: "set_hint_image",
    update: "update_hint_image",
    archive: "archive_hint_image",
    restore: "restore_hint_image",
  },
} as const satisfies Record<
  PictureRole,
  Record<string, Extract<AuditAction<"card">, `${string}_image`>>
>;

const NAMED = { picture: "picture", hint: "hint picture" } as const satisfies Record<
  PictureRole,
  string
>;

const CHANNEL = { user: "app", api: "api", mcp: "mcp" } as const;

/** Where card pictures are stored and how they are re-encoded: the avatars' bucket and binding. */
export interface CardImageStorage {
  bucket: ObjectStore<"PRIVATE_IMAGES">;
  images: ImagesBinding;
  fetcher?: Fetcher | undefined;
}

/** Store uploaded bytes as the card's picture, or as its hint's with role `hint`. */
export async function uploadCardImage(
  ctx: ServiceContext,
  cardId: string,
  bytes: Uint8Array,
  fields: { description?: string | undefined; version?: string | null | undefined },
  deps: CardImageStorage,
  role: PictureRole = "picture",
) {
  const card = await writableCard(ctx, cardId, fields.version);
  await storeImage(
    ctx,
    card,
    bytes,
    { kind: "upload", host: null },
    fields.description,
    deps,
    role,
  );
  return showCard(ctx, card.id);
}

/**
 * Store an imported picture on a card the caller has already read. A `captured` one came from the
 * learner's own capture tool and shows to the owner alone.
 */
export async function storeImportedImage(
  ctx: ServiceContext,
  card: Card,
  bytes: Uint8Array,
  description: string | undefined,
  deps: CardImageStorage,
  captured = false,
) {
  await storeImage(ctx, card, bytes, { kind: "upload", host: null, captured }, description, deps);
}

/** Fetch a public link once and store a private copy, keeping only the link's host. */
export async function importCardImage(
  ctx: ServiceContext,
  cardId: string,
  input: CardImageImportInput,
  deps: CardImageStorage,
  role: PictureRole = "picture",
) {
  const card = await writableCard(ctx, cardId, input.version);
  if (input.description !== undefined) checkDescription(card, input.description, role);
  const { bytes, host } = await fetchRemoteImage(input.url, deps.fetcher);
  await storeImage(ctx, card, bytes, { kind: "url", host }, input.description, deps, role);
  return showCard(ctx, card.id);
}

export interface CardImageFile {
  downloadUrl: string;
  description?: string | undefined;
  version?: string | null | undefined;
}

export async function importCardImageFile(
  ctx: ServiceContext,
  cardId: string,
  file: CardImageFile,
  deps: CardImageStorage,
  role: PictureRole = "picture",
) {
  const card = await writableCard(ctx, cardId, file.version);
  if (file.description !== undefined) checkDescription(card, file.description, role);
  const { bytes } = await fetchRemoteImage(file.downloadUrl, deps.fetcher, "file");
  await storeImage(
    ctx,
    card,
    bytes,
    { kind: "upload", host: null, fromConversation: true },
    file.description,
    deps,
    role,
  );
  return showCard(ctx, card.id);
}

/** Change the active picture's description; null pauses the picture modes. */
export async function describeCardImage(
  ctx: ServiceContext,
  cardId: string,
  patch: CardImagePatch,
  role: PictureRole = "picture",
) {
  const card = await writableCard(ctx, cardId, patch.version);
  const image = await imageWithStatus(ctx.db, card.id, "active", role);
  if (!image) throw new ServiceError("not_found", `This card has no ${NAMED[role]}`);
  if (patch.description !== null) checkDescription(card, patch.description, role);
  const token = newId();
  const [claimResult] = await ctx.db.batch([
    claim(ctx.db, card, token),
    ctx.db
      .update(schema.cardImages)
      .set({ description: patch.description, updatedAt: new Date() })
      .where(and(eq(schema.cardImages.id, image.id), claimed(card.id, token))),
    ...modeStatements(ctx, card, role),
    auditIfClaimed(ctx, card, token, ACTIONS[role].update, {
      imageId: image.id,
      description: patch.description,
    }),
  ]);
  if (!landed(claimResult)) throw stale();
  return showCard(ctx, card.id);
}

/** Hide the picture, pausing picture modes with their schedules intact until restore. */
export async function archiveCardImage(
  ctx: ServiceContext,
  cardId: string,
  input: CardImageVersionInput,
  role: PictureRole = "picture",
) {
  const card = await writableCard(ctx, cardId, input.version);
  const image = await imageWithStatus(ctx.db, card.id, "active", role);
  if (!image) throw new ServiceError("not_found", `This card has no ${NAMED[role]}`);
  return setStatus(ctx, card, image, "archive");
}

/** Bring back the picture archived last, and with it the picture modes' schedules. */
export async function restoreCardImage(
  ctx: ServiceContext,
  cardId: string,
  input: CardImageVersionInput,
  role: PictureRole = "picture",
) {
  const card = await writableCard(ctx, cardId, input.version);
  if (await imageWithStatus(ctx.db, card.id, "active", role)) {
    throw new ServiceError("conflict", `This card already has a ${NAMED[role]}`);
  }
  const image = await imageWithStatus(ctx.db, card.id, "archived", role);
  if (!image) throw new ServiceError("not_found", `This card has no archived ${NAMED[role]}`);
  return setStatus(ctx, card, image, "restore");
}

/** The active picture's bytes for anyone who can see the card; replaced and archived versions are not served. */
export async function cardImageFile(
  ctx: ServiceContext,
  cardId: string,
  imageId: string,
  bucket: ObjectStore<"PRIVATE_IMAGES">,
) {
  const card = await getCard(ctx, cardId);
  const [image] = await ctx.db
    .select()
    .from(schema.cardImages)
    .where(
      and(
        eq(schema.cardImages.id, imageId),
        eq(schema.cardImages.cardId, cardId),
        eq(schema.cardImages.status, "active"),
      ),
    );
  if (!image || (image.captured && !seesCaptured(card, ctx.userId))) {
    throw new ServiceError("not_found", "Picture not found");
  }
  if (image.role === "hint" && (await editionText(ctx.db, ctx.userId, [card])).text.has(card.id)) {
    throw new ServiceError("not_found", "Picture not found");
  }
  const object = await bucket.get(image.objectKey);
  if (!object) throw new ServiceError("not_found", "Picture not found");
  return { image, object };
}

async function writableCard(
  ctx: ServiceContext,
  cardId: string,
  version: string | null | undefined,
): Promise<Card> {
  const card = await ownedCard(ctx, cardId);
  if (version !== undefined && version !== card.imageVersion) throw stale();
  return card;
}

function checkDescription(
  card: Pick<Card, "term" | "meaning">,
  description: string,
  role: PictureRole,
) {
  if (role === "hint") return;
  const revealed = revealedAnswer(card, description);
  if (revealed) {
    throw new ServiceError(
      "invalid",
      `Describe what the picture shows without naming the term or the meaning. This description names the card's ${revealed.field}, "${revealed.text}".`,
      [{ path: ["description"], field: revealed.field, matched: revealed.text }],
      "description_reveals_answer",
    );
  }
}

async function storeImage(
  ctx: ServiceContext,
  card: Card,
  input: Uint8Array,
  source: {
    kind: CardImage["sourceKind"];
    host: string | null;
    captured?: boolean;
    fromConversation?: boolean;
  },
  description: string | undefined,
  deps: CardImageStorage,
  role: PictureRole = "picture",
) {
  if (description !== undefined) checkDescription(card, description, role);
  const normalized = await normalizeBoundedImage(deps.images, input, CARD_IMAGE_SIDE);
  const imageId = newId();
  const objectKey = newCardPictureKey();
  try {
    await putObject(deps.bucket, objectKey, normalized.bytes, {
      httpMetadata: { contentType: "image/webp" },
    });
  } catch (error) {
    log.error("card_picture_not_stored", { error });
    throw new ServiceError("unavailable", "The picture couldn’t be saved. Try again.");
  }

  const token = newId();
  const now = Date.now();
  let won = false;
  try {
    const [claimResult] = await ctx.db.batch([
      claim(ctx.db, card, token),
      moveState(ctx.db, pictureStatus, {
        from: ["active", "archived"],
        to: "replaced",
        set: { updatedAt: new Date(now) },
        where: [
          eq(schema.cardImages.cardId, card.id),
          eq(schema.cardImages.role, role),
          claimed(card.id, token),
        ],
      }),
      insertWhen(
        ctx.db,
        schema.cardImages,
        {
          id: imageId,
          cardId: card.id,
          userId: card.userId,
          role,
          objectKey,
          contentType: "image/webp",
          width: normalized.width,
          height: normalized.height,
          byteSize: normalized.bytes.byteLength,
          description: description ?? null,
          sourceKind: source.kind,
          sourceHost: source.host,
          captured: source.captured ?? false,
          status: "active",
          createdBy: ctx.actor,
          createdAt: now,
          updatedAt: now,
        },
        schema.cards,
        claimedRow(card.id, token),
      ),
      ...modeStatements(ctx, card, role),
      auditIfClaimed(ctx, card, token, ACTIONS[role].set, {
        imageId,
        source: source.kind,
        sourceHost: source.host,
        ...(source.captured ? { captured: true } : {}),
        width: normalized.width,
        height: normalized.height,
        ...(description === undefined ? {} : { description }),
      }),
    ]);
    won = landed(claimResult);
  } finally {
    // The object is kept only when this write's claim committed; nothing else knows its key.
    if (!won) {
      await deps.bucket.delete(objectKey).catch(logFailure("card_picture_discard_failed"));
    }
  }
  if (!won) throw stale();
  const channel = CHANNEL[ctx.actor as keyof typeof CHANNEL];
  if (role === "hint" && channel) {
    track(ctx.analytics, {
      name: "hint_picture_set",
      source: source.fromConversation ? "file" : source.kind,
      channel,
    });
  }
}

async function setStatus(
  ctx: ServiceContext,
  card: Card,
  image: CardImage,
  action: "archive" | "restore",
) {
  const token = newId();
  const move = {
    set: { updatedAt: new Date() },
    where: [eq(schema.cardImages.id, image.id), claimed(card.id, token)],
  } as const;
  const [claimResult] = await ctx.db.batch([
    claim(ctx.db, card, token),
    action === "archive"
      ? moveState(ctx.db, pictureStatus, { from: "active", to: "archived", ...move })
      : moveState(ctx.db, pictureStatus, { from: "archived", to: "active", ...move }),
    // Archiving can make a text fallback asked that the card never had a state for.
    ...modeStatements(ctx, card, image.role),
    auditIfClaimed(ctx, card, token, ACTIONS[image.role][action], { imageId: image.id }),
  ]);
  if (!landed(claimResult)) throw stale();
  return showCard(ctx, card.id);
}

async function imageWithStatus(
  db: Db,
  cardId: string,
  status: CardImage["status"],
  role: PictureRole,
) {
  const [image] = await db
    .select()
    .from(schema.cardImages)
    .where(
      and(
        eq(schema.cardImages.cardId, cardId),
        eq(schema.cardImages.status, status),
        eq(schema.cardImages.role, role),
      ),
    )
    .orderBy(desc(schema.cardImages.updatedAt))
    .limit(1);
  return image;
}

function modeStatements(ctx: ServiceContext, card: Card, role: PictureRole) {
  return role === "picture" ? stateStatementsForCard(ctx.db, card.id) : [];
}

/** Swap the card's image version for a token only this write knows, so the batch's gated statements run only if it won. */
function claim(db: Db, card: Card, token: string) {
  return db
    .update(schema.cards)
    .set({ imageVersion: token, updatedAt: new Date() })
    .where(
      and(eq(schema.cards.id, card.id), sql`${schema.cards.imageVersion} is ${card.imageVersion}`),
    );
}

/** The card row, as it stands once this write's claim has landed. */
function claimedRow(cardId: string, token: string) {
  return and(eq(schema.cards.id, cardId), eq(schema.cards.imageVersion, token)) as SQL;
}

function claimed(cardId: string, token: string) {
  return sql`exists (select 1 from cards where cards.id = ${cardId} and cards.image_version = ${token})`;
}

/** Whether the claim updated the card, read from the batch's own result. */
function landed(result: unknown): boolean {
  return (result as D1Result).meta.changes === 1;
}

function auditIfClaimed(
  ctx: ServiceContext,
  card: Card,
  token: string,
  action: Extract<AuditAction<"card">, `${string}_image`>,
  details: Record<string, unknown>,
) {
  // The picture is a change to the owner's card, whoever set it. ADR 0011.
  return auditStatementWhen(
    { ...ctx, userId: card.userId },
    { entity: "card", action, id: card.id, deckId: card.deckId, details },
    schema.cards,
    claimedRow(card.id, token),
  );
}

function stale() {
  return new ServiceError(
    "conflict",
    "The picture changed since this card was read. Read the card again and retry.",
  );
}
