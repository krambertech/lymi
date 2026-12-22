import { and, eq } from "@lymi/core/db";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { type Db, schema } from "../db";
import type { AnalyticsWriter } from "./analytics";
import { endBreak, planBreak } from "./breaks";
import { holdNoon } from "./test-clock";
import { learner, testDb } from "./test-db";

let db: Db;
let dispose: () => Promise<void>;
beforeAll(async () => {
  holdNoon();
  ({ db, dispose } = await testDb());
}, 60000);
afterAll(async () => {
  vi.useRealTimers();
  await dispose();
});

const DAY = 24 * 60 * 60 * 1000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

async function away(id: string) {
  const capture = vi.fn();
  const analytics: AnalyticsWriter = { capture, writeDataPoint: vi.fn(), later: vi.fn() };
  const ctx = { ...(await learner(db, id, "Away")), analytics };
  const ended = () => capture.mock.calls.filter(([event]) => event.name === "break_ended");
  const audited = (action: string) =>
    db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.userId, ctx.userId),
          eq(schema.auditLog.entity, "break"),
          eq(schema.auditLog.action, action),
        ),
      );
  return { ctx, ended, audited };
}

it("ending a break that already ends today changes nothing and reports nothing", async () => {
  const { ctx, ended, audited } = await away("break-ends-today");
  await planBreak(ctx, { start: day(0), end: day(5) });
  await endBreak(ctx);
  await endBreak(ctx);
  expect(ended()).toHaveLength(1);
  expect(await audited("end")).toHaveLength(1);
});

it("a cancel that loses a race writes no audit row", async () => {
  const { ctx, audited } = await away("break-cancel-race");
  await planBreak(ctx, { start: day(2), end: day(4) });
  const results = await Promise.allSettled([endBreak(ctx), endBreak(ctx)]);
  const cancelled = results.filter((r) => r.status === "fulfilled").length;
  expect(cancelled).toBeGreaterThan(0);
  expect(await audited("cancel")).toHaveLength(cancelled);
});
