import type { I18n } from "@lingui/core";
import { plural } from "@lingui/core/macro";
import { useLingui } from "@lingui/react/macro";
import { aiChoice } from "@lymi/client/ai-consent";
import { decksQuery, settingsQuery } from "@lymi/client/queries";
import { isolate } from "@lymi/core";
import { useQuery } from "@tanstack/react-query";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { API_URL, sessionHeaders } from "../auth/client";
import { CAPTURE_KEYS, captureStore } from "../data/kept";

/** The app group Share to Lymi reads from, which expo-widgets already names after the app. */
const GROUP = `group.${Constants.expoConfig?.ios?.bundleIdentifier}`;
/** The keychain item the share extension reads: `apps/mobile/targets/share/Shared.swift`. */
const ITEM = { key: "state", options: { keychainService: "lymi-share", accessGroup: GROUP } };

/**
 * What Share to Lymi needs to add a card without opening the app. The extension cannot run
 * Lingui, so the app formats its strings, with `{term}` and `{deck}` left for it to fill.
 */
export interface ShareState {
  v: 1;
  apiUrl: string;
  /** The session cookie and this release's name; null while signed out. */
  headers: Record<string, string> | null;
  /** The decks the learner owns, the only ones they can add to, in their order. */
  decks: { id: string; name: string }[];
  /** The deck Add a word used last. */
  deckId: string | null;
  enrich: boolean;
  ai: boolean;
  locale: string;
  strings: Record<string, string>;
  plurals: Record<string, Record<string, string>>;
}

function useShareStrings(): Record<string, string> {
  const { t } = useLingui();
  const term = "{term}";
  const deck = "{deck}";
  return {
    close: t`Close`,
    add: t`Add to ${{ deck: isolate(deck) }}`,
    deck: t`Deck`,
    term: t`Term`,
    meaning: t`Meaning`,
    meaningByAi: t`Leave it empty and the AI fills it in`,
    meaningByHand: t`What it means`,
    source: t`Source`,
    aiOn: t`AI fills in`,
    aiOff: t`AI off`,
    aiLabel: t`Fill in the rest with AI`,
    moved: t`Moved to ${{ deck: isolate(deck) }}, the deck for this language`,
    added: t`Added “${{ term: isolate(term) }}” to ${{ deck: isolate(deck) }}`,
    skipped: t`“${{ term: isolate(term) }}” is already in ${{ deck: isolate(deck) }}`,
    signedOut: t`Open Lymi and sign in to add words from other apps.`,
    noDecks: t`Create a deck on the web first, then add cards here.`,
    noText: t`Select a word or phrase, then share it to Lymi.`,
    unreachable: t`Lymi can’t be reached. Check your connection and try again.`,
    update: t`Update Lymi to add words from other apps.`,
    failed: t`Couldn’t add the card. Try again.`,
    ...useLinkStrings(),
  };
}

function useLinkStrings(): Record<string, string> {
  const { t } = useLingui();
  const deck = "{deck}";
  const term = "{term}";
  const title = "{title}";
  const service = "{service}";
  const chosen = { n: "{n}", total: "{total}" };
  return {
    readingArticle: t`Reading the article`,
    choosing: t`Choosing the terms worth a card`,
    checking: t`Checking your decks for duplicates`,
    chosen: t`${chosen.n} of ${chosen.total} chosen`,
    selectAll: t`Select all`,
    clearAll: t`Clear all`,
    nothingNew: t`Nothing new in this article`,
    nothingNewBody: t`Every term worth a card is already in your decks.`,
    existingHeading: t`Already in your decks`,
    existingDeck: t`In ${isolate(deck)}`,
    formOf: t`Another form of ${isolate(term)}, in ${isolate(deck)}`,
    anotherCard: t`May belong on another card`,
    youtubeTitled: t`YouTube doesn’t let apps read the captions of “${isolate(title)}”. To learn from it, paste its transcript into Smart add on a computer.`,
    youtube: t`YouTube doesn’t let apps read its captions. To learn from a video, paste its transcript into Smart add on a computer.`,
    drm: t`${service} doesn’t let apps read what it plays. Paste the text instead.`,
    drmService: t`This service`,
    siteRefused: t`This site doesn’t allow apps to read it. Paste the text instead.`,
    linkInvalid: t`Share a link to a public web page. It starts with https://.`,
    unreadable: t`Smart add couldn’t read this page. Paste its text instead.`,
    tooLong: t`This article is too long for Smart add. Paste the part you want to learn from.`,
    readFailed: t`Couldn’t read the article. Try again.`,
    addCardsFailed: t`Couldn’t add the cards. Try again.`,
    aiNeeded: t`Open Lymi and turn on AI to read links here.`,
    noneAdded: t`Those terms are already in your decks`,
  };
}

