import { createCompiledCatalog } from "@lingui/cli/api";
import { setupI18n } from "@lingui/core";
import { formatter } from "@lingui/format-po";
import { isolate } from "@lymi/core";
import { describe, expect, it } from "vitest";
import en from "../locales/en.po?raw";
import ru from "../locales/ru.po?raw";
import uk from "../locales/uk.po?raw";
import { sharePlurals } from "./share-plurals";

const languages = ["en", "uk", "ru"] as const;
const i18n = setupI18n({
  locale: "en",
  messages: Object.fromEntries(
    languages.map((locale) => {
      const catalog = formatter().parse({ en, ru, uk }[locale], {
        locale,
        sourceLocale: "en",
        filename: `${locale}.po`,
      });
      const translations = Object.fromEntries(
        Object.entries(catalog).map(([id, entry]) => [id, entry.translation]),
      );
      const { source } = createCompiledCatalog(locale, translations, { namespace: "json" });
      return [locale, JSON.parse(source).messages];
    }),
  ),
});

function plurals(locale: (typeof languages)[number]) {
  i18n.activate(locale);
  return sharePlurals(i18n);
}

describe("sharePlurals", () => {
  it("gives the extension each of the language's forms with the count left as {n}", () => {
    expect(plurals("en").addCards).toEqual({ one: "Add {n} card", other: "Add {n} cards" });
    expect(plurals("uk").addCards).toEqual({
      one: "Додати {n} картку",
      few: "Додати {n} картки",
      many: "Додати {n} карток",
    });
    expect(plurals("ru").addCards).toEqual({
      one: "Добавить {n} карточку",
      few: "Добавить {n} карточки",
      many: "Добавить {n} карточек",
    });
  });

  it("leaves the deck for the extension to fill", () => {
    expect(plurals("uk").added?.few).toBe(`Додано {n} картки в колоду ${isolate("{deck}")}`);
  });

  it("swaps the count and not a number already in the sentence", () => {
    expect(plurals("en").longWords).toEqual({
      one: "It’s about {n} word long, and one lesson covers up to 15,000.",
      other: "It’s about {n} words long, and one lesson covers up to 15,000.",
    });
    expect(plurals("ru").longWords?.many).toBe(
      "В ней около {n} слов, а один урок охватывает до 15 000.",
    );
  });
});
