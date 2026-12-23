import type { Scope } from "@lymi/core";
import {
  AppLanguage,
  CardArchiveInput,
  CardEditsInput,
  CardImageImportInput,
  CardImagePatch,
  CardInput,
  CardPatch,
  CardReviewStatsOut,
  CardSearchInput,
  CardSearchPaging,
  CardSectionInput,
  DeckInput,
  DeckTagRef,
  DeckTagRename,
  DeckTagsOut,
  Directions,
  EnrichmentStatus,
  FieldSource,
  Id,
  IMAGE_LIMITS,
  ImageDescription,
  InsightsOut,
  LanguageOut,
  languageFormat,
  ResponseShape,
  ReviewMode,
  RoundsOut,
  SectionArchiveInput,
  SectionInput,
  SectionOrderInput,
  SeriesDecksInput,
  SeriesDeleteInput,
  SeriesInput,
  SeriesOrderInput,
  SettingsPatch,
  SLIPPING_FORGOTTEN_DAYS,
  SLIPPING_RECENT_DAYS,
  StreakOut,
  TerseCardOutcomeOut,
} from "@lymi/core";
import { type CallToolResult, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { McpView, ViewCard, ViewDeckResult, ViewDueResult } from "../../shared/mcp-app";
import type { AssistantClient } from "../assistant-client";
import { log, logFailure } from "../log";
import {
  addCards,
  archiveCard,
  archiveCardImage,
  archiveCards,
  archiveDeck,
  archiveDeckTag,
  archiveSection,
  type CardImageView,
  type CardReviewStats,
  type CardView,
  createDeck,
  createSection,
  createSeries,
  deckStages,
  deleteSeries,
  describeCardImage,
  getDeck,
  getSeries,
  getSettings,
  importCardImage,
  importCardImageFile,
  insights,
  isPublisher,
  listDeckCards,
  listDecks,
  listDeckTags,
  listSections,
  listSeries,
  type ReviewRecord,
  renameDeckTag,
  renameSection,
  renameSeries,
  reorderSections,
  reorderSeries,
  requestEnrichment,
  restoreCard,
  restoreCardImage,
  restoreCards,
  restoreDeck,
  restoreDeckTag,
  restoreSection,
  reviewRounds,
  ServiceError,
  searchCards,
  setCardsSection,
  setSeriesDecks,
  showCard,
  streak,
  terseOutcome,
  updateCard,
  updateCards,
  updateDeck,
  updateSettings,
  uploadCardImage,
} from "../services";
import { track } from "../services/analytics";
import type { CardImageStorage } from "../services/card-images";
import type { ServiceContext } from "../services/context";
import type { EnrichmentQueue } from "../services/enrichment";
import { reviewsUntilTuned } from "../services/scheduler";
import { registerViews, viewUri } from "./app-resource";
import { forDirectories } from "./directory-shape";
import {
  ConversationFile,
  FILE_INPUT_META,
  HOST_EXTENSION_CAPABILITIES,
  registerHostExtensions,
} from "./host-extensions";

/** What one MCP request runs as. Built from the verified access token, never from the body. */
export interface McpPrincipal {
  ctx: ServiceContext;
  scope: Scope;
  /** Named in the step-up challenge when a read-only connection tries to write. */
  resourceMetadataUrl: string;
  /** Picture storage and processing, missing where the Worker has no bindings. */
  images?: CardImageStorage | undefined;
  /** Where an add queues its enrichment run, missing where no text vendor is configured. */
  enrichment?: EnrichmentQueue | null | undefined;
  /** `PUBLISHER_EMAILS`, whose accounts may repeat a term across their own decks. */
  publishers?: Set<string> | undefined;
  /** The learner's app language, which the views are written in. English when unknown. */
  appLanguage?: AppLanguage | undefined;
  reportError?: ((error: unknown, tool: string) => Promise<void>) | undefined;
  /** Which recognised assistant holds the token, for analytics only. */
  assistant?: AssistantClient | undefined;
}

const PictureRoleInput = z
  .enum(["picture", "hint"])
  .default("picture")
  .describe(
    "picture, the default: the card's own picture, which picture review asks. hint: the hint's picture, a memory scene shown only when the learner peeks at the hint.",
  );

/** How many of a deck's newest cards `get_deck` names; `search_cards` pages through the rest. */
export const DECK_PREVIEW_LIMIT = 15;

const INSTRUCTIONS = `Lymi is a flashcard app. It keeps one learner's decks of cards, each card a term with its meaning, example and pronunciation, reviewed with spaced repetition. You add and edit cards; the learner reviews them in the app, and you never grade a review.

Start with list_decks. It names the decks, their languages and the language meanings are written in. Its languages map says how each deck language writes a card's pronunciation and example; write those fields in that format.

When the learner shares a lesson, transcript or text, you do the extraction: pick the terms worth remembering, one card each, and send them in one add_cards call rather than one call per term. Write the term as it is used in the language being learned. Put the meaning in the learner's meaning language. Say where each field came from: "lesson" when it is in the material; leave the source out when you wrote it yourself, and it is recorded as the learner's. If a field is missing, leave it out rather than guessing; the learner can fill it in later. An example stays in the language being learned; a translation of it in the material goes in exampleTranslation, never in the example or the notes. Lymi fills empty fields with AI only for a card sent with enrich true, so ask for it only when the learner wants those fields written for them. Which fields it fills is set on the deck with update_deck enrichFields, and enrichInstructions tells it what the deck is about.

A term already in the learner's decks is skipped, never rejected, and the result names the existing card. A Japanese term whose kana reading differs from the existing card's is a different word and gets its own card, as long as both have a reading. A Japanese term sent with its reading inline, 食[た]べる, is stored as 食べる with the reading たべる, and the result lists the converted fields in normalized. Re-sending the same batch is safe.

To change, archive or restore many cards, send them in one update_cards, archive_cards or restore_cards call, up to 200 at a time, rather than one call per card. Each card succeeds or fails on its own and the result says which, with an error code. A card whose save failed comes back as unavailable with nothing on it changed; send only those again. Set response to "terse" on add_cards or update_cards when you only need each card's id and status back.

A card may have one picture, set with set_card_image from a picture in this conversation (file), a public link (url) or base64 bytes (data). If this app can fill in file, as ChatGPT does, send a picture the learner attached or you made here that way; otherwise use url or data. Give it a description of what the picture shows that never names the term or meaning: it is what a screen reader says and what review shows if the picture cannot load. Picture review modes (cue "image") are set on each card with update_card or add_cards, never on a deck, and ask only while the card has a described picture. A road sign would be reviewModes [{ "cue": "image", "target": "meaning" }]; until it has a described picture, a card of picture modes only is asked in the text mode with the same target instead.

A card's hint may have a picture too: a memory scene that ties the term's sound to its meaning, set with set_card_image and role "hint". It shows only when the learner peeks at the hint, so make the scene vivid and specific to that hint; its description may name the meaning. It never replaces the card's own picture and never asks picture review.

A series is an optional, ordered group of the learner's own decks that they review together. Put a deck in one with update_deck and seriesId, or set a series' whole deck list with update_series. Decks the learner joined from someone else never belong to their series.

A section is an optional, ordered part of one deck, such as one lesson. Every learner of the deck sees its sections; only the owner changes them. Create one with create_section, and move many cards at once with move_cards_to_section or give a card its section in add_cards and update_card. To turn lessons into sections, page through the deck's cards with search_cards and its deckId, group them by source, create a section per lesson in lesson order, and move each group in. How sections open is the deck's sectionProgression. automatic, the default: each learner reviews the first section, and the next opens by itself once every card of the current one has come up and 80% are Known. manual: the next section becomes ready then, and the learner starts it in the app. open: every section is open at once. A learner can start a later section early in the app, and a card they already started always stays in review.

Archive is the only removal for cards, decks and sections, and restore undoes it. Only delete_series deletes anything, and it cannot be undone.`;

const MAX_TOOL_INPUT_ELEMENTS = 20_000;

/**
 * A fresh server per request. Stateless: tools read and write through the same service
 * layer the REST routes use, with actor "mcp", so nothing can bypass product rules and
 * every write lands in Activity.
 */
export function buildMcpServer(principal: McpPrincipal): McpServer {
  const server = new McpServer(
    { name: "lymi", version: "0.2.0" },
    {
      instructions: INSTRUCTIONS,
      capabilities: HOST_EXTENSION_CAPABILITIES,
      maxToolInputElements: MAX_TOOL_INPUT_ELEMENTS,
    },
  );
  forDirectories(server);
  const { ctx } = principal;
  const run = (tool: string, fn: () => Promise<CallToolResult>) => runTool(tool, fn, principal);
  const views = {
    origin: new URL(principal.resourceMetadataUrl).origin,
    clientId: ctx.client,
    locale: principal.appLanguage ?? "en",
  };
  registerViews(server, views);
  const withView = <T extends { _meta: Record<string, unknown> }>(tool: T, view: McpView): T => ({
    ...tool,
    _meta: { ...tool._meta, ui: { resourceUri: viewUri(view, views.locale) } },
  });

  server.registerTool(
    "list_decks",
    {
      title: "List decks",
      description:
        "Every active deck with its card count and how many cards are due now, the language meanings are written in, and how each deck language writes a pronunciation and an example. Call this first: card adds need a deck id. " +
        "Set archived to true to list archived decks instead, for example to find one to restore.",
      inputSchema: z.object({
        archived: z
          .boolean()
          .optional()
          .describe("Archived decks instead of active ones. Off by default."),
      }),
      outputSchema: DecksOut,
      ...readTool,
    },
    ({ archived }) =>
      run("list_decks", async () => {
        const [decks, settings] = await Promise.all([
          listDecks(ctx, { archived }),
          getSettings(ctx),
        ]);
        return result({
          meaningLanguage: settings.meaningLanguage,
          decks: decks.map(deckSummary),
          languages: deckLanguages(decks),
        });
      }),
  );

  server.registerTool(
    "get_deck",
    {
      title: "Get a deck",
      description: `One deck's summary: its settings, how many active cards it has, how many are due now and how many are new, learning and known, and the term and meaning of its ${DECK_PREVIEW_LIMIT} newest cards. For every card with all its fields, page through search_cards with the deckId; to find one card, search by its term. list_sections has the deck's sections and how far the learner is in each.`,
      inputSchema: z.object({ deckId: Id }),
      outputSchema: DeckSummaryResultOut,
      ...withView(readTool, "deck"),
    },
    ({ deckId }) =>
      run("get_deck", async () => {
        const [deck, rows, decks, stages] = await Promise.all([
          getDeck(ctx, deckId),
          listDeckCards(ctx, deckId),
          listDecks(ctx),
          deckStages(ctx, deckId),
        ]);
        const summary = result({
          deck: deckOut(deck),
          total: rows.length,
          due: decks.find((d) => d.id === deckId)?.due ?? 0,
          stages,
          newest: rows.slice(0, DECK_PREVIEW_LIMIT).map(({ card }) => cardPreview(card)),
        });
        if (rows.length <= DECK_PREVIEW_LIMIT) return summary;
        const more = `These are the ${DECK_PREVIEW_LIMIT} newest of ${rows.length} cards. For the rest, page through search_cards with deckId "${deckId}".`;
        return { ...summary, content: [...summary.content, { type: "text", text: more }] };
      }),
  );

  server.registerTool(
    "search_cards",
    {
      title: "Search cards",
      description:
        "Find cards by free text, or by a filter on any card field and on the learner's own review history. Filter fields combine with AND; use in for alternatives, as in sectionId: { in: [...] } or reviews.lastRating: { in: [1, 2] }. Dates take an ISO timestamp or a duration from now such as -P30D. " +
        'The cards forgotten most in the last month: filter: { reviews: { since: "-P30D", lapses: { gte: 1 } } }, sort: [{ field: "lapses", direction: "desc" }], stats: true. ' +
        'Cards with an AI-written example: filter: { exampleSource: { eq: "ai" } }. ' +
        "stats adds each card's review record, overall and per review mode. Set archived to true to look through archived cards. Results come a page at a time: pass nextCursor as cursor. A page can be short or even empty; keep going until nextCursor is null. total is null when it is not known exactly.",
      inputSchema: CardSearchInput,
      outputSchema: SearchOut,
      ...readTool,
    },
    (search) =>
      run("search_cards", async () => {
        const page = await searchCards(ctx, search);
        return result({
          cards: page.cards.map((row) => ({
            ...cardOut(row.card),
            deckName: row.deckName,
            ...(row.stats ? { stats: statsOut(row.stats) } : {}),
          })),
          nextCursor: page.nextCursor,
          total: page.total,
        });
      }),
  );

  server.registerTool(
    "get_card",
    {
      title: "Get a card",
      description: "One card by id, with everything the learner wrote on it.",
      inputSchema: z.object({ cardId: Id }),
      outputSchema: CardOut,
      ...withView(readTool, "card"),
    },
    ({ cardId }) => run("get_card", async () => result(cardOut(await showCard(ctx, cardId)))),
  );

  server.registerTool(
    "due_counts",
    {
      title: "Due counts",
      description: `How many cards are waiting to be reviewed right now, in total, per deck and per series, and how many are in each Today round: forgotten today, new, and slipping (the first grade was Forgot on ${SLIPPING_FORGOTTEN_DAYS} of the card's last ${SLIPPING_RECENT_DAYS} review days before today). Only the learner can review them, in the app.`,
      inputSchema: z.object({}),
      outputSchema: DueOut,
      ...withView(readTool, "due"),
    },
    () =>
      run("due_counts", async () => {
        const [decks, series, rounds] = await Promise.all([
          listDecks(ctx),
          listSeries(ctx),
          reviewRounds(ctx),
        ]);
        return result({
          dueNow: decks.reduce((sum, d) => sum + d.due, 0),
          total: decks.reduce((sum, d) => sum + d.total, 0),
          decks: decks.map((d) => ({ id: d.id, name: d.name, due: d.due, total: d.total })),
          series: series.map((s) => ({ id: s.id, name: s.name, due: s.due, total: s.total })),
          rounds,
        });
      }),
  );

  server.registerTool(
    "add_cards",
    {
      title: "Add cards",
      description:
        'Add one or many cards, across any decks, in one call. A term already in the learner\'s decks is skipped, never rejected, and the result names the existing card. Say meaningSource "lesson" when the meaning is in the material, so the learner can tell it from text you composed. Empty fields stay empty unless a card sets enrich to true. Needs write.',
      inputSchema: z.object({
        // Ids chosen by the caller are for the app's offline replay; a model has no use for one.
        cards: z
          .array(CardInput.omit({ id: true }))
          .min(1)
          .max(200)
          .describe("Up to 200 cards. Outcomes come back in the same order."),
        response: ResponseShape.optional(),
      }),
      outputSchema: AddCardsOut,
      ...writeTool({ idempotent: true }),
    },
    ({ cards, response }) =>
      run("add_cards", async () => {
        requireWrite(principal);
        const outcomes = await addCards(ctx, cards, principal.enrichment, {
          allowCrossDeckDuplicates: await isPublisher(ctx, principal.publishers ?? new Set()),
        });
        return result({
          added: outcomes.filter((o) => o.status === "added").length,
          skipped: outcomes.filter((o) => o.status === "skipped").length,
          results: outcomes.map((o) =>
            response === "terse"
              ? terseOutcome(o)
              : o.status === "added"
                ? {
                    id: o.id,
                    status: "added" as const,
                    card: cardOut(o.card),
                    ...(o.normalized ? { normalized: o.normalized } : {}),
                  }
                : {
                    id: o.id,
                    status: "skipped" as const,
                    term: o.term,
                    existing: { ...cardOut(o.existing), deckName: o.deckName },
                  },
          ),
        });
      }),
  );

  server.registerTool(
    "update_card",
    {
      title: "Edit a card",
      description:
        "Change fields on one card. Send only what changes; a field left out keeps its text. A meaning or example you change becomes the learner's unless you say it came from the lesson. Setting deckId moves the card. Needs write.",
      inputSchema: z.object({ cardId: Id }).extend(CardPatch.shape),
      outputSchema: CardOut,
      ...withView(writeTool({ idempotent: false, overwrites: true }), "card"),
    },
    ({ cardId, ...patch }) =>
      run("update_card", async () => {
        requireWrite(principal);
        return result(cardOut(await updateCard(ctx, cardId, patch, principal.enrichment)));
      }),
  );

  server.registerTool(
    "update_cards",
    {
      title: "Edit many cards",
      description:
        "Change fields on up to 200 cards in one call, each with its cardId and only the fields that change, by the same rules as update_card. Each card succeeds or fails on its own: one that is missing, refused or could not be saved comes back as an error with a code, and the rest still change. Outcomes come back in the same order. Needs write.",
      inputSchema: CardEditsInput.extend({ response: ResponseShape.optional() }),
      outputSchema: UpdateCardsOut,
      ...writeTool({ idempotent: false, overwrites: true }),
    },
    ({ cards, response }) =>
      run("update_cards", async () => {
        requireWrite(principal);
        const outcomes = await updateCards(ctx, cards, { enrichment: principal.enrichment });
        return result({
          updated: outcomes.filter((o) => o.status === "updated").length,
          failed: outcomes.filter((o) => o.status === "error").length,
          results: outcomes.map((o) =>
            response === "terse"
              ? terseOutcome(o)
              : o.status === "updated"
                ? {
                    id: o.id,
                    status: "updated" as const,
                    card: cardOut(o.card),
                    ...(o.normalized ? { normalized: o.normalized } : {}),
                  }
                : o,
          ),
        });
      }),
  );

  server.registerTool(
    "archive_card",
    {
      title: "Archive a card",
      description:
        "Hide a card without destroying it. It leaves the deck and the review queue; restore_card brings it back with its schedule intact. Needs write.",
      inputSchema: z.object({ cardId: Id }),
      outputSchema: OkOut,
      ...writeTool({ idempotent: false }),
    },
    ({ cardId }) =>
      run("archive_card", async () => {
        requireWrite(principal);
        await archiveCard(ctx, cardId);
        return result({ ok: true });
      }),
  );

  server.registerTool(
    "archive_cards",
    {
      title: "Archive many cards",
      description:
        "Hide up to 200 cards in one call, each the way archive_card does. A card already archived is left as it is. Each card succeeds or fails on its own: one that is missing, refused or could not be saved comes back as an error with a code, and the rest are still archived. Outcomes come back in the same order. Needs write.",
      inputSchema: CardArchiveInput,
      outputSchema: ArchiveCardsOut,
      ...writeTool({ idempotent: false }),
    },
    ({ cardIds }) =>
      run("archive_cards", async () => {
        requireWrite(principal);
        const outcomes = await archiveCards(ctx, cardIds);
        return result({
          archived: outcomes.filter((o) => o.status === "archived").length,
          failed: outcomes.filter((o) => o.status === "error").length,
          results: outcomes,
        });
      }),
  );

  server.registerTool(
    "restore_card",
    {
      title: "Restore a card",
      description:
        "Bring an archived card back, schedule and all. Find archived cards with search_cards and archived set to true. Needs write.",
      inputSchema: z.object({ cardId: Id }),
      outputSchema: OkOut,
      ...writeTool({ idempotent: false }),
    },
    ({ cardId }) =>
      run("restore_card", async () => {
        requireWrite(principal);
        await restoreCard(ctx, cardId);
        return result({ ok: true });
      }),
  );

  server.registerTool(
    "restore_cards",
    {
      title: "Restore many cards",
      description:
        "Bring back up to 200 archived cards in one call, each the way restore_card does. A card that is already active is left as it is. Each card succeeds or fails on its own: one that is missing, refused or could not be saved comes back as an error with a code, and the rest are still restored. Outcomes come back in the same order. Needs write.",
      inputSchema: CardArchiveInput,
      outputSchema: RestoreCardsOut,
      ...writeTool({ idempotent: false }),
    },
    ({ cardIds }) =>
      run("restore_cards", async () => {
        requireWrite(principal);
        const outcomes = await restoreCards(ctx, cardIds);
        return result({
          restored: outcomes.filter((o) => o.status === "restored").length,
          failed: outcomes.filter((o) => o.status === "error").length,
          results: outcomes,
        });
      }),
  );

  server.registerTool(
    "enrich_card",
    {
      title: "Enrich a card",
      description:
        'Ask Lymi to fill a card\'s empty meaning, example, pronunciation and language with AI, including fields cleared on purpose. The card comes back at enrichmentStatus "working"; read it with get_card to see the text land. The language is filled only for a term in a language being learned, so a card missing only its language is refused, as is a card with nothing left to fill. Needs write.',
      inputSchema: z.object({ cardId: Id }),
      outputSchema: CardOut,
      ...writeTool({ idempotent: true }),
    },
    ({ cardId }) =>
      run("enrich_card", async () => {
        requireWrite(principal);
        return result(cardOut(await requestEnrichment(ctx, cardId, principal.enrichment ?? null)));
      }),
  );

  server.registerTool(
    "create_deck",
    {
      title: "Create a deck",
      description:
        "Make a new deck. Give it a default language so cards added without one inherit it, and a purpose when it is for a subject or exam rather than a language. Check list_decks first: a deck for this language or lesson may exist. Needs write.",
      inputSchema: DeckInput,
      outputSchema: DeckOut,
      ...writeTool({ idempotent: false }),
    },
    (input) =>
      run("create_deck", async () => {
        requireWrite(principal);
        return result(deckOut(await createDeck(ctx, input)));
      }),
  );

  server.registerTool(
    "update_deck",
    {
      title: "Edit a deck",
      description:
        "Rename a deck, change its description, default language, purpose or review modes, or move it into or out of a series with seriesId. Send only what changes. Needs write.",
      inputSchema: z.object({ deckId: Id }).extend(DeckInput.partial().shape),
      outputSchema: DeckOut,
      ...writeTool({ idempotent: false, overwrites: true }),
    },
    ({ deckId, ...patch }) =>
      run("update_deck", async () => {
        requireWrite(principal);
        return result(deckOut(await updateDeck(ctx, deckId, patch)));
      }),
  );

  server.registerTool(
    "archive_deck",
    {
      title: "Archive a deck",
      description:
        "Hide a deck. Its cards stay and leave the review queue with it; restore_deck brings it back. Needs write.",
      inputSchema: z.object({ deckId: Id }),
      outputSchema: OkOut,
      ...writeTool({ idempotent: false }),
    },
    ({ deckId }) =>
      run("archive_deck", async () => {
        requireWrite(principal);
        await archiveDeck(ctx, deckId);
        return result({ ok: true });
      }),
  );

  server.registerTool(
    "restore_deck",
    {
      title: "Restore a deck",
      description: "Bring an archived deck and its cards back. Needs write.",
      inputSchema: z.object({ deckId: Id }),
      outputSchema: OkOut,
      ...writeTool({ idempotent: false }),
    },
    ({ deckId }) =>
      run("restore_deck", async () => {
        requireWrite(principal);
        await restoreDeck(ctx, deckId);
        return result({ ok: true });
      }),
  );

  server.registerTool(
    "list_series",
    {
      title: "List series",
      description:
        "The learner's series in order, each with its decks in order and their card and due counts.",
      inputSchema: z.object({}),
      outputSchema: SeriesListOut,
      ...readTool,
    },
    () =>
      run("list_series", async () => result({ series: (await listSeries(ctx)).map(seriesOut) })),
  );

  server.registerTool(
    "create_series",
    {
      title: "Create a series",
      description:
        "Make a series, last in the learner's order, and optionally move their decks into it in the order given. Check list_series first: one may exist. Needs write.",
      inputSchema: SeriesInput,
      outputSchema: SeriesItemOut,
      ...writeTool({ idempotent: false }),
    },
    (input) =>
      run("create_series", async () => {
        requireWrite(principal);
        return result(seriesOut(await createSeries(ctx, input)));
      }),
  );

  server.registerTool(
    "update_series",
    {
      title: "Edit a series",
      description:
        "Rename a series, or set every deck it holds in order. A deck listed from elsewhere moves in; one left out goes back to the learner's other decks. Sending the same list again changes nothing. Needs write.",
      inputSchema: z.object({
        seriesId: Id,
        name: SeriesInput.shape.name.optional(),
        deckIds: SeriesDecksInput.shape.deckIds.optional(),
      }),
      outputSchema: SeriesItemOut,
      ...writeTool({ idempotent: true, overwrites: true }),
    },
    ({ seriesId, name, deckIds }) =>
      run("update_series", async () => {
        requireWrite(principal);
        if (name === undefined && deckIds === undefined) {
          throw new ServiceError("invalid", "Send a name, deckIds, or both.");
        }
        // Decks first: they are the part that can be refused, so a refusal never leaves a rename behind.
        if (deckIds) await setSeriesDecks(ctx, seriesId, { deckIds });
        const updated =
          name !== undefined
            ? await renameSeries(ctx, seriesId, name)
            : await getSeries(ctx, seriesId);
        return result(seriesOut(updated));
      }),
  );

  server.registerTool(
    "reorder_series",
    {
      title: "Reorder series",
      description:
        "Put the learner's active series in a new order. List every one of them once; a list that no longer matches fails, so call list_series again. Needs write.",
      inputSchema: SeriesOrderInput,
      outputSchema: SeriesListOut,
      ...writeTool({ idempotent: true }),
    },
    (input) =>
      run("reorder_series", async () => {
        requireWrite(principal);
        return result({ series: (await reorderSeries(ctx, input)).map(seriesOut) });
      }),
  );

  server.registerTool(
    "delete_series",
    {
      title: "Delete a series",
      description:
        'Delete a series. It is gone for good, so ask the learner first, and ask which they want for its decks: with decks "archive" they are archived with it, and with "keep" they stay in Library without a series. Either way the decks and their cards survive. Needs write.',
      inputSchema: z.object({ seriesId: Id }).extend(SeriesDeleteInput.shape),
      outputSchema: OkOut,
      ...writeTool({ idempotent: true, overwrites: true }),
    },
    ({ seriesId, decks }) =>
      run("delete_series", async () => {
        requireWrite(principal);
        await deleteSeries(ctx, seriesId, { decks });
        return result({ ok: true });
      }),
  );

  server.registerTool(
    "list_sections",
    {
      title: "List a deck's sections",
      description:
        "A deck's sections in order, each with its card count and the learner's standing: open, ready or locked, with Known and not-started counts. progress names the section the learner is on and the next one. Set archived to true for archived sections.",
      inputSchema: z.object({
        deckId: Id,
        archived: z.boolean().optional().describe("Archived sections instead of active ones"),
      }),
      outputSchema: SectionListOut,
      ...readTool,
    },
    ({ deckId, archived }) =>
      run("list_sections", async () =>
        sectionsResult(await listSections(ctx, deckId, { archived })),
      ),
  );

  server.registerTool(
    "create_section",
    {
      title: "Create a section",
      description:
        "Make a section, last in the deck, and optionally move cards of the deck into it. Check list_sections first: it may exist. Only the deck's owner can. Needs write.",
      inputSchema: z.object({ deckId: Id }).extend(SectionInput.shape),
      outputSchema: SectionItemOut,
      ...writeTool({ idempotent: false }),
    },
    ({ deckId, ...input }) =>
      run("create_section", async () => {
        requireWrite(principal);
        return result(sectionOut(await createSection(ctx, deckId, input)));
      }),
  );

  server.registerTool(
    "rename_section",
    {
      title: "Rename a section",
      description: "Give a section a new name. Needs write.",
      inputSchema: z.object({ sectionId: Id, name: SectionInput.shape.name }),
      outputSchema: SectionItemOut,
      ...writeTool({ idempotent: true, overwrites: true }),
    },
    ({ sectionId, name }) =>
      run("rename_section", async () => {
        requireWrite(principal);
        return result(sectionOut(await renameSection(ctx, sectionId, name)));
      }),
  );

  server.registerTool(
    "reorder_sections",
    {
      title: "Reorder a deck's sections",
      description:
        "Put a deck's active sections in a new order. List every one once; a list that no longer matches fails, so call list_sections again. Reordering never locks a section a learner opened. Needs write.",
      inputSchema: z.object({ deckId: Id }).extend(SectionOrderInput.shape),
      outputSchema: SectionListOut,
      ...writeTool({ idempotent: true }),
    },
    ({ deckId, sectionIds }) =>
      run("reorder_sections", async () => {
        requireWrite(principal);
        return sectionsResult(await reorderSections(ctx, deckId, { sectionIds }));
      }),
  );

  server.registerTool(
    "list_deck_tags",
    {
      title: "List a deck's tags",
      description:
        "The tags on a deck's active cards, with how many carry each, and the tags archived from it. Only the deck's owner can. To put tags on cards, send update_cards with each card's tags.",
      inputSchema: z.object({ deckId: Id }),
      outputSchema: DeckTagsOut,
      ...readTool,
    },
    ({ deckId }) => run("list_deck_tags", async () => result(await listDeckTags(ctx, deckId))),
  );

  server.registerTool(
    "rename_tag",
    {
      title: "Rename or merge a deck's tag",
      description:
        "Rename a tag on one deck's cards; other decks keep it. A name the learner already uses merges the two. A change of case alone respells the tag in every deck. Needs write.",
      inputSchema: z.object({ deckId: Id }).extend(DeckTagRename.shape),
      outputSchema: DeckTagsOut,
      ...writeTool({ idempotent: false, overwrites: true }),
    },
    ({ deckId, from, to }) =>
      run("rename_tag", async () => {
        requireWrite(principal);
        return result(await renameDeckTag(ctx, deckId, { from, to }));
      }),
  );

  server.registerTool(
    "archive_tag",
    {
      title: "Archive a deck's tag",
      description:
        "Take a tag off every card of one deck; other decks keep it. restore_tag puts it back on the same cards. Needs write.",
      inputSchema: z.object({ deckId: Id }).extend(DeckTagRef.shape),
      outputSchema: DeckTagsOut,
      ...writeTool({ idempotent: false }),
    },
    ({ deckId, name }) =>
      run("archive_tag", async () => {
        requireWrite(principal);
        return result(await archiveDeckTag(ctx, deckId, { name }));
      }),
  );

  server.registerTool(
    "restore_tag",
    {
      title: "Restore a deck's archived tag",
      description:
        "Put an archived tag back on the cards of the deck it came off, in its place. A card that has twenty tags since stays without it. Needs write.",
      inputSchema: z.object({ deckId: Id }).extend(DeckTagRef.shape),
      outputSchema: DeckTagsOut,
      ...writeTool({ idempotent: false }),
    },
    ({ deckId, name }) =>
      run("restore_tag", async () => {
        requireWrite(principal);
        return result(await restoreDeckTag(ctx, deckId, { name }));
      }),
  );

  server.registerTool(
    "move_cards_to_section",
    {
      title: "Move cards to a section",
      description:
        "Put up to 500 cards of one deck in a section, or take them out of theirs with sectionId null. Schedules and history stay. Sending the same move again changes nothing. Needs write.",
      inputSchema: z.object({ deckId: Id }).extend(CardSectionInput.shape),
      outputSchema: SectionListOut,
      ...writeTool({ idempotent: true }),
    },
    ({ deckId, cardIds, sectionId }) =>
      run("move_cards_to_section", async () => {
        requireWrite(principal);
        return sectionsResult(await setCardsSection(ctx, deckId, { cardIds, sectionId }));
      }),
  );

  server.registerTool(
    "archive_section",
    {
      title: "Archive a section",
      description:
        'Hide a section. With cards "archive" its cards leave the deck and review with it; with "keep" they stay in the deck, without a section. Ask the learner which they want. restore_section undoes either. Needs write.',
      inputSchema: z.object({ sectionId: Id }).extend(SectionArchiveInput.shape),
      outputSchema: OkOut,
      ...writeTool({ idempotent: true }),
    },
    ({ sectionId, cards }) =>
      run("archive_section", async () => {
        requireWrite(principal);
        await archiveSection(ctx, sectionId, { cards });
        return result({ ok: true });
      }),
  );

  server.registerTool(
    "restore_section",
    {
      title: "Restore a section",
      description:
        "Bring an archived section back with the cards archived alongside it. Find archived sections with list_sections and archived set to true. Needs write.",
      inputSchema: z.object({ sectionId: Id }),
      outputSchema: OkOut,
      ...writeTool({ idempotent: true }),
    },
    ({ sectionId }) =>
      run("restore_section", async () => {
        requireWrite(principal);
        await restoreSection(ctx, sectionId);
        return result({ ok: true });
      }),
  );

  const setsPicture = writeTool({ idempotent: false, overwrites: true, openWorld: true });
  server.registerTool(
    "set_card_image",
    {
      title: "Set a card's picture",
      description:
        "Give a card its one picture, replacing any it has, or with role hint give its hint a picture, a memory scene shown when the learner peeks at the hint. Send exactly one of file, a picture from this conversation; url, a public http or https link; or data, base64 bytes. Lymi stores a private, normalized copy and never shows the link. JPEG, PNG, WebP and still GIF up to 10 MB; SVG and animation are refused. Pass the card's imageVersion as version so a newer change is not overwritten. A card picture's description that contains the term or meaning is refused with description_reveals_answer and the text it matched; a hint picture's may name the meaning. Needs write.",
      inputSchema: z.object({
        cardId: Id,
        role: PictureRoleInput,
        file: ConversationFile.optional(),
        url: CardImageImportInput.shape.url.optional(),
        data: z
          .base64()
          .max(Math.ceil((IMAGE_LIMITS.maxBytes * 4) / 3) + 4)
          .optional()
          .describe("The picture's bytes, base64"),
        description: ImageDescription.optional().describe(
          "What the picture shows. For the card's picture, never naming the term or meaning",
        ),
        version: CardImagePatch.shape.version,
      }),
      outputSchema: CardOut,
      ...setsPicture,
      _meta: { ...setsPicture._meta, ...FILE_INPUT_META },
    },
    ({ cardId, role, file, url, data, description, version }) =>
      run("set_card_image", async () => {
        requireWrite(principal);
        const images = imagesOf(principal);
        const fields = { description, version };
        const sent = [file, url, data].filter((source) => source !== undefined);
        if (sent.length !== 1) {
          throw new ServiceError("invalid", "Send exactly one of file, url or data.");
        }
        const card = file
          ? await importCardImageFile(
              ctx,
              cardId,
              { downloadUrl: file.download_url, ...fields },
              images,
              role,
            )
          : url
            ? await importCardImage(ctx, cardId, { url, ...fields }, images, role)
            : await uploadCardImage(
                ctx,
                cardId,
                Uint8Array.from(atob(data as string), (c) => c.charCodeAt(0)),
                fields,
                images,
                role,
              );
        return result(cardOut(card));
      }),
  );

  server.registerTool(
    "describe_card_image",
    {
      title: "Describe a card's picture",
      description:
        "Change what the card's picture description says, or with role hint its hint picture's. Null removes it, which pauses picture review for the card's picture. A card picture's description that contains the term or meaning is refused with description_reveals_answer. Needs write.",
      inputSchema: z.object({ cardId: Id, role: PictureRoleInput }).extend(CardImagePatch.shape),
      outputSchema: CardOut,
      ...writeTool({ idempotent: false, overwrites: true }),
    },
    ({ cardId, role, ...patch }) =>
      run("describe_card_image", async () => {
        requireWrite(principal);
        return result(cardOut(await describeCardImage(ctx, cardId, patch, role)));
      }),
  );

  server.registerTool(
    "archive_card_image",
    {
      title: "Archive a card's picture",
      description:
        "Hide the card's picture, or with role hint its hint picture. Hiding the card's picture pauses picture review with its schedule intact; restore_card_image brings both back. Needs write.",
      inputSchema: z.object({
        cardId: Id,
        role: PictureRoleInput,
        version: CardImagePatch.shape.version,
      }),
      outputSchema: CardOut,
      ...writeTool({ idempotent: false }),
    },
    ({ cardId, role, version }) =>
      run("archive_card_image", async () => {
        requireWrite(principal);
        return result(cardOut(await archiveCardImage(ctx, cardId, { version }, role)));
      }),
  );

  server.registerTool(
    "restore_card_image",
    {
      title: "Restore a card's picture",
      description:
        "Bring back the picture archived last, and picture review with it, or with role hint the hint picture archived last. Needs write.",
      inputSchema: z.object({
        cardId: Id,
        role: PictureRoleInput,
        version: CardImagePatch.shape.version,
      }),
      outputSchema: CardOut,
      ...writeTool({ idempotent: false }),
    },
    ({ cardId, role, version }) =>
      run("restore_card_image", async () => {
        requireWrite(principal);
        return result(cardOut(await restoreCardImage(ctx, cardId, { version }, role)));
      }),
  );

  server.registerTool(
    "get_settings",
    {
      title: "Get settings",
      description:
        "The learner's settings: the language meanings are written in, the daily goal in recall attempts, where every accepted grade counts, Forgot and repeated cards included, and the recall level each grade schedules for.",
      inputSchema: z.object({}),
      outputSchema: SettingsOut,
      ...readTool,
    },
    () =>
      run("get_settings", async () => {
        const [settings, reviewsUntil] = await Promise.all([
          getSettings(ctx),
          reviewsUntilTuned(ctx.db, ctx.userId),
        ]);
        return result(settingsOut(settings, reviewsUntil));
      }),
  );

  server.registerTool(
    "update_settings",
    {
      title: "Change settings",
      description:
        "Change the app language, which also sets the language meanings are written in; the recall level: 0.85 for fewer reviews, 0.9 for the standard schedule, 0.95 to remember more; or whether scheduling is fitted to the learner's own grades. Cards already written are not translated; a new recall level reaches each card at its next grade, and neither scheduling change moves a due date at once. Needs write.",
      // The daily goal is the learner's own: a write grant covers cards, not how much they study.
      inputSchema: SettingsPatch.pick({
        appLanguage: true,
        recallLevel: true,
        tunedSchedule: true,
      }),
      outputSchema: SettingsOut,
      ...writeTool({ idempotent: true }),
    },
    (patch) =>
      run("update_settings", async () => {
        requireWrite(principal);
        const settings = await updateSettings(ctx, patch);
        return result(settingsOut(settings, await reviewsUntilTuned(ctx.db, ctx.userId)));
      }),
  );

  server.registerTool(
    "get_insights",
    {
      title: "Get insights",
      description:
        "How the learning is going: recall rate, days reviewed, cards by stage, the next seven days of due cards, and the cards that keep coming back. Days are bucketed in the timezone you pass.",
      inputSchema: z.object({
        period: z
          .union([z.literal(30), z.literal(90), z.literal(0)])
          .optional()
          .describe("Days the recall figure covers: 30, 90, or 0 for everything. 30 by default."),
        timezone: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe("IANA timezone such as Europe/Tallinn. UTC by default."),
      }),
      // Rebuilt without its OpenAPI id: a schema whose JSON form is a $ref makes the SDK
      // wrap the result in { result }, and the assistant would read one level too deep.
      outputSchema: z.object(InsightsOut.shape),
      ...withView(readTool, "insights"),
    },
    ({ period, timezone }) =>
      run("get_insights", async () => result(await insights(ctx, { period, zone: timezone }))),
  );

  server.registerTool(
    "get_streak",
    {
      title: "Get the streak",
      description:
        "Today's attempts against the daily goal, days in a row whose goal was satisfied, the longest run, how many days had a review, the rest days that kept a run through one short day a week, every day with an attempt, and the learner's planned, running and past breaks, whose days keep the run without growing it. Only the learner plans or ends a break, in the app. Days follow the learner's review timezone.",
      inputSchema: z.object({
        timezone: z
          .string()
          .min(1)
          .max(64)
          .optional()
          .describe(
            "IANA timezone such as Europe/Tallinn, used only until the learner's own review timezone is known.",
          ),
      }),
      outputSchema: z.object(StreakOut.shape),
      ...withView(readTool, "streak"),
    },
    ({ timezone }) => run("get_streak", async () => result(await streak(ctx, { zone: timezone }))),
  );

  registerHostExtensions(server, ctx, {
    run,
    result,
    requireWrite: () => requireWrite(principal),
    readMeta: readTool._meta,
    writeMeta: writeTool({ idempotent: true })._meta,
    viewUri: (view) => viewUri(view, views.locale),
    cardOut,
    deckPreview: (cards) => cards.slice(0, DECK_PREVIEW_LIMIT).map(cardPreview),
  });

  withSecuritySchemes(server);
  return server;
}

type ListedTool = { _meta?: { securitySchemes?: unknown } };
type RequestHandler = (request: unknown, ctx: unknown) => Promise<{ tools: ListedTool[] }>;

/**
 * The SDK builds each listed tool from a fixed set of fields and has no hook for the Apps SDK's
 * top-level `securitySchemes`, so the `tools/list` handler is wrapped to copy it out of `_meta`.
 */
function withSecuritySchemes(server: McpServer): void {
  const handlers = (server.server as unknown as { _requestHandlers: Map<string, RequestHandler> })
    ._requestHandlers;
  const list = handlers.get("tools/list");
  if (!list) throw new Error("The MCP SDK no longer registers tools/list where Lymi expects it");
  handlers.set("tools/list", async (request, ctx) => {
    const listed = await list(request, ctx);
    return {
      ...listed,
      tools: listed.tools.map((tool) => ({
        ...tool,
        securitySchemes: tool._meta?.securitySchemes,
      })),
    };
  });
}

/** `_meta.securitySchemes` is the Apps SDK's mirror of the top-level field `withSecuritySchemes` adds. */
const readTool = {
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
  _meta: { securitySchemes: [{ type: "oauth2", scopes: ["read"] }] },
};

/**
 * Destructive means there is no way back: an edit that replaces text, or a delete. Archive stays
 * non-destructive because Restore undoes it. A tool is idempotent only when repeating it adds
 * nothing to Activity.
 */
function writeTool({
  idempotent,
  overwrites = false,
  openWorld = false,
}: {
  idempotent: boolean;
  overwrites?: boolean;
  openWorld?: boolean;
}) {
  return {
    annotations: {
      readOnlyHint: false,
      destructiveHint: overwrites,
      idempotentHint: idempotent,
      openWorldHint: openWorld,
    },
    _meta: { securitySchemes: [{ type: "oauth2", scopes: ["write"] }] },
  };
}

class ReadOnlyConnection extends Error {}

/** The learner may have unticked write on the consent screen. */
function requireWrite(principal: McpPrincipal): void {
  if (principal.scope !== "write") throw new ReadOnlyConnection();
}

function imagesOf(principal: McpPrincipal): CardImageStorage {
  if (!principal.images) throw new ServiceError("unavailable", "Pictures are not configured");
  return principal.images;
}

/** A ServiceError speaks to the assistant; any other error may carry SQL and learner data. */
async function runTool(
  tool: string,
  fn: () => Promise<CallToolResult>,
  principal: McpPrincipal,
): Promise<CallToolResult> {
  const started = performance.now();
  let outcome: "success" | "error" = "error";
  try {
    const result = await fn();
    outcome = result.isError ? "error" : "success";
    return result;
  } catch (err) {
    if (err instanceof ReadOnlyConnection) return readOnlyFailure(principal);
    if (err instanceof ServiceError) {
      return failure(err.reason ? `${err.reason}: ${err.message}` : err.message);
    }
    log.error("mcp_tool_failed", { tool, error: err });
    await principal.reportError?.(err, tool).catch(logFailure("mcp_error_report_failed", { tool }));
    return failure("Lymi could not finish this just now. Try again in a moment.");
  } finally {
    track(principal.ctx.analytics, {
      name: "mcp_tool",
      tool,
      outcome,
      duration_ms: Math.min(3_600_000, Math.max(0, performance.now() - started)),
      ...(principal.assistant && { assistant: principal.assistant }),
    });
  }
}

/** ChatGPT treats `mcp/www_authenticate` on a tool error as a step-up challenge. */
function readOnlyFailure(principal: McpPrincipal): CallToolResult {
  const message =
    "This connection can only read. Ask the learner to reconnect and leave write ticked on the consent screen.";
  const challenge = [
    `resource_metadata="${principal.resourceMetadataUrl}"`,
    `error="insufficient_scope"`,
    `scope="read write offline_access"`,
    `error_description="${message}"`,
  ].join(", ");
  return {
    isError: true,
    content: [{ type: "text", text: message }],
    _meta: { "mcp/www_authenticate": [`Bearer ${challenge}`] },
  };
}

function result(structured: Record<string, unknown>): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(structured, null, 2) }],
    structuredContent: structured,
  };
}

