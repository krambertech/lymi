import { Trans } from "@lingui/react/macro";
import { Link2 } from "lucide-react";

export function ArticleFigure() {
  return (
    <div aria-hidden="true" className="relative mx-auto h-[356px] w-[440px]">
      <div className="absolute start-0 top-0 w-[350px] rounded-xl bg-plate px-6 pt-6 pb-24 edge">
        <p lang="it" className="text-2xl leading-tight font-medium tracking-[-0.02em] text-ink">
          Una mattina sul lago
        </p>
        <p lang="it" className="mt-4 text-md leading-relaxed text-ink-secondary">
          Mi sveglio alle sei. Fuori è ancora buio.{" "}
          <span className="text-ink">
            La <mark className="rounded-xs bg-amber px-0.5 text-amber-ink">nebbia</mark> copre il
            lago.
          </span>{" "}
          Un pescatore prepara la barca. Il sole arriva più tardi.
        </p>
      </div>
      <div className="absolute end-0 bottom-0 w-[290px] rounded-xl bg-plate p-5 edge-drop">
        <p lang="it" className="text-2xl font-medium tracking-[-0.02em] text-ink">
          la nebbia
        </p>
        <p className="mt-0.5 text-md text-ink-secondary">
          <Trans>fog</Trans>
        </p>
        <p lang="it" className="mt-3 rounded-md bg-plate-nested px-3 py-2.5 text-base text-ink">
          La nebbia copre il lago.
        </p>
        <p className="mt-3 flex items-center gap-1.5 text-sm text-ink-secondary">
          <Link2 className="size-4 shrink-0 text-ink-muted" />
          <span lang="it" className="underline decoration-edge-strong underline-offset-3">
            Una mattina sul lago
          </span>
        </p>
      </div>
    </div>
  );
}
