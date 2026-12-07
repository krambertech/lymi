export type TimedSentence = { text: string; at: number };

type Segment = { at: number; text: string; labelled: boolean };

const TIME = /^\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?!\d{0,1}:)/u;

const UNITS = [
  "hours",
  "hour",
  "minutes",
  "minute",
  "seconds",
  "second",
  "tundi",
  "tund",
  "minutit",
  "minut",
  "sekundit",
  "sekund",
  "годин",
  "години",
  "година",
  "хвилин",
  "хвилини",
  "хвилина",
  "секунд",
  "секунди",
  "секунда",
  "часов",
  "часа",
  "час",
  "минут",
  "минуты",
  "минута",
  "секунды",
  "Stunden",
  "Stunde",
  "Minuten",
  "Minute",
  "Sekunden",
  "Sekunde",
  "heures",
  "heure",
  "secondes",
  "horas",
  "hora",
  "minutos",
  "minuto",
  "segundos",
  "segundo",
  "tuntia",
  "tunti",
  "minuuttia",
  "minuutti",
  "sekuntia",
  "sekunti",
  "ore",
  "ora",
  "minuti",
  "secondi",
  "godziny",
  "godzin",
  "godzina",
  "minuty",
  "minuta",
  "sekundy",
  "sekunda",
  "uur",
  "minuut",
  "seconden",
  "seconde",
  "saat",
  "dakika",
  "saniye",
  "timmar",
  "timme",
  "minuter",
  "sekunder",
  "時間",
  "小时",
  "小時",
  "分钟",
  "分鐘",
  "分",
  "秒",
  "시간",
  "분",
  "초",
].sort((a, b) => b.length - a.length);

const LABEL_PART = new RegExp(
  `^\\s*(\\d+)\\s*(?:${UNITS.join("|")})(?:\\s*,\\s*|\\s*と\\s*|\\s+(?:and|e|y|et|und|ja|i|і|и|en|och|ve)\\s+|\\s+)?`,
  "iu",
);

const CUE = /\[[^\]]{1,40}\]/gu;
const ENDS = new Set([".", "!", "?", "。", "！", "？", "…"]);
const CLOSERS = new Set(['"', "'", "”", "’", "»", ")", "」", "』"]);
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;

function seconds(match: RegExpExecArray): number {
  const [, h, m, s] = match;
  return Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s);
}

function spoken(at: number): number[] {
  const parts = [Math.floor(at / 3600), Math.floor(at / 60) % 60, at % 60].filter((n) => n > 0);
  return parts.length > 0 ? parts : [0];
}

function numbersIn(text: string): number[] {
  return (text.match(/\d+/g) ?? []).map(Number);
}

function sameNumbers(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}

function labelLength(rest: string, at: number): number {
  const expected = spoken(at);
  let length = 0;
  for (const [i, n] of expected.entries()) {
    const part = LABEL_PART.exec(rest.slice(length));
    if (!part || Number(part[1]) !== n) return 0;
    length += part[0].length;
    if (i === expected.length - 1) return length;
  }
  return 0;
}

function withoutLabel(rest: string, at: number): { rest: string; labelled: boolean } {
  const label = labelLength(rest, at);
  if (label > 0) return { rest: rest.slice(label), labelled: true };
  const alone = rest.trim();
  if (alone.length <= 40 && !/[.!?。]/u.test(alone) && sameNumbers(numbersIn(alone), spoken(at)))
    return { rest: "", labelled: true };
  return { rest, labelled: false };
}

const CHAPTER = /^[\p{L}\p{M}]+(?:\s[\p{L}\p{M}]+)?\s\d{1,3}\s*[:：]\s*\S/u;

