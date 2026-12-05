/**
 * Countries whose App Store does not sell Lymi, as Cloudflare codes. Empty since Apple verified
 * the EU trader status on 30 November 2026. A country added here hides the App Store links and
 * shows the note in `StoreBadges`, whose text names the EU, so reword it first.
 */
const NOT_SOLD_IN = new Set<string>();

/** Whether the App Store sells Lymi in a Cloudflare country code. Unknown countries get the link. */
export function onAppStoreIn(country: unknown): boolean {
  return typeof country !== "string" || !NOT_SOLD_IN.has(country.toUpperCase());
}

export const APP_STORE_CHECK_PATH = "/api/app-store";
const SEEN = "lymi-app-store";

/**
 * Shows the page's hidden App Store links when the visitor's country sells Lymi, and the notes
 * that say it is not on sale there yet when it does not. A failed check shows neither.
 */
export async function showAppStoreLinks(): Promise<void> {
  const links = document.querySelectorAll<HTMLElement>("[data-app-store]");
  const notes = document.querySelectorAll<HTMLElement>("[data-app-store-missing]");
  if (links.length === 0 && notes.length === 0) return;
  let available: string | null = null;
  try {
    available = sessionStorage.getItem(SEEN);
  } catch {}
  if (available === null) {
    try {
      const response = await fetch(APP_STORE_CHECK_PATH);
      if (!response.ok) return;
      const body: { available?: unknown } = await response.json();
      available = String(body.available === true);
      try {
        sessionStorage.setItem(SEEN, available);
      } catch {}
    } catch {
      return;
    }
  }
  for (const element of available === "true" ? links : notes) element.hidden = false;
}
