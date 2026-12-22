import { AppLanguage, boundedRecord, parsedLater } from "@lymi/core";
import { EMAIL_KINDS } from "@lymi/core/analytics";
import { type Context, Hono } from "hono";
import { z } from "zod";
import { devPersonaCookieName } from "../../shared/cookies";
import { safeProductReturnPath } from "../../shared/origins";
import type { Auth } from "../auth";
import type { Db } from "../db";
import { commandState, commands, summarize } from "../dev/commands";
import { callAsMcp, devHostPage, devHostView } from "../dev/mcp-host";
import {
  accountPersona,
  DEV_PASSWORD,
  librarySize,
  type Persona,
  personaEmail,
  personaFor,
  personas,
} from "../dev/personas";
import { EMAIL_SAMPLES } from "../email/samples";
import { devToolsEnabled, operatorEmails } from "../env";
import { body, describe, query, reader } from "../http";
import type { AppEnv } from "../index";
import { log } from "../log";
import {
  addSampleCards,
  asClaude,
  deletePersonaAccount,
  devCounts,
  enrichSampleCards,
  markEnriched,
  ownersDeck,
  reachGoal,
  recallCards,
  resetAccount,
  type SeedDeps,
  seedOftenForgotten,
  seedPersona,
  setDue,
  slipCards,
} from "../services/dev";
import {
  EMAIL_FROM,
  latestLocalEmail,
  OPERATOR_INBOX,
  renderTransactionalEmail,
  sendEmailPreview,
} from "../services/email";
import { composeLearning } from "../services/learning-email";
import { queueFit, tunedWeights } from "../services/scheduler";
import { getSettings } from "../services/settings";

/**
 * Local development and isolated app previews only. One URL signs a persona in, one call
 * seeds or empties an account, and one moves due dates. Every route answers 404 unless its
 * runtime gate is valid, and none of them is in the OpenAPI document.
 *
 * Mounted above `authenticate`: sign-in has no session yet, and the rest check for one here.
 */
export const dev = new Hono<AppEnv>();

dev.use("*", async (c, next) => {
  if (!devToolsEnabled(c.env)) return c.json({ error: "Not found" }, 404);
  await next();
});

const summary = (p: Persona) => ({
  id: p.id,
  name: p.name,
  email: personaEmail(p.id),
  description: p.description,
  group: p.group,
  /** Sign-in lands on a screen of its own, so the palette asks for no other. */
  landing: Boolean(p.landing),
  appLanguage: p.appLanguage,
  decks: p.decks.filter((d) => !d.archived).length,
  cards: p.decks.filter((d) => !d.archived).flatMap((d) => d.cards.filter((c) => !c.archived))
    .length,
  dueNow: p.dueNow,
  library: librarySize(p),
});

dev.get("/personas", describe({ hide: true, open: true }), (c) =>
  c.json({ personas: personas.map(summary), signInUrl: "/api/dev/sign-in?as=<id>" }),
);

const OutboxBody = z.object({
  to: z.string().trim().toLowerCase().email().max(254),
});

dev.post(
  "/outbox",
  describe({ hide: true, open: true }),
  body(OutboxBody, "outbox request"),
  (c) => {
    const message = latestLocalEmail(c.req.valid("json").to);
    return message ? c.json({ message }) : c.json({ error: "Email not found" }, 404);
  },
);

const EmailPreviewQuery = z.object({
  kind: z.enum(EMAIL_KINDS),
  language: AppLanguage.default("en"),
});

const emailOrigins = (env: AppEnv["Bindings"]) => ({
  productUrl: env.PRODUCT_URL,
  siteUrl: env.PUBLIC_SITE_URL ?? "https://lymi.app",
});

/** The kinds the `/emails` page lists, and the operator addresses it may send to. */
dev.get("/emails", describe({ hide: true, open: true }), (c) =>
  c.json({
    kinds: EMAIL_KINDS,
    operators: [...operatorEmails(c.env)],
    canSend: Boolean(c.env.RESEND_API_KEY),
  }),
);

