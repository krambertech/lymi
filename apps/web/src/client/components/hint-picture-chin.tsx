import { Trans, useLingui } from "@lingui/react/macro";
import { imageLimits } from "@lymi/core";
import { cn } from "cn";
import { Image, RefreshCw, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useObjectUrl } from "../lib/avatar";
import { useCardPicture } from "../lib/card-images";
import { useDesktop } from "../lib/device";
import { IconButton } from "./button";
import type { PictureDraft } from "./card-picture-field";
import { controlText } from "./ui/input";

export type HintPictureDraft = Exclude<PictureDraft, { kind: "link" }>;

interface Props {
  value: HintPictureDraft;
  onFile: (file: File) => void;
  onClear: () => void;
  description: string;
  onDescriptionChange: (value: string) => void;
  draggedOver: boolean;
}

export function HintPictureChin({
  value,
  onFile,
  onClear,
  description,
  onDescriptionChange,
  draggedOver,
}: Props) {
  const { t } = useLingui();
  const desktop = useDesktop();
  const chosen = useObjectUrl(value.kind === "file" ? value.file : null);
  const saved = useCardPicture(value.kind === "current" ? value.image : null);
  const preview = value.kind === "current" ? saved.src : chosen;
  const root = useRef<HTMLDivElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const empty = value.kind === "none";
  const wasEmpty = useRef(empty);
  useEffect(() => {
    if (wasEmpty.current === empty) return;
    wasEmpty.current = empty;
    const lost = document.activeElement;
    if (!lost || lost === document.body || lost.getAttribute("role") === "dialog")
      root.current?.querySelector<HTMLElement>("[data-first]")?.focus();
  }, [empty]);

  const pick = () => files.current?.click();

  return (
    <div
      ref={root}
      className={cn(
        "border-edge border-t bg-plate-nested transition-colors duration-150",
        draggedOver && "bg-plate-hover",
      )}
    >
      <input
        ref={files}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      {empty ? (
        <button
          type="button"
          data-first
          onClick={pick}
          className={cn(
            controlText,
            "flex h-11 w-full items-center gap-2.5 px-3.5 text-ink-muted transition-colors duration-150 focus-visible:-outline-offset-2 hoverable:hover:bg-plate-hover hoverable:hover:text-ink-secondary md:h-10",
          )}
        >
          <Image className="-mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {desktop ? <Trans>Add, drop or paste a picture</Trans> : <Trans>Add a picture</Trans>}
        </button>
      ) : (
        <div className="enter-fade flex items-center gap-3 p-2">
          <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xs bg-plate">
            {preview ? (
              <img src={preview} alt="" className="size-full object-cover" />
            ) : (
              value.kind === "current" &&
              saved.status === "failed" && (
                <Image className="size-4 text-ink-muted" aria-hidden="true" />
              )
            )}
          </div>
          <textarea
            aria-label={t`Picture description`}
            placeholder={t`Describe the scene`}
            maxLength={imageLimits.description ?? undefined}
            rows={1}
            dir="auto"
            value={description}
            onChange={(e) => onDescriptionChange(e.target.value.replace(/\s*\n\s*/g, " "))}
            className={cn(
              controlText,
              "min-h-0 min-w-0 flex-1 resize-none bg-transparent leading-snug text-ink-secondary outline-none placeholder:text-ink-muted [field-sizing:content]",
            )}
          />
          <div className="flex shrink-0 items-center">
            <IconButton data-first size="sm" label={t`Replace the hint picture`} onClick={pick}>
              <RefreshCw />
            </IconButton>
            <IconButton
              size="sm"
              label={
                value.kind === "current" ? t`Archive the hint picture` : t`Clear the hint picture`
              }
              onClick={onClear}
            >
              <X />
            </IconButton>
          </div>
        </div>
      )}
    </div>
  );
}
