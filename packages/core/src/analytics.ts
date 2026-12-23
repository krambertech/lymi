import { z } from "zod";
import { DECK_PURPOSES } from "./enrichment";
import { ImportFailure } from "./import";
import { LANGUAGE_RECORDS, languageKey, READING_ENGINES, type RecordTag } from "./languages";
import { NOTATION_KINDS } from "./notation";
import { ReminderMessage } from "./reminders";
import { LINK_REFUSALS } from "./responses/lessons";
import {
  AI_CONSENT_PLACES,
  MAX_BREAK_DAYS,
  PRONUNCIATION_DISPLAYS,
  ReviewAid,
  ReviewModeKey,
} from "./types";

export const ANALYTICS_SCHEMA_VERSION = 1;
export const INTERNAL_ACCOUNT_IDS = new Set([
  "Sy33E3cu1TD0UiFIdaSKoEMuU18ekAQR",
  "rzJcULGYA5d4Ah4Ci3xWz7nNjb6ZZChy",
  "Ke5PiWMwvkod6tYTzX5oUWi3gz5haGuI",
]);
export { ANALYTICS_CONSENT_VERSION } from "./types";
export { ReminderMessage };
/** Carries the visit's first touch with a sign-up request, since no cookie does. */
export const FIRST_TOUCH_HEADER = "x-lymi-first-touch";
/** The phone's lists whose rows open a context menu on a long press. */
export const CONTEXT_MENU_SURFACES = [
  "card_row",
  "deck_row",
  "today_row",
  "section_heading",
  "explore_deck",
  "series_row",
  "archived_row",
] as const;
export type ContextMenuSurface = (typeof CONTEXT_MENU_SURFACES)[number];
/** What a context menu row does, as a fixed name rather than its label. */
export const CONTEXT_MENU_ACTIONS = [
  "open",
  "review",
  "add_card",
  "select_cards",
  "play",
  "important",
  "edit",
  "move_section",
  "move_deck",
  "archive",
  "start_section",
  "rename_section",
  "reorder_sections",
  "archive_section",
  "add_to_library",
  "restore",
] as const;
export type ContextMenuAction = (typeof CONTEXT_MENU_ACTIONS)[number];
export const AnalyticsLocale = z.enum(["en", "uk", "ru"]);
/** What a review leg was opened for. */
/** The assistant an MCP call or grant came from, by its recognised client; any other client is `other`. */
export const ASSISTANT_CLIENTS = [
  "chatgpt",
  "claude",
  "codex",
  "cursor",
  "gemini",
  "gemini_cli",
  "grok",
  "zed",
  "other",
] as const;
const assistant = z.enum(ASSISTANT_CLIENTS);

export const REVIEW_SCOPES = ["day", "deck", "series", "section", "round", "chosen"] as const;
export type ReviewScopeKind = (typeof REVIEW_SCOPES)[number];
const session = { session_id: z.uuid(), scope: z.enum(REVIEW_SCOPES).optional() };
const count = z.number().int().nonnegative().max(1_000_000);
const MAX_EVENT_LANGUAGES = 20;
const languageList = z.array(z.string().regex(/^[a-z]{2,3}$/)).max(MAX_EVENT_LANGUAGES);

/** The primary subtags among these cards' languages, sorted, for an event's `languages`. */
export function eventLanguages(languages: Iterable<string | null | undefined>): string[] {
  const keys = new Set<string>();
  for (const language of languages) {
    const key = languageKey(language);
    if (/^[a-z]{2,3}$/.test(key)) keys.add(key);
  }
  return [...keys].sort().slice(0, MAX_EVENT_LANGUAGES);
}
/** The optional fields a typed card can arrive holding, by name; never their text. */
export const TYPED_CARD_FIELDS = [
  "example",
  "pronunciation",
  "notes",
  "hint",
  "source",
  "tags",
  "section",
  "review_modes",
] as const;
export type TypedCardField = (typeof TYPED_CARD_FIELDS)[number];
/** The fields a chip adds to the web card form. */
const FORM_FIELDS = ["notes", "example", "pronunciation", "source", "picture", "hint"] as const;
/** Every email Lymi sends, by kind; the recipient and body never leave the Worker. */
export const EMAIL_KINDS = [
  "test",
  "verify-email",
  "verify-email-code",
  "reset-password",
  "existing-account",
  "google-account",
  "reset-google-account",
  "deck-invitation",
  "feedback",
  "content-report",
  "delete-account-code",
  "account-deleted",
  "learning-first",
  "learning-how",
  "learning-nodeck",
  "learning-new",
  "learning-due",
  "learning-back",
  "learning-last",
] as const;
const EmailKind = z.enum(EMAIL_KINDS);
const slug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(120);
const source = z.enum([
  "anki",
  "mochi",
  "noji",
  "lymi",
  "csv",
  "quizlet",
  "pleco",
  "ai_mcp",
  "typed",
  "lesson",
  "api",
  "readwise",
  "anki_connect",
  "unknown",
]);
const step = z.enum([
  "hello",
  "kind",
  "language",
  "goal",
  "ai",
  "start",
  "setup",
  "deck",
  "cards",
  "review",
]);
function approvedPath(value: string): string {
  const page = analyticsPath(value, "public");
  return page !== "/other" ? page : analyticsPath(value, "product");
}
const path = z.string().max(200).transform(approvedPath);
const campaign = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const host = z
  .string()
  .max(253)
  .regex(/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/);
