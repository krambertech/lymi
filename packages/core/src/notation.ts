export type NotationSpan =
  | { type: "math"; tex: string; source: string }
  | { type: "code"; value: string; source: string };

export const NOTATION_KINDS = ["math", "chemistry", "code"] as const;
export type NotationKind = (typeof NOTATION_KINDS)[number];

export type FieldInline = { type: "text"; value: string } | NotationSpan;

export type Scan = { span: NotationSpan; end: number } | { literal: string; end: number };

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);
const isDigit = (char: string | undefined) => char !== undefined && char >= "0" && char <= "9";
const isLetter = (char: string | undefined) => char !== undefined && /[\p{L}\p{M}]/u.test(char);

function run(src: string, pos: number, max: number, char: string): number {
  let end = pos;
  while (end < max && src[end] === char) end++;
  return end;
}

function math(src: string, pos: number, end: number, tex: string): Scan | undefined {
  return tex.trim() ? { span: { type: "math", tex, source: src.slice(pos, end) }, end } : undefined;
}

function dollar(src: string, pos: number, max: number): Scan | undefined {
  const after = run(src, pos, max, "$");
  if (after - pos > 1) return { literal: src.slice(pos, after), end: after };
  if (after >= max || isSpace(src[after])) return undefined;
  if (isLetter(src[pos - 1]) || isDigit(src[pos - 1])) return undefined;
  for (let i = after; i < max; i++) {
    if (src[i] === "\\") i++;
    else if (src[i] === "$") {
      if (isSpace(src[i - 1]) || (i + 1 < max && isDigit(src[i + 1]))) return undefined;
      return math(src, pos, i + 1, src.slice(after, i));
    }
  }
  return undefined;
}

function parenthesis(src: string, pos: number, max: number): Scan | undefined {
  const close = src.indexOf("\\)", pos + 2);
  if (close < 0 || close + 2 > max) return undefined;
  return math(src, pos, close + 2, src.slice(pos + 2, close));
}

function backtick(src: string, pos: number, max: number): Scan | undefined {
  const after = run(src, pos, max, "`");
  if (after - pos > 1) return { literal: src.slice(pos, after), end: after };
  for (let i = after; i < max;) {
    if (src[i] !== "`") {
      i++;
      continue;
    }
    const end = run(src, i, max, "`");
    if (end - i === 1) {
      if (isLetter(src[pos - 1]) && end < max && isLetter(src[end])) return undefined;
      const value = src.slice(after, i).replace(/\r?\n/g, " ");
      return value.trim()
        ? { span: { type: "code", value, source: src.slice(pos, end) }, end }
        : undefined;
    }
    i = end;
  }
  return undefined;
}

export function scanNotation(src: string, pos: number, max = src.length): Scan | undefined {
  const char = src[pos];
  if (char === "$") return dollar(src, pos, max);
  if (char === "`") return backtick(src, pos, max);
  if (char === "\\" && src[pos + 1] === "(") return parenthesis(src, pos, max);
  return undefined;
}

const NOTATION = /[$`]|\\\(/;

export function parseFieldNotation(field: string): FieldInline[] {
  if (!NOTATION.test(field)) return field ? [{ type: "text", value: field }] : [];
  const nodes: FieldInline[] = [];
  let text = "";
  const flush = () => {
    if (text) nodes.push({ type: "text", value: text });
    text = "";
  };
  for (let i = 0; i < field.length;) {
    if (field[i] === "\\" && (field[i + 1] === "$" || field[i + 1] === "`")) {
      text += field[i + 1];
      i += 2;
      continue;
    }
    const scan = scanNotation(field, i);
    if (!scan) {
      text += field[i];
      i++;
    } else if ("literal" in scan) {
      text += scan.literal;
      i = scan.end;
    } else {
      flush();
      nodes.push(scan.span);
      i = scan.end;
    }
  }
  flush();
  return nodes;
}

export function withoutNotation(field: string): string {
  if (!NOTATION.test(field)) return field;
  return parseFieldNotation(field)
    .map((node) => (node.type === "text" ? node.value : " "))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasSpokenWords(field: string): boolean {
  return /[\p{L}\p{N}]/u.test(withoutNotation(field));
}

export function notationText(field: string): string {
  if (!NOTATION.test(field)) return field;
  return parseFieldNotation(field)
    .map((node) =>
      node.type === "text" ? node.value : node.type === "math" ? node.tex : node.value,
    )
    .join("");
}
