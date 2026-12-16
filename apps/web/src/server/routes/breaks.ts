import { Break, BreakInput, MAX_BREAK_DAYS, OkOut } from "@lymi/core";
import { Hono } from "hono";
import { body, ctxOf, describe } from "../http";
import type { AppEnv } from "../index";
import { endBreak, planBreak } from "../services";

export const breaks = new Hono<AppEnv>();

const LEARNER_ONLY = "Session only. Any API key or token gets 403.";

breaks.put(
  "/",
  describe({
    tags: ["Review"],
    summary: "Plan a break, or change the planned one",
    learnerOnly: true,
    description: `${LEARNER_ONLY} Plans a break of up to ${MAX_BREAK_DAYS} days, both ends included, on the learner's review days. It starts today or later and ends on or after its start. One break is planned or running at a time: a call while one is replaces its dates, and a running break keeps its start and cannot end before today. A day inside the break keeps the streak without growing it, a day whose goal is met still grows it, and no reminder is sent. Scheduling is untouched. Read breaks in \`GET /api/stats/streak\`.`,
    ok: { schema: Break, description: "The break as saved" },
    errors: [400, 409],
  }),
  body(BreakInput, "break"),
  async (c) => c.json(await planBreak(ctxOf(c), c.req.valid("json"))),
);

breaks.delete(
  "/",
  describe({
    tags: ["Review"],
    summary: "Cancel or end the break",
    learnerOnly: true,
    description: `${LEARNER_ONLY} Cancels a break that has not started. A running break ends today instead, so today stays covered and ending it never costs the streak. 404 when no break is planned or running.`,
    ok: { schema: OkOut, description: "Cancelled or ended" },
    errors: [404, 409],
  }),
  async (c) => {
    await endBreak(ctxOf(c));
    return c.json({ ok: true as const });
  },
);
