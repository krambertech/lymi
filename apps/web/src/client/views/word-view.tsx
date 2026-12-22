import { i18n as globalI18n, type I18n, type MessageDescriptor } from "@lingui/core";
import { msg, plural } from "@lingui/core/macro";
import { Plural, Trans, useLingui } from "@lingui/react/macro";
import { splitForms } from "@lymi/client/deck-list";
import {
  canEnrich,
  canPlayPronunciation,
  type DeckEnrichField,
  drawsTermReading,
  type EnrichedField,
  isolate,
  type KnownReadings,
  pitchPattern,
  pronunciationText,
  type ReviewMode,
  readFsrs,
  sourceLink,
  termShowsPronunciation,
} from "@lymi/core";
import { notesToText } from "@lymi/core/notes";
import { clsx } from "clsx";
import {
  Archive,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Flag,
  FolderInput,
  Image as ImageIcon,
  type LucideIcon,
  MoreHorizontal,
  Pencil,
  Plus,
  Signpost,
  Sparkle,
  Star,
  Volume2,
} from "lucide-react";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { IconButton } from "../components/button";
import { CardNotes } from "../components/card-notes";
import { CardPicture } from "../components/card-picture";
import { Chip, SourceChip, StateChip } from "../components/chip";
import { languageName } from "../components/deck-fields";
import { ExampleAudioButton, useExampleAudio } from "../components/example-audio";
import { ExampleLines } from "../components/example-lines";
import { GRADES, GradeMark, Mark } from "../components/grade";
import { PlaceBar } from "../components/layout/place-bar";
import { FieldText } from "../components/notation";
import { PitchChart } from "../components/pitch-chart";
import { ReviewTimeline } from "../components/review-timeline";
import { Skeleton } from "../components/skeleton";
import { TermText } from "../components/term-text";
import { Dialog, DialogContent, DialogTitle } from "../components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../components/ui/dropdown-menu";
import type { Card, CardEvent, CardState, Review } from "../lib/api";
import { useDesktop } from "../lib/device";
import { modeLabel } from "../lib/review-modes";
import { QUOTE_MAX, shortQuote } from "../lib/short-quote";

/** A write in the word's history, not a review: what changed, and who changed it. */
export interface WordEvent {
  /** The audit row's id, for a key that survives two writes in the same millisecond. */
  id?: string | undefined;
  at: Date;
  kind: "added" | "edited" | "enriched" | "moved" | "archived" | "restored" | "picture";
  /** "Meaning changed to “snow”". */
  text: string;
  /** "by you". */
  actor: string;
}

const actorName: Record<CardEvent["actor"], MessageDescriptor> = {
  user: msg`you`,
  api: msg`the API`,
  mcp: msg`a connected app`,
  ai: msg`the AI`,
  system: msg`Lymi`,
};

const fieldName: Record<string, MessageDescriptor> = {
  term: msg`the term`,
  meaning: msg`the meaning`,
  pronunciation: msg`the pronunciation`,
  example: msg`the example`,
  exampleTranslation: msg`the example’s translation`,
  notes: msg`the notes`,
  hint: msg`the hint`,
  // An edit logged before the rename names the field `hook`.
  hook: msg`the hint`,
  source: msg`the source`,
  language: msg`the language`,
  tags: msg`the tags`,
  directions: msg`how it is asked`,
  reviewModes: msg`how it is asked`,
};

const pictureEvents: Record<string, MessageDescriptor> = {
  set_image: msg`Picture set`,
  update_image: msg`Picture described`,
  archive_image: msg`Picture archived`,
  restore_image: msg`Picture restored`,
  set_hint_image: msg`Hint picture set`,
  update_hint_image: msg`Hint picture described`,
  archive_hint_image: msg`Hint picture archived`,
  restore_hint_image: msg`Hint picture restored`,
};

/** A single short text change names its new value, so the history says what the word became. */
const changedTo: Record<string, (value: string) => MessageDescriptor> = {
  term: (value) => msg`Term changed to “${value}”`,
  meaning: (value) => msg`Meaning changed to “${value}”`,
  pronunciation: (value) => msg`Pronunciation changed to “${value}”`,
  example: (value) => msg`Example changed to “${value}”`,
  exampleTranslation: (value) => msg`Translation changed to “${value}”`,
  notes: (value) => msg`Notes changed to “${value}”`,
  hint: (value) => msg`Hint changed to “${value}”`,
  hook: (value) => msg`Hint changed to “${value}”`,
};