function failure(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

// Output carries the learner's text and the ids a follow-up call needs, not bookkeeping.

const Timestamp = z.iso.datetime();

const PictureOut = z.object({
  id: z.string(),
  url: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  description: z.string().nullable(),
  source: z.enum(["upload", "url"]),
});

const CardOut = z.object({
  id: z.string(),
  deckId: z.string(),
  term: z.string(),
  meaning: z.string().nullable(),
  pronunciation: z.string().nullable(),
  example: z.string().nullable(),
  exampleTranslation: z
    .string()
    .nullable()
    .describe("The example in the learner's meaning language, shown after the answer"),
  exampleTranslationStale: z
    .boolean()
    .describe("True when the translation was written for an earlier example"),
  notes: z.string().nullable().describe("Markdown source in the notes subset"),
  hint: z
    .string()
    .nullable()
    .describe(
      "A short phrase that leads back to the answer without giving any of it away. Review shows it under the cue.",
    ),
  language: z.string().nullable(),
  tags: z.array(z.string()),
  source: z.string().nullable(),
  sectionId: z.string().nullable().describe("The card's section in its deck"),
  directions: Directions.nullable(),
  reviewModes: z
    .array(ReviewMode)
    .nullable()
    .describe("Overrides the deck's review modes when set"),
  image: PictureOut.nullable(),
  hintImage: PictureOut.nullable().describe(
    "The hint's picture, a memory scene review shows with the hint when the learner peeks",
  ),
  imageVersion: z
    .string()
    .nullable()
    .describe("Changes with every picture write, the hint's included"),
  meaningSource: FieldSource.nullable(),
  exampleSource: FieldSource.nullable(),
  exampleTranslationSource: FieldSource.nullable(),
  pronunciationSource: FieldSource.nullable(),
  notesSource: FieldSource.nullable(),
  hintSource: FieldSource.nullable(),
  enrichmentStatus: EnrichmentStatus.nullable().describe(
    "Set while Lymi is filling the card's empty fields, and null once it settles",
  ),
  archivedAt: Timestamp.nullable(),
  createdAt: Timestamp,
});
type CardOut = z.infer<typeof CardOut>;

function statsOut(stats: CardReviewStats): CardReviewStatsOut {
  const record = (r: ReviewRecord) => ({
    reviewCount: r.reviewCount,
    lapses: r.lapses,
    lastRating: r.lastRating,
    lastReviewedAt: r.lastReviewedAt ? r.lastReviewedAt.toISOString() : null,
    dueAt: r.dueAt ? r.dueAt.toISOString() : null,
    slipping: r.slipping,
  });
  return { ...record(stats), modes: stats.modes.map((m) => ({ mode: m.mode, ...record(m) })) };
}

function pictureOut(image: CardImageView): z.infer<typeof PictureOut> {
  return {
    id: image.id,
    url: image.url,
    width: image.width,
    height: image.height,
    description: image.description,
    source: image.source,
  };
}

function cardOut(card: CardView): CardOut {
  return {
    id: card.id,
    deckId: card.deckId,
    term: card.term,
    meaning: card.meaning,
    pronunciation: card.pronunciation,
    example: card.example,
    exampleTranslation: card.exampleTranslation,
    exampleTranslationStale: card.exampleTranslationStale,
    notes: card.notes,
    hint: card.hint,
    language: card.language,
    tags: card.tags,
    source: card.source,
    sectionId: card.sectionId,
    directions: card.directions,
    reviewModes: card.reviewModes,
    image: card.image && pictureOut(card.image),
    hintImage: card.hintImage && pictureOut(card.hintImage),
    imageVersion: card.imageVersion,
    meaningSource: card.meaningSource,
    exampleSource: card.exampleSource,
    exampleTranslationSource: card.exampleTranslationSource,
    pronunciationSource: card.pronunciationSource,
    notesSource: card.notesSource,
    hintSource: card.hintSource,
    enrichmentStatus: card.enrichmentStatus,
    archivedAt: card.archivedAt ? card.archivedAt.toISOString() : null,
    createdAt: card.createdAt.toISOString(),
  };
}

const DeckOut = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  defaultLanguage: z.string().nullable(),
  directions: Directions,
  reviewModes: z.array(ReviewMode),
  seriesId: z.string().nullable().describe("The learner's series the deck is in"),
  sectionProgression: z
    .enum(["automatic", "manual", "open"])
    .describe("How learners' sections open: automatic, manual (the learner starts each), or open"),
  archivedAt: Timestamp.nullable(),
  createdAt: Timestamp,
});
type DeckOut = z.infer<typeof DeckOut>;

