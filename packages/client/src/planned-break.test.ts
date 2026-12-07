import { MutationObserver, type MutationObserverOptions, QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "./api";
import { failedWriteCache } from "./failed-writes";
import { configureForTest } from "./test/configure";

const held = vi.hoisted(() => ({ qc: undefined as unknown }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQueryClient: () => held.qc,
  useMutation: (options: MutationObserverOptions) => {
    const observer = new MutationObserver(held.qc as QueryClient, options);
    observer.subscribe(() => {});
    return {
      isPending: false,
      isError: false,
      mutate: (variables: unknown) => void observer.mutate(variables as never).catch(() => {}),
      reset: () => observer.reset(),
    };
  },
}));

const { usePlannedBreak, withBreak } = await import("./planned-break");

const past = { start: "2026-10-01", end: "2026-10-05" };
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("the breaks after a change", () => {
  it("replaces the break still to come and keeps past ones", () => {
    const planned = { start: "2026-12-22", end: "2027-01-02" };
    const moved = { start: "2026-12-23", end: "2027-01-03" };
    expect(withBreak([past, planned], "2026-12-15", { plan: moved })).toEqual([past, moved]);
  });

  it("drops a break that has not started when it is ended", () => {
    const planned = { start: "2026-12-22", end: "2027-01-02" };
    expect(withBreak([past, planned], "2026-12-15", { end: true })).toEqual([past]);
  });

  it("ends a running break today, so today stays covered", () => {
    const running = { start: "2026-12-22", end: "2027-01-02" };
    expect(withBreak([past, running], "2026-12-27", { end: true })).toEqual([
      past,
      { start: "2026-12-22", end: "2026-12-27" },
    ]);
  });
});

describe("a break that fails to save", () => {
  let shown: string[];
  let fail: (error: Error) => void;

  beforeEach(() => {
    configureForTest(new Map());
    shown = [];
    held.qc = new QueryClient({ mutationCache: failedWriteCache((m) => shown.push(m)) });
    vi.spyOn(api, "planBreak").mockImplementation(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
  });

  it("says nothing of its own while the panel shows the error", async () => {
    usePlannedBreak().plan({ start: "2026-12-22", end: "2027-01-02" });
    await settle();
    fail(new Error("offline"));
    await settle();
    expect(shown).toEqual([]);
  });

  it("says so once the panel that would show the error has closed", async () => {
    const planned = usePlannedBreak();
    planned.plan({ start: "2026-12-22", end: "2027-01-02" });
    await settle();
    planned.stopWatching();
    fail(new Error("offline"));
    await settle();
    expect(shown).toHaveLength(1);
  });
});
