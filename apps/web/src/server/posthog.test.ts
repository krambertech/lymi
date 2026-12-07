import { gunzipSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { productAnalytics, reportServerException } from "./posthog";
import { track } from "./services/analytics";

const production = { PRODUCT_URL: "https://my.lymi.app", POSTHOG_PROJECT_TOKEN: "phc_test" };

function interceptedEvents() {
  const bodies: string[] = [];
  const fetch = vi.fn(async (_url: unknown, init: RequestInit | undefined) => {
    bodies.push(
      typeof init?.body === "string" ? init.body : gunzipSync(init?.body as Uint8Array).toString(),
    );
    return new Response('{"status":1}', { status: 200 });
  });
  vi.stubGlobal("fetch", fetch);
  return { fetch, bodies };
}

afterEach(() => vi.unstubAllGlobals());

describe("PostHog delivery", () => {
  it("mirrors actions with an opaque learner ID and no extra content", async () => {
    const { fetch, bodies } = interceptedEvents();
    const writeDataPoint = vi.fn();
    const analytics = productAnalytics(
      { ...production, EVENTS: { writeDataPoint } as AnalyticsEngineDataset },
      "learner-1",
      undefined,
      async () => ({ allowed: true, ui_locale: "uk", recall_level: 95, is_internal: true }),
    );
    const event = {
      name: "card_added" as const,
      source: "manual" as const,
      count: 2,
      term: "private term",
    };
    await analytics.run(async () => track(analytics, event));
    expect(writeDataPoint).toHaveBeenCalledOnce();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0]?.[0]).toContain("https://eu.i.posthog.com");
    const body = JSON.parse(bodies[0] ?? "{}");
    expect(body.batch[0]).toMatchObject({
      event: "card_added",
      distinct_id: "learner-1",
      properties: {
        count: 2,
        source: "manual",
        $geoip_disable: true,
        ui_locale: "uk",
        $set: { ui_locale: "uk", recall_level: 95, is_internal: true },
      },
    });
    expect(bodies.join()).not.toContain("private term");
  });

  it("names the phone release behind an outcome the phone asked for", async () => {
    const { bodies } = interceptedEvents();
    const analytics = productAnalytics(production, "learner-1", undefined, async () => ({
      allowed: true,
      ui_locale: "en",
      phone: { platform: "ios", version: "1.2.0", build: "34" },
    }));
    await analytics.run(async () =>
      track(analytics, { name: "review_graded", mode: "term_to_meaning", grade: 3 }),
    );
    const body = JSON.parse(bodies[0] ?? "{}");
    expect(body.batch[0].properties).toMatchObject({
      surface: "worker",
      client: "phone",
      $os: "iOS",
      $app_version: "1.2.0",
      $app_build: "34",
    });
  });

  it("names the entry point of a phone request made without the app open", async () => {
    const { bodies } = interceptedEvents();
    const analytics = productAnalytics(production, "learner-1", undefined, async () => ({
      allowed: true,
      ui_locale: "en",
      phone: { platform: "ios", version: "1.2.0", entry: "shortcut" },
    }));
    await analytics.run(async () =>
      track(analytics, { name: "cards_added", source: "typed", count: 1, fields: [] }),
    );
    const body = JSON.parse(bodies[0] ?? "{}");
    expect(body.batch[0].properties).toMatchObject({
      client: "phone",
      entry: "shortcut",
      source: "typed",
    });
  });

  it("suppresses product events without consent while keeping aggregate metrics", async () => {
    const { fetch } = interceptedEvents();
    const writeDataPoint = vi.fn();
    for (const context of [undefined, async () => ({ allowed: false, ui_locale: "en" as const })]) {
      const analytics = productAnalytics(
        { ...production, EVENTS: { writeDataPoint } as AnalyticsEngineDataset },
        "learner-1",
        undefined,
        context,
      );
      await analytics.run(async () => track(analytics, { name: "signed_in" }));
    }
    expect(fetch).not.toHaveBeenCalled();
    expect(writeDataPoint).toHaveBeenCalledTimes(2);
  });

  it("redacts SDK exception messages, nested causes and context before delivery", async () => {
    const { bodies } = interceptedEvents();
    const error = new Error("SQL params private term secret-token", {
      cause: new Error("private email@example.com"),
    });
    error.stack =
      "Error: secret-token\n    at saveCard (https://my.lymi.app/assets/cards-abcd.js?token=secret-token:12:4)";
    await reportServerException(production, error, {
      route: "/api/cards/:id",
      method: "PATCH",
      userId: "learner-1",
    });
    const sent = bodies.join();
    const body = JSON.parse(bodies[0] ?? "{}");
    expect(body.batch[0].properties.$exception_list).toHaveLength(2);
    expect(body.batch[0].properties.$exception_list[0].mechanism).toMatchObject({
      type: "generic",
      exception_id: 0,
    });
    expect(body.batch[0].properties.$exception_level).toBe("error");
    expect(body.batch[0].properties.$exception_list[0].stacktrace.frames[0].platform).toBe(
      "node:javascript",
    );
    expect(sent).toContain("$exception");
    expect(sent).toContain("Unexpected error");
    expect(sent).toContain("/api/cards/:id");
    for (const privateValue of ["private term", "secret-token", "email@example.com", "SQL params"])
      expect(sent).not.toContain(privateValue);
  });

  it("never contacts PostHog in loopback, previews or unconfigured environments", async () => {
    const { fetch } = interceptedEvents();
    for (const env of [
      { ...production, PRODUCT_URL: "http://localhost:5241" },
      { ...production, APP_PREVIEW: "true" },
      { PRODUCT_URL: production.PRODUCT_URL },
    ]) {
      const analytics = productAnalytics(env, "learner-1");
      const later = vi.fn(async () => {});
      analytics.later?.(later);
      await analytics.run(async () => track(analytics, { name: "signed_in" }));
      expect(later).not.toHaveBeenCalled();
      await reportServerException(env, new Error("private"), { route: "/api/me", method: "GET" });
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it("does not fail a write or exception response when PostHog is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network unavailable")));
    const analytics = productAnalytics(production, "learner-1", undefined, async () => ({
      allowed: true,
      ui_locale: "en",
    }));
    await expect(
      analytics.run(async () => {
        track(analytics, { name: "signed_in" });
        return "saved";
      }),
    ).resolves.toBe("saved");
    await expect(
      reportServerException(production, new Error("private"), { route: "/api/me", method: "GET" }),
    ).resolves.toBeUndefined();
  });
});