function deckOut(deck: Awaited<ReturnType<typeof getDeck>>): DeckOut {
  return {
    id: deck.id,
    name: deck.name,
    description: deck.description,
    defaultLanguage: deck.defaultLanguage,
    directions: deck.directions,
    reviewModes: deck.reviewModes,
    seriesId: deck.seriesId,
    sectionProgression: deck.sectionProgression,
    archivedAt: deck.archivedAt ? deck.archivedAt.toISOString() : null,
    createdAt: deck.createdAt.toISOString(),
  };
}

const SettingsOut = z.object({
  appLanguage: AppLanguage.nullable().describe(
    "The language of the interface and reminders. Null until the learner has chosen.",
  ),
  meaningLanguage: z
    .string()
    .describe("The language meanings are written in. Follows the app language."),
  dailyGoal: z
    .number()
    .int()
    .describe("Recall attempts that satisfy a day's streak goal. Only the learner changes it."),
  recallLevel: z
    .number()
    .describe(
      "The chance of recalling a card when it comes up that each grade schedules for: 0.85 (fewer reviews), 0.9 (the standard schedule) or 0.95 (remember more).",
    ),
  tunedSchedule: z
    .boolean()
    .describe(
      "Whether reviews are scheduled with weights fitted to the learner's own grades, adopted only when a fit predicts their recall better than the weights in use. False schedules with the standard weights.",
    ),
  reviewsUntilTuned: z
    .number()
    .int()
    .min(0)
    .describe(
      "About how many more reviews before the schedule can first be fitted to the learner. 0 once fitted weights are adopted or enough grades exist.",
    ),
});

