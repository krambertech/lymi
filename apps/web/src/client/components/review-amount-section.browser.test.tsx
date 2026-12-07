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
    settings: { recallLevel: 0.9 as number | undefined },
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
  },
}));

vi.mock("../lib/queries", async (original) => {
  const { queryOptions } = await import("@tanstack/react-query");
  return {
    ...(await original<typeof import("../lib/queries")>()),
    settingsQuery: queryOptions({ queryKey: ["settings"], queryFn: () => server.settings }),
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
    updateSettings: (body: { recallLevel: number }) => {
      server.updateSettings(body);
      return { ...server.settings, ...body };
    },
  },
}));

const levels = structuredClone(server.forecast.levels);

afterEach(() => {
  vi.clearAllMocks();
  server.forecastFails = false;
  server.forecast.levels = structuredClone(levels);
  onlineManager.setOnline(true);
});

async function renderSection() {
  const { ReviewAmountSection } = await import("./review-amount-section");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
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
