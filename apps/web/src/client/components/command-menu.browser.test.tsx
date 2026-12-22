import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { messages } from "../../locales/en.po";
import { decks as mockDecks } from "../design/mock";
import type { CardHit, DeckSummary } from "../lib/api";
import { CommandMenu } from "./command-menu";

i18n.load("en", messages);
i18n.activate("en");

const { navigate, server } = vi.hoisted(() => ({
  navigate: vi.fn(),
  server: {
    term: vi.fn<(deckId: string, term: string) => Promise<CardHit | null>>(),
    search: vi.fn<() => Promise<{ cards: CardHit[]; nextCursor: null; total: number }>>(),
  },
}));

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("../lib/telemetry", () => ({ captureAnalytics: vi.fn(() => true) }));
vi.mock("../lib/queries", async () => {
  const { infiniteQueryOptions, queryOptions } = await import("@tanstack/react-query");
  return {
    cardSearchQuery: (query: string) =>
      infiniteQueryOptions({
        queryKey: ["cards", "search", "", query],
        queryFn: () => server.search(),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: () => undefined,
      }),
    cardTermQuery: (deckId: string, term: string) =>
      queryOptions({
        queryKey: ["cards", "search", "term", deckId, term],
        queryFn: () => server.term(deckId, term),
      }),
  };
});

const [first, second] = mockDecks as [DeckSummary, DeckSummary];
const own: DeckSummary = { ...first, id: "own", name: "Spanish", role: "owner" };
const shared: DeckSummary = { ...second, id: "shared", name: "Shared", role: "learner" };

function renderMenu(activeDeckId: string | undefined, onAddCard = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <CommandMenu
          open
          onOpenChange={() => {}}
          decks={[own, shared]}
          activeDeckId={activeDeckId}
          onAddCard={onAddCard}
          onCreateDeck={() => {}}
        />
      </I18nProvider>
    </QueryClientProvider>,
  );
  return onAddCard;
}

const field = () => page.getByRole("combobox", { name: "Search cards, decks and commands" });

beforeEach(() => {
  navigate.mockReset();
  server.term.mockReset();
  server.search.mockReset();
  server.search.mockResolvedValue({ cards: [], nextCursor: null, total: 0 });
  localStorage.clear();
});

afterEach(() => {
  onlineManager.setOnline(true);
});

const failedSearch = "Couldn’t search cards. Check your connection and try again.";

test("a failed search says so rather than that nothing matches", async () => {
  server.search.mockRejectedValue(new Error("boom"));
  renderMenu(undefined);
  await userEvent.type(field(), "zz");
  await expect.element(page.getByText(failedSearch)).toBeVisible();
  await expect.element(page.getByText(/Nothing matches/)).not.toBeInTheDocument();
});

test("a search paused offline says so rather than that nothing matches", async () => {
  onlineManager.setOnline(false);
  renderMenu(undefined);
  await userEvent.type(field(), "zz");
  await expect.element(page.getByText(failedSearch)).toBeVisible();
  await expect.element(page.getByText(/Nothing matches/)).not.toBeInTheDocument();
});

test("a failed search still reports itself under the rows that matched", async () => {
  server.search.mockRejectedValue(new Error("boom"));
  // The add bar under the rows reads "spanish → Spanish" once the deck is known to lack the term,
  // so the check answers at once and the deck row is named by its start.
  server.term.mockResolvedValue(null);
  renderMenu(undefined);
  await userEvent.type(field(), "spanish");
  await expect.element(page.getByText("→ Spanish")).toBeVisible();
  await expect.element(page.getByRole("option", { name: /^Spanish/ })).toBeVisible();
  await expect.element(page.getByText(failedSearch)).toBeVisible();
});

test("an empty search says nothing matches", async () => {
  renderMenu(undefined);
  await userEvent.type(field(), "zz");
  await expect.element(page.getByText(/Nothing matches/)).toBeVisible();
  await expect.element(page.getByText(failedSearch)).not.toBeInTheDocument();
});

test("Enter before the check lands waits, then opens the card the deck already has", async () => {
  let answer: (hit: CardHit | null) => void = () => {};
  server.term.mockReturnValue(
    new Promise<CardHit | null>((resolve) => {
      answer = resolve;
    }),
  );
  const onAddCard = renderMenu("own");
  await userEvent.type(field(), "casa");
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Checking…")).toBeVisible();
  expect(onAddCard).not.toHaveBeenCalled();

  answer({ id: "c1", deckId: "own", term: "casa", deckName: "Spanish" } as CardHit);
  await vi.waitFor(() =>
    expect(navigate).toHaveBeenCalledWith({
      to: "/library/$deckId",
      params: { deckId: "own" },
      search: { card: "c1" },
    }),
  );
  expect(onAddCard).not.toHaveBeenCalled();
});

test("a new term goes to a deck the learner owns, never a shared one on screen", async () => {
  server.term.mockResolvedValue(null);
  const onAddCard = renderMenu("shared");
  await userEvent.type(field(), "gato");
  await expect.element(page.getByText("→ Spanish")).toBeVisible();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(onAddCard).toHaveBeenCalledWith("own", "gato"));
  expect(server.term).toHaveBeenCalledWith("own", "gato");
});

test("two letters offer no add, and one Hangul character does", async () => {
  server.term.mockResolvedValue(null);
  renderMenu("own");
  await userEvent.type(field(), "ga");
  await expect.element(page.getByText("Nothing matches “ga”")).toBeVisible();
  expect(page.getByText("→ Spanish").query()).toBeNull();

  await userEvent.clear(field());
  await userEvent.type(field(), "물");
  await expect.element(page.getByText("→ Spanish")).toBeVisible();
});