function settingsOut(settings: Awaited<ReturnType<typeof getSettings>>, reviewsUntil: number) {
  return {
    appLanguage: settings.appLanguage,
    meaningLanguage: settings.meaningLanguage,
    dailyGoal: settings.dailyGoal,
    recallLevel: settings.recallLevel,
    tunedSchedule: settings.tunedSchedule,
    reviewsUntilTuned: reviewsUntil,
  };
}

const DeckSummaryOut = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  defaultLanguage: z.string().nullable(),
  directions: Directions,
  reviewModes: z.array(ReviewMode),
  seriesId: z.string().nullable().describe("The learner's series the deck is in"),
  total: z.number().int(),
  due: z.number().int(),
  archivedAt: z
    .string()
    .nullable()
    .optional()
    .describe("When the deck was archived. Only on archived decks."),
});

function deckSummary(deck: Awaited<ReturnType<typeof listDecks>>[number]) {
  return {
    id: deck.id,
    name: deck.name,
    description: deck.description,
    defaultLanguage: deck.defaultLanguage,
    directions: deck.directions,
    reviewModes: deck.reviewModes,
    seriesId: deck.seriesId,
    total: deck.total,
    due: deck.due,
    ...(deck.archivedAt ? { archivedAt: deck.archivedAt.toISOString() } : {}),
  };
}