const source_fields = {
  referrer: host.optional().catch(undefined),
  utm_source: campaign.optional().catch(undefined),
  utm_medium: campaign.optional().catch(undefined),
  utm_campaign: campaign.optional().catch(undefined),
};
export const Attribution = z.object({ first_landing_page: path, ...source_fields });
/** How long the previous page was open, in seconds, and how far down it was scrolled, from 0 to 1. */
const page_leave_fields = {
  $prev_pageview_duration: z.number().min(0).max(86_400).optional().catch(undefined),
  $prev_pageview_max_scroll_percentage: z.number().min(0).max(1).optional().catch(undefined),
};
const vital = z.number().min(0).max(600_000).optional().catch(undefined);
export const Backlog = z.enum(["0", "1-20", "21-100", "100+"]);
export type Backlog = z.infer<typeof Backlog>;

/** Due cards in a few bands, so a pile-up shows without sending the exact count. */
export function backlogOf(due: number): Backlog {
  return due <= 0 ? "0" : due <= 20 ? "1-20" : due <= 100 ? "21-100" : "100+";
}
/** Added to a reminder's link so the app it opens can say a reminder brought the learner. */
export const REMINDER_ENTRY = { key: "lymi_entry", value: "reminder" } as const;
/** Added beside it to name which of the day's messages was opened. */
export const REMINDER_MESSAGE_KEY = "lymi_reminder";
/** Added to an email's link as `from=email-<kind>`, since Lymi tracks no opens or clicks. */
export const EMAIL_ENTRY_KEY = "from";
const EMAIL_ENTRY_PREFIX = "email-";

/** The kind of email a link names, ignoring a kind Lymi does not send. */
export function emailEntryOf(params: URLSearchParams): z.infer<typeof EmailKind> | undefined {
  const from = params.get(EMAIL_ENTRY_KEY);
  if (!from?.startsWith(EMAIL_ENTRY_PREFIX)) return;
  return EmailKind.safeParse(from.slice(EMAIL_ENTRY_PREFIX.length)).data;
}

type TextPrice = { input: number; cachedInput: number; output: number };

/** USD per million tokens, from the vendors' price lists, so a call's cost never waits on PostHog's table. */
const TEXT_PRICES: Record<string, TextPrice & { longPrompt?: TextPrice & { above: number } }> = {
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, output: 0.5 },
  "gpt-6.1-terra": { input: 1, cachedInput: 0.05, output: 5 },
  // Anthropic prices a Haiku 5.5 prompt over 100,000 tokens, cache reads included, at five times.
  "claude-haiku-5-5": {
    input: 0.1,
    cachedInput: 0.01,
    output: 0.5,
    longPrompt: { above: 100_000, input: 0.5, cachedInput: 0.05, output: 2.5 },
  },
};

/** A text call's cost in USD, or nothing for a model without a known price. */
export function textCallCost(
  model: string,
  tokens: { input: number; cached?: number | undefined; output: number },
): { input: number; output: number } | undefined {
  const listed = TEXT_PRICES[model];
  if (!listed) return;
  const price =
    listed.longPrompt && tokens.input > listed.longPrompt.above ? listed.longPrompt : listed;
  const cached = Math.min(tokens.cached ?? 0, tokens.input);
  return {
    input: ((tokens.input - cached) * price.input + cached * price.cachedInput) / 1e6,
    output: (tokens.output * price.output) / 1e6,
  };
}
const usd = z.number().nonnegative().max(1000);
// USD per million characters; OpenAI is absent because its speech endpoint returns no usage.
const SPEECH_PRICES: Record<string, number> = { eleven_v4: 80 };

/** A speech call's cost in USD, or nothing for a model without a known price. */
export function speechCallCost(
  model: string,
  usage: { characters: number },
): { input: number; output: number } | undefined {
  const price = SPEECH_PRICES[model];
  if (price === undefined) return;
  return { input: (usage.characters * price) / 1e6, output: 0 };
}

/** The scheduler's card state before a grade, by its number in ts-fsrs. */
export const CARD_STATES = ["new", "learning", "review", "relearning"] as const;
export const SCHEDULERS = ["default", "tuned"] as const;
const tokens = z.number().int().nonnegative().max(10_000_000);
export type Attribution = z.infer<typeof Attribution>;

/** The command menu's own commands: its places, its actions, and reviewing a deck from its row. */
export const COMMAND_MENU_COMMANDS = [
  "today",
  "library",
  "insights",
  "explore",
  "settings",
  "activity",
  "archived",
  "add_card",
  "review",
  "smart_add",
  "new_deck",
  "import",
  "theme",
  "shortcuts",
  "review_deck",
] as const;

