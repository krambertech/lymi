import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db";
import type { CardView, getDeck } from "../services";
import { ServiceError } from "../services/context";
import { buildMcpServer, DECK_PREVIEW_LIMIT, type McpPrincipal } from "./server";

vi.mock("../services", async () => {
  const context = await import("../services/context");
  const { terseOutcome } =
    await vi.importActual<typeof import("../services/cards")>("../services/cards");
  return {
    ...context,
    terseOutcome,
    listDecks: vi.fn(),
    getDeck: vi.fn(),
    listDeckCards: vi.fn(),
    deckStages: vi.fn(),
    createDeck: vi.fn(),
    updateDeck: vi.fn(),
    archiveDeck: vi.fn(),
    restoreDeck: vi.fn(),
    listSeries: vi.fn(),
    getSeries: vi.fn(),
    createSeries: vi.fn(),
    renameSeries: vi.fn(),
    setSeriesDecks: vi.fn(),
    reorderSeries: vi.fn(),
    deleteSeries: vi.fn(),
    listSections: vi.fn(),
    createSection: vi.fn(),
    renameSection: vi.fn(),
    reorderSections: vi.fn(),
    setCardsSection: vi.fn(),
    archiveSection: vi.fn(),
    restoreSection: vi.fn(),
    searchCards: vi.fn(),
    showCard: vi.fn(),
    addCards: vi.fn(),
    isPublisher: vi.fn(),
    describeCardImage: vi.fn(),
    importCardImage: vi.fn(),
    importCardImageFile: vi.fn(),
    uploadCardImage: vi.fn(),
    updateCard: vi.fn(),
    updateCards: vi.fn(),
    archiveCard: vi.fn(),
    archiveCards: vi.fn(),
    restoreCard: vi.fn(),
    restoreCards: vi.fn(),
    requestEnrichment: vi.fn(),
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    insights: vi.fn(),
    streak: vi.fn(),
  };
});

vi.mock("../services/scheduler", async (original) => ({
  ...(await original<typeof import("../services/scheduler")>()),
  reviewsUntilTuned: vi.fn(async () => 64),
}));

const services = vi.mocked(await import("../services"));

const now = new Date("2026-09-12T10:00:00.000Z");

const owned = {
  role: "owner" as const,
  owner: { id: "user-1", name: "Kateryna", avatarUrl: null, former: false },
  published: false,
  pronunciationDisplay: "adaptive" as const,
};

const deck: Awaited<ReturnType<typeof getDeck>> = {
  id: "deck-1",
  userId: "user-1",
  name: "Italian",
  description: null,
  meaningLanguage: null,
  defaultLanguage: "it",
  directions: "recognition",
  reviewModes: [{ cue: "term", target: "meaning" }],
  position: 0,
  seriesId: null,
  sectionProgression: "automatic",
  purpose: "language",
  enrichFields: ["meaning", "example"],
  enrichInstructions: null,
  enrichStyle: null,
  archivedAt: null,
  importId: null,
  externalId: null,
  createdAt: now,
  updatedAt: now,
  ...owned,
};

const card: CardView = {
  id: "card-1",
  userId: "user-1",
  deckId: "deck-1",
  term: "sbrigarsi",
  normalizedTerm: "sbrigarsi",
  meaning: "to hurry up",
  pronunciation: null,
  example: null,
  exampleTranslation: null,
  exampleTranslationSource: null,
  exampleTranslationStale: false,
  exampleRecorded: false,
  exampleTranslationStatus: null,
  notes: null,
  hint: null,
  hintSource: null,
  language: "it",
  tags: [],
  source: null,
  sectionId: null,
  directions: null,
  reviewModes: null,
  image: null,
  hintImage: null,
  imageVersion: null,
  importId: null,
  externalId: null,
  meaningSource: "ai",
  exampleSource: null,
  pronunciationSource: null,
  notesSource: null,
  enrichmentStatus: null,
  enrichmentFields: null,
  audioKey: null,
  audioSource: null,
  createdBy: "mcp",
  archivedAt: null,
  createdAt: now,
  updatedAt: now,
  important: false,
};

