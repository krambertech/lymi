import { type Break, type BreakInput, MAX_BREAK_DAYS, newId } from "@lymi/core";
import { and, asc, eq, gte, notExists } from "@lymi/core/db";
import { schema } from "../db";
import { track } from "./analytics";
import { auditStatementWhen, insertWhen } from "./audit";
import { notFound, type ServiceContext, ServiceError } from "./context";
import { dateFormatter, daysBetween } from "./days";
import { reviewZone } from "./review-days";

type BreakRow = typeof schema.breaks.$inferSelect;

const asBreak = (row: Pick<BreakRow, "startsOn" | "endsOn">): Break => ({
  start: row.startsOn,
  end: row.endsOn,
});

const learnerOnly = (ctx: ServiceContext, what: string) => {
  if (ctx.actor !== "user") throw new ServiceError("forbidden", `Only the learner can ${what}.`);
};

async function learnerToday(ctx: ServiceContext) {
  return dateFormatter(await reviewZone(ctx)).format(new Date());
}

const stillOn = (ctx: ServiceContext, today: string) =>
  and(eq(schema.breaks.userId, ctx.userId), gte(schema.breaks.endsOn, today));

async function breakStillOn(ctx: ServiceContext, today: string): Promise<BreakRow | undefined> {
  const [row] = await ctx.db
    .select()
    .from(schema.breaks)
    .where(stillOn(ctx, today))
    .orderBy(asc(schema.breaks.startsOn))
    .limit(1);
  return row;
}

const raced = () =>
  new ServiceError("conflict", "The break changed while this was saved. Try again.");

export async function planBreak(ctx: ServiceContext, input: BreakInput): Promise<Break> {
  learnerOnly(ctx, "plan a break");
  const today = await learnerToday(ctx);
  const existing = await breakStillOn(ctx, today);
  const running = existing && existing.startsOn <= today;

  if (running && input.start !== existing.startsOn) {
    throw new ServiceError(
      "invalid",
      `This break started on ${existing.startsOn}, so it keeps that start. Change its end instead.`,
    );
  }
  if (!running && input.start < today) {
    throw new ServiceError("invalid", "A break starts today or later.");
  }
  if (input.end < input.start) {
    throw new ServiceError("invalid", "A break ends on or after the day it starts.");
  }
  if (input.end < today) {
    throw new ServiceError("invalid", "A break ends today or later.");
  }
  const days = daysBetween(input.start, input.end) + 1;
  if (days > MAX_BREAK_DAYS) {
    throw new ServiceError("invalid", `A break is at most ${MAX_BREAK_DAYS} days.`);
  }

  const now = new Date();
  const details = { start: input.start, end: input.end };
  if (existing) {
    if (existing.startsOn === input.start && existing.endsOn === input.end)
      return asBreak(existing);
    const [moved] = await ctx.db.batch([
      ctx.db
        .update(schema.breaks)
        .set({ startsOn: input.start, endsOn: input.end, updatedAt: now })
        .where(
          and(
            eq(schema.breaks.id, existing.id),
            eq(schema.breaks.startsOn, existing.startsOn),
            eq(schema.breaks.endsOn, existing.endsOn),
          ),
        )
        .returning({ id: schema.breaks.id }),
      auditStatementWhen(
        ctx,
        { entity: "break", action: "edit", id: existing.id, details },
        schema.breaks,
        and(
          eq(schema.breaks.id, existing.id),
          eq(schema.breaks.startsOn, input.start),
          eq(schema.breaks.endsOn, input.end),
        )!,
      ),
    ]);
    if (!moved.length) throw raced();
  } else {
    const id = newId();
    await ctx.db.batch([
      insertWhen(
        ctx.db,
        schema.breaks,
        { id, userId: ctx.userId, startsOn: input.start, endsOn: input.end },
        schema.user,
        and(
          eq(schema.user.id, ctx.userId),
          notExists(ctx.db.select().from(schema.breaks).where(stillOn(ctx, today))),
        )!,
      ),
      auditStatementWhen(
        ctx,
        { entity: "break", action: "plan", id, details },
        schema.breaks,
        eq(schema.breaks.id, id),
      ),
    ]);
    const [landed] = await ctx.db
      .select({ id: schema.breaks.id })
      .from(schema.breaks)
      .where(eq(schema.breaks.id, id));
    if (!landed) throw raced();
  }

  track(ctx.analytics, {
    name: "break_planned",
    days,
    lead_days: Math.max(0, daysBetween(today, input.start)),
    edited: !!existing,
  });
  return { start: input.start, end: input.end };
}

export async function endBreak(ctx: ServiceContext): Promise<void> {
  learnerOnly(ctx, "end a break");
  const today = await learnerToday(ctx);
  const existing = await breakStillOn(ctx, today);
  if (!existing) throw notFound("Break");
  const running = existing.startsOn <= today;
  const unchanged = and(
    eq(schema.breaks.id, existing.id),
    eq(schema.breaks.startsOn, existing.startsOn),
    eq(schema.breaks.endsOn, existing.endsOn),
  )!;
  const details = { start: existing.startsOn, end: existing.endsOn };

  if (running && existing.endsOn === today) return;
  const audited = (action: "end" | "cancel") =>
    auditStatementWhen(
      ctx,
      { entity: "break", action, id: existing.id, details },
      schema.breaks,
      unchanged,
    );
  if (running) {
    const [, moved] = await ctx.db.batch([
      audited("end"),
      ctx.db
        .update(schema.breaks)
        .set({ endsOn: today, updatedAt: new Date() })
        .where(unchanged)
        .returning({ id: schema.breaks.id }),
    ]);
    if (!moved.length) throw raced();
  } else {
    const [, gone] = await ctx.db.batch([
      audited("cancel"),
      ctx.db.delete(schema.breaks).where(unchanged).returning({ id: schema.breaks.id }),
    ]);
    if (!gone.length) throw raced();
  }

  track(ctx.analytics, {
    name: "break_ended",
    stage: running ? "running" : "planned",
    days_left: running
      ? daysBetween(today, existing.endsOn)
      : daysBetween(existing.startsOn, existing.endsOn) + 1,
  });
}