const DecksOut = z.object({
  meaningLanguage: z.string().describe("The language meanings are written in"),
  decks: z.array(DeckSummaryOut),
  languages: z
    .record(z.string(), LanguageOut)
    .describe(
      "How cards are written in each deck language that has a format of its own, keyed by the deck's defaultLanguage. A deck language missing here holds IPA or a plain respelling, with plain examples.",
    ),
});

/** The format of each deck language that has one, keyed by the tag as the deck holds it. */
function deckLanguages(decks: readonly { defaultLanguage: string | null }[]) {
  return Object.fromEntries(
    decks.flatMap(({ defaultLanguage }) => {
      const format = languageFormat(defaultLanguage);
      return defaultLanguage && format ? [[defaultLanguage, format]] : [];
    }),
  );
}

const DeckSummaryResultOut = z.object({
  deck: DeckOut,
  total: z.number().int().describe("Active cards in the deck"),
  due: z.number().int().describe("Cards in the deck due now"),
  stages: z
    .object({ new: z.number().int(), learning: z.number().int(), known: z.number().int() })
    .describe("Active cards by stage: a card is known only once every way it is asked is"),
  newest: z
    .array(z.object({ id: z.string(), term: z.string(), meaning: z.string().nullable() }))
    .describe(`The ${DECK_PREVIEW_LIMIT} newest active cards; search_cards has the rest`),
});

