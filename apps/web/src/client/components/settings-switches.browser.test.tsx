import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { messages } from "../../locales/en.po";
import { AiServicesSection } from "./ai-services-section";
import { LearningEmailsChoice } from "./learning-emails-choice";
import { ReplayChoice } from "./replay-choice";

i18n.load("en", messages);
i18n.activate("en");

type Write = { path: string; method: string; body: Record<string, unknown> };

const switches: {
  label: string;
  Choice: ComponentType;
  field: "learningEmails" | "sessionReplay" | "aiConsent";
  turnOn: Record<string, unknown>;
}[] = [
  {
    label: "Learning emails",
    Choice: LearningEmailsChoice,
    field: "learningEmails",
    turnOn: { learningEmails: true },
  },
  {
    label: "Help improve Lymi",
    Choice: ReplayChoice,
    field: "sessionReplay",
    turnOn: { sessionReplay: true },
  },
  {
    label: "Use AI services",
    Choice: AiServicesSection,
    field: "aiConsent",
    turnOn: { allowed: true },
  },
];

function serve(stored: Record<string, unknown>) {
  const writes: Write[] = [];
  let answer: () => void = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  let readFails = false;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = new URL(String(input), location.href).pathname;
    const method = init?.method ?? "GET";
    if (method === "GET") {
      await answered;
      if (readFails) throw new TypeError("Failed to fetch");
      return Response.json(stored);
    }
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    writes.push({ path, method, body });
    return Response.json(
      path === "/api/settings/ai-consent"
        ? { ...stored, aiConsent: body.allowed }
        : { ...stored, ...body },
    );
  });
  return {
    writes,
    answer,
    fail: () => {
      readFails = true;
      answer();
    },
  };
}

function renderWithCachedCopy(Choice: ComponentType, cached: Record<string, unknown>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["settings"], cached, { updatedAt: Date.now() - 60_000 });
  return render(
    <QueryClientProvider client={client}>
      <I18nProvider i18n={i18n}>
        <Choice />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

test.each(switches)(
  "$label can't be switched from a kept copy until this visit's read arrives",
  async ({ label, Choice, field, turnOn }) => {
    const server = serve({ [field]: false });
    await renderWithCachedCopy(Choice, { [field]: true });
    const toggle = page.getByRole("switch", { name: label });

    await expect.element(toggle).toBeChecked();
    await expect.element(toggle).toBeDisabled();

    server.answer();
    await expect.element(toggle).not.toBeChecked();
    await expect.element(toggle).toBeEnabled();

    await userEvent.click(toggle);
    await expect.element(toggle).toBeChecked();
    expect(server.writes).toEqual([
      expect.objectContaining({ body: expect.objectContaining(turnOn) }),
    ]);
  },
);

test("a switch whose read fails stays locked and says it couldn't load", async () => {
  const server = serve({ learningEmails: false });
  await renderWithCachedCopy(LearningEmailsChoice, { learningEmails: true });
  server.fail();

  await expect
    .element(page.getByText("Couldn’t load this setting. Check your connection and try again."))
    .toBeVisible();
  await expect.element(page.getByRole("switch", { name: "Learning emails" })).toBeDisabled();
  expect(server.writes).toEqual([]);
});
