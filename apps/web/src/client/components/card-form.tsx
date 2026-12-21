import { plural } from "@lingui/core/macro";
import { Trans, useLingui } from "@lingui/react/macro";
import {
  CARD_LIMITS,
  CardInput,
  cardLimits,
  drawsTermReading,
  EXAMPLE_LENGTH,
  exampleShown,
  hasReadings,
  hasStress,
  ImageDescription,
  isolate,
  markedTerm,
  modeKey,
  modeOf,
  pitchPattern,
  pronunciationName,
  type ReviewModeKey,
  revealsAnswer,
  shownLength,
} from "@lymi/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cn } from "cn";
import {
  AlertCircle,
  AudioLines,
  Check,
  Image as ImageIcon,
  Languages,
  Library,
  type LucideIcon,
  NotebookPen,
  Plus,
  TextQuote,
} from "lucide-react";
import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { Card, DeckSummary } from "../lib/api";
import { bidi } from "../lib/bidi";
import { composing } from "../lib/composing";
import { modShortcut, useDesktop } from "../lib/device";
import { type FieldErrors, fieldErrors, focusFirstInvalid } from "../lib/form";
import { lastDeckId } from "../lib/last-deck";
import { deckCardsQuery, sectionsQuery, tagsQuery } from "../lib/queries";
import { captureAnalytics } from "../lib/telemetry";
import { Button } from "./button";
import { LanguageChip, ModesChip, SectionChip, TagsChip } from "./card-form-pickers";
import { acceptsPictureFile, CardPictureField, type PictureDraft } from "./card-picture-field";
import { SourceChip } from "./chip";
import { FieldChipButton, FieldChipRow } from "./field-chip";
import { HintIcon } from "./hint-icon";
import { HintPictureChin, type HintPictureDraft } from "./hint-picture-chin";
import { Kbd } from "./kbd";
import { useStaticNav } from "./nav-link";
import { PitchChart } from "./pitch-chart";
import { ExampleText, TermText } from "./term-text";
import { Checkbox } from "./ui/checkbox";
import { Field, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "./ui/field";
import { controlText, Input } from "./ui/input";
import { Select, SelectContent, SelectTrigger, SelectValue } from "./ui/select";
import { Textarea } from "./ui/textarea";

/** Every field as typed, trimmed, and checked against the schema the route parses with. */
export interface CardFormValues {
  deckId: string;
  term: string;
  meaning: string;
  pronunciation: string;
  example: string;
  /** Empty with an example leaves the AI to translate it, where the deck lets it. */
  exampleTranslation: string;
  notes: string;
  hint: string;
  source: string;
  tags: string[];
  language: string | null;
  /** Null follows the deck. */
  reviewModes: ReviewModeKey[] | null;
  picture: PictureDraft;
  description: string;
  hintPicture: HintPictureDraft;
  hintDescription: string;
  /** A section of the chosen deck, or none. */
  sectionId: string | null;
}

/** What a submit did, so the form can say it under the term. */
export type CardFormOutcome =
  | { status: "added"; term: string; pictureError?: string | undefined }
  | { status: "skipped"; term: string; deckName: string }
  | { status: "failed"; message: string };

/** The form as it stands, for a draft the sheet can bring back after it closes. */
export interface CardFormDraft extends CardFormValues {
  /** Whether the learner picked the language, rather than it following the deck. */
  languageChosen: boolean;
}

/** Whether a draft holds anything the learner typed or chose for this card, so discarding it offers Undo. */
export const draftHasWork = (d: CardFormDraft) =>
  !!(
    d.term ||
    d.meaning ||
    d.example ||
    d.notes ||
    d.pronunciation ||
    d.hint ||
    d.picture.kind !== "none" ||
    d.hintPicture.kind !== "none"
  );

interface CardFormBase {
  /** Only decks the learner owns take a card. */
  decks: DeckSummary[] | undefined;
  /** A discarded draft being brought back. */
  draft?: CardFormDraft | undefined;
  pending?: boolean | undefined;
  /** The card write is running, so the sheet cannot close yet. */
  held?: boolean | undefined;
  onCancel: () => void;
  onSubmit: (
    values: CardFormValues,
  ) => Promise<CardFormOutcome | undefined> | CardFormOutcome | undefined;
  /** Every change, so the sheet can keep a draft to bring back. */
  onDraftChange?: ((draft: CardFormDraft) => void) | undefined;
  /** "chips" is the sheet as a drawer on touch, "whole" a dialog on a desktop. Follows the machine unless set. */
  layout?: "chips" | "whole" | undefined;
}

export interface AddCardFormProps extends CardFormBase {
  mode: "add";
  /** Preselect a deck, e.g. when opened from a deck page. */
  deckId?: string | undefined;
  /** Preselect a section of that deck. */
  sectionId?: string | undefined;
  /** A term typed elsewhere, such as in the command menu, to start from. */
  term?: string | undefined;
  /** Whether the sheet stays open for the next card. */
  createMore?: boolean | undefined;
  onCreateMoreChange?: ((createMore: boolean) => void) | undefined;
  /** Offered when there is no deck to add to yet. */
  onCreateDeck?: (() => void) | undefined;
  /** With Create more: offered beside a notice that the picture did not go through. */
  onRetryPicture?: (() => void) | undefined;
}

/** The field the card editor opens at: the cue's, the picture, or the hint. */
export type EditFocus = "term" | "meaning" | "picture" | "hint";

export interface EditCardFormProps extends CardFormBase {
  mode: "edit";
  card: Card;
  /** Opens at this field, for rewording how the card asks or adding what did not go through. */
  focus?: EditFocus | undefined;
}

export type CardFormProps = AddCardFormProps | EditCardFormProps;

/** Under a tenth of a field left. Before that a count is noise; after it, it is the warning. */
const NEARLY_FULL = 0.9;

type Notice = { kind: "ok" | "warn" | "dup"; text: string };

/** A field a chip adds to the form. Tags, the section and how it is asked are choices instead. */
type Extra = "notes" | "example" | "pronunciation" | "source" | "picture" | "hint";
/** What a chip in the row stands for. */
type ChipKey = Extra | "tags";

const EXTRAS: Extra[] = ["notes", "example", "pronunciation", "source", "picture", "hint"];
/** The order for a deck with no cards to count, after the fields its AI may fill. */
const BASE_ORDER: ChipKey[] = ["notes", "tags", "source", "example", "pronunciation", "picture"];

/** Which field each refused value sits in, so a refusal adds that field to the form. */
const FIELD_OF: Record<string, Extra> = {
  description: "picture",
  example: "example",
  exampleTranslation: "example",
  pronunciation: "pronunciation",
  notes: "notes",
  hint: "hint",
  source: "source",
};

type Holds = Partial<Record<ChipKey, unknown>>;
const holds = (card: Holds, key: ChipKey) => {
  const value = card[key];
  return Array.isArray(value)
    ? value.length > 0
    : typeof value === "string"
      ? !!value.trim()
      : !!value;
};

/**
 * The chips run from the field the deck's cards use most, so a lesson's habits lead; a deck with
 * no cards yet starts from the fields its AI may fill. Read once per deck, so nothing moves under
 * the pointer.
 */
function chipOrder(
  cards: { card: Card }[] | undefined,
  aiFields: readonly string[],
  keys: ChipKey[],
): ChipKey[] {
  const preset = [
    ...aiFields.filter((f): f is ChipKey => keys.includes(f as ChipKey)),
    ...BASE_ORDER,
  ];
  const rank = (key: ChipKey) => {
    const at = preset.indexOf(key);
    return at < 0 ? preset.length : at;
  };
  const use = new Map<ChipKey, number>();
  for (const key of keys) {
    use.set(
      key,
      cards?.filter(({ card }) => holds({ ...card, picture: card.image } as Holds, key)).length ??
        0,
    );
  }
  return [...keys].sort((a, b) => (use.get(b) ?? 0) - (use.get(a) ?? 0) || rank(a) - rank(b));
}

/**
 * One form for adding a card and changing it: term, meaning and deck, then a row of chips for
 * everything else a card holds. A chip adds its field in place, or opens its choices.
 * docs/design/library-decks-and-cards.md, "Adding and editing a card".
 */
export function CardForm(props: CardFormProps) {
  const { decks, draft, pending, held, onCancel, onSubmit, onDraftChange, layout } = props;
  const adding = props.mode === "add";
  const {
    deckId,
    sectionId,
    term: startTerm,
    createMore,
    onCreateMoreChange,
    onCreateDeck,
    onRetryPicture,
  }: Partial<AddCardFormProps> = adding ? props : {};
  const { card, focus }: Partial<EditCardFormProps> = adding ? {} : props;
  const { t } = useLingui();
  const st = !!useStaticNav();
  const desktop = useDesktop();
  const chips = (layout ?? (desktop ? "whole" : "chips")) === "chips";
  const queryClient = useQueryClient();

  const [term, setTerm] = useState(draft?.term ?? card?.term ?? startTerm ?? "");
  const [meaning, setMeaning] = useState(draft?.meaning ?? card?.meaning ?? "");
  const [deck, setDeck] = useState(draft?.deckId ?? card?.deckId ?? deckId ?? "");
  const [section, setSection] = useState<string | null>(
    draft ? draft.sectionId : card ? card.sectionId : (sectionId ?? null),
  );
  const [pronunciation, setPronunciation] = useState(
    draft?.pronunciation ?? card?.pronunciation ?? "",
  );
  const [example, setExample] = useState(draft?.example ?? card?.example ?? "");
  const [translation, setTranslation] = useState(
    draft?.exampleTranslation ?? card?.exampleTranslation ?? "",
  );
  const [notes, setNotes] = useState(draft?.notes ?? card?.notes ?? "");
  const [hint, setHint] = useState(draft?.hint ?? card?.hint ?? "");
  const [source, setSource] = useState(draft?.source ?? card?.source ?? "");
  const [tags, setTags] = useState<string[]>(draft?.tags ?? card?.tags ?? []);
  // Until the learner picks one, a new card takes its deck's language.
  const [chosenLanguage, setChosenLanguage] = useState<{ value: string | null } | null>(() => {
    if (draft) return draft.languageChosen ? { value: draft.language } : null;
    return card ? { value: card.language } : null;
  });
  const [modes, setModes] = useState<ReviewModeKey[] | null>(() => {
    if (draft) return draft.reviewModes;
    return card?.reviewModes ? card.reviewModes.map(modeKey) : null;
  });
  const [picture, setPicture] = useState<PictureDraft>(
    draft?.picture ?? (card?.image ? { kind: "current", image: card.image } : { kind: "none" }),
  );
  const [description, setDescription] = useState(
    draft?.description ?? card?.image?.description ?? "",
  );
  const [fileError, setFileError] = useState<string>();
  const [hintPicture, setHintPicture] = useState<HintPictureDraft>(
    draft?.hintPicture ??
      (card?.hintImage ? { kind: "current", image: card.hintImage } : { kind: "none" }),
  );
  const [hintDescription, setHintDescription] = useState(
    draft?.hintDescription ?? card?.hintImage?.description ?? "",
  );
  const [hintFileError, setHintFileError] = useState<string>();
  const [overHint, setOverHint] = useState(false);
  const text: Record<Extra, string> = {
    notes,
    example,
    pronunciation,
    source,
    hint: hint || (hintPicture.kind === "none" ? "" : "picture"),
    picture: picture.kind === "none" ? "" : "picture",
  };
  // A field once shown stays until the next card, even emptied to be rewritten, so it never
  // vanishes from under the caret; the fields a card already holds start shown.
  const [shown, setShown] = useState<Extra[]>(() => {
    const start = EXTRAS.filter((key) => text[key].trim());
    if (focus === "picture" || focus === "hint") {
      if (!start.includes(focus)) start.push(focus);
    }
    return start;
  });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [invalid, setInvalid] = useState<FieldErrors>({});
  const termRef = useRef<HTMLInputElement>(null);
  // Opened by the command menu's Enter, a second quick Enter or that Enter held down is not a submit.
  const openedWithTerm = useRef(startTerm ? performance.now() : null);
  const swallowEcho = (e: React.KeyboardEvent) => {
    const since = openedWithTerm.current;
    if (e.key !== "Enter" || since === null || composing(e)) return;
    if (e.repeat || performance.now() - since < ECHO_MS) e.preventDefault();
  };
  const meaningRef = useRef<HTMLTextAreaElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const fieldOf = (key: Extra) =>
    formRef.current?.querySelector<HTMLElement>(
      `[data-extra="${key}"] :is(textarea, input:not([type=file]), button)`,
    );

  // oxlint-disable react-hooks/exhaustive-deps -- the field the editor opened at, once
  useEffect(() => {
    if (!focus) return;
    // After the sheet has placed its own initial focus, so this one wins.
    const timer = setTimeout(() => {
      const field =
        focus === "term"
          ? termRef.current
          : focus === "meaning"
            ? meaningRef.current
            : fieldOf(focus);
      field?.scrollIntoView({ block: "nearest" });
      // A drawer settles before any field takes focus, and the keyboard waits for a tap; overlays.md.
      if (chips) return;
      field?.focus({ preventScroll: true });
      if (field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement) {
        field.setSelectionRange(field.value.length, field.value.length);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, []);
  // oxlint-enable react-hooks/exhaustive-deps

  const owned = useMemo(() => decks?.filter((d) => d.role === "owner"), [decks]);
  // A deck handed in that the learner does not own, such as the N key on a shared deck, is not
  // one a card can go into, so the picker falls back rather than failing on submit.
  useEffect(() => {
    if (!owned?.length || (deck && owned.some((d) => d.id === deck))) return;
    const last = lastDeckId();
    setDeck(owned.find((d) => d.id === last)?.id ?? owned[0]?.id ?? "");
  }, [owned, deck]);

  const noDecks = owned?.length === 0;
  const current = decks?.find((d) => d.id === deck);
  const sections = useQuery({
    ...sectionsQuery(deck),
    enabled: !st && !!deck && current?.role === "owner",
  }).data?.sections;
  const tagsInUse = useQuery({ ...tagsQuery, enabled: !st }).data;
  const deckLanguage = current?.defaultLanguage ?? null;
  const language = chosenLanguage ? chosenLanguage.value : deckLanguage;
  // Japanese and Chinese call a term's pronunciation its reading, and Russian its stress.
  const named = pronunciationName(language);
  const termCard = { term: term.trim(), language, pronunciation };
  const termDrawn = drawsTermReading(termCard) || markedTerm(termCard) !== null;
  // A Stress that is not the term with marks added draws nothing, so say so while it is typed.
  const stressMissed =
    named === "stress" &&
    !!termCard.term &&
    hasStress(pronunciation) &&
    markedTerm(termCard) === null;
  const deckModes = (current?.reviewModes ?? []).map(modeKey);
  const hasPicture = picture.kind !== "none";

  // Adding keeps the hint at the row's end, since a hint is mostly for a card that keeps failing.
  const chipKeys: ChipKey[] = adding ? [...BASE_ORDER] : [...BASE_ORDER, "hint"];
  // The deck's cards as the deck page last read them; without them the AI's fields lead.
  // oxlint-disable react-hooks/exhaustive-deps -- read once per deck, so chips stay put
  const order = useMemo(
    () =>
      chipOrder(
        queryClient.getQueryData(deckCardsQuery(deck).queryKey),
        current?.enrichFields ?? [],
        chipKeys,
      ),
    [deck, !!current],
  );
  // oxlint-enable react-hooks/exhaustive-deps

  const values: CardFormValues = {
    deckId: deck,
    term: term.trim(),
    meaning: meaning.trim(),
    pronunciation: pronunciation.trim(),
    example: example.trim(),
    exampleTranslation: example.trim() ? translation.trim() : "",
    notes: notes.trim(),
    hint: hint.trim(),
    source: source.trim(),
    tags,
    language,
    reviewModes: modes,
    picture,
    description: description.trim(),
    hintPicture,
    hintDescription: hintDescription.trim(),
    sectionId: section,
  };
  const draftRef = useRef(onDraftChange);
  draftRef.current = onDraftChange;
  useEffect(() => {
    draftRef.current?.({ ...values, languageChosen: chosenLanguage !== null });
  });

  const clear = (key: string) => setInvalid(({ [key]: _, ...rest }) => rest);
  /** What is left in a nearly full field. `maxLength` stops the typing; this says so first. */
  const roomLeft = (value: string, limit: number | null, length = value.length) => {
    if (limit === null || length < limit * NEARLY_FULL) return undefined;
    const left = limit - length;
    return (
      <span role="status">
        {t`${plural(left, { one: "# character left", other: "# characters left" })}`}
      </span>
    );
  };
  const show = (key: Extra) => setShown((now) => (now.includes(key) ? now : [...now, key]));
  const addField = (key: Extra) => {
    // Rendered and focused inside the tap, since iOS raises the keyboard only for focus in a gesture.
    flushSync(() => setShown((now) => (now.includes(key) ? now : [...now, key])));
    const field = fieldOf(key);
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "nearest" });
    captureAnalytics("card_field_added", { field: key, form: adding ? "add" : "edit" });
  };

  const takePicture = (file: File, forHint: boolean) => {
    const setError = forHint ? setHintFileError : setFileError;
    if (!forHint) show("picture");
    if (!acceptsPictureFile(file)) {
      setError(t`Use a JPEG, PNG, WebP or still GIF under 10 MB.`);
      return;
    }
    setError(undefined);
    (forHint ? setHintPicture : setPicture)({ kind: "file", file });
  };

  const submit = async () => {
    if (pending) return;
    // The same schema the route parses with, so a field cannot disagree with the API.
    const parsed = CardInput.safeParse({
      ...values,
      reviewModes: values.reviewModes?.map(modeOf) ?? null,
    });
    const errors: FieldErrors = parsed.success
      ? {}
      : fieldErrors(parsed.error, {
          deckId: t`Choose a deck.`,
          term: values.term ? t`Keep the term under 500 characters.` : t`Type the term.`,
          meaning: t`Keep the meaning under 2000 characters.`,
          pronunciation:
            named === "reading"
              ? t`Keep the reading under 200 characters.`
              : named === "stress"
                ? t`Keep the stress under 200 characters.`
                : t`Keep the pronunciation under 200 characters.`,
          example: t`Keep the example under 250 characters.`,
          exampleTranslation: t`Keep the translation under 250 characters.`,
          notes: t`Keep the notes under 2000 characters.`,
          hint: t`Keep the hint under 200 characters.`,
          source: t`Keep the source under 200 characters.`,
          tags: t`Use up to 20 tags of 40 characters or fewer.`,
          reviewModes: t`Choose at least one way to be asked.`,
        });
    // An example saved before the limit stays as it is until the learner changes it.
    if (!adding && values.example === (card?.example ?? "").trim()) delete errors.example;
    if (hasPicture && values.description) {
      if (!ImageDescription.safeParse(values.description).success) {
        errors.description = t`Keep the description under 300 characters.`;
      } else if (revealsAnswer(values, values.description)) {
        errors.description = t`Describe what the picture shows without naming the term or the meaning.`;
      }
    }
    if (Object.keys(errors).length) {
      setInvalid(errors);
      setNotice(null);
      // A refused field is always on the form, since only text it holds can be refused.
      const refused = Object.keys(errors)
        .map((k) => FIELD_OF[k])
        .filter((k): k is Extra => !!k && !shown.includes(k));
      if (refused.length) setShown((now) => [...now, ...refused]);
      requestAnimationFrame(() => focusFirstInvalid(formRef.current));
      return;
    }
    setInvalid({});
    setFailure(null);
    const outcome = await onSubmit(values);
    if (!outcome) return;
    if (outcome.status === "failed") {
      setFailure(outcome.message);
      return;
    }
    if (outcome.status === "skipped") {
      setNotice({
        kind: "dup",
        text: t`${isolate(outcome.term)} is already in ${isolate(outcome.deckName)}`,
      });
      termRef.current?.select();
      return;
    }
    setNotice(
      outcome.pictureError
        ? {
            kind: "warn",
            text: t`Added “${isolate(outcome.term)}” without its picture. ${outcome.pictureError}`,
          }
        : { kind: "ok", text: t`Added “${isolate(outcome.term)}”` },
    );
    // A lesson's cards share a language, a section, a source and tags, so those stay for the next card.
    setTerm("");
    setMeaning("");
    setPronunciation("");
    setExample("");
    setTranslation("");
    setNotes("");
    setHint("");
    setModes(null);
    setPicture({ kind: "none" });
    setDescription("");
    setFileError(undefined);
    setHintPicture({ kind: "none" });
    setHintDescription("");
    setHintFileError(undefined);
    setShown(source.trim() ? ["source"] : []);
    termRef.current?.focus();
  };

  const deckName = current?.name;

  const termField = (
    <Field>
      <FieldLabel aside={roomLeft(term, cardLimits.term)}>{t`Term`}</FieldLabel>
      <Input
        ref={termRef}
        // On touch the drawer settles first and the keyboard waits for a tap on the field.
        autoFocus={adding && !st && !chips}
        maxLength={cardLimits.term ?? undefined}
        value={term}
        onChange={(e) => {
          setTerm(e.target.value);
          setNotice(null);
          clear("term");
        }}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint={adding ? "done" : "enter"}
      />
      <FieldError>{invalid.term}</FieldError>
      {adding && (
        <p
          role="status"
          className={cn(
            "flex items-start gap-1.5 text-sm empty:hidden",
            notice?.kind === "warn" ? "text-ink" : "text-ink-secondary",
          )}
        >
          {notice?.kind === "ok" && (
            <Check className="mt-0.5 size-3.5 shrink-0 text-success" aria-hidden="true" />
          )}
          {notice?.kind === "warn" && (
            <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-danger" aria-hidden="true" />
          )}
          {notice && <span className="min-w-0">{bidi(notice.text)}</span>}
          {notice?.kind === "warn" && onRetryPicture && (
            <Button size="sm" variant="ghost" className="-my-1 shrink-0" onClick={onRetryPicture}>
              <Trans>Add picture</Trans>
            </Button>
          )}
        </p>
      )}
    </Field>
  );

  const meaningField = (
    <Field>
      <FieldLabel
        aside={roomLeft(meaning, cardLimits.meaning) ?? t`Optional`}
      >{t`Meaning`}</FieldLabel>
      {/* One line to start, like the term; Enter still adds the card and Shift Enter breaks the line. */}
      <Textarea
        ref={meaningRef}
        maxLength={cardLimits.meaning ?? undefined}
        value={meaning}
        rows={1}
        className={ONE_LINE}
        onChange={(e) => {
          setMeaning(e.target.value);
          clear("meaning");
        }}
        onKeyDown={submitOnEnter}
        autoComplete="off"
      />
      <FieldError>{invalid.meaning}</FieldError>
    </Field>
  );

  const deckField = noDecks ? (
    <FieldSet className="gap-1.5">
      <FieldLegend variant="label">{t`Deck`}</FieldLegend>
      <Button onClick={onCreateDeck} aria-disabled={!onCreateDeck}>
        <Plus data-icon="inline-start" aria-hidden="true" />
        <Trans>New deck</Trans>
      </Button>
      <FieldDescription>{t`Create a deck to add this card to.`}</FieldDescription>
    </FieldSet>
  ) : (
    <Field>
      <FieldLabel>{t`Deck`}</FieldLabel>
      <Select
        value={deck || null}
        onValueChange={(v) => {
          if ((v ?? "") !== deck) setSection(null);
          setDeck(v ?? "");
          clear("deckId");
        }}
        items={(owned ?? []).map((d) => ({ value: d.id, label: d.name }))}
      >
        <SelectTrigger>
          <SelectValue placeholder={t`Choose one`} />
        </SelectTrigger>
        <SelectContent />
      </Select>
      <FieldError>{invalid.deckId}</FieldError>
    </Field>
  );

  const textField = (
    key: Exclude<Extra, "picture">,
    label: string,
    value: string,
    set: (value: string) => void,
    limit: number | null,
    options: {
      /** A text area that starts one line tall, or several for notes; it grows as it wraps. */
      lines?: "one" | "several";
      enterAdds?: boolean;
      description?: ReactNode;
      placeholder?: string;
      /** The length the limit counts, where it is not every character typed. */
      length?: number;
      /** Where the limit counts less than is typed, the most that can be typed. */
      maxLength?: number | null;
      /**
       * A strip joined to the bottom of the field's box. The box is drawn whenever the key is set,
       * even while the strip is null, so the input under the caret is never swapped for another.
       */
      chin?: ReactNode;
      /** A line that belongs to the field, under its input. */
      below?: ReactNode;
    } = {},
  ) => {
    const change = (next: string) => {
      set(next);
      clear(key);
    };
    const maxLength = (options.maxLength === undefined ? limit : options.maxLength) ?? undefined;
    return (
      <Field key={key} data-extra={key}>
        <FieldLabel aside={roomLeft(value, limit, options.length)}>{label}</FieldLabel>
        {options.description}
        {options.lines && options.chin !== undefined ? (
          // One box: the field and its chin hover and take focus together, with a seam between them.
          <div className="overflow-hidden rounded-md bg-plate edge transition-[box-shadow] duration-150 focus-within:edge-strong hoverable:hover:edge-strong has-aria-invalid:shadow-[0_0_0_1px_var(--danger)] has-[:is(input,textarea):focus-visible]:outline-2 has-[:is(input,textarea):focus-visible]:outline-offset-2 has-[:is(input,textarea):focus-visible]:outline-ring">
            <Textarea
              maxLength={maxLength}
              value={value}
              placeholder={options.placeholder}
              rows={options.lines === "one" ? 1 : 2}
              className={cn(
                options.lines === "one" ? ONE_LINE : "min-h-[68px]",
                "block rounded-none bg-transparent shadow-none! outline-none",
              )}
              onChange={(e) => change(e.target.value)}
              onKeyDown={options.enterAdds ? submitOnEnter : undefined}
            />
            {options.chin}
          </div>
        ) : options.lines ? (
          <Textarea
            maxLength={maxLength}
            value={value}
            placeholder={options.placeholder}
            rows={options.lines === "one" ? 1 : 2}
            className={options.lines === "one" ? ONE_LINE : "min-h-[68px]"}
            onChange={(e) => change(e.target.value)}
            onKeyDown={options.enterAdds ? submitOnEnter : undefined}
          />
        ) : (
          <Input
            maxLength={maxLength}
            value={value}
            placeholder={options.placeholder}
            autoComplete="off"
            onChange={(e) => change(e.target.value)}
          />
        )}
        {options.below}
        <FieldError>{invalid[key]}</FieldError>
      </Field>
    );
  };

  const pronunciationLabel =
    named === "reading"
      ? t({ message: "Reading", context: "how a term is read" })
      : named === "stress"
        ? t({ message: "Stress", context: "which syllable of a term is stressed" })
        : t`Pronunciation`;
  // How the term and the example will read, so a reading or bracket in the wrong place shows at
  // once. It repeats what the fields hold, so assistive tech reads the fields instead.
  const exampleDrawn = hasReadings(example, language);
  const readingPreview = (termDrawn || exampleDrawn) && (
    <div
      key="reading-preview"
      aria-hidden="true"
      lang={language ?? undefined}
      className="grid gap-1.5 rounded-lg bg-plate-nested px-3 py-2.5"
    >
      {termDrawn && (
        <p className="text-lg font-medium text-ink">
          <TermText card={termCard} />
        </p>
      )}
      {exampleDrawn && (
        <p className="text-md text-ink-secondary [overflow-wrap:anywhere]">
          <ExampleText text={example} lang={language ?? undefined} />
        </p>
      )}
    </div>
  );
  // The preview sits under the last of the reading and the example shown, and only once one is.
  const previewAfter = shown.findLast((key) => key === "pronunciation" || key === "example");

  // The AI's translation fits the example it was written for, so a new example clears it for the
  // AI to write again rather than saving the old one as the learner's.
  const changeExample = (next: string) => {
    setExample(next);
    if (card?.exampleTranslationSource !== "ai") return;
    const theirs = card.exampleTranslation ?? "";
    const original = exampleShown(next) === exampleShown(card.example ?? "");
    // Typed back to the example it was written for, the AI's translation fits it again.
    if (original && !translation) setTranslation(theirs);
    else if (!original && translation === theirs) setTranslation("");
  };
  const exampleChanged = exampleShown(example) !== exampleShown(card?.example ?? "");
  const aiTranslates =
    !!current?.enrichFields.includes("exampleTranslation") &&
    !translation.trim() &&
    (adding ||
      (exampleChanged &&
        (card?.exampleTranslation == null || card.exampleTranslationSource === "ai")));
  // Saved as it is, the learner's translation stays and is marked, so the form says so as they type.
  const translationStale =
    !!example.trim() &&
    !!translation.trim() &&
    translation === (card?.exampleTranslation ?? "") &&
    (exampleChanged ? card?.exampleTranslationSource !== "ai" : !!card?.exampleTranslationStale);
  const translationId = useId();
  const translationByAi =
    card?.exampleTranslationSource === "ai" && translation === (card.exampleTranslation ?? "");
  // The example's chin: the translation belongs to the example, so it is part of the example's box.
  const translationChin = (
    <div
      data-extra="exampleTranslation"
      className="flex items-start gap-2.5 border-edge border-t bg-plate-nested px-3.5 py-2"
    >
      <Languages aria-hidden="true" className="mt-[5px] size-4 shrink-0 text-ink-muted" />
      <textarea
        id={translationId}
        aria-label={t`Translation`}
        maxLength={cardLimits.exampleTranslation ?? undefined}
        value={translation}
        rows={1}
        dir="auto"
        aria-invalid={invalid.exampleTranslation ? true : undefined}
        placeholder={aiTranslates ? t`AI translates it after you save` : t`Add a translation`}
        className={cn(
          controlText,
          "min-h-0 w-full resize-none bg-transparent leading-relaxed text-ink-secondary outline-none placeholder:text-ink-muted [field-sizing:content]",
        )}
        onChange={(e) => {
          setTranslation(e.target.value);
          clear("exampleTranslation");
        }}
      />
      {translationByAi && translation && (
        <span className="mt-[3px] shrink-0">
          <SourceChip source="ai" field="exampleTranslation" size="xs" />
        </span>
      )}
      {roomLeft(translation, cardLimits.exampleTranslation) && (
        <span className="mt-0.5 shrink-0 text-sm text-ink-muted">
          {roomLeft(translation, cardLimits.exampleTranslation)}
        </span>
      )}
    </div>
  );
  const translationNotes = (translationStale || invalid.exampleTranslation) && (
    <>
      {translationStale && (
        <FieldDescription>{t`Translated from an earlier example.`}</FieldDescription>
      )}
      <FieldError>{invalid.exampleTranslation}</FieldError>
    </>
  );

  const extraField: Record<Extra, () => ReactNode> = {
    notes: () =>
      textField("notes", t`Notes`, notes, setNotes, cardLimits.notes, { lines: "several" }),
    example: () =>
      textField("example", t`Example`, example, changeExample, EXAMPLE_LENGTH, {
        lines: "one",
        length: shownLength(example),
        maxLength: cardLimits.example,
        chin: example.trim() || translation ? translationChin : null,
        below: translationNotes,
      }),
    pronunciation: () =>
      textField(
        "pronunciation",
        pronunciationLabel,
        pronunciation,
        setPronunciation,
        cardLimits.pronunciation,
        {
          description:
            pitchPattern({ language, pronunciation }) !== null ? (
              <PitchChart card={termCard} className="pt-1 text-md" />
            ) : (
              stressMissed && (
                <FieldDescription>
                  {t`Review shows the stress only when it’s the term with a stress mark added, as in за́мок.`}
                </FieldDescription>
              )
            ),
        },
      ),
    source: () => textField("source", t`Source`, source, setSource, cardLimits.source),
    hint: () =>
      // One phrase, so Enter is done with it; it wraps so a long hint can be read whole.
      textField("hint", t`Hint`, hint, setHint, CARD_LIMITS.hint, {
        lines: "one",
        enterAdds: true,
        placeholder: t`A sound-alike, or something to picture`,
        chin: (
          <HintPictureChin
            value={hintPicture}
            onFile={(file) => takePicture(file, true)}
            onClear={() => {
              setHintPicture({ kind: "none" });
              setHintDescription("");
              setHintFileError(undefined);
            }}
            description={hintDescription}
            onDescriptionChange={setHintDescription}
            draggedOver={overHint}
          />
        ),
        below: <FieldError>{hintFileError}</FieldError>,
      }),
    picture: () => (
      <div key="picture" data-extra="picture" className="grid gap-1.5">
        <span className="text-sm font-medium text-ink-secondary">
          <Trans>Picture</Trans>
        </span>
        <CardPictureField
          compact={!chips}
          value={picture}
          onChange={(next) => {
            setPicture(next);
            clear("description");
          }}
          description={description}
          onDescriptionChange={(value) => {
            setDescription(value);
            clear("description");
          }}
          descriptionError={invalid.description}
          fileError={fileError}
          onFileError={setFileError}
        />
      </div>
    ),
  };

  const chipOf: Record<Extra, { icon: LucideIcon; label: string }> = {
    notes: { icon: NotebookPen, label: t`Notes` },
    example: { icon: TextQuote, label: t`Example` },
    pronunciation: { icon: AudioLines, label: pronunciationLabel },
    source: { icon: Library, label: t`Source` },
    picture: { icon: ImageIcon, label: t`Picture` },
    hint: { icon: HintIcon, label: t`Hint` },
  };
  const chipFor = (key: ChipKey) => {
    if (key === "tags")
      return (
        <TagsChip
          key="tags"
          value={tags}
          inUse={tagsInUse}
          invalid={!!invalid.tags}
          onTagAdded={(via, inUse) => captureAnalytics("tag_added", { via, in_use: inUse })}
          onChange={(next) => {
            setTags(next);
            clear("tags");
          }}
        />
      );
    if (shown.includes(key)) return null;
    const { icon, label } = chipOf[key];
    return (
      <FieldChipButton key={key} icon={icon} onClick={() => addField(key)}>
        {label}
      </FieldChipButton>
    );
  };

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- Biome let this pass; triage in #1278
    <form
      ref={formRef}
      className="grid min-w-0 gap-4"
      noValidate
      onKeyDownCapture={swallowEcho}
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      onKeyDown={(e) => {
        // ⌘ Enter adds from any field.
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !composing(e)) {
          e.preventDefault();
          void submit();
        }
      }}
      onPaste={(e) => {
        const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
        if (!file) return;
        e.preventDefault();
        takePicture(file, onHint(e.target));
      }}
      onDragOver={(e) => {
        const hovering = onHint(e.target) && e.dataTransfer.types.includes("Files");
        if (hovering) e.preventDefault();
        setOverHint(hovering);
      }}
      onDragLeave={(e) => setOverHint(onHint(e.relatedTarget))}
      onDrop={(e) => {
        setOverHint(false);
        const file = e.dataTransfer.files[0];
        if (!file || !onHint(e.target)) return;
        e.preventDefault();
        takePicture(file, true);
      }}
    >
      {termField}
      {meaningField}
      {deckField}
      {shown.flatMap((key) => [extraField[key](), key === previewAfter && readingPreview])}
      <FieldChipRow label={t`More about this card`} className={chips ? "-mx-4 px-4" : "-mx-5 px-5"}>
        {sections && sections.length > 0 && (
          <SectionChip sections={sections} value={section} onChange={setSection} />
        )}
        {order.map(chipFor)}
        {!adding && (
          <LanguageChip value={language} onChange={(value) => setChosenLanguage({ value })} />
        )}
        <ModesChip
          value={modes}
          deckModes={deckModes}
          onChange={(next) => {
            setModes(next);
            clear("reviewModes");
          }}
          term={term}
          meaning={meaning}
          hasPicture={hasPicture}
          pictureDescribed={hasPicture && !!description.trim()}
          invalid={!!invalid.reviewModes}
        />
        {adding && chipFor("hint")}
      </FieldChipRow>
      {/* A choice's refusal has no field to sit under, so it sits under the row of chips. */}
      <FieldError className="-mt-3">{invalid.tags ?? invalid.reviewModes}</FieldError>

      {failure && (
        <p role="alert" className="flex items-start gap-1.5 text-sm text-danger">
          <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0">{failure}</span>
        </p>
      )}

      {/* A drawer is put away with a swipe or a tap outside, so on a touch device the row is only the choice and the action. */}
      <div
        className={cn(
          "flex items-center gap-2",
          // The sheet scrolls as one on a short screen, and the actions stay in reach at its foot,
          // which in a drawer sits above the software keyboard. The dialog's scroller has padding
          // that sticky ignores, hence its offset; the drawer's has none.
          chips
            ? "sticky bottom-0 -mx-4 -mb-5 bg-plate px-4 pt-3 pb-5"
            : "sticky -bottom-5 -mx-5 -mb-5 bg-plate px-5 pt-3 pb-5",
        )}
      >
        {adding && onCreateMoreChange && (
          <Field orientation="horizontal" className="me-auto w-auto gap-2">
            <Checkbox checked={!!createMore} onCheckedChange={onCreateMoreChange} />
            <FieldLabel className="text-sm whitespace-nowrap text-ink-secondary">{t`Create more`}</FieldLabel>
          </Field>
        )}
        {!chips && (
          <Button
            variant="ghost"
            onClick={onCancel}
            aria-disabled={held || undefined}
            className={cn(!onCreateMoreChange && "ms-auto")}
          >
            <Trans>Cancel</Trans>
          </Button>
        )}
        <Button
          variant="primary"
          type="submit"
          loading={pending}
          className={cn("min-w-0", chips && (onCreateMoreChange ? "ms-auto" : "flex-1"))}
        >
          <span className="truncate">
            {adding
              ? deckName
                ? bidi(t`Add to ${{ deckName: isolate(deckName) }}`)
                : t`Add`
              : t`Save`}
          </span>
          {!chips && !st && (
            <span aria-hidden="true" className="contents">
              <Kbd tone="on-primary">{modShortcut("↵")}</Kbd>
            </span>
          )}
        </Button>
      </div>
    </form>
  );
}

const ECHO_MS = 600;
/** A text area as tall as an input until its text wraps. */
const onHint = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest('[data-extra="hint"]');

const ONE_LINE = "min-h-11 py-2.5 leading-normal md:min-h-10";

/** Enter adds the card from a one-line field; Shift Enter breaks the line. */
function submitOnEnter(e: React.KeyboardEvent<HTMLTextAreaElement>) {
  if (e.key !== "Enter" || e.shiftKey || e.defaultPrevented || composing(e)) return;
  if (e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  e.currentTarget.form?.requestSubmit();
}
