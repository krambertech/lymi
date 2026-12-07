import type { I18n } from "@lingui/core";
import { plural, t } from "@lingui/core/macro";
import { isolate } from "@lymi/core";

export function sharePlurals(i18n: I18n): Record<string, Record<string, string>> {
  const deck = "{deck}";
  return {
    addCards: forms(
      i18n,
      (_, c) => t(i18n)`${plural(c.n, { one: "Add # card", other: "Add # cards" })}`,
    ),
    added: forms(
      i18n,
      (added) =>
        t(
          i18n,
        )`${plural(added, { one: `Added # card to ${{ name: isolate(deck) }}`, other: `Added # cards to ${{ name: isolate(deck) }}` })}`,
    ),
    found: forms(
      i18n,
      (found) => t(i18n)`${plural(found, { one: "term found", other: "terms found" })}`,
    ),
    longReads: forms(
      i18n,
      (_, c) =>
        t(
          i18n,
        )`${plural(c.n, { one: "This article counts as # lesson", other: "This article counts as # lessons" })}`,
    ),
    longWords: forms(
      i18n,
      (_, c) =>
        t(
          i18n,
        )`${plural(c.n, { one: "It’s about # word long, and one lesson covers up to 15,000.", other: "It’s about # words long, and one lesson covers up to 15,000." })}`,
    ),
    longLeft: forms(
      i18n,
      (_, c) =>
        t(
          i18n,
        )`${plural(c.n, { one: "You have # lesson left today.", other: "You have # lessons left today." })}`,
    ),
    readAs: forms(
      i18n,
      (_, c) => t(i18n)`${plural(c.n, { one: "Read as # lesson", other: "Read as # lessons" })}`,
    ),
    limit: forms(
      i18n,
      (limit) =>
        t(
          i18n,
        )`${plural(limit, { one: "You’ve used today’s # lesson", other: "You’ve used today’s # lessons" })}`,
    ),
    limitMinutes: forms(
      i18n,
      (minutes) =>
        t(
          i18n,
        )`${plural(minutes, { one: "You can add more lessons in # minute.", other: "You can add more lessons in # minutes." })}`,
    ),
    limitHours: forms(
      i18n,
      (hours) =>
        t(
          i18n,
        )`${plural(hours, { one: "You can add more lessons in # hour.", other: "You can add more lessons in # hours." })}`,
    ),
  };
}

function forms(
  i18n: I18n,
  format: (count: number, counted: { n: number }) => string,
): Record<string, string> {
  const rules = new Intl.PluralRules(i18n.locale);
  const out: Record<string, string> = {};
  for (let n = 0; n < 30; n++) {
    const category = rules.select(n);
    if (category in out) continue;
    const count = i18n.number(n);
    out[category] = format(n, { n }).replace(new RegExp(`(^|\\D)${count}(?!\\d)`), "$1{n}");
  }
  return out;
}