const eventIcon: Record<WordEvent["kind"], LucideIcon> = {
  added: Plus,
  edited: Pencil,
  enriched: Sparkle,
  moved: FolderInput,
  archived: Archive,
  restored: ArchiveRestore,
  picture: ImageIcon,
};

/** "the meaning, the example and the notes", joined the way the interface language joins. */
function listOf(items: string[], locale: string): string {
  try {
    return new Intl.ListFormat(locale, { type: "conjunction" }).format(items);
  } catch {
    return items.join(", ");
  }
}

/**
 * An audit line as the history reads it: "Meaning changed to “snow”", by you. Runs outside
 * React, so it reads the global i18n; the route recomputes it when the history changes.
 */
export function describeEvent(e: CardEvent, i18n: I18n = globalI18n): WordEvent {
  const base = { id: e.id, at: new Date(e.at) };
  const actor = actorName[e.actor];
  const who = actor ? i18n._(actor) : e.actor;
  const by = i18n._(msg`by ${who}`);
  const payload =
    e.payload && typeof e.payload === "object" ? (e.payload as Record<string, unknown>) : {};
  if (e.action === "create") {
    const text =
      payload.meaningSource === "lesson"
        ? i18n._(msg`Card added, meaning from the lesson`)
        : i18n._(msg`Card added`);
    return { ...base, kind: "added", text, actor: by };
  }
  const picture =
    e.action === "update_image" && payload.description === null
      ? msg`Picture description removed`
      : e.action === "update_hint_image" && payload.description === null
        ? msg`Hint picture description removed`
        : pictureEvents[e.action];
  if (picture) return { ...base, kind: "picture", text: i18n._(picture), actor: by };
  if (e.action === "archive")
    return { ...base, kind: "archived", text: i18n._(msg`Archived`), actor: by };
  if (e.action === "restore")
    return { ...base, kind: "restored", text: i18n._(msg`Restored`), actor: by };
  if (e.action === "set_audio")
    return { ...base, kind: "edited", text: i18n._(msg`Recording added`), actor: by };
  if (e.action === "mark_important")
    return { ...base, kind: "edited", text: i18n._(msg`Marked important`), actor: by };
  if (e.action === "unmark_important")
    return { ...base, kind: "edited", text: i18n._(msg`Important mark removed`), actor: by };
  if (e.action !== "update" && e.action !== "enrich")
    return { ...base, kind: "edited", text: e.action, actor: by };
  if (e.action === "update" && "deckId" in payload)
    return { ...base, kind: "moved", text: i18n._(msg`Moved to another deck`), actor: by };

  const keys = Object.keys(payload).filter((k) => k in fieldName);
  const list =
    listOf(
      keys.flatMap((k) => {
        const name = fieldName[k];
        return name ? [i18n._(name)] : [];
      }),
      i18n.locale,
    ) || i18n._(msg`a field`);
  // Before enrichment had its own action, the AI's fill-in was an update by the AI.
  if (e.action === "enrich" || e.actor === "ai")
    return { ...base, kind: "enriched", text: i18n._(msg`Enriched ${list}`), actor: by };
  const only = keys.length === 1 ? keys[0] : undefined;
  const value = only ? payload[only] : undefined;
  // Notes quote their words, never their Markdown.
  const quoted = only === "notes" && typeof value === "string" ? notesToText(value) : value;
  if (only && typeof quoted === "string" && quoted.trim()) {
    const next = quoted.trim();
    if (only === "language") {
      const text = i18n._(msg`Language changed to ${languageName(next, i18n.locale)}`);
      return { ...base, kind: "edited", text, actor: by };
    }
    const message = changedTo[only];
    if (message && next.length <= QUOTE_MAX)
      return { ...base, kind: "edited", text: i18n._(message(next)), actor: by };
  }
  return { ...base, kind: "edited", text: i18n._(msg`Edited ${list}`), actor: by };
}

/** A word's whole record, fetched together once the word is open. */
export interface WordHistory {
  /** Every direction's state; the list's row carries only the leading one. */
  states: CardState[];
  /** Every review, newest first. */
  reviews: Review[];
  events: WordEvent[];
}

