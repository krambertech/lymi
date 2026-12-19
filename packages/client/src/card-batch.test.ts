import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { archiveCards, markCards, moveCardsToDeck, NOTHING_CHANGED } from "./card-batch";
import type { DeckRow } from "./deck-list";
import { deckCardsQuery } from "./queries";

const api = vi.hoisted(() => ({
  archiveCards: vi.fn(),
  restoreCards: vi.fn(),
  editCards: vi.fn(),
  setCardsImportant: vi.fn(),
}));
vi.mock("./api", () => ({ api }));

const row = (id: string, important = false, sectionId: string | null = null) =>
  ({ card: { id, important, sectionId, tags: [] }, state: null }) as unknown as DeckRow;
const key = deckCardsQuery("d1").queryKey;
let qc: QueryClient;
const ids = () => qc.getQueryData<DeckRow[]>(key)?.map((r) => r.card.id);

beforeEach(() => {
  qc = new QueryClient();
  qc.setQueryData(key, [row("a"), row("b"), row("c")]);
  vi.clearAllMocks();
});

describe("archiving chosen cards", () => {
  it("puts back on the list a card the server did not archive", async () => {
    api.archiveCards.mockResolvedValue({
      results: [
        { id: "a", status: "archived" },
        { id: "b", status: "error", code: "unavailable", error: "offline" },
      ],
    });
    await expect(archiveCards(qc, "d1", ["a", "b"]).done).resolves.toEqual(["a"]);
    expect(ids()?.sort()).toEqual(["b", "c"]);
  });

  it("puts every card back and says so when none was archived", async () => {
    api.archiveCards.mockResolvedValue({
      results: [{ id: "a", status: "error", code: "forbidden", error: "no" }],
    });
    await expect(archiveCards(qc, "d1", ["a"]).done).rejects.toThrow(NOTHING_CHANGED);
    expect(ids()?.sort()).toEqual(["a", "b", "c"]);
  });

  it("leaves another batch's change in place when it fails", async () => {
    let fail = (_: Error) => {};
    api.archiveCards
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockResolvedValueOnce({ results: [{ id: "b", status: "archived" }] });
    const first = archiveCards(qc, "d1", ["a"]);
    await archiveCards(qc, "d1", ["b"]).done;
    fail(new Error("offline"));
    await expect(first.done).rejects.toThrow("offline");
    expect(ids()?.sort()).toEqual(["a", "c"]);
  });

  it("shows the cards again as soon as Undo is taken", async () => {
    api.archiveCards.mockResolvedValue({
      results: ["a", "b"].map((id) => ({ id, status: "archived" })),
    });
    let restored = (_: unknown) => {};
    api.restoreCards.mockReturnValue(new Promise((resolve) => (restored = resolve)));
    const archiving = archiveCards(qc, "d1", ["a", "b"]);
    const undoing = archiving.undo(await archiving.done);
    await Promise.resolve();
    expect(ids()?.sort()).toEqual(["a", "b", "c"]);
    restored({
      results: [
        { id: "a", status: "restored" },
        { id: "b", status: "error", code: "unavailable", error: "offline" },
      ],
    });
    await expect(undoing).resolves.toEqual(["b"]);
    expect(ids()?.sort()).toEqual(["a", "c"]);
  });
});