export const analyticsEvents = {
  $pageview: z.object({ pathname: path, ...source_fields, ...page_leave_fields }),
  $pageleave: z.object({ pathname: path, ...page_leave_fields }),
  $web_vitals: z.object({
    pathname: path,
    $web_vitals_LCP_value: vital,
    $web_vitals_FCP_value: vital,
    $web_vitals_INP_value: vital,
    $web_vitals_CLS_value: vital,
  }),
  $$heatmap: z.object({
    $heatmap_data: z.record(
      z.string().max(300),
      z
        .array(
          z.object({
            x: z.number(),
            y: z.number(),
            target_fixed: z.boolean(),
            type: z.enum(["click", "rageclick", "mousemove"]),
          }),
        )
        .max(500),
    ),
    $viewport_width: z.number().int().min(0).max(20_000),
    $viewport_height: z.number().int().min(0).max(20_000),
  }),
  app_opened: z.object({
    entry: z.enum(["reminder", "email", "link", "direct"]).optional(),
    from_email: EmailKind.optional(),
    backlog: Backlog.optional(),
  }),
  onboarding_finished: z.object({
    kind: z.enum(["language", "test", "subject", "other", "skipped", "joined", "today"]),
  }),
  signed_up: Attribution.extend({ method: z.enum(["google", "apple", "email"]) }),
  signed_in: z.object({
    /** A Mac app session, and whether it came through the browser's hand-off or the app's window. */
    client: z.literal("mac").optional(),
    via: z.enum(["browser", "window"]).optional(),
  }),
  review_graded: z.object({
    mode: ReviewModeKey,
    grade: z.number().int().min(1).max(4),
    state: z.enum(CARD_STATES).optional(),
    scheduler: z.enum(SCHEDULERS).optional(),
    retrievability: z.number().int().min(0).max(95).multipleOf(5).optional(),
    aid: ReviewAid.optional(),
    hint_picture: z.literal(true).optional(),
    reading: z.enum(["cue", "answer"]).optional(),
    example_readings: count.optional(),
    readings_faded: count.optional(),
    reading_language: z
      .enum(Object.keys(LANGUAGE_RECORDS) as [RecordTag, ...RecordTag[]])
      .optional(),
    text_direction: z.enum(["rtl"]).optional(),
    notation: z.array(z.enum(NOTATION_KINDS)).min(1).max(NOTATION_KINDS.length).optional(),
  }),
  review_undone: z.object({
    mode: ReviewModeKey.optional(),
    grade: z.number().int().min(1).max(4),
  }),
  streak_ended: z.object({ streak_days: count }),
  rest_day_used: z.object({ streak_days: count }),
  break_planned: z.object({
    days: z.number().int().min(1).max(MAX_BREAK_DAYS),
    lead_days: count,
    edited: z.boolean(),
  }),
  break_ended: z.object({
    stage: z.enum(["planned", "running"]),
    days_left: z.number().int().min(0).max(MAX_BREAK_DAYS),
  }),
  hint_added: z.object({ source: z.enum(["lesson", "ai", "manual"]) }),
  hint_picture_set: z.object({
    source: z.enum(["upload", "url", "file"]),
    channel: z.enum(["app", "api", "mcp"]),
  }),
  cards_archived: z.object({
    origin: z.enum(["typed", "api", "ai_mcp", "import", "other"]),
    count,
    ai_written: count,
  }),
  reminder_sent: z.object({ backlog: Backlog, message: ReminderMessage }),
  reminder_opened: z.object({ message: ReminderMessage, client: z.enum(["web", "phone"]) }),
  reminder_scheduled: z.object({
    backlog: Backlog,
    reminders: count,
    /** Calendar days from now to the next reminder, 0 for later today. */
    days_ahead: z.number().int().min(0).max(30),
  }),
  email_sent: z.object({ kind: EmailKind, language: z.enum(["en", "uk", "ru"]) }),
  email_failed: z.object({ kind: EmailKind, error_class: z.string().max(40) }),
  email_bounced: z.object({ kind: EmailKind.optional() }),
  email_complained: z.object({ kind: EmailKind.optional() }),
  email_unsubscribed: z.object({
    kind: EmailKind.optional(),
    via: z.enum(["one_click", "footer", "settings", "bounce", "complaint"]),
  }),
  review_session_finished: z.object({
    ...session,
    card_count: count,
    is_first_session: z.boolean(),
    ending: z.enum(["goal", "empty"]),
  }),
  review_session_abandoned: z.object({
    ...session,
    cards_done: count,
    card_count: count,
    is_first_session: z.boolean(),
    reason: z.enum(["left", "navigation", "pagehide"]),
  }),
  review_session_opened: z.object({
    ...session,
    card_count: count,
    is_first_session: z.boolean(),
    source: z.enum(["ready", "import", "own", "unknown"]),
  }),
  first_session_started: z.object({ deck_slug: slug }),
  first_review_end_left: z.object({
    step: z.enum(["summary", "goal", "remind", "bye"]),
    left: z.enum(["done", "more_cards", "forgotten", "add_cards", "closed"]),
    goal: count,
    goal_changed: z.boolean(),
    reminder: z.enum(["on", "off", "blocked", "unavailable"]),
    reminder_reason: z
      .enum([
        "install_required",
        "push_unsupported",
        "setup_failed",
        "loading",
        "error",
        "denied",
        "off",
      ])
      .optional(),
    tips_skipped: z.boolean(),
  }),
  cards_added: z.object({
    source,
    count,
    fields: z.array(z.enum(TYPED_CARD_FIELDS)).max(TYPED_CARD_FIELDS.length).optional(),
    /** Of `count`, the cards whose text was converted to how Lymi stores it. */
    normalized: count.optional(),
    /** Where in the app the add began, when not a screen of the app itself. */
    entry: z.enum(["desktop_panel"]).optional(),
    notation: z.array(z.enum(NOTATION_KINDS)).min(1).max(NOTATION_KINDS.length).optional(),
  }),
  card_added: z.object({ source: z.enum(["manual", "api", "mcp", "import"]), count }),
  welcome_step_viewed: z.object({ step_name: step, skipped: z.boolean() }),
  welcome_step_finished: z.object({ step_name: step, skipped: z.boolean() }),
  empty_state_option_picked: z.object({
    option: z.enum(["create_deck", "typed", "lesson", "ai_mcp", "api", "explore", "import"]),
  }),
  import_started: z.object({
    source,
    card_count: count,
    adapter: z.enum(["anki", "mochi", "noji", "lymi", "quizlet", "pleco", "unknown"]),
    outcome: z.literal("started"),
  }),
  import_finished: z.object({
    source,
    card_count: count,
    adapter: z.enum(["anki", "mochi", "noji", "lymi", "quizlet", "pleco", "unknown"]),
    outcome: z.enum(["done", "failed"]),
    recordings: count.optional(),
    recordings_skipped: count.optional(),
    example_recordings: count.optional(),
    example_recordings_skipped: count.optional(),
    sounds_left_out: count.optional(),
    pictures: count.optional(),
    pictures_skipped: count.optional(),
    write_seconds: count.optional(),
    /** Workflow runs the write took, each handing the rest to the next before its call budget ran out. */
    write_runs: count.optional(),
    /** New cards whose Reading was converted, such as pinyin tone numbers to marks. */
    readings_converted: count.optional(),
    /** Why the import failed, when outcome is failed. */
    failure: ImportFailure.optional(),
  }),
  import_failed: z.object({ source, card_count: count, failure: ImportFailure.optional() }),
  export_started: z.object({
    format: z.enum(["lymi", "anki"]),
    scope: z.enum(["deck", "library"]),
  }),
  daily_goal_set: z.object({ value: z.number().int().min(1).max(200), is_change: z.boolean() }),
  recall_level_set: z.object({ value: z.literal([85, 90, 95]), is_change: z.boolean() }),
  session_replay_set: z.object({ on: z.boolean() }),
  tuned_schedule_set: z.object({ on: z.boolean() }),
  reminder_prompt_shown: z.object({}),
  reminder_prompt_accepted: z.object({}),
  reminder_ask_left: z.object({
    answer: z.enum(["remind", "not_now", "closed"]),
    part: z.enum(["morning", "lunch", "evening"]),
    reminder: z.enum(["on", "off"]),
  }),
  public_deck_viewed: z.object({ deck_slug: slug, locale: AnalyticsLocale }),
  add_to_lymi_clicked: z.object({ deck_slug: slug }),
  site_link_followed: z.object({
    place: z.enum([
      "use_cases_menu",
      "explore_menu",
      "phone_menu",
      "footer",
      "hero",
      "landing",
      "assistant_pages",
      "languages_hub",
      "import_guide",
    ]),
    // A public site path without its locale prefix, never a query or a hash.
    target: z
      .string()
      .regex(/^\/[a-z0-9/-]*$/)
      .max(120),
  }),
  site_showcase_steered: z.object({
    action: z.enum(["picked", "replayed"]),
    // The Showcase item's id, such as `routine`, never its text.
    item: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(40),
  }),
  learn_quiz_finished: z.object({
    // The Estonian lesson's slug and the quiz's id in it, such as `numbrid` and `teist`.
    lesson: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(40),
    quiz: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(40),
    right: z.number().int().min(0).max(50),
    total: z.number().int().min(1).max(50),
    missed_rules: z
      .array(
        z
          .string()
          .regex(/^[a-z0-9-]+\/[a-z0-9-]+$/)
          .max(80),
      )
      .max(10)
      .optional(),
    slips: z.number().int().min(1).max(50).optional(),
  }),
  learn_lesson_finished: z.object({
    lesson: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(40),
  }),
  ready_decks_narrowed: z.object({
    topic: z.enum(["all", "language", "test"]),
    // A catalogue language's tag, never what the learner typed.
    language: z
      .string()
      .regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/)
      .nullable(),
    searched: z.boolean(),
  }),
  origin_badge_shown: z.object({ badge: z.enum(["ukraine", "estonia"]) }),
  mac_download_started: Attribution.partial().extend({
    chip: z.enum(["apple_silicon", "intel"]),
    from: path.optional().catch(undefined),
  }),
  iphone_download_started: Attribution.partial().extend({
    from: path.optional().catch(undefined),
  }),
  android_download_started: Attribution.partial().extend({
    from: path.optional().catch(undefined),
  }),
  context_menu_action: z.object({
    menu: z.enum(CONTEXT_MENU_SURFACES),
    action: z.enum(CONTEXT_MENU_ACTIONS),
  }),
  deck_added: z.object({ deck_slug: slug }),
  deck_joined: z.object({}),
  content_reported: z.object({
    target: z.enum(["deck", "card"]),
    reason: z.enum(["offensive", "sexual", "harassment", "spam", "other"]),
    has_note: z.boolean(),
  }),
  content_report_resolved: z.object({
    action: z.enum(["dismiss", "archive_card", "archive_deck", "suspend_sharing"]),
    target: z.enum(["deck", "card"]),
    hours: z.number().int().min(0).max(8760),
  }),
  section_opened: z.object({
    how: z.enum(["auto", "ready", "early"]),
    position: z.number().int().min(1).max(1_000),
    sections: z.number().int().min(1).max(1_000),
  }),
  mcp_tool: z.object({
    tool: z.string().regex(/^[a-z_]{1,80}$/),
    outcome: z.enum(["success", "error"]),
    duration_ms: z.number().nonnegative().max(3_600_000),
    assistant: assistant.optional(),
  }),
  app_connected: z.object({ assistant, write: z.boolean() }),
  app_connect_failed: z.object({ assistant, reason: z.enum(["declined", "error"]) }),
  schedule_fitted: z.object({
    outcome: z.enum(["adopted", "kept", "too_little_history", "failed"]),
    trigger: z.enum(["import", "monthly", "doubled"]),
    reviews: z.enum(["0-63", "64-499", "500-1999", "2000-9999", "10000+"]).optional(),
    log_loss_change: z.number().min(-10).max(10).optional(),
  }),
  enrichment_finished: z.object({
    outcome: z.enum(["enriched", "empty", "failed"]),
    count,
    trigger: z.enum(["add", "card"]).optional(),
    has_instructions: z.boolean().optional(),
    samples: count.optional(),
    skipped: count.optional(),
    readings_added: count.optional(),
    no_language: count.optional(),
    prompt_version: z.number().int().positive().max(1000).optional(),
    has_style: z.boolean().optional(),
    languages: languageList.optional(),
  }),
  pitch_accent_filled: z.object({
    outcome: z.enum(["filled", "empty", "failed"]),
    count,
    asked: count.optional(),
    prompt_version: z.number().int().positive().max(1000).optional(),
  }),
  example_translated: z.object({
    outcome: z.enum(["translated", "empty", "failed"]),
    count,
    trigger: z.enum(["add", "card", "edit"]),
    superseded: count.optional(),
    prompt_version: z.number().int().positive().max(1000).optional(),
    languages: languageList.optional(),
  }),
  deck_style_learned: z.object({
    outcome: z.enum(["learned", "empty", "failed"]),
    cards: count,
    corrections: count,
    topic: z.boolean(),
    chars: count,
    prompt_version: z.number().int().positive().max(1000),
  }),
  ai_text_corrected: z.object({
    channel: z.enum(["app", "api", "mcp"]),
    count,
    meaning: count,
    example: count,
    example_translation: count.optional(),
    notes: count,
    pronunciation: count,
    languages: languageList.optional(),
  }),
  deck_enrichment_changed: z.object({
    meaning: z.boolean(),
    example: z.boolean(),
    example_translation: z.boolean().optional(),
    notes: z.boolean(),
    pronunciation: z.boolean(),
    has_instructions: z.boolean(),
  }),
  deck_purpose_set: z.object({
    purpose: z.enum(DECK_PURPOSES),
    created: z.boolean(),
    channel: z.enum(["app", "api", "mcp"]),
  }),
  pronunciation_display_set: z.object({
    display: z.enum(PRONUNCIATION_DISPLAYS),
    notation: z.enum(READING_ENGINES),
    owner: z.boolean(),
    channel: z.enum(["app", "api", "mcp"]),
  }),
  lesson_read_limited: z.object({}),
  ai_consent_shown: z.object({ place: z.enum(AI_CONSENT_PLACES) }),
  ai_consent_granted: z.object({ place: z.enum(AI_CONSENT_PLACES).optional() }),
  ai_consent_declined: z.object({ place: z.enum(AI_CONSENT_PLACES).optional() }),
  ai_consent_withdrawn: z.object({ place: z.enum(AI_CONSENT_PLACES).optional() }),
  readwise_connected: z.object({
    /** Books and articles in the learner's Readwise, and how many Lymi follows. */
    books: count,
    followed: count,
    languages: count,
    reconnected: z.boolean(),
  }),
  readwise_disconnected: z.object({}),
  readwise_pulled: z.object({
    trigger: z.enum(["schedule", "manual"]),
    outcome: z.enum(["done", "refused", "unreadable", "limited", "failed"]),
    highlights: count,
    cards: count,
    skipped: count,
    duplicates: count,
  }),
  anki_connect_refused: z.object({
    reason: z.enum(["deck", "note_type", "language", "term", "read_only"]),
  }),
  anki_connect_media: z.object({
    kind: z.enum(["sentence_audio", "picture"]),
    action: z.enum(["add", "update"]),
  }),
  lesson_read: z.object({
    client: z.enum(["web", "phone"]),
    material: z.enum(["lesson", "article", "transcript", "podcast"]),
    reads: count,
    refused: z.enum(LINK_REFUSALS).optional(),
    pages: count,
    pasted: z.boolean(),
    deck: z.enum(["fixed", "guessed"]),
    terms: count,
    ticked: count,
    existing: count,
    questions: count,
  }),
  // PostHog's LLM analytics shape, without $ai_input or $ai_output_choices: no prompt or reply leaves.
  $ai_generation: z.object({
    $ai_trace_id: z.uuid(),
    $ai_session_id: z.null(),
    $ai_span_name: z.enum([
      "enrich",
      "example_translation",
      "deck_style",
      "hint",
      "import_languages",
      "deck_choice",
      "lesson_read",
      "readwise_languages",
      "pronunciation",
      "example_audio",
      "lead_in",
      "pitch_accent",
    ]),
    $ai_provider: z.enum(["openai", "anthropic", "elevenlabs"]),
    $ai_model: z.string().regex(/^[\w.:/-]{1,80}$/),
    // A speech call priced by characters reports no tokens.
    $ai_input_tokens: tokens.optional(),
    $ai_output_tokens: tokens.optional(),
    characters: z.number().int().nonnegative().max(10_000).optional(),
    $ai_reasoning_tokens: tokens.optional(),
    $ai_cache_read_input_tokens: tokens.optional(),
    $ai_input_cost_usd: usd.optional(),
    $ai_output_cost_usd: usd.optional(),
    $ai_total_cost_usd: usd.optional(),
    $ai_latency: z.number().nonnegative().max(600),
    $ai_is_error: z.boolean(),
    $ai_http_status: z.number().int().min(100).max(599).optional(),
  }),
  card_importance_set: z.object({
    important: z.boolean(),
    channel: z.enum(["app", "api", "mcp"]),
    count: count.optional(),
  }),
  entry_opened: z.object({
    entry: z.enum(["control", "shortcut", "quick_action", "widget", "reminder"]),
    place: z.enum(["add", "review", "search"]),
  }),
  tag_added: z.object({
    via: z.enum(["suggestion", "typed"]),
    in_use: z.boolean(),
  }),
  card_field_added: z.object({
    field: z.enum(FORM_FIELDS),
    form: z.enum(["add", "edit"]),
  }),
  deck_filter_added: z.object({
    kind: z.enum(["state", "due", "section", "tag", "important"]),
  }),
  changelog_opened: z.object({ from: z.enum(["learner_menu"]) }),
  library_searched: z.object({ matches: z.enum(["1", "2-5", "6+"]) }),
  app_page_viewed: z.object({ app: z.enum(["readwise", "yomitan", "claude", "chatgpt", "other"]) }),
  app_activity_opened: z.object({
    app: z.enum(["readwise", "yomitan", "claude", "chatgpt", "other"]),
    how: z.enum(["card", "all"]),
  }),
  section_go_to: z.object({}),
  section_page_opened: z.object({ from: z.enum(["tile", "heading", "step", "sections"]) }),
  sections_opened: z.object({ from: z.enum(["deck", "settings"]) }),
  hint_drafted: z.object({
    outcome: z.enum(["drafted", "none", "failed"]),
    wait_ms: z.number().int().nonnegative().max(60_000),
  }),
  pronunciation_played: z.object({
    outcome: z.enum(["played", "failed"]),
    revealed: z.boolean(),
    // Optional because earlier phone releases send neither.
    preloaded: z.boolean().optional(),
    wait_ms: z.number().int().nonnegative().max(60_000).optional(),
  }),
  example_audio_played: z.object({
    outcome: z.enum(["played", "failed", "limited"]),
    surface: z.enum(["review", "card"]),
    wait_ms: z.number().int().nonnegative().max(60_000).optional(),
    // Optional because earlier releases send none.
    control: z.enum(["speaker", "sentence", "action"]).optional(),
  }),
  lead_in_decided: z.object({
    language: z.string().regex(/^[a-z]{2,3}$/),
    outcome: z.enum(["unambiguous", "written", "no_fragment", "refused", "failed"]),
    decided_by: z.enum(["model", "writer"]),
    score: z.number().min(0).max(1).optional(),
  }),
  deck_tag_changed: z.object({
    action: z.enum(["rename", "merge", "archive", "restore"]),
    channel: z.enum(["app", "api", "mcp"]),
    cards: Backlog,
  }),
  cards_tagged: z.object({
    cards: Backlog,
    added: z.number().int().min(0),
    removed: z.number().int().min(0),
  }),
  command_menu_run: z.object({
    kind: z.enum(["card", "deck", "place", "action", "add"]),
    command: z.enum(COMMAND_MENU_COMMANDS).optional(),
    add: z.enum(["form", "now", "existing"]).optional(),
    typed: z.boolean(),
  }),
  account_deleted: z.object({
    client: z.enum(["web", "phone"]),
    confirmed_with: z.enum(["email", "apple"]),
    kept_decks: count,
    published_decks: count.optional(),
  }),
  former_deck_copied: z.object({ cards: count }),
  apple_revocation_attempted: z.object({
    outcome: z.enum(["revoked", "retrying", "failed", "skipped"]),
    reason: z.enum(["no_key", "no_token", "exchange", "revoke", "lost"]).optional(),
    attempt: z.number().int().min(0),
  }),
} as const;
export type AnalyticsName = keyof typeof analyticsEvents;
export type AnalyticsProperties<N extends AnalyticsName> = z.infer<(typeof analyticsEvents)[N]>;
export type ProductAnalyticsEvent = {
  [N in AnalyticsName]: AnalyticsProperties<N> extends Record<string, never>
    ? { name: N }
    : { name: N } & AnalyticsProperties<N>;
}[AnalyticsName];