/** One kind rendered with its sample, through the renderer production sends with. */
dev.get(
  "/emails/render",
  describe({ hide: true, open: true }),
  query(EmailPreviewQuery, "email preview"),
  async (c) => {
    const { kind, language } = c.req.valid("query");
    const message = await renderTransactionalEmail(
      kind,
      language,
      EMAIL_SAMPLES[kind],
      emailOrigins(c.env),
    );
    return c.json({
      ...message,
      from: `${EMAIL_FROM.name} <${EMAIL_FROM.email}>`,
      replyTo:
        kind === "feedback"
          ? EMAIL_SAMPLES.feedback.feedback?.from
          : kind === "content-report"
            ? EMAIL_SAMPLES["content-report"].contentReport?.reporter
            : OPERATOR_INBOX,
      to: kind === "feedback" || kind === "content-report" ? OPERATOR_INBOX : "anna@example.com",
    });
  },
);

const EmailSendBody = EmailPreviewQuery.extend({
  to: z.string().trim().toLowerCase().email().max(254),
});

/** Sends the preview for real through Resend, only to an operator address. */
dev.post(
  "/emails/send",
  describe({ hide: true, open: true }),
  body(EmailSendBody, "email preview"),
  async (c) => {
    const { kind, language, to } = c.req.valid("json");
    if (!operatorEmails(c.env).has(to)) {
      return c.json({ error: "Previews go only to OPERATOR_EMAILS addresses" }, 403);
    }
    const message = await renderTransactionalEmail(
      kind,
      language,
      EMAIL_SAMPLES[kind],
      emailOrigins(c.env),
    );
    // A learning email sends with its unsubscribe pair, because Gmail weighs it when filing mail.
    await sendEmailPreview(
      c.env,
      message,
      to,
      kind.startsWith("learning-")
        ? {
            "List-Unsubscribe": "<https://my.lymi.app/api/email/unsubscribe/sample>",
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          }
        : undefined,
    );
    return c.json({ ok: true });
  },
);

/** A learning email for a persona, as the cron would send it, so its links can be opened locally. */
dev.post(
  "/emails/learning",
  describe({ hide: true, open: true }),
  body(
    z.object({
      as: z.string().max(100),
      step: z.enum(["first", "how", "nodeck", "next", "back", "last"]),
    }),
    "learning email",
  ),
  async (c) => {
    const { as, step } = c.req.valid("json");
    const persona = personas.find((p) => p.id === as);
    if (!persona) return c.json({ error: "Unknown persona" }, 400);
    const { userId } = await signInPersona(c.get("auth"), c.get("db"), persona);
    const ctx = { db: c.get("db"), userId, actor: "system" as const };
    return c.json(await composeLearning(c.env, ctx, step, "en", "en", new Date()));
  },
);

const SignInQuery = z.object({
  as: z
    .string()
    .max(100)
    .default("learner")
    .refine((id) => personas.some((p) => p.id === id), "Unknown persona"),
  /** Where to land after sign-in. A product path; anything else falls back to Today. */
  returnTo: z.string().max(2048).optional(),
  /** `reset=1` reseeds even when the account already has data. */
  reset: z.literal("1").optional(),
  /** `seed=0` signs in without touching the data. */
  seed: z.literal("0").optional(),
});

/**
 * Become a persona. Creates the account on first use, seeds it when it is empty, and sets
 * the session cookie. A GET redirects into the app so a browser can be pointed at the URL;
 * a POST answers JSON for the panel and the CLI. Both carry the same cookies.
 */
