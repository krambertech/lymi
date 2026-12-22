import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { Break, StreakOut } from "@lymi/core";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { messages } from "../../locales/en.po";
import { streak } from "../design/mock";
import { BreakRow, PlanBreakView } from "./planned-break";

i18n.load("en", messages);
i18n.activate("en");

const today = "2026-12-22";
const away = (b: Break): StreakOut => ({
  ...streak,
  today: { ...streak.today, date: today },
  breaks: [b],
});

test("a running break's new last day stays within 30 days of its start", async () => {
  await render(
    <I18nProvider i18n={i18n}>
      <PlanBreakView
        summary={away({ start: "2026-12-01", end: "2026-12-27" })}
        titleInBar={false}
        onBack={() => {}}
        onPlan={vi.fn()}
      />
    </I18nProvider>,
  );
  await expect
    .element(page.getByRole("button", { name: /^December 30/ }))
    .not.toHaveAttribute("aria-disabled");
  await expect
    .element(page.getByRole("button", { name: /^December 31/ }))
    .toHaveAttribute("aria-disabled", "true");
});

test("a running break that ends today offers nothing more to end", async () => {
  await render(
    <I18nProvider i18n={i18n}>
      <BreakRow
        summary={away({ start: "2026-12-20", end: today })}
        onPlan={() => {}}
        onEnd={vi.fn()}
      />
    </I18nProvider>,
  );
  await expect.element(page.getByText(/^Break, /)).toBeVisible();
  expect(page.getByRole("button", { name: "End break" }).elements()).toHaveLength(0);
});