export type AnalyticsProducer = "browser" | "phone" | "worker";
export const analyticsProducers = {
  $pageview: ["browser", "phone"],
  $pageleave: ["browser"],
  $web_vitals: ["browser"],
  $$heatmap: ["browser"],
  app_opened: ["browser", "phone"],
  signed_up: ["worker"],
  signed_in: ["worker"],
  onboarding_finished: ["worker"],
  review_graded: ["worker"],
  review_undone: ["worker"],
  streak_ended: ["worker"],
  rest_day_used: ["worker"],
  break_planned: ["worker"],
  break_ended: ["worker"],
  hint_added: ["worker"],
  hint_picture_set: ["worker"],
  cards_archived: ["worker"],
  reminder_sent: ["worker"],
  reminder_scheduled: ["phone"],
  reminder_opened: ["browser", "phone"],
  command_menu_run: ["browser"],
  email_sent: ["worker"],
  email_failed: ["worker"],
  email_bounced: ["worker"],
  email_complained: ["worker"],
  email_unsubscribed: ["worker"],
  review_session_finished: ["browser", "phone"],
  review_session_abandoned: ["browser", "phone"],
  review_session_opened: ["browser", "phone"],
  first_session_started: ["worker"],
  first_review_end_left: ["browser"],
  cards_added: ["worker"],
  card_added: ["worker"],
  welcome_step_viewed: ["browser", "phone"],
  welcome_step_finished: ["browser", "phone", "worker"],
  empty_state_option_picked: ["browser", "phone"],
  import_started: ["worker"],
  import_finished: ["worker"],
  import_failed: ["worker"],
  export_started: ["worker"],
  daily_goal_set: ["worker"],
  recall_level_set: ["worker"],
  session_replay_set: ["worker"],
  tuned_schedule_set: ["worker"],
  reminder_prompt_shown: ["browser", "phone"],
  reminder_prompt_accepted: ["browser", "phone"],
  reminder_ask_left: ["phone"],
  public_deck_viewed: ["browser"],
  add_to_lymi_clicked: ["browser"],
  site_link_followed: ["browser"],
  site_showcase_steered: ["browser"],
  learn_quiz_finished: ["browser"],
  learn_lesson_finished: ["browser"],
  ready_decks_narrowed: ["browser"],
  origin_badge_shown: ["browser"],
  mac_download_started: ["worker"],
  iphone_download_started: ["worker"],
  android_download_started: ["worker"],
  context_menu_action: ["phone"],
  deck_added: ["worker"],
  deck_joined: ["worker"],
  content_reported: ["worker"],
  content_report_resolved: ["worker"],
  section_opened: ["worker"],
  mcp_tool: ["worker"],
  app_connected: ["worker"],
  app_connect_failed: ["worker"],
  enrichment_finished: ["worker"],
  schedule_fitted: ["worker"],
  pitch_accent_filled: ["worker"],
  example_translated: ["worker"],
  deck_style_learned: ["worker"],
  ai_text_corrected: ["worker"],
  lesson_read: ["worker"],
  lesson_read_limited: ["worker"],
  ai_consent_shown: ["phone"],
  ai_consent_granted: ["worker"],
  ai_consent_declined: ["worker"],
  ai_consent_withdrawn: ["worker"],
  readwise_connected: ["worker"],
  readwise_disconnected: ["worker"],
  readwise_pulled: ["worker"],
  anki_connect_refused: ["worker"],
  anki_connect_media: ["worker"],
  $ai_generation: ["worker"],
  card_importance_set: ["worker"],
  tag_added: ["browser", "phone"],
  card_field_added: ["browser"],
  deck_filter_added: ["browser", "phone"],
  changelog_opened: ["browser"],
  library_searched: ["browser"],
  app_page_viewed: ["browser", "phone"],
  app_activity_opened: ["browser", "phone"],
  section_go_to: ["phone"],
  section_page_opened: ["phone"],
  sections_opened: ["phone"],
  hint_drafted: ["browser", "phone"],
  pronunciation_played: ["browser", "phone"],
  example_audio_played: ["browser", "phone"],
  lead_in_decided: ["worker"],
  deck_tag_changed: ["worker"],
  cards_tagged: ["browser", "phone"],
  deck_enrichment_changed: ["worker"],
  deck_purpose_set: ["worker"],
  pronunciation_display_set: ["worker"],
  entry_opened: ["phone"],
  account_deleted: ["worker"],
  former_deck_copied: ["worker"],
  apple_revocation_attempted: ["worker"],
} satisfies Record<AnalyticsName, readonly AnalyticsProducer[]>;