async function connect(
  scope: McpPrincipal["scope"],
  reportError?: McpPrincipal["reportError"],
  images?: McpPrincipal["images"],
) {
  const principal: McpPrincipal = {
    ctx: { db: {} as Db, userId: "user-1", actor: "mcp" },
    scope,
    reportError,
    images,
    resourceMetadataUrl: "https://my.lymi.app/.well-known/oauth-protected-resource/mcp",
  };
  const server = buildMcpServer(principal);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

describe("Lymi MCP server", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    services.isPublisher.mockResolvedValue(false);
  });

  it("offers the tool set from the plan, each named so a client knows which ones write", async () => {
    const client = await connect("write");
    const { tools } = await client.listTools();
    const byName = new Map(tools.map((t) => [t.name, t]));

    expect([...byName.keys()].sort()).toEqual([
      "add_cards",
      "archive_card",
      "archive_card_image",
      "archive_cards",
      "archive_deck",
      "archive_section",
      "archive_tag",
      "create_deck",
      "create_section",
      "create_series",
      "delete_series",
      "describe_card_image",
      "due_counts",
      "enrich_card",
      "get_card",
      "get_deck",
      "get_insights",
      "get_settings",
      "get_streak",
      "list_deck_tags",
      "list_decks",
      "list_sections",
      "list_series",
      "mention_search",
      "move_cards_to_section",
      "open_lymi",
      "rename_section",
      "rename_tag",
      "reorder_sections",
      "reorder_series",
      "restore_card",
      "restore_card_image",
      "restore_cards",
      "restore_deck",
      "restore_section",
      "restore_tag",
      "search_cards",
      "set_card_image",
      "settings_read",
      "settings_update",
      "update_card",
      "update_cards",
      "update_deck",
      "update_series",
      "update_settings",
    ]);
    expect(byName.get("list_decks")?.annotations?.readOnlyHint).toBe(true);
    expect(byName.get("add_cards")?.annotations?.readOnlyHint).toBe(false);
    // Archive is reversible, so no client should ask for confirmation before it.
    expect(byName.get("archive_card")?.annotations?.destructiveHint).toBe(false);
    // An edit replaces the learner's text with no way back.
    expect(byName.get("update_card")?.annotations?.destructiveHint).toBe(true);
    expect(byName.get("create_deck")?.annotations?.idempotentHint).toBe(false);
    // A repeated add skips every card; a repeated edit or archive writes to Activity again.
    expect(byName.get("add_cards")?.annotations?.idempotentHint).toBe(true);
    expect(byName.get("update_card")?.annotations?.idempotentHint).toBe(false);
    expect(byName.get("archive_card")?.annotations?.idempotentHint).toBe(false);
  });

  it("declares a title, every hint directory review asks for, and the scope each tool needs", async () => {
    const client = await connect("write");
    const { tools } = await client.listTools();

    for (const tool of tools) {
      const { annotations } = tool;
      expect(tool.title, tool.name).toBeTruthy();
      expect(annotations?.title, tool.name).toBe(tool.title);
      expect(tool.outputSchema, tool.name).toBeDefined();
      expect(typeof annotations?.readOnlyHint, tool.name).toBe("boolean");
      expect(typeof annotations?.destructiveHint, tool.name).toBe("boolean");
      expect(annotations?.openWorldHint, tool.name).toBe(tool.name === "set_card_image");
      if (!annotations?.readOnlyHint) {
        expect(typeof annotations?.idempotentHint, tool.name).toBe("boolean");
      }
      const scope = annotations?.readOnlyHint ? "read" : "write";
      expect(tool._meta?.securitySchemes, tool.name).toEqual([{ type: "oauth2", scopes: [scope] }]);
    }
  });

  it("gives every parameter its schema inline, because directory portals do not follow $ref", async () => {
    const client = await connect("write");
    const { tools } = await client.listTools();

    for (const tool of tools) {
      expect(JSON.stringify(tool.inputSchema), tool.name).not.toContain("$ref");
      for (const [name, property] of Object.entries(tool.inputSchema.properties ?? {})) {
        const shape = property as { type?: unknown; anyOf?: unknown };
        expect(shape.type ?? shape.anyOf, `${tool.name}.${name}`).toBeDefined();
      }
    }
    const createDeck = tools.find((t) => t.name === "create_deck");
    expect(createDeck?.inputSchema.properties?.sectionProgression).toMatchObject({
      type: "string",
      enum: ["automatic", "manual", "open"],
    });
  });

  it("never offers the daily goal as something an assistant can change", async () => {
    const client = await connect("write");
    const { tools } = await client.listTools();
    const update = tools.find((t) => t.name === "update_settings");

    expect(Object.keys(update?.inputSchema.properties ?? {})).toEqual([
      "appLanguage",
      "recallLevel",
      "tunedSchedule",
    ]);
  });

  it("reads and sets the recall level, one of the three", async () => {
    const stored = {
      userId: "user-1",
      appLanguage: null,
      meaningLanguage: "en",
      dailyGoal: 25,
      recallLevel: 0.95,
      tunedSchedule: true,
    };
    services.getSettings.mockResolvedValue(stored as never);
    services.updateSettings.mockResolvedValue(stored as never);
    const client = await connect("write");

    const read = await client.callTool({ name: "get_settings", arguments: {} });
    expect(read.structuredContent).toMatchObject({
      recallLevel: 0.95,
      tunedSchedule: true,
      reviewsUntilTuned: 64,
    });
    const set = await client.callTool({
      name: "update_settings",
      arguments: { recallLevel: 0.95 },
    });
    expect(set.isError).toBeFalsy();
    expect(services.updateSettings).toHaveBeenCalledWith(expect.anything(), { recallLevel: 0.95 });
    const refused = await client.callTool({
      name: "update_settings",
      arguments: { recallLevel: 0.8 },
    });
    expect(refused.isError).toBe(true);
    expect(services.updateSettings).toHaveBeenCalledTimes(1);
  });

  it("lists decks with the learner's meaning language, so an assistant knows what to write", async () => {
    services.listDecks.mockResolvedValue([
      {
        id: deck.id,
        name: deck.name,
        description: null,
        meaningLanguage: null,
        defaultLanguage: "it",
        directions: "recognition",
        reviewModes: [{ cue: "term", target: "meaning" }],
        position: 0,
        seriesId: "series-1",
        sectionProgression: "automatic",
        purpose: "language",
        enrichFields: ["meaning", "example"],
        enrichInstructions: null,
        enrichStyle: null,
        total: 12,
        due: 3,
        archivedAt: null,
        ...owned,
      },
    ]);
    services.getSettings.mockResolvedValue({
      userId: "user-1",
      appLanguage: "uk",
      meaningLanguage: "uk",
      dailyGoal: 50,
      analyticsConsent: null,
      analyticsConsentUpdatedAt: null,
      aiConsent: null,
      aiConsentUpdatedAt: null,
      sessionReplay: null,
      learningEmails: null,
      tunedSchedule: true,
      dailyGoalChosenAt: null,
      recallLevel: 0.9,
      recallLevelChosenAt: null,
      reviewTimezone: null,
      reviewTimezoneMode: "automatic",
      reviewTimezoneUpdatedAt: null,
      onboardedAt: null,
      learningKind: null,
      learningLanguage: null,
      createdAt: now,
      updatedAt: now,
    });
    const client = await connect("read");

    const res = await client.callTool({ name: "list_decks", arguments: {} });

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({
      meaningLanguage: "uk",
      decks: [
        {
          id: "deck-1",
          name: "Italian",
          description: null,
          defaultLanguage: "it",
          directions: "recognition",
          reviewModes: [{ cue: "term", target: "meaning" }],
          seriesId: "series-1",
          total: 12,
          due: 3,
        },
      ],
      languages: {},
    });
    expect(services.listDecks).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "user-1", actor: "mcp" }),
      { archived: undefined },
    );
  });

  it("says how each deck language with a format of its own writes a card", async () => {
    const summary = (id: string, defaultLanguage: string | null) => ({
      id,
      name: id,
      description: null,
      meaningLanguage: null,
      defaultLanguage,
      directions: "recognition" as const,
      reviewModes: [{ cue: "term" as const, target: "meaning" as const }],
      position: 0,
      seriesId: null,
      sectionProgression: "automatic" as const,
      purpose: "language" as const,
      enrichFields: ["meaning" as const],
      enrichInstructions: null,
      enrichStyle: null,
      total: 0,
      due: 0,
      archivedAt: null,
      ...owned,
    });
    services.listDecks.mockResolvedValue([
      summary("korean", "ko-KR"),
      summary("japanese", "ja"),
      summary("italian", "it"),
      summary("mixed", null),
    ]);
    services.getSettings.mockResolvedValue({
      userId: "user-1",
      appLanguage: "uk",
      meaningLanguage: "uk",
      dailyGoal: 50,
      analyticsConsent: null,
      analyticsConsentUpdatedAt: null,
      aiConsent: null,
      aiConsentUpdatedAt: null,
      sessionReplay: null,
      learningEmails: null,
      tunedSchedule: true,
      dailyGoalChosenAt: null,
      recallLevel: 0.9,
      recallLevelChosenAt: null,
      reviewTimezone: null,
      reviewTimezoneMode: "automatic",
      reviewTimezoneUpdatedAt: null,
      onboardedAt: null,
      learningKind: null,
      learningLanguage: null,
      createdAt: now,
      updatedAt: now,
    });
    const client = await connect("read");

    const res = await client.callTool({ name: "list_decks", arguments: {} });

    const { languages } = res.structuredContent as {
      languages: Record<string, { tag: string; pronunciation: { sample: object } }>;
    };
    expect(Object.keys(languages)).toEqual(["ko-KR", "ja"]);
    expect(languages["ko-KR"]?.pronunciation.sample).toEqual({
      term: "학교",
      pronunciation: "학꾜",
    });
    expect(languages.ja?.tag).toBe("ja");
  });

  it("lists archived decks with when each was archived, so one can be found to restore", async () => {
    const archivedAt = new Date("2026-09-01T10:00:00.000Z");
    services.listDecks.mockResolvedValue([
      {
        id: deck.id,
        name: deck.name,
        description: null,
        meaningLanguage: null,
        defaultLanguage: "it",
        directions: "recognition",
        reviewModes: [{ cue: "term", target: "meaning" }],
        position: 0,
        seriesId: null,
        sectionProgression: "automatic",
        purpose: "language",
        enrichFields: ["meaning", "example"],
        enrichInstructions: null,
        enrichStyle: null,
        total: 12,
        due: 0,
        archivedAt,
        ...owned,
      },
    ]);
    services.getSettings.mockResolvedValue({
      userId: "user-1",
      appLanguage: "uk",
      meaningLanguage: "uk",
      dailyGoal: 50,
      analyticsConsent: null,
      analyticsConsentUpdatedAt: null,
      aiConsent: null,
      aiConsentUpdatedAt: null,
      sessionReplay: null,
      learningEmails: null,
      tunedSchedule: true,
      dailyGoalChosenAt: null,
      recallLevel: 0.9,
      recallLevelChosenAt: null,
      reviewTimezone: null,
      reviewTimezoneMode: "automatic",
      reviewTimezoneUpdatedAt: null,
      onboardedAt: null,
      learningKind: null,
      learningLanguage: null,
      createdAt: now,
      updatedAt: now,
    });
    const client = await connect("read");

    const res = await client.callTool({ name: "list_decks", arguments: { archived: true } });

    expect(res.isError).toBeFalsy();
    expect(services.listDecks).toHaveBeenCalledWith(expect.anything(), { archived: true });
    expect(
      (res.structuredContent as { decks: { archivedAt?: string }[] }).decks[0]?.archivedAt,
    ).toBe(archivedAt.toISOString());
  });

  it("adds cards through the service layer and reports duplicates as skipped", async () => {
    services.addCards.mockResolvedValue([
      { id: "card-1", status: "added", card },
      { id: "card-1", status: "skipped", term: "Sbrigarsi", existing: card, deckName: "Italian" },
    ]);
    const client = await connect("write");

    const res = await client.callTool({
      name: "add_cards",
      arguments: {
        cards: [
          { deckId: "deck-1", term: "sbrigarsi", meaning: "to hurry up" },
          { deckId: "deck-1", term: "Sbrigarsi", meaning: "hurry", meaningSource: "lesson" },
        ],
      },
    });

    expect(res.isError).toBeFalsy();
    const out = res.structuredContent as { added: number; skipped: number; results: unknown[] };
    expect(out.added).toBe(1);
    expect(out.skipped).toBe(1);
    expect(out.results[0]).toMatchObject({ id: "card-1", status: "added", card: { id: "card-1" } });
    expect(out.results[1]).toMatchObject({
      id: "card-1",
      status: "skipped",
      term: "Sbrigarsi",
      existing: { id: "card-1", deckName: "Italian" },
    });
    // The first meaning was the assistant's own and lands as the learner's; the second said it
    // came from the lesson. Neither is "ai": that badge is Lymi's own enrichment.
    expect(services.addCards).toHaveBeenCalledWith(
      expect.anything(),
      [
        { deckId: "deck-1", term: "sbrigarsi", meaning: "to hurry up" },
        { deckId: "deck-1", term: "Sbrigarsi", meaning: "hurry", meaningSource: "lesson" },
      ],
      undefined,
      { allowCrossDeckDuplicates: false },
    );
  });

  it("returns only ids, statuses and enrichment when an add asks for terse", async () => {
    services.addCards.mockResolvedValue([
      {
        id: "card-2",
        status: "added",
        card: { ...card, id: "card-2", enrichmentStatus: "working" },
      },
      { id: "card-1", status: "skipped", term: "Sbrigarsi", existing: card, deckName: "Italian" },
    ]);
    const client = await connect("write");

    const res = await client.callTool({
      name: "add_cards",
      arguments: {
        cards: [
          { deckId: "deck-1", term: "sbrigarsi" },
          { deckId: "deck-1", term: "Sbrigarsi" },
        ],
        response: "terse",
      },
    });

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({
      added: 1,
      skipped: 1,
      results: [
        { id: "card-2", status: "added", enrichmentStatus: "working" },
        {
          id: "card-1",
          status: "skipped",
          enrichmentStatus: null,
          term: "Sbrigarsi",
          deckId: "deck-1",
          deckName: "Italian",
        },
      ],
    });
  });

  it("names the fields an add converted, beside the card as stored", async () => {
    const stored = { ...card, term: "上手", pronunciation: "じょうず", language: "ja" };
    services.addCards.mockResolvedValue([
      { id: card.id, status: "added", card: stored, normalized: ["term", "pronunciation"] },
    ]);
    const client = await connect("write");

    const res = await client.callTool({
      name: "add_cards",
      arguments: { cards: [{ deckId: "deck-1", term: "上手[じょうず]" }] },
    });

    expect(res.structuredContent).toMatchObject({
      results: [
        {
          status: "added",
          card: { term: "上手", pronunciation: "じょうず" },
          normalized: ["term", "pronunciation"],
        },
      ],
    });
    const [text] = res.content as { type: "text"; text: string }[];
    expect(JSON.parse(text?.text ?? "{}").results[0].normalized).toEqual(["term", "pronunciation"]);
  });

  it("offers decks by name and cards by text for an @-mention, as links a host can read", async () => {
    services.listDecks.mockResolvedValue([
      { id: "deck-1", name: "Italian", total: 12 },
      { id: "deck-2", name: "Estonian", total: 30 },
    ] as never);
    services.searchCards.mockResolvedValue({
      cards: [{ card, deckName: "Italian" }],
      nextCursor: null,
      total: 1,
    });
    const client = await connect("read");

    const res = await client.callTool({ name: "mention_search", arguments: { query: "ital" } });

    expect(services.searchCards).toHaveBeenCalledWith(expect.anything(), {
      query: "ital",
      limit: 6,
    });
    expect(res.structuredContent).toEqual({
      items: [
        expect.objectContaining({ uri: "lymi://deck/deck-1", name: "Italian" }),
        expect.objectContaining({ uri: `lymi://card/${card.id}`, name: card.term }),
      ],
    });
  });

  it("summarises a mentioned deck like get_deck, not as every card's fields", async () => {
    const rows = Array.from({ length: 365 }, (_, i) => ({
      card: { ...card, id: `card-${i}`, notes: "n".repeat(300), hint: "h".repeat(300) },
      state: null,
    }));
    services.getDeck.mockResolvedValue(deck);
    services.listDeckCards.mockResolvedValue(rows);
    const client = await connect("read");

    const { contents } = await client.readResource({ uri: "lymi://deck/deck-1" });

    const text = (contents[0] as { text: string }).text;
    expect(text.length).toBeLessThan(4_000);
    const body = JSON.parse(text);
    expect(body).toMatchObject({
      deck: { id: "deck-1", name: "Italian", defaultLanguage: "it" },
      total: 365,
      more: expect.stringContaining('search_cards with deckId "deck-1"'),
    });
    expect(body.newest).toHaveLength(DECK_PREVIEW_LIMIT);
    expect(body.newest[0]).toEqual({ id: "card-0", term: card.term, meaning: card.meaning });
  });

  it("saves the app language from ChatGPT's settings, and only with write", async () => {
    services.updateSettings.mockResolvedValue({} as never);
    const write = await connect("write");
    await write.callTool({
      name: "settings_update",
      arguments: { set: { appLanguage: "Українська" } },
    });
    expect(services.updateSettings).toHaveBeenCalledWith(expect.anything(), { appLanguage: "uk" });

    const read = await connect("read");
    const refused = await read.callTool({
      name: "settings_update",
      arguments: { set: { appLanguage: "English" } },
    });
    expect(refused.isError).toBe(true);
    expect(services.updateSettings).toHaveBeenCalledTimes(1);
  });

  it("lets a publisher repeat a term across its own decks, as the API does", async () => {
    services.addCards.mockResolvedValue([]);
    services.isPublisher.mockResolvedValue(true);
    const client = await connect("write");

    await client.callTool({
      name: "add_cards",
      arguments: { cards: [{ deckId: "deck-1", term: "sbrigarsi" }] },
    });

    expect(services.addCards).toHaveBeenCalledWith(
      expect.anything(),
      [expect.objectContaining({ term: "sbrigarsi" })],
      undefined,
      { allowCrossDeckDuplicates: true },
    );
  });

  it("names a description that gives the answer away, as the API does", async () => {
    services.describeCardImage.mockRejectedValue(
      new ServiceError(
        "invalid",
        "This description names the card's term.",
        [],
        "description_reveals_answer",
      ),
    );
    const client = await connect("write");

    const res = await client.callTool({
      name: "describe_card_image",
      arguments: { cardId: "card-1", description: "sbrigarsi" },
    });

    expect(res.isError).toBe(true);
    expect(res.content).toEqual([
      {
        type: "text",
        text: "description_reveals_answer: This description names the card's term.",
      },
    ]);
  });

  it("gives a hint its picture when set_card_image names the hint role, and returns it apart from the card's", async () => {
    const scene = {
      id: "image-2",
      url: "/api/cards/card-1/image/image-2",
      width: 800,
      height: 600,
      contentType: "image/webp",
      byteSize: 1000,
      description: "A sprinter late for a train",
      source: "url" as const,
      sourceHost: "images.example",
      createdBy: "mcp" as const,
      createdAt: now,
      updatedAt: now,
    };
    services.importCardImage.mockResolvedValue({ ...card, hintImage: scene });
    const images = {} as NonNullable<McpPrincipal["images"]>;
    const client = await connect("write", undefined, images);

    const res = await client.callTool({
      name: "set_card_image",
      arguments: {
        cardId: "card-1",
        role: "hint",
        url: "https://images.example/scene.png",
        description: "A sprinter late for a train",
      },
    });

    expect(res.isError).toBeFalsy();
    expect(services.importCardImage).toHaveBeenCalledWith(
      expect.anything(),
      "card-1",
      {
        url: "https://images.example/scene.png",
        description: "A sprinter late for a train",
        version: undefined,
      },
      images,
      "hint",
    );
    expect(res.structuredContent).toMatchObject({
      image: null,
      hintImage: { id: "image-2", description: "A sprinter late for a train", source: "url" },
    });
  });

  it("declares set_card_image's file the way ChatGPT requires of a file input", async () => {
    const client = await connect("write");
    const tool = (await client.listTools()).tools.find(({ name }) => name === "set_card_image");
    const properties = tool?.inputSchema.properties as Record<
      string,
      { properties?: Record<string, { type?: string }>; required?: string[] }
    >;

    expect(tool?._meta?.["openai/fileParams"]).toEqual(["file"]);
    expect(tool?.inputSchema.required).not.toContain("file");
    expect(properties.file?.required?.toSorted()).toEqual(["download_url", "file_id"]);
    expect(properties.file?.properties).toMatchObject({
      download_url: { type: "string" },
      file_id: { type: "string" },
      mime_type: { type: "string" },
      file_name: { type: "string" },
    });
  });

  it("downloads a picture handed over from the conversation as the hint's", async () => {
    services.importCardImageFile.mockResolvedValue(card);
    const images = {} as NonNullable<McpPrincipal["images"]>;
    const client = await connect("write", undefined, images);

    const res = await client.callTool({
      name: "set_card_image",
      arguments: {
        cardId: "card-1",
        role: "hint",
        file: { download_url: "https://files.example/scene?sig=1", file_id: "file_1" },
        description: "A sprinter late for a train",
      },
    });

    expect(res.isError).toBeFalsy();
    expect(services.importCardImageFile).toHaveBeenCalledWith(
      expect.anything(),
      "card-1",
      {
        downloadUrl: "https://files.example/scene?sig=1",
        description: "A sprinter late for a train",
        version: undefined,
      },
      images,
      "hint",
    );
  });

  it("refuses set_card_image without exactly one of file, url and data", async () => {
    const images = {} as NonNullable<McpPrincipal["images"]>;
    const client = await connect("write", undefined, images);
    const file = { download_url: "https://files.example/scene", file_id: "file_1" };
    const url = "https://images.example/scene.png";
    const data = "/9j/";

    for (const sent of [{}, { file, url }, { file, data }, { url, data }, { file, url, data }]) {
      const res = await client.callTool({
        name: "set_card_image",
        arguments: { cardId: "card-1", ...sent },
      });
      expect(res.isError).toBe(true);
      expect(res.content).toEqual([
        { type: "text", text: "Send exactly one of file, url or data." },
      ]);
    }
    expect(services.importCardImageFile).not.toHaveBeenCalled();
    expect(services.importCardImage).not.toHaveBeenCalled();
    expect(services.uploadCardImage).not.toHaveBeenCalled();
  });

  it("takes 200 cards with every tag and review mode in one add, and refuses a flood of fields", async () => {
    services.addCards.mockResolvedValue([]);
    const client = await connect("write");
    const full = {
      deckId: "deck-1",
      term: "sbrigarsi",
      meaning: "to hurry up",
      pronunciation: "zbriˈɡarsi",
      example: "Mi devo sbrigare.",
      exampleTranslation: "I have to hurry.",
      notes: "Reflexive",
      hint: "Brisk",
      language: "it",
      source: "Lesson 4",
      tags: Array.from({ length: 20 }, (_, i) => `tag ${i}`),
      reviewModes: [
        { cue: "term", target: "meaning" },
        { cue: "meaning", target: "term" },
        { cue: "image", target: "term" },
        { cue: "image", target: "meaning" },
      ],
      meaningSource: "lesson",
      exampleSource: "lesson",
      exampleTranslationSource: "lesson",
      pronunciationSource: "lesson",
      notesSource: "lesson",
      hintSource: "lesson",
      sectionId: "section-1",
      enrich: false,
    };

    const most = await client.callTool({
      name: "add_cards",
      arguments: { cards: Array.from({ length: 200 }, () => full) },
    });
    expect(most.isError).toBeFalsy();
    expect(services.addCards).toHaveBeenCalledTimes(1);

    const flood = await client.callTool({
      name: "add_cards",
      arguments: { cards: Array.from({ length: 30_000 }, () => 0) },
    });
    expect(flood.isError).toBe(true);
    expect(JSON.stringify(flood.content)).toContain("maximum of 20000 elements");
    expect(services.addCards).toHaveBeenCalledTimes(1);
  });

  it("edits many cards in one call and reports each card's outcome in order", async () => {
    services.updateCards.mockResolvedValue([
      { id: "card-1", status: "updated", card: { ...card, source: null } },
      { id: "card-2", status: "error", code: "not_found", error: "Card not found" },
    ]);
    const client = await connect("write");
    const cards = [
      { cardId: "card-1", source: "" },
      { cardId: "card-2", source: "" },
    ];

    const full = await client.callTool({ name: "update_cards", arguments: { cards } });
    expect(full.isError).toBeFalsy();
    expect(services.updateCards).toHaveBeenCalledWith(expect.anything(), cards, {
      enrichment: undefined,
    });
    expect(full.structuredContent).toMatchObject({
      updated: 1,
      failed: 1,
      results: [
        { id: "card-1", status: "updated", card: { id: "card-1", term: "sbrigarsi" } },
        { id: "card-2", status: "error", code: "not_found", error: "Card not found" },
      ],
    });

    const terse = await client.callTool({
      name: "update_cards",
      arguments: { cards, response: "terse" },
    });
    expect(terse.structuredContent).toEqual({
      updated: 1,
      failed: 1,
      results: [
        { id: "card-1", status: "updated" },
        { id: "card-2", status: "error", code: "not_found", error: "Card not found" },
      ],
    });
  });

  it("keeps a single edit's answer the whole card, with no terse option", async () => {
    services.updateCard.mockResolvedValue(card);
    const client = await connect("write");
    const { tools } = await client.listTools();
    const input = tools.find((t) => t.name === "update_card")?.inputSchema.properties ?? {};
    expect(Object.keys(input)).not.toContain("response");

    const res = await client.callTool({
      name: "update_card",
      arguments: { cardId: "card-1", source: "" },
    });

    expect(res.isError).toBeFalsy();
    expect(services.updateCard).toHaveBeenCalledWith(
      expect.anything(),
      "card-1",
      { source: "" },
      undefined,
    );
    expect(res.structuredContent).toMatchObject({ id: "card-1", term: "sbrigarsi" });
  });

  it("archives many cards in one call and reports each card's outcome in order", async () => {
    services.archiveCards.mockResolvedValue([
      { id: "card-1", status: "archived" },
      { id: "card-2", status: "error", code: "not_found", error: "Card not found" },
    ]);
    const client = await connect("write");

    const res = await client.callTool({
      name: "archive_cards",
      arguments: { cardIds: ["card-1", "card-2"] },
    });

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({
      archived: 1,
      failed: 1,
      results: [
        { id: "card-1", status: "archived" },
        { id: "card-2", status: "error", code: "not_found", error: "Card not found" },
      ],
    });
  });

  it("restores many cards in one call and reports each card's outcome in order", async () => {
    services.restoreCards.mockResolvedValue([
      { id: "card-1", status: "restored" },
      { id: "card-2", status: "error", code: "unavailable", error: "Try again." },
    ]);
    const client = await connect("write");

    const res = await client.callTool({
      name: "restore_cards",
      arguments: { cardIds: ["card-1", "card-2"] },
    });

    expect(res.isError).toBeFalsy();
    expect(services.restoreCards).toHaveBeenCalledWith(expect.anything(), ["card-1", "card-2"]);
    expect(res.structuredContent).toEqual({
      restored: 1,
      failed: 1,
      results: [
        { id: "card-1", status: "restored" },
        { id: "card-2", status: "error", code: "unavailable", error: "Try again." },
      ],
    });
  });

  it("refuses a bulk edit that lists a card twice or sends more than 200", async () => {
    const client = await connect("write");
    const twice = await client.callTool({
      name: "update_cards",
      arguments: { cards: [{ cardId: "card-1" }, { cardId: "card-1" }] },
    });
    const tooMany = await client.callTool({
      name: "archive_cards",
      arguments: { cardIds: Array.from({ length: 201 }, (_, i) => `card-${i}`) },
    });
    expect(twice.isError).toBe(true);
    expect(tooMany.isError).toBe(true);
    expect(services.updateCards).not.toHaveBeenCalled();
    expect(services.archiveCards).not.toHaveBeenCalled();
  });

  it("passes the add's enrich choice through and enriches one card on request", async () => {
    services.addCards.mockResolvedValue([{ id: "card-1", status: "added", card }]);
    services.requestEnrichment.mockResolvedValue({ ...card, enrichmentStatus: "working" });
    const client = await connect("write");

    await client.callTool({
      name: "add_cards",
      arguments: { cards: [{ deckId: "deck-1", term: "sbrigarsi", enrich: true }] },
    });
    expect(services.addCards).toHaveBeenCalledWith(
      expect.anything(),
      [{ deckId: "deck-1", term: "sbrigarsi", enrich: true }],
      undefined,
      { allowCrossDeckDuplicates: false },
    );

    const res = await client.callTool({ name: "enrich_card", arguments: { cardId: "card-1" } });
    expect(res.isError).toBeFalsy();
    expect((res.structuredContent as { enrichmentStatus: string }).enrichmentStatus).toBe(
      "working",
    );
    expect(services.requestEnrichment).toHaveBeenCalledWith(expect.anything(), "card-1", null);
  });

  it("refuses every write on a read-only token and says how to fix it", async () => {
    const client = await connect("read");

    for (const [name, args] of [
      ["add_cards", { cards: [{ deckId: "deck-1", term: "ciao" }] }],
      ["update_card", { cardId: "card-1", meaning: "hi" }],
      ["update_cards", { cards: [{ cardId: "card-1", meaning: "hi" }] }],
      ["archive_card", { cardId: "card-1" }],
      ["archive_cards", { cardIds: ["card-1"] }],
      ["restore_card", { cardId: "card-1" }],
      ["restore_cards", { cardIds: ["card-1"] }],
      ["create_deck", { name: "Spanish" }],
      ["update_deck", { deckId: "deck-1", name: "Italiano" }],
      ["archive_deck", { deckId: "deck-1" }],
      ["restore_deck", { deckId: "deck-1" }],
      ["create_series", { name: "Estonian" }],
      ["update_series", { seriesId: "series-1", name: "Eesti" }],
      ["reorder_series", { seriesIds: ["series-1"] }],
      ["delete_series", { seriesId: "series-1", decks: "keep" }],
      ["create_section", { deckId: "deck-1", name: "Lesson 1" }],
      ["rename_section", { sectionId: "section-1", name: "Lesson 2" }],
      ["reorder_sections", { deckId: "deck-1", sectionIds: ["section-1"] }],
      ["move_cards_to_section", { deckId: "deck-1", cardIds: ["card-1"], sectionId: null }],
      ["archive_section", { sectionId: "section-1", cards: "keep" }],
      ["restore_section", { sectionId: "section-1" }],
      ["update_settings", { appLanguage: "uk" }],
    ] as const) {
      const res = await client.callTool({ name, arguments: args });
      expect(res.isError, name).toBe(true);
      expect(res.content[0]).toMatchObject({
        type: "text",
        text: expect.stringContaining("leave write ticked"),
      });
      expect(res._meta?.["mcp/www_authenticate"], name).toEqual([
        expect.stringContaining('error="insufficient_scope"'),
      ]);
    }
    expect(services.addCards).not.toHaveBeenCalled();
    expect(services.updateCard).not.toHaveBeenCalled();
    expect(services.updateCards).not.toHaveBeenCalled();
    expect(services.archiveCard).not.toHaveBeenCalled();
    expect(services.archiveCards).not.toHaveBeenCalled();
    expect(services.restoreCard).not.toHaveBeenCalled();
    expect(services.restoreCards).not.toHaveBeenCalled();
    expect(services.createDeck).not.toHaveBeenCalled();
    expect(services.updateDeck).not.toHaveBeenCalled();
    expect(services.archiveDeck).not.toHaveBeenCalled();
    expect(services.restoreDeck).not.toHaveBeenCalled();
    expect(services.createSeries).not.toHaveBeenCalled();
    expect(services.renameSeries).not.toHaveBeenCalled();
    expect(services.reorderSeries).not.toHaveBeenCalled();
    expect(services.deleteSeries).not.toHaveBeenCalled();
    expect(services.createSection).not.toHaveBeenCalled();
    expect(services.renameSection).not.toHaveBeenCalled();
    expect(services.reorderSections).not.toHaveBeenCalled();
    expect(services.setCardsSection).not.toHaveBeenCalled();
    expect(services.archiveSection).not.toHaveBeenCalled();
    expect(services.restoreSection).not.toHaveBeenCalled();
    expect(services.updateSettings).not.toHaveBeenCalled();
  });

  it("renames a series and sets its decks in one call, through the same services as the API", async () => {
    const estonian = {
      id: "series-1",
      name: "Eesti",
      position: 0,
      deckIds: ["deck-2", "deck-1"],
      total: 30,
      due: 4,
      createdAt: now,
      updatedAt: now,
    };
    services.renameSeries.mockResolvedValue(estonian);
    services.setSeriesDecks.mockResolvedValue(estonian);
    const client = await connect("write");

    const res = await client.callTool({
      name: "update_series",
      arguments: { seriesId: "series-1", name: "Eesti", deckIds: ["deck-2", "deck-1"] },
    });

    expect(res.isError).toBeFalsy();
    expect(services.renameSeries).toHaveBeenCalledWith(expect.anything(), "series-1", "Eesti");
    expect(services.setSeriesDecks).toHaveBeenCalledWith(expect.anything(), "series-1", {
      deckIds: ["deck-2", "deck-1"],
    });
    expect(res.structuredContent).toEqual({
      id: "series-1",
      name: "Eesti",
      deckIds: ["deck-2", "deck-1"],
      total: 30,
      due: 4,
      createdAt: now.toISOString(),
    });

    const empty = await client.callTool({
      name: "update_series",
      arguments: { seriesId: "series-1" },
    });
    expect(empty.isError).toBe(true);

    services.setSeriesDecks.mockClear();
    const repeated = await client.callTool({
      name: "update_series",
      arguments: { seriesId: "series-1", deckIds: ["deck-1", "deck-1"] },
    });
    expect(repeated.isError).toBe(true);
    expect(services.setSeriesDecks).not.toHaveBeenCalled();
  });

  it("moves many cards to a section in one call, through the same service as the API", async () => {
    const section = {
      id: "section-1",
      deckId: "deck-1",
      name: "Lesson 14",
      position: 0,
      total: 2,
      known: 0,
      notStarted: 2,
      due: 2,
      knownNeeded: 2,
      status: "open" as const,
      archivedCards: 0,
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
    };
    services.setCardsSection.mockResolvedValue({
      sections: [section],
      progress: { currentId: "section-1", nextId: null, ready: false },
    });
    const client = await connect("write");

    const res = await client.callTool({
      name: "move_cards_to_section",
      arguments: { deckId: "deck-1", cardIds: ["card-1", "card-2"], sectionId: "section-1" },
    });

    expect(res.isError).toBeFalsy();
    expect(services.setCardsSection).toHaveBeenCalledWith(expect.anything(), "deck-1", {
      cardIds: ["card-1", "card-2"],
      sectionId: "section-1",
    });
    expect(res.structuredContent).toMatchObject({
      sections: [{ id: "section-1", status: "open", total: 2 }],
      progress: { currentId: "section-1" },
    });
  });

  it("refuses a move that lists a card twice, as the API does", async () => {
    const client = await connect("write");
    const res = await client.callTool({
      name: "move_cards_to_section",
      arguments: { deckId: "deck-1", cardIds: ["card-1", "card-1"], sectionId: null },
    });
    expect(res.isError).toBe(true);
    expect(services.setCardsSection).not.toHaveBeenCalled();
  });

  it("archives a section only with an explicit choice about its cards", async () => {
    services.archiveSection.mockResolvedValue({ ok: true });
    const client = await connect("write");

    const missing = await client.callTool({
      name: "archive_section",
      arguments: { sectionId: "section-1" },
    });
    expect(missing.isError).toBe(true);

    await client.callTool({
      name: "archive_section",
      arguments: { sectionId: "section-1", cards: "archive" },
    });
    expect(services.archiveSection).toHaveBeenCalledWith(expect.anything(), "section-1", {
      cards: "archive",
    });
  });

  it("deletes a series only with an explicit choice about its decks", async () => {
    services.deleteSeries.mockResolvedValue({ ok: true });
    const client = await connect("write");

    const missing = await client.callTool({
      name: "delete_series",
      arguments: { seriesId: "series-1" },
    });
    expect(missing.isError).toBe(true);

    const res = await client.callTool({
      name: "delete_series",
      arguments: { seriesId: "series-1", decks: "archive" },
    });
    expect(res.isError).toBeFalsy();
    expect(services.deleteSeries).toHaveBeenCalledWith(expect.anything(), "series-1", {
      decks: "archive",
    });
  });

  it("edits a deck with only the fields sent", async () => {
    services.updateDeck.mockResolvedValue({ ...deck, name: "Italiano" });
    const client = await connect("write");

    const res = await client.callTool({
      name: "update_deck",
      arguments: { deckId: "deck-1", name: "Italiano" },
    });

    expect(res.isError).toBeFalsy();
    expect(services.updateDeck).toHaveBeenCalledWith(expect.anything(), "deck-1", {
      name: "Italiano",
    });
    expect(res.structuredContent).toMatchObject({ id: "deck-1", name: "Italiano" });
  });

  it("passes the insights period and timezone through", async () => {
    services.insights.mockResolvedValue({
      period: 90,
      recall: { passed: 0, failed: 0, rate: null, series: [] },
      consistency: { days: [], lit: 0, longestRun: 0, litAllTime: 0, daysAllTime: 0 },
      activity: { today: "2026-09-18", goal: 50, firstDay: null, days: [] },
      cards: { total: 0, new: 0, learning: 0, known: 0 },
      forecast: [],
      leeches: { forgottenDays: 3, recentDays: 5, cards: [] },
    });
    const client = await connect("read");

    const res = await client.callTool({
      name: "get_insights",
      arguments: { period: 90, timezone: "Europe/Tallinn" },
    });

    expect(res.isError).toBeFalsy();
    expect(services.insights).toHaveBeenCalledWith(expect.anything(), {
      period: 90,
      zone: "Europe/Tallinn",
    });
    expect(res.structuredContent).toMatchObject({ period: 90, recall: { rate: null } });
  });

  it("passes an edit through without inventing a source, and refuses ai from an assistant", async () => {
    services.updateCard.mockResolvedValue({ ...card, meaning: "to rush" });
    const client = await connect("write");

    const edit = await client.callTool({
      name: "update_card",
      arguments: {
        cardId: "card-1",
        meaning: "to rush",
        example: "Sbrigati!",
        exampleSource: "lesson",
      },
    });
    expect(edit.isError).toBeFalsy();
    expect(services.updateCard).toHaveBeenCalledWith(
      expect.anything(),
      "card-1",
      { meaning: "to rush", example: "Sbrigati!", exampleSource: "lesson" },
      undefined,
    );

    for (const [name, args] of [
      ["update_card", { cardId: "card-1", meaning: "x", meaningSource: "ai" }],
      [
        "add_cards",
        { cards: [{ deckId: "deck-1", term: "t", example: "e", exampleSource: "ai" }] },
      ],
    ] as const) {
      const res = await client.callTool({ name, arguments: args });
      expect(res.isError, name).toBe(true);
    }
    expect(services.updateCard).toHaveBeenCalledTimes(1);
    expect(services.addCards).not.toHaveBeenCalled();
  });

  it("describes notes as the Markdown subset and passes the source through unchanged", async () => {
    const notes = "**hea aeg** → *head aega*\n\n- hea → head\n- aeg → aega";
    services.addCards.mockResolvedValue([
      { id: "card-1", status: "added", card: { ...card, notes } },
    ]);
    services.updateCard.mockResolvedValue({ ...card, notes });
    const client = await connect("write");

    const { tools } = await client.listTools();
    for (const name of ["add_cards", "update_card"]) {
      const schema = JSON.stringify(tools.find((t) => t.name === name)?.inputSchema);
      expect(schema, name).toContain("**bold**, *italic*");
    }

    const add = await client.callTool({
      name: "add_cards",
      arguments: { cards: [{ deckId: "deck-1", term: "Head aega!", notes }] },
    });
    expect(add.isError).toBeFalsy();
    expect(services.addCards).toHaveBeenCalledWith(
      expect.anything(),
      [{ deckId: "deck-1", term: "Head aega!", notes }],
      undefined,
      { allowCrossDeckDuplicates: false },
    );

    const edit = await client.callTool({
      name: "update_card",
      arguments: { cardId: "card-1", notes },
    });
    expect(edit.isError).toBeFalsy();
    expect(services.updateCard).toHaveBeenCalledWith(
      expect.anything(),
      "card-1",
      { notes },
      undefined,
    );
    expect((edit.structuredContent as { notes: string }).notes).toBe(notes);
  });

  it("turns a service error into a tool error instead of a crash", async () => {
    services.getDeck.mockRejectedValue(new ServiceError("not_found", "Deck not found"));
    services.listDeckCards.mockResolvedValue([]);
    const reportError = vi.fn().mockResolvedValue(undefined);
    const client = await connect("read", reportError);

    const res = await client.callTool({ name: "get_deck", arguments: { deckId: "nope" } });

    expect(res.isError).toBe(true);
    expect(res.content[0]).toMatchObject({ type: "text", text: "Deck not found" });
    expect(reportError).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "keeps an unexpected tool failure private when monitoring rejects: %s",
    async (rejects) => {
      const spy = vi.spyOn(console, "error").mockImplementation(() => {});
      const error = new Error("D1_ERROR: no such column: cards.secret at offset 42 SQLITE_ERROR");
      services.showCard.mockRejectedValue(error);
      const reportError = rejects
        ? vi.fn().mockRejectedValue(new Error("monitoring unavailable"))
        : vi.fn().mockResolvedValue(undefined);
      const client = await connect("read", reportError);

      const res = await client.callTool({ name: "get_card", arguments: { cardId: "card-1" } });

      expect(res.isError).toBe(true);
      expect(reportError).toHaveBeenCalledWith(error, "get_card");
      expect(JSON.stringify(res.content)).not.toContain("D1_ERROR");
      expect(res.content[0]).toMatchObject({ text: expect.stringContaining("Try again") });
      expect(JSON.stringify(spy.mock.calls)).not.toContain("no such column");
      expect(JSON.stringify(spy.mock.calls)).not.toContain("secret");
      expect(spy).toHaveBeenCalledWith(
        JSON.stringify({
          event: "mcp_tool_failed",
          tool: "get_card",
          error: "Error",
          code: "D1_ERROR",
        }),
      );
      spy.mockRestore();
    },
  );

  it("returns a card without the bookkeeping columns", async () => {
    services.showCard.mockResolvedValue(card);
    const client = await connect("read");

    const res = await client.callTool({ name: "get_card", arguments: { cardId: "card-1" } });

    expect(res.structuredContent).toMatchObject({
      id: "card-1",
      term: "sbrigarsi",
      reviewModes: null,
    });
    for (const column of ["createdBy", "updatedAt", "userId", "normalizedTerm", "audioKey"]) {
      expect(res.structuredContent).not.toHaveProperty(column);
    }
  });

  it("returns a card's own review modes as cue and target, beside the legacy direction", async () => {
    services.showCard.mockResolvedValue({
      ...card,
      directions: "production",
      reviewModes: [{ cue: "meaning", target: "term" }],
    });
    const client = await connect("read");

    const res = await client.callTool({ name: "get_card", arguments: { cardId: "card-1" } });

    expect(res.structuredContent).toMatchObject({
      directions: "production",
      reviewModes: [{ cue: "meaning", target: "term" }],
    });
  });

  it("returns a deck with its progress and its newest cards' terms, dates as ISO strings", async () => {
    services.getDeck.mockResolvedValue(deck);
    services.listDecks.mockResolvedValue([{ ...deck, total: 1, due: 1 }]);
    services.deckStages.mockResolvedValue({ new: 1, learning: 0, known: 0 });
    services.listDeckCards.mockResolvedValue([
      {
        card,
        state: {
          id: "state-1",
          cardId: "card-1",
          userId: "user-1",
          direction: "recognition",
          mode: { cue: "term", target: "meaning" },
          due: now,
          state: 0,
          fsrs: "{}",
          lastReview: null,
          createdAt: now,
          updatedAt: now,
        },
      },
    ]);
    const client = await connect("read");

    const res = await client.callTool({ name: "get_deck", arguments: { deckId: "deck-1" } });

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      deck: { id: "deck-1", name: "Italian", createdAt: now.toISOString() },
      total: 1,
      due: 1,
      stages: { new: 1, learning: 0, known: 0 },
      newest: [{ id: "card-1", term: "sbrigarsi", meaning: card.meaning }],
    });
    expect(res.content).toHaveLength(1);
  });

  it("summarises a large deck in a few kilobytes and points to search_cards for the rest", async () => {
    const rows = Array.from({ length: 365 }, (_, i) => ({
      card: { ...card, id: `card-${i}`, notes: "n".repeat(300), hint: "h".repeat(300) },
      state: null,
    }));
    services.getDeck.mockResolvedValue(deck);
    services.listDecks.mockResolvedValue([{ ...deck, total: 365, due: 40 }]);
    services.deckStages.mockResolvedValue({ new: 200, learning: 100, known: 65 });
    services.listDeckCards.mockResolvedValue(rows);
    const client = await connect("read");

    const res = await client.callTool({ name: "get_deck", arguments: { deckId: "deck-1" } });

    const structured = res.structuredContent as { total: number; newest: object[] };
    expect(structured.total).toBe(365);
    expect(structured.newest).toHaveLength(DECK_PREVIEW_LIMIT);
    expect(structured.newest[0]).toEqual({ id: "card-0", term: card.term, meaning: card.meaning });
    expect(JSON.stringify(res.content).length).toBeLessThan(8_000);
    expect(res.content).toContainEqual({
      type: "text",
      text: expect.stringContaining('search_cards with deckId "deck-1"'),
    });
  });

  it("passes search filters through and names each card's deck", async () => {
    services.searchCards.mockResolvedValue({
      cards: [{ card, deckName: "Italian" }],
      nextCursor: "1700000000000.card-1",
      total: 7,
    });
    const client = await connect("read");

    const res = await client.callTool({
      name: "search_cards",
      arguments: {
        query: "sbrig",
        term: "sbrigarsi",
        deckId: "deck-1",
        sectionId: "section-1",
        archived: true,
        limit: 5,
        cursor: "c2Vjb25kLXBhZ2U",
      },
    });

    expect(res.isError).toBeFalsy();
    expect(services.searchCards).toHaveBeenCalledWith(expect.anything(), {
      query: "sbrig",
      term: "sbrigarsi",
      deckId: "deck-1",
      sectionId: "section-1",
      archived: true,
      limit: 5,
      cursor: "c2Vjb25kLXBhZ2U",
    });
    expect(res.structuredContent).toEqual({
      cards: [expect.objectContaining({ id: "card-1", deckName: "Italian" })],
      nextCursor: "1700000000000.card-1",
      total: 7,
    });
  });

  it("rejects a cursor this search did not hand out", async () => {
    const client = await connect("read");

    const res = await client.callTool({ name: "search_cards", arguments: { cursor: "page 2" } });

    expect(res.isError).toBe(true);
    expect(services.searchCards).not.toHaveBeenCalled();
  });

  it("takes a structured filter, sort and stats, and sends each card's review record", async () => {
    const reviewed = new Date("2026-09-10T08:00:00.000Z");
    const record = {
      reviewCount: 3,
      lapses: 2,
      lastRating: 1,
      lastReviewedAt: reviewed,
      dueAt: null,
      slipping: false,
    };
    services.searchCards.mockResolvedValue({
      cards: [
        {
          card,
          deckName: "Italian",
          stats: { ...record, modes: [{ mode: { cue: "term", target: "meaning" }, ...record }] },
        },
      ],
      nextCursor: null,
      total: 1,
    });
    const client = await connect("read");
    const search = {
      filter: {
        exampleSource: { eq: "ai" },
        sectionId: { in: ["section-1", "section-2"] },
        reviews: { since: "-P30D", lapses: { gte: 1 }, lastRating: { in: [1, 2] } },
      },
      sort: [{ field: "lapses", direction: "desc" }],
      stats: true,
    };

    const res = await client.callTool({ name: "search_cards", arguments: search });

    expect(res.isError).toBeFalsy();
    expect(services.searchCards).toHaveBeenCalledWith(expect.anything(), search);
    const out = { ...record, lastReviewedAt: reviewed.toISOString() };
    expect(res.structuredContent).toMatchObject({
      cards: [
        {
          id: "card-1",
          stats: { ...out, modes: [{ mode: { cue: "term", target: "meaning" }, ...out }] },
        },
      ],
    });
  });

  it("refuses a filter with more than 50 comparisons before any service runs", async () => {
    const client = await connect("read");
    const ids = { eq: "a", in: ["b"], nin: ["c"], null: false };
    const text = { eq: "a", in: ["b"], contains: "c", startsWith: "d", null: false };
    const source = { eq: "ai", in: ["lesson"], nin: ["manual"], null: false } as const;
    // 3 × 4 + 6 × 5 + 3 × 4 = 54 comparisons.
    const big = {
      deckId: ids,
      sectionId: ids,
      language: ids,
      ...Object.fromEntries(
        ["term", "meaning", "example", "pronunciation", "notes", "source"].map((f) => [f, text]),
      ),
      meaningSource: source,
      exampleSource: source,
      pronunciationSource: source,
    };

    const res = await client.callTool({ name: "search_cards", arguments: { filter: big } });

    expect(res.isError).toBe(true);
    expect(JSON.stringify(res.content)).toContain("at most 50 comparisons");
    expect(services.searchCards).not.toHaveBeenCalled();
  });

  it("names the assistant on every tool call it records", async () => {
    const captured: unknown[] = [];
    const server = buildMcpServer({
      ctx: {
        db: {} as Db,
        userId: "user-1",
        actor: "mcp",
        analytics: { writeDataPoint: () => {}, capture: (event) => captured.push(event) },
      },
      scope: "read",
      resourceMetadataUrl: "https://my.lymi.app/.well-known/oauth-protected-resource/mcp",
      assistant: "chatgpt",
    });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: "test", version: "0.0.0" });
    await Promise.all([server.connect(serverSide), client.connect(clientSide)]);

    await client.callTool({ name: "list_decks", arguments: {} });

    expect(captured).toContainEqual(
      expect.objectContaining({ name: "mcp_tool", tool: "list_decks", assistant: "chatgpt" }),
    );
  });

  it("rejects a batch the schema does not allow before any service runs", async () => {
    const client = await connect("write");

    const res = await client.callTool({ name: "add_cards", arguments: { cards: [] } });

    expect(res.isError).toBe(true);
    expect(services.addCards).not.toHaveBeenCalled();
  });
});
