import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { useDailyGoal } from "@lymi/client/daily-goal";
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

function serve(stored: Record<string, unknown>, { writesFail = false } = {}) {
  const writes: Write[] = [];
  let refuse: () => void = () => {};
  const refused = new Promise<void>((resolve) => {
    refuse = resolve;
  });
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
    if (writesFail) {
      await refused;
      return Response.json({ error: "unavailable" }, { status: 503 });
    }
    return Response.json(
      path === "/api/settings/ai-consent"
        ? { ...stored, aiConsent: body.allowed }
        : { ...stored, ...body },
    );
  });
  return {
    writes,
    answer,
    refuse,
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
    await expect
      .poll(() => server.writes)
      .toEqual([expect.objectContaining({ body: expect.objectContaining(turnOn) })]);
  },
);

test.each(switches)(
  "$label stays locked and says it couldn't load when the read fails",
  async ({ label, Choice, field }) => {
    const server = serve({ [field]: false });
    await renderWithCachedCopy(Choice, { [field]: true });
    server.fail();

    await expect
      .element(page.getByText("Couldn’t load this setting. Check your connection and try again."))
      .toBeVisible();
    await expect.element(page.getByRole("switch", { name: label })).toBeDisabled();
    expect(server.writes).toEqual([]);
  },
);

function GoalAndEmails() {
  const goal = useDailyGoal();
  return (
    <>
      <button type="button" onClick={() => goal.change(20)}>
        Goal 20
      </button>
      <output>{goal.status ?? "idle"}</output>
      <LearningEmailsChoice />
    </>
  );
}

test("a daily goal saved from the kept copy leaves the switch locked until the read arrives", async () => {
  const server = serve({ learningEmails: false, dailyGoal: 10 }, { writesFail: true });
  await renderWithCachedCopy(GoalAndEmails, { learningEmails: true, dailyGoal: 10 });
  const toggle = page.getByRole("switch", { name: "Learning emails" });
  await expect.element(toggle).toBeDisabled();

  await userEvent.click(page.getByRole("button", { name: "Goal 20" }));
  await expect
    .poll(() => server.writes)
    .toEqual([expect.objectContaining({ body: { dailyGoal: 20 } })]);
  await expect.element(page.getByRole("status")).toHaveTextContent("saving");
  await expect.element(toggle).toBeChecked();
  await expect.element(toggle).toBeDisabled();

  server.refuse();
  await expect.element(page.getByRole("status")).toHaveTextContent("error");
  await expect.element(toggle).toBeChecked();
  await expect.element(toggle).toBeDisabled();

  server.answer();
  await expect.element(toggle).not.toBeChecked();
  await expect.element(toggle).toBeEnabled();
});