function cardPreview(card: CardView) {
  return { id: card.id, term: card.term, meaning: card.meaning };
}

const SearchOut = z.object({
  cards: z.array(CardOut.extend({ deckName: z.string(), stats: CardReviewStatsOut.optional() })),
  ...CardSearchPaging,
});

const DueOut = z.object({
  dueNow: z.number().int(),
  total: z.number().int(),
  decks: z.array(
    z.object({ id: z.string(), name: z.string(), due: z.number().int(), total: z.number().int() }),
  ),
  series: z.array(
    z.object({ id: z.string(), name: z.string(), due: z.number().int(), total: z.number().int() }),
  ),
  rounds: z.object(RoundsOut.shape),
});

/** A card write reduced to its id and status, when a call asks for a terse response. */
const TerseOut = z.object(TerseCardOutcomeOut.shape);

/** Why one card in a bulk write was left alone. */
const WriteErrorOut = z.object({
  id: z.string(),
  status: z.literal("error"),
  code: TerseCardOutcomeOut.shape.code
    .unwrap()
    .describe("unavailable: saving failed, nothing on the card changed, and it can be sent again"),
  error: z.string(),
});

const AddCardsOut = z.object({
  added: z.number().int(),
  skipped: z.number().int(),
  results: z.array(
    z.union([
      z.object({
        id: z.string(),
        status: z.literal("added"),
        card: CardOut,
        normalized: TerseCardOutcomeOut.shape.normalized,
      }),
      z.object({
        id: z.string().describe("The existing card"),
        status: z.literal("skipped"),
        term: z.string(),
        existing: CardOut.extend({ deckName: z.string() }),
      }),
      TerseOut,
    ]),
  ),
});