function useSharePlurals(): Record<string, Record<string, string>> {
  const { i18n, t } = useLingui();
  const deck = "{deck}";
  return {
    addCards: forms(i18n, (_, c) => t`${plural(c.n, { one: "Add # card", other: "Add # cards" })}`),
    added: forms(
      i18n,
      (added) =>
        t`${plural(added, { one: `Added # card to ${{ name: isolate(deck) }}`, other: `Added # cards to ${{ name: isolate(deck) }}` })}`,
    ),
    found: forms(i18n, (found) => t`${plural(found, { one: "term found", other: "terms found" })}`),
    longReads: forms(
      i18n,
      (_, c) =>
        t`${plural(c.n, { one: "This article counts as # lesson", other: "This article counts as # lessons" })}`,
    ),
    longWords: forms(
      i18n,
      (_, c) =>
        t`${plural(c.n, { one: "It’s about # word long, and one lesson covers up to 15,000.", other: "It’s about # words long, and one lesson covers up to 15,000." })}`,
    ),
    longLeft: forms(
      i18n,
      (_, c) =>
        t`${plural(c.n, { one: "You have # lesson left today.", other: "You have # lessons left today." })}`,
    ),
    readAs: forms(
      i18n,
      (_, c) => t`${plural(c.n, { one: "Read as # lesson", other: "Read as # lessons" })}`,
    ),
    limit: forms(
      i18n,
      (limit) =>
        t`${plural(limit, { one: "You’ve used today’s # lesson", other: "You’ve used today’s # lessons" })}`,
    ),
    limitMinutes: forms(
      i18n,
      (minutes) =>
        t`${plural(minutes, { one: "You can add more lessons in # minute.", other: "You can add more lessons in # minutes." })}`,
    ),
    limitHours: forms(
      i18n,
      (hours) =>
        t`${plural(hours, { one: "You can add more lessons in # hour.", other: "You can add more lessons in # hours." })}`,
    ),
  };
}

function forms(
  i18n: I18n,
  format: (count: number, counted: { n: number }) => string,
): Record<string, string> {
  const rules = new Intl.PluralRules(i18n.locale);
  const out: Record<string, string> = {};
  for (let n = 0; n < 200; n++) {
    const category = rules.select(n);
    if (category in out) continue;
    const count = i18n.number(n);
    out[category] = format(n, { n }).replace(new RegExp(`(^|\\D)${count}(?!\\d)`), "$1{n}");
  }
  return out;
}

function write(state: ShareState) {
  SecureStore.setItemAsync(ITEM.key, JSON.stringify(state), ITEM.options).catch((e: unknown) =>
    console.warn("share state", e),
  );
}

/**
 * Keeps Share to Lymi's copy of the session, the decks and its strings current. Signed out, it
 * keeps only the strings, so the sheet can say to sign in.
 */
export function ShareSync({ signedIn }: { signedIn: boolean }) {
  const strings = useShareStrings();
  const plurals = useSharePlurals();
  const { i18n } = useLingui();
  const decks = useQuery({ ...decksQuery, enabled: signedIn });
  // The sheet can't ask, so without the learner's yes it starts with AI off; the server agrees.
  const aiAllowed = aiChoice(useQuery({ ...settingsQuery, enabled: signedIn }).data) === true;
  const [active, setActive] = useState(0);
  const [deckId, setDeckId] = useState(() => captureStore.getString(CAPTURE_KEYS.deck) ?? null);
  const [enrich, setEnrich] = useState(() => captureStore.getBoolean(CAPTURE_KEYS.enrich) ?? true);

  // The session cookie is refreshed while the app runs, so it is copied again on each return.
  useEffect(() => {
    const sub = AppState.addEventListener(
      "change",
      (s) => s === "active" && setActive((n) => n + 1),
    );
    return () => sub.remove();
  }, []);

  useEffect(() => {
    const listener = captureStore.addOnValueChangedListener((key) => {
      if (key === CAPTURE_KEYS.deck) setDeckId(captureStore.getString(key) ?? null);
      if (key === CAPTURE_KEYS.enrich) setEnrich(captureStore.getBoolean(key) ?? true);
    });
    return () => listener.remove();
  }, []);

  const owned = signedIn
    ? (decks.data ?? [])
        .filter((d) => d.role === "owner" && !d.archivedAt)
        .map((d) => ({ id: d.id, name: d.name }))
    : [];
  const decksKey = JSON.stringify(owned);
  const loaded = decks.data !== undefined;
  const stringsKey = JSON.stringify({ strings, plurals, locale: i18n.locale });

  // oxlint-disable-next-line react-hooks/exhaustive-deps -- `active` asks for a fresh cookie.
  useEffect(() => {
    let live = true;
    const base = {
      v: 1 as const,
      apiUrl: API_URL,
      decks: JSON.parse(decksKey) as ShareState["decks"],
      deckId,
      enrich: enrich && aiAllowed,
      ai: aiAllowed,
      ...(JSON.parse(stringsKey) as Pick<ShareState, "strings" | "plurals" | "locale">),
    };
    if (!signedIn) {
      write({ ...base, headers: null });
      return;
    }
    // Until the decks arrive the sheet would say there are none.
    if (!loaded) return;
    void sessionHeaders().then((headers) => {
      if (live) write({ ...base, headers: headers.cookie ? headers : null });
    });
    return () => {
      live = false;
    };
  }, [signedIn, loaded, decksKey, stringsKey, deckId, enrich, aiAllowed, active]);

  return null;
}
