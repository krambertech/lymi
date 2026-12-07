export const title = "Formulas and code on cards";
export const persona = "exam";
export const start = "/library";

export default async function drive({ page, step, api, expect }) {
  const decks = await api("/api/decks");
  const physics = decks.find((d) => d.name === "Physics");
  const javascript = decks.find((d) => d.name === "JavaScript");
  const cards = (await api(`/api/cards?deckId=${physics.id}`)).cards;
  const code = (await api(`/api/cards?deckId=${javascript.id}`)).cards;
  const energy = cards.find((c) => c.term === "Kinetic energy");
  const gravity = cards.find((c) => c.term === "Gravitational force");
  const map = code.find((c) => c.term === "`Array.prototype.map()`");
  const main = page.getByRole("main");
  const formulas = (scope) => scope.locator(".katex").filter({ visible: true });

  await step("The card page draws the meaning, example and notes with KaTeX", async () => {
    await page.goto(`/library/${physics.id}?card=${energy.id}`);
    await expect(page.getByRole("heading", { name: "Kinetic energy" })).toBeVisible();
    await expect(formulas(page.locator(".notation-display"))).toHaveCount(1);
    await expect(page.locator("code", { hasText: /^J$/ }).filter({ visible: true })).toBeVisible();
    await expect(page.getByText("$E_k", { exact: false }).filter({ visible: true })).toHaveCount(0);
    await expect(
      page.locator("annotation", { hasText: "E_k = \\tfrac{1}{2}mv^2" }).first(),
    ).toBeAttached();
    return { card: energy.id };
  });

  await step(
    "The deck list draws formulas, keeps a price as text and a broken formula as typed",
    async () => {
      await page.goto(`/library/${physics.id}`);
      await expect(main.getByText("$5 a month or $50 a year")).toBeVisible();
      await expect(
        main.locator("[data-notation=source]", { hasText: "\\frac{m_1 m_2}{r^2" }),
      ).toBeVisible();
      await expect(formulas(main).first()).toBeVisible();
    },
  );

  await step("A broken formula on its card page shows its source in muted ink", async () => {
    await page.goto(`/library/${physics.id}?card=${gravity.id}`);
    const source = page
      .locator("[data-notation=source]", { hasText: "\\frac{m_1 m_2}{r^2" })
      .filter({ visible: true });
    await expect(source.first()).toBeVisible();
    await expect(source.first()).toHaveClass(/text-ink-muted/);
  });

  await step(
    "A code term draws a code chip and offers no speaker, and its notes hold a code block",
    async () => {
      await page.goto(`/library/${javascript.id}?card=${map.id}`);
      await expect(
        page
          .locator("h1 code", { hasText: "Array.prototype.map()" })
          .filter({ visible: true })
          .first(),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /Play the pronunciation|Pronunciation/ }),
      ).toHaveCount(0);
      await expect(
        page
          .locator("pre code", { hasText: "[1, 2, 3].map((n) => n * 2);" })
          .filter({ visible: true }),
      ).toBeVisible();
    },
  );

  await step(
    "Review draws the answer's formula after the reveal and keeps a price as text",
    async () => {
      await page.goto(`/review?deck=${physics.id}`);
      const card = page.getByLabel(/ card for /);
      const reveal = page.getByRole("button", { name: "Reveal the card" });
      const seen = [];
      for (let i = 0; i < 6; i++) {
        await expect(card).toBeVisible();
        const label = await card.getAttribute("aria-label");
        seen.push(label);
        await reveal.click({ position: { x: 24, y: 24 } });
        await expect(page.getByRole("button", { name: /^Good/ })).toBeVisible();
        if (/Course fee/.test(label)) {
          await expect(
            page.getByText("$5 a month or $50 a year").filter({ visible: true }),
          ).toBeVisible();
        } else if ((await formulas(page.getByRole("main")).count()) > 0) {
          await expect(page.getByText(/\$[A-Za-z\\]/).filter({ visible: true })).toHaveCount(0);
          return { seen };
        }
        await page.getByRole("button", { name: /^Good/ }).click();
        await expect(card).not.toHaveAttribute("aria-label", label);
      }
      throw new Error(`No due Physics card drew a formula: ${seen.join(", ")}`);
    },
  );

  await step("Search in the command menu draws a found card's formula", async () => {
    await page.goto("/library");
    await expect(page.getByRole("heading", { level: 1, name: "Library" })).toBeVisible();
    const field = page.getByRole("combobox", { name: "Search cards, decks and commands" });
    await expect(async () => {
      await page.keyboard.press("ControlOrMeta+k");
      await expect(field).toBeVisible({ timeout: 2000 });
    }).toPass();
    await field.fill("Ohm");
    const results = page.getByRole("listbox", { name: "Results" });
    await expect(formulas(results).first()).toBeVisible();
  });
}