const UpdateCardsOut = z.object({
  updated: z.number().int(),
  failed: z.number().int(),
  results: z.array(
    z.union([
      z.object({
        id: z.string(),
        status: z.literal("updated"),
        card: CardOut,
        normalized: TerseCardOutcomeOut.shape.normalized,
      }),
      WriteErrorOut,
      TerseOut,
    ]),
  ),
});

const ArchiveCardsOut = z.object({
  archived: z.number().int(),
  failed: z.number().int(),
  results: z.array(
    z.union([z.object({ id: z.string(), status: z.literal("archived") }), WriteErrorOut]),
  ),
});

const RestoreCardsOut = z.object({
  restored: z.number().int(),
  failed: z.number().int(),
  results: z.array(
    z.union([z.object({ id: z.string(), status: z.literal("restored") }), WriteErrorOut]),
  ),
});

/** The views read these results (shared/mcp-app.ts); a field the server drops fails the build here. */
type Fits<T extends U, U> = T;
export type _ViewContract = [
  Fits<CardOut, ViewCard>,
  Fits<z.infer<typeof DeckSummaryResultOut>, ViewDeckResult>,
  Fits<z.infer<typeof DueOut>, ViewDueResult>,
];

const OkOut = z.object({ ok: z.literal(true) });

const SeriesItemOut = z.object({
  id: z.string(),
  name: z.string(),
  deckIds: z.array(z.string()).describe("Its decks in order"),
  total: z.number().int(),
  due: z.number().int(),
  createdAt: Timestamp,
});