describe("marking chosen cards important", () => {
  const marks = () => qc.getQueryData<DeckRow[]>(key)?.map((r) => r.card.important);

  it("keeps the marks when an older read of the list lands during the write", async () => {
    let stale = (_: DeckRow[]) => {};
    const reading = qc
      .fetchQuery({ queryKey: key, queryFn: () => new Promise<DeckRow[]>((r) => (stale = r)) })
      .catch(() => {});
    api.setCardsImportant.mockResolvedValue({
      results: ["a", "b"].map((id) => ({ id, status: "updated" })),
    });
    const marking = markCards(qc, "d1", ["a", "b"], true);
    stale([row("a"), row("b"), row("c")]);
    await reading;
    await marking.done;
    expect(marks()).toEqual([true, true, false]);
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it("gives a card the server refused the mark it had", async () => {
    api.setCardsImportant.mockResolvedValue({
      results: [
        { id: "a", status: "updated" },
        { id: "b", status: "error", code: "unavailable", error: "offline" },
      ],
    });
    await markCards(qc, "d1", ["a", "b"], true).done;
    expect(marks()).toEqual([true, false, false]);
  });

  it("gives each card back the mark it had on Undo", async () => {
    qc.setQueryData(key, [row("a", true), row("b"), row("c")]);
    const draw = ["queue", "all", "draw"];
    qc.setQueryData(draw, { total: 3, cards: [row("a", true), row("b"), row("c")] });
    const inReview = () =>
      qc.getQueryData<{ cards: DeckRow[] }>(draw)?.cards.map((entry) => entry.card.important);
    api.setCardsImportant.mockImplementation(async (cards: { cardId: string }[]) => ({
      results: cards.map((c) => ({ id: c.cardId, status: "updated" })),
    }));
    const marking = markCards(qc, "d1", ["a", "b"], true);
    await expect(marking.done).resolves.toEqual(["a", "b"]);
    expect(inReview()).toEqual([true, true, false]);
    await marking.undo(["a", "b"]);
    expect(inReview()).toEqual([true, false, false]);
    expect(api.setCardsImportant).toHaveBeenLastCalledWith([
      { cardId: "a", important: true },
      { cardId: "b", important: false },
    ]);
    expect(marks()).toEqual([true, false, false]);
  });

  it("keeps the new mark when Undo fails", async () => {
    api.setCardsImportant
      .mockResolvedValueOnce({ results: [{ id: "b", status: "updated" }] })
      .mockRejectedValueOnce(new Error("offline"));
    const marking = markCards(qc, "d1", ["b"], true);
    await marking.done;
    await expect(marking.undo(["b"])).rejects.toThrow("offline");
    expect(marks()).toEqual([false, true, false]);
  });
});

describe("moving chosen cards to another deck", () => {
  it("puts each card back in the section it left on Undo, or in none when it has gone", async () => {
    qc.setQueryData(key, [row("a", false, "s1"), row("b", false, "s2"), row("c")]);
    api.editCards
      .mockResolvedValueOnce({
        results: ["a", "b", "c"].map((id) => ({ id, status: "updated" })),
      })
      .mockResolvedValueOnce({
        results: [
          { id: "a", status: "updated" },
          { id: "b", status: "error", code: "not_found", error: "Section not found" },
          { id: "c", status: "updated" },
        ],
      })
      .mockResolvedValueOnce({ results: [{ id: "b", status: "updated" }] });
    const moving = moveCardsToDeck(qc, "d1", ["a", "b", "c"], "d2");
    const done = await moving.done;
    await expect(moving.undo(done)).resolves.toEqual([]);
    expect(
      qc
        .getQueryData<DeckRow[]>(key)
        ?.map((r) => [r.card.id, r.card.sectionId])
        .sort(),
    ).toEqual([
      ["a", "s1"],
      ["b", null],
      ["c", null],
    ]);
    expect(api.editCards.mock.calls.slice(1).map(([edits]) => edits)).toEqual([
      [
        { cardId: "a", deckId: "d1", sectionId: "s1" },
        { cardId: "b", deckId: "d1", sectionId: "s2" },
        { cardId: "c", deckId: "d1", sectionId: null },
      ],
      [{ cardId: "b", deckId: "d1", sectionId: null }],
    ]);
  });
});

describe("Undo", () => {
  it("names the cards a move back left in the other deck", async () => {
    api.editCards
      .mockResolvedValueOnce({
        results: [
          { id: "a", status: "updated" },
          { id: "b", status: "updated" },
        ],
      })
      .mockResolvedValueOnce({
        results: [
          { id: "a", status: "updated" },
          { id: "b", status: "error", code: "unavailable", error: "offline" },
        ],
      });
    const moving = moveCardsToDeck(qc, "d1", ["a", "b"], "d2");
    await expect(moving.undo(await moving.done)).resolves.toEqual(["b"]);
    expect(ids()?.sort()).toEqual(["a", "c"]);
  });

  it("names every card when no mark came back", async () => {
    api.setCardsImportant
      .mockResolvedValueOnce({ results: [{ id: "a", status: "updated" }] })
      .mockResolvedValueOnce({
        results: [{ id: "a", status: "error", code: "unavailable", error: "offline" }],
      });
    const marking = markCards(qc, "d1", ["a"], true);
    await expect(marking.undo(await marking.done)).resolves.toEqual(["a"]);
  });
});