export function eventProperties(
  name: string,
  properties: unknown,
  producer?: AnalyticsProducer,
): Record<string, unknown> | null {
  if (!Object.hasOwn(analyticsEvents, name)) return null;
  if (
    producer &&
    !(analyticsProducers[name as AnalyticsName] as readonly string[]).includes(producer)
  )
    return null;
  const result = analyticsEvents[name as AnalyticsName].safeParse(properties);
  return result.success ? result.data : null;
}

export function analyticsPath(path: string, surface: "public" | "product"): string {
  if (surface === "public") {
    const clean = path.replace(/^\/(uk|ru)(?=\/|$)/, "") || "/";
    if (/^\/explore\/[a-z0-9-]+(?:\/[a-z0-9-]+)?$/.test(clean)) return path.slice(0, 200);
    if (
      /^\/(?:docs(?:\/[a-z0-9-]+)*|languages(?:\/[a-z0-9-]+)?|ai-assistants(?:\/[a-z0-9-]+)?|teachers|medicine|certifications|tutor-lessons|notes-to-flashcards|download(?:\/mac(?:-intel)?)?|exams(?:\/[a-z0-9-]+)?|explore|changelog(?:\/[a-z0-9-]+)?|privacy|terms|support|signup|learn(?:\/[a-z0-9-]+)?|estonian\/learn(?:\/[a-z0-9-]+)?)?$/.test(
        clean,
      )
    )
      return path.slice(0, 200);
    return "/other";
  }
  const routes = [
    "/login",
    "/signup",
    "/today",
    "/welcome",
    "/library",
    "/review",
    "/settings",
    "/insights",
    "/activity",
    "/explore",
    "/archived",
    "/import",
    "/add",
    "/join",
    "/flip",
    "/unsubscribe",
    "/desktop",
    // Phone screens without a web page of their own.
    "/you",
    "/capture",
    "/streak",
    "/feedback",
    "/share",
    "/series-order",
    "/api-keys",
  ];
  const base = routes.find((route) => path === route || path.startsWith(`${route}/`));
  return base ? (path === base ? base : `${base}/:item`) : "/other";
}

