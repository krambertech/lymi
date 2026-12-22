import { Trans, useLingui } from "@lingui/react/macro";
import { cn } from "cn";
import { Image, ImagePlus, RefreshCw, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { useObjectUrl } from "../lib/avatar";
import { useCardPicture } from "../lib/card-images";
import { useDesktop } from "../lib/device";
import { IconButton } from "./button";
import type { PictureDraft } from "./card-picture-field";
import { controlText } from "./ui/input";

export type HintPictureDraft = Exclude<PictureDraft, { kind: "link" }>;

export function usePictureFile(onFile: (file: File) => void) {
  const files = useRef<HTMLInputElement>(null);
  return {
    pick: () => files.current?.click(),
    input: (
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
    ),
  };
}

export function HintPictureThumb({ value }: { value: HintPictureDraft }) {
  const chosen = useObjectUrl(value.kind === "file" ? value.file : null);
  const saved = useCardPicture(value.kind === "current" ? value.image : null);
  const preview = value.kind === "current" ? saved.src : chosen;
  return (
    <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-xs bg-plate">
      {preview ? (
        <img src={preview} alt="" className="size-full object-cover" />
      ) : (
        value.kind === "current" &&
        saved.status === "failed" && <Image className="size-4 text-ink-muted" aria-hidden="true" />
      )}
    </span>
  );
}

interface Props {
  value: HintPictureDraft;
  onFile: (file: File) => void;
  onClear: () => void;
  draggedOver: boolean;
}

export function HintPictureChin({ value, onFile, onClear, draggedOver }: Props) {
  const { t } = useLingui();
  const desktop = useDesktop();
  const root = useRef<HTMLDivElement>(null);
  const { pick, input } = usePictureFile(onFile);
  const empty = value.kind === "none";
  const wasEmpty = useRef(empty);
  useEffect(() => {
    if (wasEmpty.current === empty) return;
    wasEmpty.current = empty;
    const lost = document.activeElement;
    if (!lost || lost === document.body || lost.getAttribute("role") === "dialog")
      root.current?.querySelector<HTMLElement>("[data-first]")?.focus();
  }, [empty]);

  return (
    <div
      ref={root}
      className={cn(
        "border-edge border-t bg-plate-nested transition-colors duration-150",
        draggedOver && "bg-plate-hover",
      )}
    >
      {input}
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
          <ImagePlus className="-mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {desktop ? <Trans>Add, drop or paste a picture</Trans> : <Trans>Add a picture</Trans>}
        </button>
      ) : (
        <div className="enter-fade flex h-11 items-center justify-between gap-3 ps-3.5 pe-2 md:h-10">
          <HintPictureThumb value={value} />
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