dev.on(
  ["GET", "POST"],
  "/sign-in",
  describe({ hide: true, open: true }),
  query(SignInQuery, "query"),
  async (c) => {
    const { as, returnTo, reset, seed } = c.req.valid("query");
    const persona = personas.find((p) => p.id === as);
    if (!persona) return c.json({ error: "Unknown persona" }, 400);

    const signed = await signInPersona(c.get("auth"), c.get("db"), persona);
    const ctx = { db: c.get("db"), userId: signed.userId, actor: "user" as const };
    const deps = seedDeps(c);

    let seeded = false;
    if (seed !== "0") {
      const counts = await devCounts(ctx);
      // A persona that lands somewhere is a moment, like Tomás before Welcome, so it starts over each time.
      if (reset === "1" || counts.decks === 0 || persona.landing) {
        await seedPersona(ctx, persona, deps);
        seeded = true;
      }
    }
    // Only a browser lands anywhere, and finding the deck may seed its owner, which seed=0 forbids.
    const landing =
      c.req.method === "GET" && !returnTo && seed !== "0"
        ? await landingPath(c.get("db"), persona, deps)
        : null;

    const headers = new Headers();
    for (const cookie of signed.cookies) headers.append("set-cookie", cookie);
    // Read by the client on boot: a change of persona throws the persisted query cache away.
    headers.append(
      "set-cookie",
      `${devPersonaCookieName(c.env.PRODUCT_URL)}=${persona.id}; Path=/; SameSite=Lax`,
    );

    if (c.req.method === "GET") {
      const destination = new URL(landing ?? safeProductReturnPath(returnTo), c.env.PRODUCT_URL);
      headers.set("location", destination.toString());
      return new Response(null, { status: 303, headers });
    }
    // Built by hand: folding Headers into an object for c.json() keeps only the last cookie.
    headers.set("content-type", "application/json");
    const body = {
      persona: summary(persona),
      created: signed.created,
      seeded,
      counts: await devCounts(ctx),
    };
    return new Response(JSON.stringify(body), { status: 200, headers });
  },
);

/** Accounts a seed reaches beyond its own, created through sign-up like a persona's, and the picture store. */
function seedDeps(c: Context<AppEnv>): SeedDeps {
  return {
    account: async (id) => {
      const persona = accountPersona(id);
      if (!persona) throw new Error(`No account named ${id}`);
      return (await signInPersona(c.get("auth"), c.get("db"), persona)).userId;
    },
    // App previews bind no picture store, so their personas seed without pictures.
    images:
      c.env.PRIVATE_IMAGES && c.env.IMAGES
        ? { bucket: c.env.PRIVATE_IMAGES, images: c.env.IMAGES }
        : undefined,
  };
}

/** Today with the deck a persona joined before getting set up, as the return from a join link opens it. */
async function landingPath(db: Db, persona: Persona, deps: SeedDeps): Promise<string | null> {
  if (!persona.landing) return null;
  const found = await ownersDeck(db, persona.landing.welcomeWith, deps);
  return found ? "/today" : null;
}

/** Answers signed out too, so the CLI can tell a typo from a command before signing anyone in. */
dev.get("/commands", describe({ hide: true, open: true }), async (c) => {
  const session = await c.get("auth").api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ commands: summarize(null) });
  const ctx = { db: c.get("db"), userId: session.user.id, actor: "user" as const };
  return c.json({ commands: summarize(await commandState(ctx, await devCounts(ctx))) });
});

/** The routes below act on the signed-in account, whichever persona or real account it is. */
dev.use("*", async (c, next) => {
  const session = await c.get("auth").api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "Sign in required" }, 401);
  c.set("user", session.user);
  c.set("actor", "user");
  c.set("scope", "write");
  await next();
});

function ctxOf(c: Context<AppEnv>) {
  return { db: c.get("db"), userId: c.get("user").id, actor: "user" as const };
}

dev.get("/state", describe({ hide: true, open: true }), async (c) => {
  const user = c.get("user");
  const ctx = ctxOf(c);
  const persona = personaFor(user.email);
  const [counts, settings] = await Promise.all([devCounts(ctx), getSettings(ctx)]);
  return c.json({
    user: { id: user.id, name: user.name, email: user.email },
    persona: persona ? summary(persona) : null,
    counts,
    settings: { appLanguage: settings.appLanguage, meaningLanguage: settings.meaningLanguage },
  });
});

const CommandBody = z.object({ count: z.number().int().min(1).optional() });

dev.post(
  "/commands/:id",
  describe({ hide: true, open: true }),
  body(CommandBody, "command"),
  async (c) => {
    const command = commands.find((cmd) => cmd.id === c.req.param("id"));
    if (!command) return c.json({ error: "Unknown command" }, 404);
    const ctx = ctxOf(c);
    const reason = command.blocked(await commandState(ctx, await devCounts(ctx)));
    if (reason) return c.json({ error: reason }, 409);
    const asked = c.req.valid("json").count ?? command.count?.default ?? 1;
    const count = Math.min(asked, command.count?.max ?? asked);
    const note = await command.run(ctx, {
      count,
      persona: personaFor(c.get("user").email),
      deps: seedDeps(c),
    });
    return c.json({ note, counts: await devCounts(ctx) });
  },
);