/** Query parameters a public page adds to its links so the product learns where a visit began. */
const CARRIED = { referrer: "ref", landing: "lp" } as const;
const CAMPAIGN_KEYS = ["utm_source", "utm_medium", "utm_campaign"] as const;
/** The query keys a link carries a visit's first touch in. */
export const FIRST_TOUCH_KEYS = [CARRIED.landing, CARRIED.referrer, ...CAMPAIGN_KEYS] as const;
// An OAuth round trip comes back from these, so they are never where a visit began.
const SIGN_IN_HOSTS = new Set(["accounts.google.com", "appleid.apple.com"]);

function externalHost(value: string | null | undefined): string | undefined {
  if (!value) return;
  try {
    const hostname = value.includes("/") ? new URL(value).hostname : value.toLowerCase();
    if (hostname === "lymi.app" || hostname.endsWith(".lymi.app")) return;
    if (SIGN_IN_HOSTS.has(hostname)) return;
    return host.safeParse(hostname).data;
  } catch {
    return;
  }
}

/**
 * Where this visit began: a source carried from a public page's link wins over this page's own
 * landing path and referrer.
 */
export function firstTouch(
  url: string,
  referrer: string,
  surface: "public" | "product",
): Attribution {
  const parsed = new URL(url);
  const params = parsed.searchParams;
  const carried = params.get(CARRIED.landing);
  const result: Attribution = {
    first_landing_page: carried
      ? (path.safeParse(carried).data ?? "/other")
      : analyticsPath(parsed.pathname, surface),
  };
  const source = externalHost(params.get(CARRIED.referrer)) ?? externalHost(referrer);
  if (source) result.referrer = source;
  for (const key of CAMPAIGN_KEYS) {
    const value = campaign.safeParse(params.get(key));
    if (value.success) result[key] = value.data;
  }
  return result;
}