const SeriesListOut = z.object({ series: z.array(SeriesItemOut) });

const SectionItemOut = z.object({
  id: z.string(),
  deckId: z.string(),
  name: z.string(),
  total: z.number().int(),
  known: z.number().int().describe("Cards the learner knows"),
  notStarted: z.number().int().describe("Cards that have not come up for the learner yet"),
  knownNeeded: z.number().int().describe("Known cards needed before the next section is ready"),
  status: z.enum(["open", "ready", "locked"]).describe("For the learner"),
  archivedCards: z.number().int().describe("Cards restore_section brings back with it"),
  archivedAt: Timestamp.nullable(),
  createdAt: Timestamp,
});

const SectionListOut = z.object({
  sections: z.array(SectionItemOut),
  progress: z
    .object({
      currentId: z.string().nullable(),
      nextId: z.string().nullable(),
      ready: z.boolean(),
    })
    .nullable()
    .describe(
      "Where the learner is. Null when the deck has no sections with cards or does not open them in order.",
    ),
});

type SectionList = Awaited<ReturnType<typeof listSections>>;

function sectionOut(section: SectionList["sections"][number]) {
  return {
    id: section.id,
    deckId: section.deckId,
    name: section.name,
    total: section.total,
    known: section.known,
    notStarted: section.notStarted,
    knownNeeded: section.knownNeeded,
    status: section.status,
    archivedCards: section.archivedCards,
    archivedAt: section.archivedAt ? section.archivedAt.toISOString() : null,
    createdAt: section.createdAt.toISOString(),
  };
}

function sectionsResult(list: SectionList) {
  return result({ sections: list.sections.map(sectionOut), progress: list.progress });
}

function seriesOut(series: Awaited<ReturnType<typeof listSeries>>[number]) {
  return {
    id: series.id,
    name: series.name,
    deckIds: series.deckIds,
    total: series.total,
    due: series.due,
    createdAt: series.createdAt.toISOString(),
  };
}