/** Every write to the card. Only the deck's owner is offered them. */
export interface WordOwnerActions {
  /** Opens the card's form. */
  onEdit: () => void;
  onArchive: () => void;
  /** Absent, as in review, the card offers no move. */
  onMove?: ((deckId: string) => void) | undefined;
  /** Opens the section picker. */
  onMoveToSection?: (() => void) | undefined;
  /** Asks the AI to fill what is still empty. */
  onEnrich: () => void;
  /** The fields the card's deck lets the AI fill, so Enrich shows only while one is empty. */
  enrichFields: readonly DeckEnrichField[];
}

export interface WordProps {
  card: Card;
  /** The list's leading state, until `history` carries every direction. */
  state: CardState | null;
  deckName: string;
  /** The modes the card is asked in: its own, or its deck's. */
  modes?: ReviewMode[] | undefined;
  /** The learner's Known pairs, whose readings fade in the example. */
  knownReadings?: KnownReadings | undefined;
  /** Absent until the route fetches it. */
  history?: WordHistory | undefined;
  hasPrev?: boolean | undefined;
  hasNext?: boolean | undefined;
  onPrev?: (() => void) | undefined;
  onNext?: (() => void) | undefined;
  onClose?: (() => void) | undefined;
  /** Absent, the card cannot be changed from here. */
  owner?: WordOwnerActions | undefined;
  /** The learner's own mark, so a member of a shared deck sets it too. */
  onImportantChange?: ((important: boolean) => void) | undefined;
  /** Someone else's card: the learner can report it to Lymi. */
  onReport?: (() => void) | undefined;
  /** Every deck the word could move to. The menu lists them by name. */
  decks?: { id: string; name: string }[] | undefined;
  onPlayAudio?: (() => void) | undefined;
  /** The term heading's id, so a sheet or drawer holding the word can take its name. */
  titleId?: string | undefined;
  /** True while a field is being edited or the Move sheet is open, so the holder does not remount it. */
  onBusyChange?: ((busy: boolean) => void) | undefined;
}

/** When a mode is back, as the schedule table says it, with the date once it is days away. */
function nextLabel(i18n: I18n, due: Date, now: Date): { when: string; date?: string } {
  if (due.getTime() <= now.getTime()) return { when: i18n._(msg`Due now`) };
  const days = Math.round((startOfDay(due) - startOfDay(now)) / 86_400_000);
  if (days === 0) return { when: i18n._(msg`Later today`) };
  if (days === 1) return { when: i18n._(msg`Tomorrow`) };
  const date = i18n.date(due, { day: "numeric", month: "short" });
  if (days < 30)
    return { when: i18n._(msg`${plural(days, { one: "In # day", other: "In # days" })}`), date };
  const months = Math.round(days / 30);
  return {
    when: i18n._(msg`${plural(months, { one: "In # month", other: "In # months" })}`),
    date,
  };
}

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** A stretch of days in words: "a day", "12 days", "3 months". */
function spanLabel(i18n: I18n, days: number): string {
  if (days === 1) return i18n._(msg`a day`);
  if (days < 30) return i18n._(msg`${plural(days, { one: "# day", other: "# days" })}`);
  const months = Math.round(days / 30);
  return i18n._(msg`${plural(months, { one: "# month", other: "# months" })}`);
}

/** How many History rows show before "Show older". */
const HISTORY_ROWS = 8;

/** A field at rest: its label, the AI badge when the AI wrote it, and the text. */
function ReadField({
  label,
  aside,
  value,
  empty,
  lang,
  working,
  children,
}: {
  label: string;
  /** The AI badge, on a field the AI wrote. */
  aside?: ReactNode | undefined;
  value?: string | undefined;
  empty?: boolean | undefined;
  /** The language the text is in, so a long word hyphenates by its own rules. */
  lang?: string | undefined;
  /** The AI is filling this field, so its space shimmers until the text lands. */
  working?: boolean | undefined;
  /** Formatted content in place of `value`. */
  children?: ReactNode | undefined;
}) {
  return (
    <div className="grid gap-1">
      {/* The badge belongs to the label, not to the far edge of the panel. Only the AI has one:
          the learner's own words and the lesson's are the ordinary case and need no mark. */}
      <div className="flex min-h-[17px] flex-wrap items-center gap-2">
        <span className="text-sm font-medium text-ink-secondary">{label}</span>
        {aside}
      </div>
      {working ? (
        // One line of the same type, so the text that lands grows the card rather than jolting it.
        <p className="flex items-center text-md leading-relaxed" aria-hidden="true">
          <Skeleton className="h-3.5 w-full rounded-sm" />
        </p>
      ) : (
        (children ?? (
          <p
            lang={lang}
            className={clsx(
              "hyphenate whitespace-pre-line text-md leading-relaxed [overflow-wrap:anywhere]",
              empty ? "text-ink-muted" : "text-ink",
            )}
          >
            {value && <FieldText text={value} />}
          </p>
        ))
      )}
    </div>
  );
}

