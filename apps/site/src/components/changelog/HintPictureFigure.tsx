import { Trans } from "@lingui/react/macro";
import { BookOpen, LifeBuoy, Volume2 } from "lucide-react";

export function HintPictureFigure() {
  return (
    <div aria-hidden="true" className="mx-auto max-w-[400px] rounded-xl bg-plate p-5 edge">
      <p className="flex items-center gap-1.5 text-xs text-ink-muted">
        <BookOpen className="size-3.5" />
        Estonian A2
      </p>
      <p className="mt-5 flex items-center gap-2.5">
        <span lang="et" className="text-2xl font-medium tracking-[-0.02em] text-ink">
          maja
        </span>
        <span className="grid size-7 place-items-center rounded-full text-ink-secondary edge">
          <Volume2 className="size-3.5" />
        </span>
      </p>
      <div className="mt-3 flex items-start gap-2 text-sm text-ink-secondary">
        <LifeBuoy className="mt-0.5 size-4 shrink-0 text-ink-muted" />
        <div className="grid justify-items-start gap-2.5">
          <p>
            <Trans>A maharaja waves from the door of his little house.</Trans>
          </p>
          <img
            src="/changelog/maja-scene.svg"
            alt=""
            width={176}
            height={132}
            className="relative! h-33 w-44 rounded-lg edge"
          />
        </div>
      </div>
    </div>
  );
}