function segmentsOf(text: string): Segment[] {
  const lines = text.split(/\r\n|\r|\n/).map((line) => line.trim());
  const segments: Segment[] = [];
  let current: { at: number; parts: string[]; labelled: boolean } | null = null;
  let extra: string[] = [];
  const close = () => {
    if (!current) return;
    const parts = [...current.parts, ...extra.filter((line) => !CHAPTER.test(line))];
    const joined = parts.join(" ").replace(CUE, " ").replace(/\s+/g, " ").trim();
    if (joined) segments.push({ at: current.at, text: joined, labelled: current.labelled });
    current = null;
    extra = [];
  };
  for (const line of lines) {
    const time = TIME.exec(line);
    if (time) {
      close();
      const at = seconds(time);
      const { rest, labelled } = withoutLabel(line.slice(time[0].length), at);
      current = { at, parts: rest.trim() ? [rest.trim()] : [], labelled };
      continue;
    }
    if (!current || !line) continue;
    if (current.parts.length === 0) {
      const { rest, labelled } = withoutLabel(line, current.at);
      current.labelled ||= labelled;
      if (rest.trim()) current.parts.push(rest.trim());
    } else {
      extra.push(line);
    }
  }
  close();
  return segments;
}

function joiner(before: string, after: string): string {
  if (!before) return "";
  return /^[.,!?;:…。、！？」』)]/u.test(after) ? "" : " ";
}

function pieces(text: string): { text: string; ends: boolean }[] {
  const out: { text: string; ends: boolean }[] = [];
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const char = text[i] ?? "";
    if (!ENDS.has(char)) {
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < text.length && (ENDS.has(text[end] ?? "") || CLOSERS.has(text[end] ?? "")))
      end += 1;
    const next = text[end];
    if (next === undefined || /\s/u.test(next) || CJK.test(char)) {
      out.push({ text: text.slice(start, end).trim(), ends: true });
      start = end;
    }
    i = end;
  }
  const tail = text.slice(start).trim();
  if (tail) out.push({ text: tail, ends: false });
  return out.filter((p) => p.text);
}

export function timedSentences(
  text: string,
  { labelled = false }: { labelled?: boolean } = {},
): TimedSentence[] | null {
  const segments = segmentsOf(text);
  if (segments.length < 3) return null;
  if (labelled && segments.filter((s) => s.labelled).length < segments.length * 0.9) return null;
  const forward = segments.filter((s, i) => i === 0 || s.at >= (segments[i - 1]?.at ?? 0)).length;
  if (forward < segments.length * 0.9) return null;
  const words = text.split(/\s+/).filter(Boolean).length;
  const cjk = (text.match(new RegExp(CJK.source, "gu")) ?? []).length;
  if (cjk < text.length / 4 && words > segments.length * 60) return null;
  return cueSentences(segments);
}

export function cueSentences(cues: { at: number; text: string }[]): TimedSentence[] | null {
  const text = cues.map((cue) => cue.text).join(" ");
  const cjk = (text.match(new RegExp(CJK.source, "gu")) ?? []).length;
  const longest = cjk > text.length / 4 ? 60 : 160;
  const sentences: TimedSentence[] = [];
  let current: TimedSentence | null = null;
  const flush = () => {
    if (current && /\p{L}/u.test(current.text)) sentences.push(current);
    current = null;
  };
  for (const segment of cues) {
    const parts = pieces(segment.text);
    const first = parts[0]?.text ?? "";
    if (current && current.text.length + first.length >= longest && !/^\p{P}/u.test(first)) flush();
    for (const piece of parts) {
      if (!current) current = { text: "", at: segment.at };
      current.text += joiner(current.text, piece.text) + piece.text;
      if (piece.ends) flush();
    }
  }
  flush();
  return sentences.length > 0 ? sentences : null;
}

const YOUTUBE_ID = /^[\w-]{11}$/;

export function youtubeId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, "");
  const path = url.pathname.split("/").filter(Boolean);
  const id =
    host === "youtu.be"
      ? path[0]
      : path[0] === "watch"
        ? url.searchParams.get("v")
        : ["shorts", "live", "embed", "v"].includes(path[0] ?? "")
          ? path[1]
          : undefined;
  return id && YOUTUBE_ID.test(id) ? id : null;
}
