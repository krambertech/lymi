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
          <MaharajaAtHisDoor />
        </div>
      </div>
    </div>
  );
}

function MaharajaAtHisDoor() {
  return (
    <svg viewBox="0 0 800 600" className="h-33 w-44 rounded-lg edge">
      <rect width="800" height="600" fill="#bfe3f2" />
      <circle cx="660" cy="110" r="56" fill="#ffd25a" />
      <path d="M0 470q200-60 400 0t400 0v130H0z" fill="#8cc36b" />
      <path d="M0 520q220-40 420 10t380-10v80H0z" fill="#6fae52" />
      <rect x="170" y="250" width="360" height="250" fill="#f3e1c4" />
      <path d="M140 262 350 120l210 142z" fill="#c4553b" />
      <rect x="440" y="140" width="40" height="80" fill="#9c3f2c" />
      <rect
        x="210"
        y="300"
        width="80"
        height="70"
        rx="6"
        fill="#7fc4e4"
        stroke="#fff"
        strokeWidth="8"
      />
      <rect
        x="400"
        y="300"
        width="80"
        height="70"
        rx="6"
        fill="#7fc4e4"
        stroke="#fff"
        strokeWidth="8"
      />
      <rect x="300" y="330" width="100" height="170" rx="8" fill="#5a3b2a" />
      <path d="M350 334c-40 0-64 26-64 52v114h128V386c0-26-24-52-64-52z" fill="#3a2418" />
      <rect x="322" y="410" width="56" height="90" rx="10" fill="#e0b13a" />
      <circle cx="350" cy="388" r="26" fill="#c98b5e" />
      <path
        d="M318 380c0-30 14-46 32-46s32 16 32 46c-10-8-20-12-32-12s-22 4-32 12z"
        fill="#e8742c"
      />
      <circle cx="350" cy="352" r="7" fill="#3fb5a6" />
      <path d="M362 346l26-30" stroke="#fff" strokeWidth="6" strokeLinecap="round" />
      <path d="M376 430l52-54" stroke="#e0b13a" strokeWidth="16" strokeLinecap="round" />
      <circle cx="432" cy="370" r="12" fill="#c98b5e" />
      <path
        d="M340 398q10 8 20 0"
        stroke="#3a2418"
        strokeWidth="4"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}
