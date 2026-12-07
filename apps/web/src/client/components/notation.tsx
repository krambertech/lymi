import { type FieldInline, parseFieldNotation } from "@lymi/core/notation";
import { cn } from "cn";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { notationRenders } from "../lib/notation-switch";

type Katex = typeof import("./katex").katex;

let loaded: Katex | undefined;
let loading: Promise<Katex> | undefined;

function loadKatex(): Promise<Katex> {
  loading ??= import("./katex").then((module) => {
    loaded = module.katex;
    return module.katex;
  });
  return loading;
}

function useKatex(needed = true): Katex | undefined {
  const [katex, setKatex] = useState(loaded);
  useEffect(() => {
    if (katex || !needed) return;
    let live = true;
    void loadKatex().then((module) => {
      if (live) setKatex(() => module);
    });
    return () => {
      live = false;
    };
  }, [katex, needed]);
  return katex;
}

export function useFormulasReady(fields: readonly (string | null | undefined)[]): boolean {
  const text = fields.map((field) => field ?? "").join("\n");
  const needed = useMemo(
    () => notationRenders && parseFieldNotation(text).some((node) => node.type === "math"),
    [text],
  );
  return useKatex(needed) !== undefined || !needed;
}

interface FormulaProps {
  tex: string;
  source: string;
  display?: boolean | undefined;
}
export function Formula({ tex, source, display = false }: FormulaProps) {
  const katex = useKatex();
  const ref = useRef<HTMLSpanElement>(null);
  const drawing = `${display ? "D" : "I"}${tex}`;
  const [failedOn, setFailedOn] = useState<string | null>(null);
  const failed = failedOn === drawing;
  useLayoutEffect(() => {
    const element = ref.current;
    if (!katex || !element) return;
    try {
      katex.render(tex, element, {
        displayMode: display,
        throwOnError: true,
        output: "htmlAndMathml",
        maxSize: 20,
        maxExpand: 200,
        strict: "ignore",
        trust: false,
        errorColor: "var(--color-ink-muted)",
      });
    } catch {
      element.textContent = "";
      setFailedOn(drawing);
    }
  }, [katex, tex, display, drawing]);
  if (!katex || failed) {
    return (
      <span
        className={cn("text-ink-muted", display && "block whitespace-pre-wrap")}
        data-notation="source"
      >
        {source}
      </span>
    );
  }
  return (
    <span
      ref={ref}
      dir="ltr"
      className={cn(
        display ? "notation-display block overflow-x-auto overflow-y-hidden" : "notation-math",
      )}
    />
  );
}
export function InlineCode({ value }: { value: string }) {
  return (
    <code
      dir="ltr"
      className="rounded-xs bg-plate-nested px-[0.32em] py-[0.06em] font-mono text-[0.86em] [box-decoration-break:clone]"
    >
      {value}
    </code>
  );
}
export function CodeBlock({ value }: { value: string }) {
  return (
    <pre
      dir="ltr"
      className="overflow-x-auto rounded-sm bg-plate-nested px-[0.75em] py-[0.5em] font-mono text-[0.86em] leading-normal [overflow-wrap:normal]"
    >
      <code>{value}</code>
    </pre>
  );
}

export function FieldInlines({ nodes }: { nodes: readonly FieldInline[] }) {
  return nodes.map((node, i) => {
    if (node.type === "text") return node.value;
    if (node.type === "code")
      // oxlint-disable-next-line react/no-array-index-key -- a field part has no identity beyond its order
      return <InlineCode key={i} value={node.value} />;
    // oxlint-disable-next-line react/no-array-index-key -- a field part has no identity beyond its order
    return <Formula key={i} tex={node.tex} source={node.source} />;
  });
}
export function useFieldNotation(text: string): readonly FieldInline[] | null {
  return useMemo(() => {
    if (!notationRenders) return null;
    const nodes = parseFieldNotation(text);
    return nodes.some((node) => node.type !== "text") ? nodes : null;
  }, [text]);
}
export function FieldText({ text }: { text: string | null | undefined }) {
  const nodes = useFieldNotation(text ?? "");
  return nodes ? <FieldInlines nodes={nodes} /> : text;
}
