import { Trans, useLingui } from "@lingui/react/macro";
import { refusedForAiConsent } from "@lymi/client/ai-consent";
import { writes } from "@lymi/client/writes";
import { CARD_LIMITS, hintable } from "@lymi/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ImagePlus, Loader2, Sparkle, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ApiError, api, type Card, errorMessage } from "../lib/api";
import { refreshAfterCardWrite, saveHintPicture, withPicturesOf } from "../lib/card-writes";
import { composing } from "../lib/composing";
import { settingsQuery } from "../lib/queries";
import { captureAnalytics } from "../lib/telemetry";
import { Button, IconButton } from "./button";
import { acceptsPictureFile } from "./card-picture-field";
import { HintIcon } from "./hint-icon";
import { type HintPictureDraft, HintPictureThumb, usePictureFile } from "./hint-picture-chin";
import { InlineError } from "./inline-error";
import { toast } from "./ui/toast";

interface Props {
  card: Card;
  /** Closed without saving: Cancel, or Escape in the field. */
  onCancel: () => void;
  /** The hint is on the card; the editor closes with its toast. */
  onSaved: () => void;
}

const pictureOf = (card: Card): HintPictureDraft =>
  card.hintImage ? { kind: "current", image: card.hintImage } : { kind: "none" };

/**
 * The card's hint, written in its own place under the cue, like a message composer: the
 * field on top and its actions along the foot. Enter saves and Escape lets go. Undo in the toast
 * puts back the hint the card had. Draft a hint asks the AI for one and puts it in the field to
 * edit; while the field still holds that draft, the button asks for another.
 */
