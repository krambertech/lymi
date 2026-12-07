import type { Fetch } from "../ai/types";
import { parseJson } from "../parse";
import {
  type ApplePodcastEpisode,
  classifyLink,
  decode,
  fetchAllowed,
  LinkInvalid,
  LinkRefused,
  LinkUnreadable,
  markdownSentences,
  robotsCache,
  tdmReserved,
  unescapeHtml,
} from "./link";
import { cueSentences, timedSentences } from "./timed-transcript";

const MAX_LOOKUP_BYTES = 2_000_000;
const MAX_FEED_BYTES = 20_000_000;
const MAX_TRANSCRIPT_BYTES = 5_000_000;

export type EpisodeTranscript = {
  title: string;
  sentences: { text: string; at: number | null }[];
};

export class EpisodeWithoutTranscript extends Error {
  constructor(readonly title: string | null) {
    super("This episode doesn't publish a transcript, so Smart add can't read it.");
    this.name = "EpisodeWithoutTranscript";
  }
}

type LookupEpisode = { title: string | null; guid: string | null; audio: string | null };

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

export function lookupEpisode(
  body: unknown,
  episode: string,
): { feed: string | null; episode: LookupEpisode | null } {
  const results =
    body && typeof body === "object" && Array.isArray((body as { results?: unknown }).results)
      ? ((body as { results: unknown[] }).results.filter(
          (r) => r && typeof r === "object",
        ) as Record<string, unknown>[])
      : [];
  const feed = results.map((r) => text(r.feedUrl)).find((url) => url !== null) ?? null;
  const found = results.find(
    (r) => r.wrapperType === "podcastEpisode" && String(r.trackId) === episode,
  );
  return {
    feed,
    episode: found
      ? {
          title: text(found.trackName),
          guid: text(found.episodeGuid),
          audio: text(found.episodeUrl),
        }
      : null,
  };
}

function xmlText(value: string | undefined): string | null {
  if (value === undefined) return null;
  const clean = unescapeHtml(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")).trim();
  return clean || null;
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const name = match[1]?.toLowerCase();
    if (name) out[name] = unescapeHtml(match[2] ?? match[3] ?? "");
  }
  return out;
}

export function titleSlug(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

type FeedItem = { xml: string; title: string | null };

export function feedEpisode(
  xml: string,
  want: LookupEpisode & { slug: string | null },
): FeedItem | null {
  const items = [...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)].map((match) => {
    const item = match[0];
    return {
      xml: item,
      title: xmlText(/<title[^>]*>([\s\S]*?)<\/title>/.exec(item)?.[1]),
      guid: xmlText(/<guid[^>]*>([\s\S]*?)<\/guid>/.exec(item)?.[1]),
      audio: attributes(/<enclosure\b[^>]*>/.exec(item)?.[0] ?? "").url ?? null,
    };
  });
  const slug = want.slug ? titleSlug(decodedSlug(want.slug)) : null;
  const pick =
    (want.guid ? items.find((item) => item.guid === want.guid) : undefined) ??
    (want.audio ? items.find((item) => item.audio === want.audio) : undefined) ??
    (want.title ? items.find((item) => item.title === want.title) : undefined) ??
    (slug ? items.find((item) => item.title && titleSlug(item.title) === slug) : undefined);
  return pick ? { xml: pick.xml, title: pick.title } : null;
}

type Format = "vtt" | "srt" | "json" | "html" | "text";

const FORMATS: [RegExp, Format][] = [
  [/^text\/vtt$/, "vtt"],
  [/^(application|text)\/(x-)?(subrip|srt)$/, "srt"],
  [/^application\/json$/, "json"],
  [/^text\/html$/, "html"],
  [/^text\/plain$/, "text"],
];

function formatOf(type: string): Format | null {
  const plain = type.split(";")[0]?.trim().toLowerCase() ?? "";
  return FORMATS.find(([pattern]) => pattern.test(plain))?.[1] ?? null;
}

export function transcriptLinksTimedFirst(item: string): { url: string; format: Format }[] {
  const order: Format[] = ["vtt", "srt", "json", "html", "text"];
  return [...item.matchAll(/<podcast:transcript\b[^>]*>/g)]
    .map((match) => attributes(match[0]))
    .flatMap((tag) => {
      const format = formatOf(tag.type ?? "");
      return tag.url && format ? [{ url: tag.url, format }] : [];
    })
    .sort((a, b) => order.indexOf(a.format) - order.indexOf(b.format));
}