/** The card's picture and its description, and what picture review is waiting for when it waits. */
function PictureSection({ card, modes }: { card: Card; modes?: ReviewMode[] | undefined }) {
  const pictureReview = modes?.some((mode) => mode.cue === "image") ?? false;
  const pictureOnly = pictureReview && (modes?.every((mode) => mode.cue === "image") ?? false);
  const image = card.image;
  if (!image && !pictureReview) return null;
  return (
    <section className="grid gap-2">
      <span className="text-sm font-medium text-ink-secondary">
        <Trans>Picture</Trans>
      </span>
      {/* One plate, so the picture and what it says read as one thing. */}
      <div className="edge grid w-fit max-w-full gap-3 rounded-lg bg-plate p-3">
        {image ? (
          <>
            <CardPicture image={image} maxHeight="min(20dvh, 140px)" className="rounded-xs" />
            {image.description ? (
              // Wraps to the picture's width instead of widening the card.
              <p className="w-0 min-w-full text-sm leading-relaxed text-ink">{image.description}</p>
            ) : (
              <p className="w-0 min-w-full text-sm text-ink-muted">
                {pictureOnly ? (
                  <Trans>
                    No description yet. Picture review needs one, so this card is asked without its
                    picture.
                  </Trans>
                ) : pictureReview ? (
                  <Trans>
                    No description yet. Picture review needs one, so this card is asked in its other
                    modes.
                  </Trans>
                ) : (
                  <Trans>No description yet.</Trans>
                )}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-ink-muted">
            {pictureOnly ? (
              <Trans>No picture yet, so this card is asked without one.</Trans>
            ) : (
              <Trans>No picture yet, so this card is asked in its other modes.</Trans>
            )}
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * Everything Lymi knows about one word, and its whole life. The fields first, each with where
 * its text came from, and editable in place. Then the schedule as it stands, in words. Then
 * every review the word has had, with the grade and what it did. Nothing about a word is
 * hidden from the person learning it.
 */
export function WordView({
  card,
  state,
  deckName,
  modes,
  knownReadings,
  history: record,
  hasPrev,
  hasNext,
  onPrev,
  onNext,
  onClose,
  owner,
  onImportantChange,
  onReport,
  decks,
  onPlayAudio,
  titleId,
  onBusyChange,
}: WordProps) {
  const { t, i18n } = useLingui();
  const exampleSound = useExampleAudio(card, "card");
  const now = new Date();
  const states = record?.states;
  const reviews = record?.reviews;
  const schedules = (states?.length ? states : state ? [state] : []).map((st) => ({
    st,
    fsrs: readFsrs(st),
  }));
  const [olderShown, setOlderShown] = useState(false);
  const firstOlderRef = useRef<HTMLLIElement>(null);
  const focusOlderRef = useRef(false);
  // The button leaves when pressed, so focus moves to the first row it revealed.
  useEffect(() => {
    if (!olderShown || !focusOlderRef.current) return;
    focusOlderRef.current = false;
    firstOlderRef.current?.focus();
  }, [olderShown]);
  const gradeLabel = (rating: number) => {
    const grade = GRADES.find((g) => g.rating === rating);
    return grade ? i18n._(grade.label) : String(rating);
  };
  // Reviews and writes in one order, newest first, so a fresh edit sits above older reviews.
  const history = [
    ...(reviews ?? []).map((r) => {
      const at = new Date(r.reviewedAt);
      const next =
        r.scheduledDays > 0
          ? t`next in ${spanLabel(i18n, r.scheduledDays)}`
          : startOfDay(at) === startOfDay(now)
            ? t`back later today`
            : t`back the same day`;
      return { kind: "review" as const, key: `r-${r.id}`, at, review: r, next };
    }),
    ...(record?.events ?? []).map((e, i) => ({
      kind: "event" as const,
      key: `e-${e.id ?? i}`,
      at: e.at,
      event: e,
    })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());
  const shownHistory = olderShown ? history : history.slice(0, HISTORY_ROWS);
  const dayLabel = (d: Date) => {
    const ago = Math.round((startOfDay(now) - startOfDay(d)) / 86_400_000);
    if (ago === 0) return t`Today`;
    if (ago === 1) return t`Yesterday`;
    return i18n.date(d, {
      day: "numeric",
      month: "short",
      ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
    });
  };
  const timelineReviews = (reviews ?? []).map((r) => ({
    id: r.id,
    at: new Date(r.reviewedAt),
    rating: r.rating,
  }));
  const started = schedules.filter(({ st }) => st.state !== 0);
  const elsewhere = (decks ?? []).filter((d) => d.id !== card.deckId);
  const [moving, setMoving] = useState(false);
  const forms = splitForms(card.term);
  const reading = useMemo(
    () => termShowsPronunciation({ ...card, term: forms.word }),
    [card, forms.word],
  );
  const shownPronunciation = useMemo(() => pronunciationText(card), [card]);
  const pitched = useMemo(() => pitchPattern(card) !== null, [card]);
  const readingOver = useMemo(
    () => drawsTermReading({ ...card, term: forms.word }),
    [card, forms.word],
  );
  useEffect(() => {
    onBusyChange?.(moving);
    return () => onBusyChange?.(false);
  }, [moving, onBusyChange]);

  // The AI is filling this card, so each field it will write holds its space until the text lands.
  const filling = card.enrichmentStatus === "working";
  const waiting = (field: EnrichedField) =>
    filling && !card[field] && (card.enrichmentFields?.includes(field) ?? true);
  const translating = card.exampleTranslationStatus === "working";
  // A translation of an earlier example is the owner's to fix, so only they still see it.
  const translation = (owner || !card.exampleTranslationStale) && card.exampleTranslation?.trim();
  const translationByAi = !!translation && card.exampleTranslationSource === "ai";

  // A shimmer says nothing out loud, so the card says it: once when the AI starts on it, once
  // when the text lands. Held per card, so moving to another word does not announce its neighbour.
  const [enrichment, setEnrichment] = useState("");
  const startedOn = useRef<string | null>(null);
  useEffect(() => {
    if (filling) {
      startedOn.current = card.id;
      setEnrichment(t`Enriching this card`);
    } else if (startedOn.current === card.id) {
      startedOn.current = null;
      setEnrichment(t`Enriched this card`);
    } else {
      setEnrichment("");
    }
  }, [filling, card.id, t]);

  // A touch screen gets full-size targets; a pointer keeps the header compact.
  const size = useDesktop() ? "sm" : "md";
  const controls = (
    <>
      {owner && (
        <IconButton label={t`Edit card`} size={size} onClick={owner.onEdit}>
          <Pencil />
        </IconButton>
      )}
      {/* Only beside a list: a card opened on its own, as in review, has no neighbours to walk to. */}
      {(onPrev || onNext) && (
        <>
          <IconButton
            label={t`Previous card`}
            size={size}
            onClick={onPrev}
            aria-disabled={!hasPrev}
          >
            <ArrowUp />
          </IconButton>
          <IconButton label={t`Next card`} size={size} onClick={onNext} aria-disabled={!hasNext}>
            <ArrowDown />
          </IconButton>
        </>
      )}
      {/* The mark is the learner's own; every other item writes the card, so a member gets only the mark. */}
      {(owner || onImportantChange || onReport) && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <IconButton label={t`Card options`} size={size}>
                <MoreHorizontal />
              </IconButton>
            }
          />
          <DropdownMenuContent aria-label={t`Card options`} align="end">
            {onImportantChange && (
              <DropdownMenuItem onClick={() => onImportantChange(!card.important)}>
                <Star className={card.important ? "fill-current" : undefined} />
                {card.important ? t`Unmark important` : t`Mark important`}
              </DropdownMenuItem>
            )}
            {owner && canEnrich(card, owner.enrichFields) && (
              <DropdownMenuItem onClick={owner.onEnrich} disabled={filling || translating}>
                <Sparkle />
                <Trans>Enrich</Trans>
              </DropdownMenuItem>
            )}
            {owner?.onMove && (
              <DropdownMenuItem onClick={() => setMoving(true)} disabled={elsewhere.length === 0}>
                <FolderInput />
                <Trans>Move to…</Trans>
              </DropdownMenuItem>
            )}
            {owner?.onMoveToSection && (
              <DropdownMenuItem onClick={owner.onMoveToSection}>
                <Signpost />
                <Trans>Move to section…</Trans>
              </DropdownMenuItem>
            )}
            {onReport && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onReport}>
                  <Flag />
                  <Trans>Report card</Trans>
                </DropdownMenuItem>
              </>
            )}
            {owner && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="danger" onClick={owner.onArchive}>
                  <Archive />
                  <Trans>Archive</Trans>
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </>
  );

  return (
    <article className="@container flex min-w-0 flex-col gap-6">
      <PlaceBar parent={deckName} actions={controls} onClose={onClose} />

      <header className="grid gap-1.5">
        <h1
          id={titleId}
          // Takes focus when a sheet or drawer opens on it, so the first stop is the word, not a control.
          tabIndex={titleId ? -1 : undefined}
          className="flex min-w-0 items-center gap-3 text-3xl font-medium leading-[1.05] tracking-[-0.03em] outline-none"
        >
          <span className="hyphenate min-w-0 break-words" lang={card.language ?? undefined}>
            <TermText card={{ ...card, term: forms.word }} />
            {forms.forms && (
              <span className="font-normal text-ink-secondary">
                {" · "}
                {forms.forms}
              </span>
            )}
          </span>
          {onPlayAudio && canPlayPronunciation(card) && (
            <IconButton
              label={t`Say ${isolate(card.term)}`}
              variant="secondary"
              round
              size="sm"
              onClick={onPlayAudio}
            >
              <Volume2 />
            </IconButton>
          )}
        </h1>
        <PitchChart card={card} className="text-lg" />
        {card.pronunciation && reading && card.pronunciationSource !== "ai" ? (
          // A reading drawn over the term needs this line only for a screen reader; stress drawn in
          // place is the heading's own text, so it needs none.
          readingOver && <p className="sr-only">{shownPronunciation}</p>
        ) : card.pronunciation ? (
          <p className="flex flex-wrap items-center gap-1.5 text-md text-ink-muted">
            {(!reading || readingOver) && (
              <span className={reading || pitched ? "sr-only" : "[overflow-wrap:anywhere]"}>
                {shownPronunciation}
              </span>
            )}
            {card.pronunciationSource === "ai" && (
              <SourceChip source="ai" field="pronunciation" size="xs" />
            )}
          </p>
        ) : (
          waiting("pronunciation") && (
            <p className="flex items-center text-md" aria-hidden="true">
              <Skeleton className="h-3.5 w-28 rounded-sm" />
            </p>
          )
        )}
        <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-ink-muted">
          {[
            card.important ? (
              <span key="important" className="inline-flex items-center gap-1 text-ink-secondary">
                <Star className="size-3.5 fill-current text-amber-mark" aria-hidden="true" />
                <Trans>Important</Trans>
              </span>
            ) : null,
            card.language ? (
              languageName(card.language)
            ) : waiting("language") ? (
              <Skeleton key="language" className="h-3 w-16 rounded-sm" />
            ) : null,
            <SourceLine key="source" source={card.source} fallback={deckName} />,
            schedules.length > 0
              ? t`asked by ${listOf(
                  schedules.map((x) => i18n._(modeLabel(x.st.mode)).toLocaleLowerCase(i18n.locale)),
                  i18n.locale,
                )}`
              : null,
          ]
            .filter(Boolean)
            .map((part, index) => (
              // Parts come from a fixed list in a fixed order, so the index is a stable key.
              // oxlint-disable-next-line react/no-array-index-key -- fixed-length list in a fixed order
              <Fragment key={index}>
                {index > 0 && <span aria-hidden="true">·</span>}
                {part}
              </Fragment>
            ))}
        </p>
        {card.tags.length > 0 && (
          <ul className="flex flex-wrap gap-1.5 pt-1" aria-label={t`Tags`}>
            {card.tags.map((tag) => (
              <li key={tag}>
                <Chip>{tag}</Chip>
              </li>
            ))}
          </ul>
        )}
      </header>

      <PictureSection card={card} modes={modes} />

      <p className="sr-only" role="status">
        {enrichment}
      </p>

      <div className="grid gap-4">
        <ReadField
          label={t`Meaning`}
          aside={
            card.meaning &&
            card.meaningSource === "ai" && <SourceChip source="ai" field="meaning" size="xs" />
          }
          value={card.meaning || t`No meaning yet`}
          empty={!card.meaning}
          working={waiting("meaning")}
        />
        {(card.example || waiting("example")) && (
          <ReadField
            label={t`Example`}
            aside={
              card.example &&
              card.exampleSource === "ai" && (
                <SourceChip
                  source="ai"
                  field={translationByAi ? "exampleAndTranslation" : "example"}
                  size="xs"
                />
              )
            }
            working={waiting("example")}
          >
            {card.example && (
              <div className="grid gap-1.5">
                <ExampleLines
                  example={card.example}
                  language={card.language}
                  known={knownReadings}
                  translation={translation || null}
                  translating={translating}
                  // A badge by the label would claim the example; only the translation is the AI's.
                  badge={
                    translationByAi &&
                    card.exampleSource !== "ai" && (
                      <SourceChip source="ai" field="exampleTranslation" size="xs" />
                    )
                  }
                  speaker={exampleSound && <ExampleAudioButton sound={exampleSound} />}
                />
                {owner && translation && card.exampleTranslationStale && (
                  <p className="text-sm text-ink-muted">
                    <Trans>Translated from an earlier example. Edit it to match.</Trans>
                  </p>
                )}
              </div>
            )}
          </ReadField>
        )}
        {card.notes ? (
          <ReadField
            label={t`Notes`}
            aside={card.notesSource === "ai" && <SourceChip source="ai" field="notes" size="xs" />}
          >
            <CardNotes source={card.notes} className="text-md leading-relaxed text-ink" />
          </ReadField>
        ) : (
          waiting("notes") && <ReadField label={t`Notes`} value="" working />
        )}
        {(card.hint || card.hintImage) && (
          <ReadField
            label={t`Hint`}
            aside={
              card.hint &&
              card.hintSource === "ai" && <SourceChip source="ai" field="hint" size="xs" />
            }
          >
            <div className="grid justify-items-start gap-2">
              {card.hint && (
                <p className="hyphenate whitespace-pre-line text-md leading-relaxed text-ink [overflow-wrap:anywhere]">
                  <FieldText text={card.hint} />
                </p>
              )}
              {card.hintImage && (
                <CardPicture
                  image={card.hintImage}
                  maxHeight="min(20dvh, 140px)"
                  fallback="placeholder"
                  label={card.hint ? undefined : t`Picture`}
                  className="rounded-xs"
                />
              )}
            </div>
          </ReadField>
        )}
        {/* One quiet line, only here: a row that says "No meaning yet" is already saying enough. */}
        {owner && card.enrichmentStatus === "failed" && (
          <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
            <Trans>Couldn’t enrich this card.</Trans>
            <button
              type="button"
              onClick={owner.onEnrich}
              className="-my-2.5 min-h-11 rounded-xs text-sm text-ink-secondary underline decoration-edge-strong underline-offset-3 transition-colors hoverable:hover:text-ink hoverable:hover:decoration-current"
            >
              <Trans>Try again</Trans>
            </button>
          </p>
        )}
        {owner &&
          card.enrichmentStatus !== "failed" &&
          card.exampleTranslationStatus === "failed" && (
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-ink-muted">
              <Trans>Couldn’t translate the example.</Trans>
              <button
                type="button"
                onClick={owner.onEnrich}
                className="-my-2.5 min-h-11 rounded-xs text-sm text-ink-secondary underline decoration-edge-strong underline-offset-3 transition-colors hoverable:hover:text-ink hoverable:hover:decoration-current"
              >
                <Trans>Try again</Trans>
              </button>
            </p>
          )}
      </div>

      <Dialog open={moving} onOpenChange={setMoving}>
        <DialogContent>
          <DialogTitle>{t`Move “${isolate(shortQuote(card.term))}” to`}</DialogTitle>
          <ul className="grid gap-1">
            {elsewhere.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => {
                    setMoving(false);
                    owner?.onMove?.(d.id);
                  }}
                  className="edge flex h-12 w-full items-center justify-between gap-3 rounded-md bg-plate px-4 text-start text-base transition-[background-color,box-shadow] duration-150 hoverable:hover:edge-strong hoverable:hover:veil"
                >
                  <span dir="auto" className="truncate font-medium">
                    {d.name}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-ink-faint" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>

      <section className="grid gap-4 border-t border-edge pt-5">
        <h2 className="text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">
          <Trans>Schedule</Trans>
        </h2>
        {started.length === 0 ? (
          <p className="text-sm text-ink-secondary">
            <Trans>Not reviewed yet. It comes up in your next review.</Trans>
          </p>
        ) : (
          <>
            {timelineReviews.length > 0 && (
              <ReviewTimeline
                start={new Date(card.createdAt)}
                now={now}
                reviews={timelineReviews}
                dues={started.map(({ st }) => ({ id: st.id, at: new Date(st.due) }))}
              />
            )}
            <table className="w-full border-collapse text-sm tabular-nums">
              <thead>
                <tr className="border-b border-edge text-xs text-ink-muted">
                  <th scope="col" className="pe-3 pb-2 text-start font-medium">
                    <Trans>Mode</Trans>
                  </th>
                  <th scope="col" className="pe-3 pb-2 text-start font-medium">
                    <Trans>Next</Trans>
                  </th>
                  <th scope="col" className="pb-2 text-end font-medium">
                    <Trans>Reviews</Trans>
                  </th>
                </tr>
              </thead>
              <tbody>
                {schedules.map(({ st, fsrs }) => {
                  const next = st.state !== 0 ? nextLabel(i18n, new Date(st.due), now) : null;
                  return (
                    <tr key={st.id} className="border-b border-edge align-top last:border-b-0">
                      <th scope="row" className="py-2.5 pe-3 text-start font-normal">
                        <span className="grid justify-items-start gap-1">
                          <span className="text-base font-medium">
                            {i18n._(modeLabel(st.mode))}
                          </span>
                          <StateChip state={st.state} size="sm" />
                        </span>
                      </th>
                      {next && fsrs ? (
                        <>
                          <td className="py-2.5 pe-3">
                            {next.when}
                            {next.date && <span className="block text-ink-muted">{next.date}</span>}
                          </td>
                          <td className="py-2.5 text-end">
                            {i18n.number(fsrs.reps)}
                            {fsrs.lapses > 0 && (
                              <span className="block text-ink-muted">
                                <Plural
                                  value={fsrs.lapses}
                                  one="Forgotten once"
                                  other="Forgotten # times"
                                />
                              </span>
                            )}
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="py-2.5 pe-3 text-ink-muted">
                            <Trans>Not started</Trans>
                          </td>
                          <td className="py-2.5 text-end text-ink-muted">{i18n.number(0)}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        )}
      </section>

      {record && (
        <section className="grid gap-4 border-t border-edge pt-5">
          <h2 className="text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">
            <Trans>History</Trans>
          </h2>
          <ol className="grid gap-3">
            {shownHistory.map((item, i) => (
              <li
                key={item.key}
                ref={i === HISTORY_ROWS ? firstOlderRef : undefined}
                tabIndex={i === HISTORY_ROWS ? -1 : undefined}
                className="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-baseline gap-x-2.5"
              >
                {item.kind === "review" ? (
                  <GradeMark rating={item.review.rating} className="row-span-2 self-start" />
                ) : (
                  <Mark
                    icon={eventIcon[item.event.kind]}
                    iconClass="text-ink-secondary"
                    className="row-span-2 self-start"
                  />
                )}
                <p className="min-w-0 break-words text-base">
                  {item.kind === "review" ? (
                    <span className="font-medium">{gradeLabel(item.review.rating)}</span>
                  ) : (
                    <span>{item.event.text}</span>
                  )}
                </p>
                <span className="whitespace-nowrap text-sm text-ink-muted">
                  {dayLabel(item.at)}
                </span>
                <p className="col-span-2 col-start-2 text-sm text-ink-muted">
                  {item.kind === "review"
                    ? t`${i18n._(modeLabel(item.review.mode))} · ${item.next}`
                    : item.event.actor}
                </p>
              </li>
            ))}
            {history.length === 0 && (
              <li className="text-sm text-ink-muted">
                <Trans>No history yet.</Trans>
              </li>
            )}
          </ol>
          {history.length > HISTORY_ROWS && !olderShown && (
            <button
              type="button"
              onClick={() => {
                focusOlderRef.current = true;
                setOlderShown(true);
              }}
              className="-my-2.5 min-h-11 justify-self-start rounded-xs text-sm text-ink-secondary underline decoration-edge-strong underline-offset-3 transition-colors hoverable:hover:text-ink hoverable:hover:decoration-current"
            >
              <Plural
                value={history.length - HISTORY_ROWS}
                one="Show # older entry"
                other="Show # older entries"
              />
            </button>
          )}
        </section>
      )}
    </article>
  );
}

function SourceLine({ source, fallback }: { source: string | null; fallback: string }) {
  const link = sourceLink(source);
  if (!link) return <>{source ?? fallback}</>;
  return (
    <a
      href={link.href}
      title={link.href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-ink-secondary underline decoration-edge-strong underline-offset-2 hoverable:hover:decoration-current focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      {link.site}
    </a>
  );
}