export function HintEditor({ card, onCancel, onSaved }: Props) {
  const { t } = useLingui();
  const qc = useQueryClient();
  const [text, setText] = useState(card.hint ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [picture, setPicture] = useState<HintPictureDraft>(() => pictureOf(card));
  const [over, setOver] = useState(false);
  const [opened] = useState(card);
  const base = useRef(card);
  const alive = useRef(true);
  const field = useRef<HTMLTextAreaElement>(null);
  const [drafted, setDrafted] = useState<string | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  // What the field holds now, read when a draft lands after the learner may have typed.
  const latest = useRef(text);
  latest.current = text;
  const settings = useQuery(settingsQuery);
  const empty = !text.trim();
  const untouched = drafted !== null && text === drafted;
  // Only where the server drafts at all, and never over the learner's own words.
  const draftable =
    !!settings.data &&
    hintable(card, settings.data.meaningLanguage) &&
    (empty || untouched || drafting);

  const draft = async () => {
    // One ask at a time: each counts against the hourly cap and replaces the draft the server keeps.
    if (drafting) return;
    const before = latest.current;
    setDrafting(true);
    setDraftNote(null);
    setProblem(null);
    const started = performance.now();
    const waited = () => Math.min(60_000, Math.round(performance.now() - started));
    try {
      const { hint } = await api.draftHint(card.id);
      captureAnalytics("hint_drafted", { outcome: hint ? "drafted" : "none", wait_ms: waited() });
      // Words typed while the draft was on its way are the learner's, so the draft gives way.
      if (latest.current !== before) return;
      if (hint) {
        setText(hint);
        setDrafted(hint);
        setProblem(null);
        field.current?.focus();
      } else {
        setDraftNote(t`No strong hint for this one. Try again, or write your own.`);
      }
    } catch (failure) {
      captureAnalytics("hint_drafted", { outcome: "failed", wait_ms: waited() });
      setDraftNote(
        refusedForAiConsent(failure)
          ? t`AI services are off for your account. Turn them on in Settings to draft hints.`
          : t`Couldn’t draft a hint. Try again in a moment.`,
      );
    } finally {
      setDrafting(false);
    }
  };

  const takePicture = (file: File) => {
    field.current?.focus();
    if (!acceptsPictureFile(file)) {
      setProblem(t`Use a JPEG, PNG, WebP or still GIF under 10 MB.`);
      return;
    }
    setProblem(null);
    setPicture({ kind: "file", file });
  };
  const { pick, input } = usePictureFile(takePicture);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const node = field.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    node.setSelectionRange(node.value.length, node.value.length);
  }, []);

  const undo = async (written: Card, repictured: boolean) => {
    toast.close(`hint-${written.id}`);
    const { hint: before, hintSource: source, hintImage: had } = opened;
    const has = repictured ? written.hintImage : had;
    try {
      let latest = written;
      if (has && !had)
        latest = await api.archiveCardImage(written.id, written.imageVersion, "hint");
      if (had && !has)
        latest = await api.restoreCardImage(written.id, written.imageVersion, "hint");
      if ((latest.hint ?? "") === (before ?? "")) return;
      // A lesson or learner's hint comes back with its source. The AI's own cannot be claimed by a
      // client, so the server derives it again from the draft it kept, where it has one.
      await writes.updateCard(latest, {
        hint: before ?? "",
        ...(source && source !== "ai" ? { hintSource: source } : {}),
      });
    } catch (e) {
      toast.add({ type: "error", title: errorMessage(e) });
    } finally {
      await refreshAfterCardWrite(qc, written.id);
    }
  };

  const reread = () =>
    api.deckCards(card.deckId).then(
      (rows) => rows.find((row) => row.card.id === card.id)?.card ?? null,
      () => null,
    );

  const save = async () => {
    const hint = text.trim();
    const from = base.current;
    if (!hint && picture.kind === "none" && !opened.hintImage) {
      setProblem(t`Write a hint or add a picture.`);
      field.current?.focus();
      return;
    }
    const reworded = hint !== (from.hint ?? "");
    const repictured = picture.kind === "file" || (picture.kind === "none" && !!from.hintImage);
    if (!reworded && !repictured && from === opened) {
      onCancel();
      return;
    }
    setProblem(null);
    setPending(true);
    try {
      const { card: worded, queued } = reworded
        ? await writes.updateCard(from, {
            hint,
            ...(hint ? { hintSource: "manual" as const } : {}),
          })
        : { card: from, queued: false };
      base.current = withPicturesOf(worded, from);
      const written = (!queued && (await saveHintPicture(base.current, picture))) || worded;
      const replaced = !queued && picture.kind === "file" && !!from.hintImage;
      const had = !!(opened.hint || opened.hintImage);
      const has = !!(written.hint || written.hintImage);
      toast.add({
        id: `hint-${card.id}`,
        title: queued
          ? repictured
            ? t`Saved on this device. Pictures need a connection, so add it once you’re back online.`
            : t`Saved on this device until Lymi can be reached.`
          : !has
            ? t`Hint removed`
            : had
              ? t`Hint saved`
              : t`Hint added`,
        ...(replaced
          ? {}
          : {
              actionProps: {
                children: t`Undo`,
                onClick: () => void undo(written, repictured && !queued),
              },
            }),
      });
      if (alive.current) onSaved();
      // Not awaited, so the editor closes with the toast and the hint lands in its place.
      void refreshAfterCardWrite(qc, card.id);
    } catch (e) {
      const fresh = e instanceof ApiError && e.status === 409 ? await reread() : null;
      const said = fresh
        ? t`This hint’s picture changed in the meantime. Check it, then save again.`
        : errorMessage(e);
      if (fresh) {
        base.current = fresh;
        if (picture.kind !== "file") setPicture(pictureOf(fresh));
      }
      if (alive.current) setProblem(said);
      else toast.add({ type: "error", title: said });
      void refreshAfterCardWrite(qc, card.id);
    } finally {
      setPending(false);
    }
  };

  const cancel = () => {
    if (!pending) onCancel();
  };

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- paste and drop only repeat the Add a picture button
    <form
      noValidate
      className="@container relative z-20 grid gap-1 rounded-md bg-plate-nested ps-4 pe-1.5 pt-2.5 pb-1.5 outline-1 -outline-offset-1 outline-transparent transition-[outline-color] duration-150 focus-within:outline-edge-strong data-over:outline-edge-strong"
      data-over={over || undefined}
      onPaste={(e) => {
        const file = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
        if (!file) return;
        e.preventDefault();
        takePicture(file);
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (!file) return;
        e.preventDefault();
        takePicture(file);
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (!pending) void save();
      }}
    >
      <label className="flex min-w-0 items-start gap-2 pe-2.5">
        <HintIcon className="mt-[3px] size-4 shrink-0 text-ink-muted" aria-hidden="true" />
        <span className="sr-only">{t`Hint`}</span>
        <textarea
          ref={field}
          rows={1}
          value={text}
          maxLength={CARD_LIMITS.hint}
          placeholder={t`A sound-alike, or something to picture`}
          aria-invalid={!!problem || undefined}
          onChange={(e) => {
            setText(e.target.value);
            setProblem(null);
            setDraftNote(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              // The review leaves on Escape; here it only closes the editor.
              e.preventDefault();
              e.stopPropagation();
              cancel();
              return;
            }
            // A hint is one phrase, so Enter keeps it; Shift Enter still breaks the line.
            if (e.key !== "Enter" || e.shiftKey || composing(e)) return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
          autoComplete="off"
          enterKeyHint="done"
          className="field-sizing-content min-w-0 flex-1 resize-none bg-transparent text-[1rem] leading-snug text-ink outline-none placeholder:text-ink-muted md:hoverable:text-md"
        />
      </label>
      {input}
      {/* Like a composer: the field's helper at the start, the answer to it at the end. */}
      <div className="flex flex-wrap items-center gap-1">
        <p
          role="status"
          // A narrow card puts the status on its own line under the text, a wide one right after Draft; a note wraps rather than lose its end.
          className={`order-first min-w-0 basis-full ps-6 text-xs text-ink-muted empty:hidden @md:order-none @md:flex-1 @md:basis-0 @md:ps-0 @md:empty:block ${draftNote || problem ? "" : "@md:truncate"}`}
        >
          {problem ? <InlineError>{problem}</InlineError> : draftNote ? draftNote : null}
        </p>
        {draftable && (
          <Button
            size="sm"
            variant="ghost"
            aria-label={
              drafting ? t`Drafting a hint…` : untouched ? t`Another draft` : t`Draft a hint`
            }
            // Not `loading`, which centres its spinner: the sparkle's own place keeps it under the life buoy.
            aria-busy={drafting || undefined}
            aria-disabled={drafting}
            // Sits 6 px in like Save, which puts its icon under the life buoy.
            className="-ms-2.5 @md:-order-1"
            onClick={() => void draft()}
          >
            {drafting ? (
              <Loader2 data-icon="inline-start" className="animate-spin" aria-hidden="true" />
            ) : (
              <Sparkle data-icon="inline-start" aria-hidden="true" />
            )}
            {drafting ? (
              <Trans>Drafting…</Trans>
            ) : untouched ? (
              <Trans>Another draft</Trans>
            ) : (
              <Trans>Draft</Trans>
            )}
          </Button>
        )}
        {picture.kind === "none" ? (
          <IconButton
            size="sm"
            label={t`Add a picture`}
            className={draftable ? "@md:-order-1" : "-ms-2 @md:-order-1"}
            onClick={pick}
          >
            <ImagePlus />
          </IconButton>
        ) : (
          <span className="enter-fade flex items-center @md:-order-1">
            <IconButton size="sm" label={t`Replace the hint picture`} onClick={pick}>
              <HintPictureThumb value={picture} />
            </IconButton>
            <IconButton
              size="sm"
              label={
                picture.kind === "current" ? t`Archive the hint picture` : t`Clear the hint picture`
              }
              onClick={() => {
                setPicture({ kind: "none" });
                setProblem(null);
                field.current?.focus();
              }}
            >
              <X />
            </IconButton>
          </span>
        )}
        <div className="ms-auto flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={cancel}>
            <Trans>Cancel</Trans>
          </Button>
          <Button
            size="sm"
            variant="primary"
            type="submit"
            loading={pending}
            aria-disabled={pending}
          >
            <Trans>Save</Trans>
          </Button>
        </div>
      </div>
    </form>
  );
}
