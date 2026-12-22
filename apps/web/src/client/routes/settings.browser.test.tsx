import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps, ComponentType } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { messages } from "../../locales/en.po";
import { ShellChrome } from "../components/layout/shell-chrome";
import { StaticNavProvider } from "../components/nav-link";
import { designChrome } from "../design/chrome";

i18n.load("en", messages);
i18n.activate("en");

vi.mock("@tanstack/react-router", async (original) => ({
  ...(await original<typeof import("@tanstack/react-router")>()),
  createFileRoute: () => (options: { component: ComponentType }) => ({ options }),
  Link: ({ children, ...props }: ComponentProps<"a">) => <a {...props}>{children}</a>,
}));
vi.mock("../lib/i18n", async (original) => ({
  ...(await original<typeof import("../lib/i18n")>()),
  activate: vi.fn(),
}));
vi.mock("../components/this-mac-section", () => ({ ThisMacSection: () => null }));
vi.mock("../components/review-amount-section", () => ({ ReviewAmountSection: () => null }));
vi.mock("../components/notifications-section", () => ({ NotificationsSection: () => null }));
vi.mock("../components/ai-services-section", () => ({ AiServicesSection: () => null }));
vi.mock("../components/apps-section", () => ({ AppsSection: () => null }));
vi.mock("../components/api-keys-section", () => ({ ApiKeysSection: () => null }));
vi.mock("../components/account-section", async (original) => ({
  ...(await original<typeof import("../components/account-section")>()),
  AccountSection: () => null,
}));
vi.mock("../components/replay-choice", () => ({ ReplayChoice: () => null }));
vi.mock("../components/export-sheet", () => ({ ExportSheet: () => null }));

afterEach(() => vi.restoreAllMocks());

test("a language picked from the kept copy leaves Learning emails locked until the read arrives", async () => {
  const stored = { appLanguage: "en", meaningLanguage: "en", learningEmails: false };
  const writes: unknown[] = [];
  let answer = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  let refuse = () => {};
  const refused = new Promise<void>((resolve) => {
    refuse = resolve;
  });
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = new URL(String(input), location.href).pathname;
    if (init?.method === "PATCH") {
      writes.push(JSON.parse(String(init.body)));
      await refused;
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
    if (path === "/api/settings") {
      await answered;
      return Response.json(stored);
    }
    if (path === "/api/decks") return Response.json([]);
    return Response.json({ name: "Kateryna", email: "learner@lymi.local" });
  });

  const { Route } = await import("./settings");
  const Screen = (Route as unknown as { options: { component: ComponentType } }).options.component;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(
    ["settings"],
    { ...stored, learningEmails: true },
    { updatedAt: Date.now() - 60_000 },
  );
  render(
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <ShellChrome value={designChrome()}>
          <StaticNavProvider path="/settings">
            <div className="@container/shell" style={{ width: 1000 }}>
              <Screen />
            </div>
          </StaticNavProvider>
        </ShellChrome>
      </I18nProvider>
    </QueryClientProvider>,
  );
  const toggle = page.getByRole("switch", { name: "Learning emails" });
  await expect.element(toggle).toBeDisabled();

  await userEvent.click(page.getByRole("combobox", { name: "Language" }));
  await userEvent.click(page.getByRole("option", { name: "Українська" }));
  await expect.poll(() => writes).toEqual([{ appLanguage: "uk" }]);
  await expect.element(toggle).toBeChecked();
  await expect.element(toggle).toBeDisabled();

  refuse();
  await expect
    .element(page.getByText("Couldn’t save the language. Check your connection and try again."))
    .toBeVisible();
  await expect.element(toggle).toBeChecked();
  await expect.element(toggle).toBeDisabled();

  answer();
  await expect.element(toggle).not.toBeChecked();
  await expect.element(toggle).toBeEnabled();
});
