import "katex/dist/katex.min.css";
import { Trans } from "@lingui/react/macro";
import katex from "katex";
import "katex/contrib/mhchem";
import { motion, useInView } from "motion/react";
import { type ReactNode, useRef } from "react";
import { useStill } from "../landing/playback";

const KINETIC = String.raw`E_k = \frac{1}{2}mv^2`;
const WATER = String.raw`\ce{2H2 + O2 -> 2H2O}`;

const PRODUCT_FORMULA_LOOK = "[&_.katex]:text-[1.1em]!";

function Formula({ tex }: { tex: string }) {
  return (
    <span
      className={PRODUCT_FORMULA_LOOK}
      // oxlint-disable-next-line react/no-danger -- KaTeX output of fixed TeX written in this file
      dangerouslySetInnerHTML={{
        __html: katex.renderToString(tex, { throwOnError: false, strict: "ignore" }),
      }}
    />
  );
}

function Card({
  deck,
  term,
  wide,
  children,
}: {
  deck: ReactNode;
  term: ReactNode;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`flex h-[210px] shrink-0 flex-col rounded-xl bg-plate p-4 edge-drop ${wide ? "w-[188px]" : "w-[156px]"}`}
    >
      <p className="text-xs font-medium text-ink-muted">{deck}</p>
      <p className="mt-auto text-xl leading-snug font-medium text-ink">{term}</p>
      <div className="mt-3 border-t border-edge-strong pt-3 text-ink">{children}</div>
    </div>
  );
}

const SPREAD = { type: "spring", duration: 0.7, bounce: 0.18 } as const;

export function FormulasFigureOfThreeCardsFanningOut() {
  const root = useRef<HTMLDivElement>(null);
  const still = useStill();
  const open = useInView(root, { amount: 0.5, once: true }) || still;
  const side = (direction: 1 | -1) => {
    const piled = { x: -70 * direction, y: 0, rotate: 0 };
    return {
      initial: still ? false : piled,
      animate: open ? { x: 0, y: 16, rotate: 3 * direction } : piled,
      transition: { ...SPREAD, delay: 0.1 },
    } as const;
  };
  return (
    <div
      ref={root}
      aria-hidden="true"
      className="mx-auto flex w-[460px] items-start justify-center pb-4"
    >
      <motion.div {...side(-1)}>
        <Card deck={<Trans>Physics</Trans>} term={<Trans>Kinetic energy</Trans>}>
          <span className="text-lg">
            <Formula tex={KINETIC} />
          </span>
        </Card>
      </motion.div>
      <div className="relative z-10 -mx-3 -mt-2">
        <Card deck={<Trans>Chemistry</Trans>} term={<Trans>Forming water</Trans>} wide>
          <span className="text-[15px]">
            <Formula tex={WATER} />
          </span>
        </Card>
      </div>
      <motion.div {...side(1)}>
        <Card
          deck="JavaScript"
          term={
            <code className="rounded-xs bg-plate-nested px-[0.32em] py-[0.06em] font-mono text-[0.86em]">
              map()
            </code>
          }
        >
          <p className="text-sm text-ink-secondary">
            <Trans>Returns a new array.</Trans>
          </p>
        </Card>
      </motion.div>
    </div>
  );
}
