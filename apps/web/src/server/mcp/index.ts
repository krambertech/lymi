import { requireMcpAuth } from "@better-auth/mcp";
import { AppLanguage, IMAGE_LIMITS } from "@lymi/core";
import { createMcpHandler } from "agents/mcp/server";
import { assistantClientOf } from "../assistant-client";
import type { Auth } from "../auth";
import type { Db } from "../db";
import { type Bindings, publisherEmails } from "../env";
import { parseJson, unlessUnreadable } from "../parse";
import { productAnalytics, reportServerException } from "../posthog";
import { getSettings } from "../services";
import { analyticsContextFor } from "../services/analytics-context";
import { clientNames, grantedScope } from "../services/connected-apps";
import { enrichmentQueue } from "../services/enrichment";
import { readAtMost } from "../services/images";
import { catchUpStates } from "../services/modes";
import { buildMcpServer, type McpPrincipal } from "./server";

/** The scopes an MCP client is told to ask for. offline_access buys it a refresh token. */
export const MCP_CHALLENGE_SCOPES = ["read", "write", "offline_access"] as const;

/**
 * `requireMcpAuth` verifies the JWT and answers a bad token with the RFC 9728 challenge;
 * `authorizeMcpClaims` then checks the live consent.
 */
export function handleMcpRequest(
  request: Request,
  deps: { auth: Auth; db: Db; env: Bindings; defer?: (work: Promise<unknown>) => void },
): Promise<Response> {
  const protectedHandler = requireMcpAuth(
    deps.auth,
    async (req, claims) => {
      const principal = await authorizeMcpClaims(claims, deps);
      if (principal instanceof Response) return principal;
      await catchUpStates(deps.db, principal.ctx.userId);
      return handleVerifiedMcpRequest(req, principal, deps.env);
    },
    { resource: mcpResource(deps.env), challengeScopes: MCP_CHALLENGE_SCOPES },
  );
  return protectedHandler(request);
}

/** `wrangler types` narrows PRODUCT_URL to the production literal; tests and local dev use others. */
type ProductOrigin = { PRODUCT_URL: string };

/** The protected resource identifier every access token is bound to. */
export function mcpResource(env: ProductOrigin): string {
  return `${env.PRODUCT_URL}/mcp`;
}

export function mcpResourceMetadataUrl(env: ProductOrigin): string {
  return new URL("/.well-known/oauth-protected-resource/mcp", env.PRODUCT_URL).toString();
}

/** A disconnect deletes the consent but not the token, so consent decides access and scope. */
export async function authorizeMcpClaims(
  claims: Record<string, unknown>,
  deps: {
    db: Db;
    defer?: (work: Promise<unknown>) => void;
    env: ProductOrigin &
      Partial<
        Pick<
          Bindings,
          | "PRIVATE_IMAGES"
          | "IMAGES"
          | "OPENAI_API_KEY"
          | "ENRICH_WORKFLOW"
          | "EVENTS"
          | "POSTHOG_PROJECT_TOKEN"
          | "APP_PREVIEW"
          | "CF_VERSION_METADATA"
          | "PUBLISHER_EMAILS"
          | "PUBLIC_SITE_URL"
        >
      >;
  },
): Promise<McpPrincipal | Response> {
  const userId = typeof claims.sub === "string" ? claims.sub : null;
  const clientId = typeof claims.client_id === "string" ? claims.client_id : null;
  if (!userId || !clientId) {
    return unauthorized(deps.env, "The access token does not name a learner and a client");
  }
  const consent = await grantedScope({ db: deps.db, userId }, clientId);
  if (!consent) {
    return unauthorized(deps.env, "This connection was disconnected in Lymi. Sign in again.");
  }
  const tokenWrites = scopesOf(claims.scope).has("write");
  // The app's own name, kept on every row it writes so a disconnect does not erase who wrote.
  const named = (await clientNames({ db: deps.db }, [clientId])).get(clientId);
  const { appLanguage } = await getSettings({ db: deps.db, userId, actor: "mcp" });
  return {
    ctx: {
      db: deps.db,
      userId,
      actor: "mcp",
      analytics: productAnalytics(
        deps.env,
        userId,
        deps.defer,
        analyticsContextFor(deps.db, userId),
      ),
      client: clientId,
      ...(named ? { clientName: named } : {}),
    },
    scope: tokenWrites && consent === "write" ? "write" : "read",
    reportError: async (error, tool) => {
      const work = reportServerException(deps.env, error, {
        route: `mcp/${tool}`,
        method: "MCP",
        userId,
      });
      if (deps.defer) deps.defer(work);
      else await work;
    },
    resourceMetadataUrl: mcpResourceMetadataUrl(deps.env),
    images:
      deps.env.PRIVATE_IMAGES && deps.env.IMAGES
        ? { bucket: deps.env.PRIVATE_IMAGES, images: deps.env.IMAGES }
        : undefined,
    enrichment: enrichmentQueue(deps.env),
    publishers: publisherEmails(deps.env),
    appLanguage: AppLanguage.catch("en").parse(appLanguage),
    assistant: assistantClientOf(clientId, deps.env.PUBLIC_SITE_URL),
  };
}

/** Split from the auth checks so the transport can be tested alone. */
export async function handleVerifiedMcpRequest(
  req: Request,
  principal: McpPrincipal,
  env: ProductOrigin,
): Promise<Response> {
  const handler = createMcpHandler(() => buildMcpServer(principal), {
    route: "/mcp",
    allowedHostnames: [new URL(env.PRODUCT_URL).hostname],
  });
  if (req.method !== "POST") return handler.fetch(req);
  const bytes = await unlessUnreadable(() => readAtMost(req.body, MAX_MCP_REQUEST_BYTES));
  if (bytes === null) return requestTooLarge();
  return handler.fetch(new Request(req, { method: "POST", body: bytes ?? "" }), {
    parsedBody: parseJson(new TextDecoder().decode(bytes)),
  });
}

const BASE64_PICTURE_BYTES = Math.ceil(IMAGE_LIMITS.maxBytes / 3) * 4;
const MAX_MCP_REQUEST_BYTES = BASE64_PICTURE_BYTES + 1024 * 1024;

function requestTooLarge(): Response {
  return Response.json(
    {
      jsonrpc: "2.0",
      error: { code: -32000, message: `Request body exceeds ${MAX_MCP_REQUEST_BYTES} bytes` },
      id: null,
    },
    { status: 413 },
  );
}

/** The `scope` claim is a space-separated string by RFC 9068; some issuers send an array. */
function scopesOf(claim: unknown): Set<string> {
  if (typeof claim === "string") return new Set(claim.split(" ").filter(Boolean));
  if (Array.isArray(claim)) return new Set(claim.filter((s): s is string => typeof s === "string"));
  return new Set();
}

function unauthorized(env: ProductOrigin, message: string): Response {
  const challenge = [
    `resource_metadata="${mcpResourceMetadataUrl(env)}"`,
    `scope="${MCP_CHALLENGE_SCOPES.join(" ")}"`,
    `error="invalid_token"`,
    `error_description="${message}"`,
  ].join(", ");
  return new Response(
    JSON.stringify({ jsonrpc: "2.0", error: { code: -32000, message }, id: null }),
    {
      status: 401,
      headers: { "content-type": "application/json", "www-authenticate": `Bearer ${challenge}` },
    },
  );
}
