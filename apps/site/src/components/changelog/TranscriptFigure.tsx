import { Trans } from "@lingui/react/macro";
import { Check, Play } from "lucide-react";

const TERMS = [
  {
    term: "la barca",
    gloss: <Trans>boat</Trans>,
    at: "1:09",
    line: "La barca parte alle nove.",
  },
  {
    term: "il biglietto",
    gloss: <Trans>ticket</Trans>,
    at: "1:24",
    line: "Hai già comprato il biglietto?",
  },
];

function Harbour() {
  return (
    <svg viewBox="0 0 400 210" className="block h-[210px] w-full" aria-hidden="true">
      <rect width="400" height="210" fill="oklch(0.78 0.08 230)" />
      <circle cx="312" cy="52" r="20" fill="oklch(0.93 0.08 90)" />
      <path d="M0 112 70 62l52 36 60-52 84 66Z" fill="oklch(0.6 0.07 200)" />
      <path d="M190 112 268 74l58 24 74-34v48Z" fill="oklch(0.52 0.07 190)" />
      <rect y="110" width="400" height="100" fill="oklch(0.5 0.09 235)" />
      <g transform="translate(0 -26)">
        <path d="M142 122h118l-18 26h-82Z" fill="oklch(0.95 0.01 90)" />
        <path d="M150 134h102l-10 14h-82Z" fill="oklch(0.6 0.17 30)" />
        <path d="M198 40v78h-46Z" fill="oklch(0.97 0.01 90)" />
        <path d="M204 54v64h34Z" fill="oklch(0.9 0.03 80)" />
      </g>
    </svg>
  );
}

export function TranscriptFigure() {
  return (
    <div aria-hidden="true" className="relative mx-auto h-[366px] w-[440px]">
      <div className="absolute start-0 top-0 w-[390px] overflow-hidden rounded-xl edge">
        <Harbour />
        <div className="absolute inset-x-0 top-[132px] flex justify-center">
          <span
            lang="it"
            className="rounded-sm bg-[oklch(0.2_0.01_250/0.85)] px-2.5 py-1 text-md font-medium text-white"
          >
            La barca parte alle nove.
          </span>
        </div>
        <div
          dir="ltr"
          className="absolute inset-x-4 top-[168px] flex items-center gap-2.5 text-sm font-medium text-white tabular-nums"
        >
          <Play className="size-4 fill-current" />
          1:09
          <span className="relative h-1 flex-1 rounded-full bg-white/40">
            <span className="absolute inset-y-0 start-0 w-[28%] rounded-full bg-white" />
          </span>
        </div>
      </div>
      <ul className="absolute end-0 bottom-0 grid w-[330px] gap-1 rounded-xl bg-sheet p-3 edge-drop">
        {TERMS.map((row) => (
          <li key={row.term} className="flex items-start gap-3 px-2 py-1.5">
            <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-[6px] bg-amber text-amber-ink">
              <Check className="size-3.5" strokeWidth={3} />
            </span>
            <span className="grid min-w-0">
              <span lang="it" className="text-base font-medium text-ink">
                {row.term}
              </span>
              <span className="text-sm text-ink-secondary">{row.gloss}</span>
              <span className="text-sm text-ink-muted">
                <span dir="ltr" className="text-ink-secondary tabular-nums">
                  {row.at}
                </span>{" "}
                <span lang="it">{row.line}</span>
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
