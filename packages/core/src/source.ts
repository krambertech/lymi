import { CARD_LIMITS } from "./types";

export function fitSource(source: string): string | undefined {
  if (source.length <= CARD_LIMITS.source) return source;
  let url: URL;
  try {
    url = new URL(source);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
  const kept = new URLSearchParams();
  const apple = url.hostname.toLowerCase() === "podcasts.apple.com";
  for (const key of apple ? ["i", "r"] : ["t"]) {
    const value = url.searchParams.get(key);
    if (value) kept.set(key, value);
  }
  const moment = kept.size > 0 ? `?${kept}` : "";
  const page = `${url.origin}${url.pathname}${moment}`;
  if (page.length <= CARD_LIMITS.source) return page;
  const site = `${url.origin}/${moment}`;
  return site.length <= CARD_LIMITS.source ? site : undefined;
}

function momentKey(url: URL): "r" | "t" {
  return url.hostname.toLowerCase() === "podcasts.apple.com" ? "r" : "t";
}

export function sourceAt(url: string, at: number | null): string {
  if (at === null) return url;
  let link: URL;
  try {
    link = new URL(url);
  } catch {
    return url;
  }
  link.searchParams.set(momentKey(link), String(Math.max(0, Math.floor(at))));
  return fitSource(link.href) ?? url;
}

export function sourceLink(
  source: string | null | undefined,
): { href: string; site: string } | null {
  const text = source?.trim();
  if (!text || !/^https?:\/\//i.test(text) || /\s/.test(text)) return null;
  try {
    const url = new URL(text);
    if (!url.hostname) return null;
    return { href: url.href, site: url.hostname.replace(/^www\./i, "") };
  } catch {
    return null;
  }
}
