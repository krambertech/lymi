import { Trans, useLingui } from "@lingui/react/macro";
import { imageLimits } from "@lymi/core";
import { cn } from "cn";
import { Camera, ImagePlus, RefreshCw, Upload, X } from "lucide-react";
import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { useObjectUrl } from "../lib/avatar";
import { useDesktop } from "../lib/device";
import { Button, IconButton } from "./button";
import { CardPicture } from "./card-picture";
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

const alignedWithField = "[--btn-px:8px]!";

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
  const [open, setOpen] = useState(false);
  const preview = useObjectUrl(value.kind === "file" ? value.file : null);
  const root = useRef<HTMLDivElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const step = value.kind !== "none" ? "picture" : open && !desktop ? "choose" : "rest";
  const last = useRef(step);
  useEffect(() => {
    if (last.current === step) return;
    last.current = step;
    const lost = document.activeElement;
    if (!lost || lost === document.body || lost.getAttribute("role") === "dialog")
      root.current?.querySelector<HTMLElement>("[data-first]")?.focus();
  }, [step]);

  const pick = () => files.current?.click();
  const picked = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) onFile(file);
  };

  return (
    <div
      ref={root}
      className={cn(
        "border-edge border-t bg-plate-nested transition-colors duration-150",
        draggedOver && "bg-plate-hover",
      )}
    >
      <input ref={files} type="file" accept="image/*" className="hidden" onChange={picked} />
      <input
        ref={camera}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={picked}
      />
      {step === "rest" && (
        <button
          type="button"
          data-first
          onClick={desktop ? pick : () => setOpen(true)}
          className="flex h-11 w-full items-center gap-2.5 px-3.5 text-base text-ink-muted transition-colors duration-150 focus-visible:-outline-offset-2 hoverable:hover:bg-plate-hover hoverable:hover:text-ink-secondary md:h-10"
        >
          <ImagePlus className="size-4 shrink-0" aria-hidden="true" />
          {desktop ? <Trans>Add, drop or paste a picture</Trans> : <Trans>Add a picture</Trans>}
        </button>
      )}
      {step === "choose" && (
        <div className="enter-fade flex min-h-11 flex-wrap items-center gap-x-1 px-2 py-1">
          <Button
            data-first
            size="sm"
            variant="ghost"
            className={alignedWithField}
            onClick={() => camera.current?.click()}
          >
            <Camera data-icon="inline-start" aria-hidden="true" />
            <Trans>Take photo</Trans>
          </Button>
          <Button size="sm" variant="ghost" className={alignedWithField} onClick={pick}>
            <Upload data-icon="inline-start" aria-hidden="true" />
            <Trans>Choose file</Trans>
          </Button>
        </div>
      )}
      {step === "picture" && (
        <div className="enter-fade flex items-center gap-3 p-2">
          <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xs bg-plate">
            {value.kind === "current" ? (
              <CardPicture
                image={value.image}
                maxHeight="3.5rem"
                fallback="placeholder"
                className="rounded-[inherit]"
              />
            ) : (
              preview && <img src={preview} alt="" className="size-full object-cover" />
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
              onClick={() => {
                setOpen(false);
                onClear();
              }}
            >
              <X />
            </IconButton>
          </div>
        </div>
      )}
    </div>
  );
}