const readLocale = reader(AppLanguage.catch("en"), "app language");

/** The MCP Apps view in a stand-in host, for working on it without an assistant. ADR 0026. */
dev.get("/mcp-host", describe({ hide: true, open: true }), async (c) => {
  const settings = await getSettings(ctxOf(c));
  const width = Number(c.req.query("width") ?? 640);
  return c.html(
    devHostPage({
      view: devHostView(c.req.query("view")),
      origin: c.env.PRODUCT_URL,
      locale: readLocale(c.req.query("locale") ?? settings.appLanguage).data ?? "en",
      theme: c.req.query("theme") === "dark" ? "dark" : "light",
      width: Number.isFinite(width) ? width : 640,
      deepLink: c.req.query("deeplink"),
    }),
  );
});

const McpCallBody = z.object({
  name: z.string().min(1).max(100),
  arguments: boundedRecord(z.string().max(100), parsedLater("MCP tool"), 100).default({}),
});

dev.post(
  "/mcp-host/call",
  describe({ hide: true, open: true }),
  body(McpCallBody, "mcp-call"),
  async (c) => {
    const { name, arguments: args } = c.req.valid("json");
    return c.json(
      await callAsMcp({ db: c.get("db"), env: c.env, userId: c.get("user").id }, name, args),
    );
  },
);

const SeedBody = z.object({
  /** Which persona's data to load. Defaults to the account's own persona, then `learner`. */
  persona: z.string().max(100).optional(),
});

dev.post("/seed", describe({ hide: true, open: true }), body(SeedBody, "seed"), async (c) => {
  const { persona: id } = c.req.valid("json");
  const persona = id
    ? personas.find((p) => p.id === id)
    : (personaFor(c.get("user").email) ?? personas.find((p) => p.id === "learner"));
  if (!persona) return c.json({ error: "Unknown persona" }, 400);
  const counts = await seedPersona(ctxOf(c), persona, seedDeps(c));
  return c.json({ persona: summary(persona), counts });
});

dev.post("/reset", describe({ hide: true, open: true }), async (c) => {
  const ctx = ctxOf(c);
  await resetAccount(ctx, seedDeps(c).images?.bucket);
  return c.json({ counts: await devCounts(ctx) });
});

const DueBody = z.object({
  count: z.union([z.number().int().min(0).max(10_000), z.literal("all")]),
});

dev.post("/due", describe({ hide: true, open: true }), body(DueBody, "due"), async (c) => {
  const ctx = ctxOf(c);
  const due = await setDue(ctx, c.req.valid("json").count);
  return c.json({ due, counts: await devCounts(ctx) });
});

const CountBody = z.object({ count: z.number().int().min(1).max(200) });

// Cards an assistant adds, named as Claude, so Activity shows a connected app's write.
dev.post("/cards", describe({ hide: true, open: true }), body(CountBody, "cards"), async (c) => {
  const ctx = ctxOf(c);
  const added = await addSampleCards(asClaude(ctx), c.req.valid("json").count);
  return c.json({ added, counts: await devCounts(ctx) });
});

dev.post("/enrich", describe({ hide: true, open: true }), body(CountBody, "enrich"), async (c) => {
  const ctx = ctxOf(c);
  const enriched = await enrichSampleCards(ctx, c.req.valid("json").count);
  return c.json({ enriched, counts: await devCounts(ctx) });
});

const RecallBody = z.object({
  count: z.number().int().min(1).max(200),
  rating: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).optional(),
});

dev.post("/recall", describe({ hide: true, open: true }), body(RecallBody, "recall"), async (c) => {
  const ctx = ctxOf(c);
  const { count, rating } = c.req.valid("json");
  const graded = await recallCards(ctx, count, rating);
  return c.json({ graded, counts: await devCounts(ctx) });
});

dev.post("/goal", describe({ hide: true, open: true }), async (c) => {
  const ctx = ctxOf(c);
  const graded = await reachGoal(ctx);
  return c.json({ graded, counts: await devCounts(ctx) });
});

