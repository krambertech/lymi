import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { onlineManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { messages } from "../../locales/en.po";

i18n.load("en", messages);
i18n.activate("en");

const { server } = vi.hoisted(() => ({
  server: {
    settings: {
      recallLevel: 0.9 as number | undefined,
      tunedSchedule: true,
      reviewsUntilTuned: 0,
    },
    forecastFails: false,
    forecast: {
      start: "2026-12-07",
      days: 4,
      goal: 50,
      recallLevel: 0.9,
      newPerDay: 3,
      levels: [
        { recallLevel: 0.85, reviews: [30, 31, 29, 30], average: 30 },
        { recallLevel: 0.9, reviews: [48, 52, 49, 55], average: 51 },
        { recallLevel: 0.95, reviews: [70, 72, 71, 69], average: 70.4 },
      ],
    },
    updateSettings: vi.fn(),
    delays: {} as Record<number, number>,
    stored: undefined as number | undefined,
    read: Promise.resolve(),
  },
}));

vi.mock("../lib/queries", async (original) => {
  const { queryOptions } = await import("@tanstack/react-query");
  return {
    ...(await original<typeof import("../lib/queries")>()),
    settingsQuery: queryOptions({
      queryKey: ["settings"],
      queryFn: async () => {
        await server.read;
        return { ...server.settings };
      },
    }),
    forecastQuery: queryOptions({
      queryKey: ["forecast"],
      queryFn: () => {
        if (server.forecastFails) throw new TypeError("offline");
        return server.forecast;
      },
    }),
  };
});
vi.mock("../lib/api", async (original) => ({
  ...(await original<typeof import("../lib/api")>()),
  api: {
    updateSettings: async (body: { recallLevel?: number; tunedSchedule?: boolean }) => {
      server.updateSettings(body);
      await new Promise((done) =>
        setTimeout(done, body.recallLevel ? (server.delays[body.recallLevel] ?? 0) : 0),
      );
      if (body.recallLevel) server.stored = body.recallLevel;
      return { ...server.settings, ...body };
    },
  },
}));

const levels = structuredClone(server.forecast.levels);

afterEach(() => {
  vi.clearAllMocks();
  server.forecastFails = false;
  server.delays = {};
  server.stored = undefined;
  server.settings.reviewsUntilTuned = 0;
  server.settings.tunedSchedule = true;
  server.read = Promise.resolve();
  server.forecast.levels = structuredClone(levels);
  onlineManager.setOnline(true);
});

async function renderSection(kept?: typeof server.settings) {
  const { ReviewAmountSection } = await import("./review-amount-section");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (kept) client.setQueryData(["settings"], kept, { updatedAt: Date.now() - 60_000 });
  render(
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <ReviewAmountSection />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

test("each level shows its reviews a day, and the chosen one says how it sits against the goal", async () => {
  await renderSection();
  await expect.element(page.getByRole("radio", { name: /Balanced/ })).toBeChecked();
  await expect.element(page.getByText("About 30 a day")).toBeVisible();
  await expect.element(page.getByText("About 51 a day")).toBeVisible();
  await expect.element(page.getByText("About 70 a day")).toBeVisible();
  await expect
    .element(
      page.getByText(
        "You’ll remember about 90% of cards. Over your daily goal of 50 on 2 of the next 4 days.",
      ),
    )
    .toBeVisible();
});

test("choosing Remember more saves 0.95 and its outlook follows", async () => {
  await renderSection();
  await userEvent.click(page.getByRole("radio", { name: /Remember more/ }));
  await expect
    .element(
      page.getByText("You’ll remember about 95% of cards. Over your daily goal of 50 every day."),
    )
    .toBeVisible();
  expect(server.updateSettings).toHaveBeenCalledWith({ recallLevel: 0.95 });
});

test("a learner with nothing to review sees the levels without numbers", async () => {
  server.forecast.levels = levels.map((l) => ({ ...l, reviews: [0, 0, 0, 0], average: 0 }));
  await renderSection();
  await expect.element(page.getByText("You’ll remember about 90% of cards.")).toBeVisible();
  await expect.element(page.getByText(/a day$/)).not.toBeInTheDocument();
});

test("a forecast that can't load says so rather than looking like nothing to review", async () => {
  server.forecastFails = true;
  await renderSection();
  await expect
    .element(
      page.getByText("Couldn’t work out reviews a day. Check your connection and try again."),
    )
    .toBeVisible();
  await expect.element(page.getByRole("radio", { name: /Balanced/ })).toBeChecked();
});

test("opened offline with no kept copy, the forecast says so instead of loading forever", async () => {
  onlineManager.setOnline(false);
  await renderSection();
  await expect
    .element(
      page.getByText("Couldn’t work out reviews a day. Check your connection and try again."),
    )
    .toBeVisible();
});

test("two quick picks save in order, so the last one stays chosen", async () => {
  server.delays = { 0.95: 300 };
  await renderSection();
  await userEvent.click(page.getByRole("radio", { name: /Remember more/ }));
  await userEvent.click(page.getByRole("radio", { name: /Fewer reviews/ }));
  await expect.poll(() => server.stored, { timeout: 2000 }).toBe(0.85);
  await new Promise((done) => setTimeout(done, 400));
  expect(server.stored).toBe(0.85);
  await expect.element(page.getByRole("radio", { name: /Fewer reviews/ })).toBeChecked();
});

test("adapting waits for enough reviews, and turning it off saves and says so", async () => {
  server.settings.reviewsUntilTuned = 38;
  await renderSection();
  await expect.element(page.getByText("Starts after about 38 more reviews.")).toBeVisible();
  await userEvent.click(page.getByRole("switch", { name: "Adapt to my memory" }));
  await expect.poll(() => server.updateSettings.mock.calls).toEqual([[{ tunedSchedule: false }]]);
  await new Promise((done) => setTimeout(done, 50));
  await expect.element(page.getByText("Off. Cards use the standard timing.")).toBeVisible();
  await expect.element(page.getByRole("switch", { name: "Adapt to my memory" })).not.toBeChecked();
});

test("turning adapting off works the reviews a day out again", async () => {
  await renderSection();
  await expect.element(page.getByText("About 51 a day")).toBeVisible();
  server.forecast.levels = levels.map((l) => ({ ...l, average: l.average + 10 }));
  await userEvent.click(page.getByRole("switch", { name: "Adapt to my memory" }));
  await expect.element(page.getByText("About 61 a day")).toBeVisible();
});

test("adapting can't be switched from a kept copy until this visit's read arrives", async () => {
  let answer = () => {};
  server.read = new Promise((resolve) => {
    answer = resolve;
  });
  server.settings.tunedSchedule = false;
  await renderSection({ ...server.settings, tunedSchedule: true });
  const toggle = page.getByRole("switch", { name: "Adapt to my memory" });
  await expect.element(toggle).toBeChecked();
  await expect.element(toggle).toBeDisabled();

  answer();
  await expect.element(toggle).not.toBeChecked();
  await expect.element(toggle).toBeEnabled();
  await userEvent.click(toggle);
  await expect.poll(() => server.updateSettings.mock.calls).toEqual([[{ tunedSchedule: true }]]);
});