/**
 * Adds a visit's source to a link that leaves the page, unless the link already names one. The
 * landing page goes even without a referrer, since apps and messengers often send none.
 */
export function carryFirstTouch(target: URL, touch: Attribution): URL {
  const params = target.searchParams;
  if (params.has(CARRIED.landing) || CAMPAIGN_KEYS.some((key) => params.has(key))) return target;
  params.set(CARRIED.landing, touch.first_landing_page);
  if (touch.referrer) params.set(CARRIED.referrer, touch.referrer);
  for (const key of CAMPAIGN_KEYS) if (touch[key]) params.set(key, touch[key]);
  return target;
}

/** The address without the source a public page carried into it, so a copied link does not pass it on. */
export function withoutCarriedFirstTouch(url: string): string | undefined {
  const parsed = new URL(url);
  if (!parsed.searchParams.has(CARRIED.landing) && !parsed.searchParams.has(CARRIED.referrer))
    return;
  parsed.searchParams.delete(CARRIED.landing);
  parsed.searchParams.delete(CARRIED.referrer);
  return parsed.pathname + parsed.search + parsed.hash;
}

/** Reads a first touch that arrived from the browser, which can send anything. */
export function parseFirstTouch(value: unknown): Attribution {
  try {
    const result = Attribution.safeParse(typeof value === "string" ? JSON.parse(value) : value);
    if (result.success) return result.data;
  } catch {
    /* Attribution is optional. */
  }
  return { first_landing_page: "/other" };
}