dev.post("/slip", describe({ hide: true, open: true }), body(CountBody, "slip"), async (c) => {
  const ctx = ctxOf(c);
  const slipped = await slipCards(ctx, c.req.valid("json").count);
  return c.json({ slipped, counts: await devCounts(ctx) });
});

dev.post("/schedule-fit", describe({ hide: true, open: true }), async (c) => {
  const instance = await queueFit(
    c.get("db"),
    c.env.FIT_WORKFLOW,
    { userId: c.get("user").id, trigger: "import" },
    new Date(),
  );
  if (!instance) return c.json({ error: "A fit is already queued" }, 409);
  return c.json({ id: instance.id });
});

dev.get("/schedule-fit/:id", describe({ hide: true, open: true }), async (c) => {
  const instance = await c.env.FIT_WORKFLOW.get(c.req.param("id"));
  const [status, weights] = await Promise.all([
    instance.status(),
    tunedWeights(c.get("db"), c.get("user").id),
  ]);
  return c.json({ status: status.status, output: status.output, error: status.error, weights });
});

const OftenForgottenBody = z.object({ hinted: z.boolean().optional() });

// Often-forgotten cards with no hint, so review's offer to write one can be seen and tested.
dev.post(
  "/often-forgotten",
  describe({ hide: true, open: true }),
  body(OftenForgottenBody, "often-forgotten"),
  async (c) => {
    const ctx = ctxOf(c);
    const seeded = await seedOftenForgotten(ctx, c.req.valid("json"));
    return c.json({ ...seeded, counts: await devCounts(ctx) });
  },
);

const EnrichedBody = z.object({
  fields: z
    .array(z.enum(["meaning", "example", "pronunciation"]))
    .min(1)
    .max(3),
});

dev.post(
  "/cards/:id/enriched",
  describe({ hide: true, open: true }),
  body(EnrichedBody, "enriched"),
  async (c) => {
    const marked = await markEnriched(ctxOf(c), c.req.param("id"), c.req.valid("json").fields);
    return marked ? c.json({ ok: true }) : c.json({ error: "Card not found" }, 404);
  },
);

/**
 * Sign the persona's account in through Better Auth's own email flow, creating it on first
 * use. The password is fixed and public; the accounts exist only in disposable data stores.
 *
 * Sign-up issues no session while verification is required, so a fresh persona signs in on a
 * second call. It succeeds because a persona account is created already confirmed.
 *
 * A store that outlives a change to `DEV_PASSWORD` holds personas whose stored password is
 * the old one, and no public endpoint sets a password without a link from an inbox a persona
 * does not have. A fixture whose password no longer matches its definition is rebuilt, and
 * the caller reseeds it.
 */
async function signInPersona(auth: Auth, db: Db, persona: Persona) {
  const email = personaEmail(persona.id);
  const signIn = () =>
    auth.api.signInEmail({ body: { email, password: DEV_PASSWORD }, asResponse: true });

  const attempt = await signIn();
  if (attempt.ok) return await sessionFrom(attempt, false);

  const created = await auth.api.signUpEmail({
    body: { email, password: DEV_PASSWORD, name: persona.name },
    asResponse: true,
  });
  if (!created.ok) throw new Error(`Could not create ${email}: ${await created.text()}`);

  const signedIn = await signIn();
  if (signedIn.ok) return await sessionFrom(signedIn, true);

  // The account is there and its password is not this one, so the fixture is stale.
  log.warn("stale_persona_rebuilt");
  await deletePersonaAccount(db, email);
  const rebuilt = await auth.api.signUpEmail({
    body: { email, password: DEV_PASSWORD, name: persona.name },
    asResponse: true,
  });
  if (!rebuilt.ok) throw new Error(`Could not rebuild ${email}: ${await rebuilt.text()}`);

  const final = await signIn();
  if (!final.ok) throw new Error(`Could not sign ${email} in: ${await final.text()}`);
  return await sessionFrom(final, true);
}

async function sessionFrom(response: Response, created: boolean) {
  const data = (await response.json()) as { user?: { id?: string } };
  const userId = data.user?.id;
  if (!userId) throw new Error("Sign-in response carried no user");
  return { userId, created, cookies: response.headers.getSetCookie() };
}