const STAMP = /(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/;

function stampSeconds(stamp: string): number | null {
  const match = STAMP.exec(stamp);
  if (!match) return null;
  const [, h, m, s] = match;
  return Number(h ?? 0) * 3600 + Number(m) * 60 + Number(s);
}

function cueText(lines: string[]): string {
  return unescapeHtml(lines.join(" ").replace(/<[^>]+>/g, " "))
    .replace(/\[[^\]]{1,40}\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function subtitleCues(body: string): { at: number; text: string }[] {
  const cues: { at: number; text: string }[] = [];
  const text = body.replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  for (const block of text.split(/\n[ \t]*\n/)) {
    const lines = block.split("\n");
    const timing = lines.findIndex((line) => line.includes("-->"));
    if (timing < 0) continue;
    const at = stampSeconds(lines[timing]?.split("-->")[0] ?? "");
    const words = cueText(lines.slice(timing + 1));
    if (at !== null && words) cues.push({ at, text: words });
  }
  return cues;
}

function jsonCues(body: string): { at: number; text: string }[] {
  const parsed = parseJson(body);
  const segments = (parsed as { segments?: unknown })?.segments;
  if (!Array.isArray(segments)) return [];
  return segments.flatMap((segment) => {
    const { startTime, body: words } = (segment ?? {}) as { startTime?: unknown; body?: unknown };
    return typeof startTime === "number" && typeof words === "string" && words.trim()
      ? [{ at: Math.floor(startTime), text: words.trim() }]
      : [];
  });
}

function htmlCues(html: string): { at: number; text: string }[] {
  const parts = html
    .replace(/<cite\b[\s\S]*?<\/cite>/gi, " ")
    .split(/<time\b[^>]*>([^<]*)<\/time>/i);
  const cues: { at: number; text: string }[] = [];
  for (let i = 1; i < parts.length; i += 2) {
    const at = stampSeconds(parts[i] ?? "");
    const words = cueText([parts[i + 1] ?? ""]);
    if (at !== null && words) cues.push({ at, text: words });
  }
  return cues;
}

function htmlText(html: string): string {
  return unescapeHtml(
    html
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, "")
      .replace(/<(br|\/p|\/div|\/li|\/h\d)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  );
}

function decodedSlug(slug: string): string {
  if (!slug.includes("%")) return slug;
  try {
    return decodeURIComponent(slug);
  } catch (error) {
    if (error instanceof URIError) return slug;
    throw error;
  }
}

function sniff(body: string): Format {
  const start = body.replace(/^﻿/, "").trimStart();
  if (start.startsWith("WEBVTT")) return "vtt";
  if (/^\d+\s*\r?\n[\d:,.]+\s*-->/.test(start)) return "srt";
  if (start.startsWith("{")) return "json";
  if (start.startsWith("<")) return "html";
  return "text";
}

export function transcriptSentences(
  body: string,
  declared: Format,
): { text: string; at: number | null }[] {
  const found = sniff(body);
  const format = declared === "text" || declared === "html" || found === "html" ? found : declared;
  const cues =
    format === "vtt" || format === "srt"
      ? subtitleCues(body)
      : format === "json"
        ? jsonCues(body)
        : format === "html"
          ? htmlCues(body)
          : [];
  const timed = cues.length > 0 ? cueSentences(cues) : timedSentences(body);
  if (timed) return timed;
  const plain = format === "html" ? htmlText(body) : body;
  return markdownSentences(plain).map((sentence) => ({ text: sentence, at: null }));
}

function overHttps(raw: string, base?: URL): URL | null {
  const url = URL.parse(raw, base);
  if (url?.protocol === "http:") url.protocol = "https:";
  if (url?.protocol !== "https:") return null;
  try {
    return classifyLink(url.href).kind === "article" ? url : null;
  } catch (error) {
    if (error instanceof LinkInvalid) return null;
    throw error;
  }
}

export async function readEpisode(
  link: ApplePodcastEpisode,
  request: Fetch = fetch,
): Promise<EpisodeTranscript> {
  const robots = robotsCache();
  const lookup = await fetchAllowed(
    new URL(
      `https://itunes.apple.com/lookup?id=${link.show}&entity=podcastEpisode&limit=200${link.country ? `&country=${link.country}` : ""}`,
    ),
    { accept: "application/json", limit: MAX_LOOKUP_BYTES, robots },
    request,
  );
  const found = lookupEpisode(parseJson(new TextDecoder().decode(lookup.bytes)), link.episode);
  if (!found.feed) throw new LinkUnreadable("Smart add couldn't find this podcast.");
  const feedUrl = overHttps(found.feed);
  if (!feedUrl) throw new LinkUnreadable("This podcast's feed isn't one Smart add can open.");
  const feed = await fetchAllowed(
    feedUrl,
    {
      accept: "application/rss+xml,application/xml;q=0.9,text/xml;q=0.8,*/*;q=0.5",
      limit: MAX_FEED_BYTES,
      robots,
    },
    request,
  );
  const want = found.episode ?? { title: null, guid: null, audio: null };
  const item = feedEpisode(decode(feed.bytes, feed.type), { ...want, slug: link.slug });
  if (!item) throw new LinkUnreadable("Smart add couldn't find this episode in its podcast.");
  const title = want.title ?? item.title;
  const chosen = transcriptLinksTimedFirst(item.xml)
    .map((transcript) => ({ ...transcript, url: overHttps(transcript.url, feed.url) }))
    .find((transcript) => transcript.url !== null);
  const transcriptUrl = chosen?.url;
  if (!chosen || !transcriptUrl) throw new EpisodeWithoutTranscript(title);
  const file = await fetchAllowed(
    transcriptUrl,
    {
      accept: "text/vtt,application/x-subrip,application/json,text/html,text/plain;q=0.8,*/*;q=0.5",
      limit: MAX_TRANSCRIPT_BYTES,
      readable: (type) => !/^(audio|video|image)\//.test(type),
      robots,
    },
    request,
  );
  const body = decode(file.bytes, file.type);
  if (tdmReserved(body)) throw new LinkRefused("tdm");
  const sentences = transcriptSentences(body, chosen.format);
  if (sentences.length === 0) throw new EpisodeWithoutTranscript(title);
  return { title: title ?? "Podcast", sentences };
}
