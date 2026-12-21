import type { Card, CardImage } from "@lymi/client/api";
import type { FieldSource } from "@lymi/core";

export type WrittenHint = { text: string; source: FieldSource | null };
export type Hint = { text: string | null; source: FieldSource | null; image: CardImage | null };

export function hintOf(
  card: Pick<Card, "hint" | "hintSource" | "hintImage">,
  written?: WrittenHint,
): Hint | null {
  const text = written?.text ?? (card.hint || null);
  const image = card.hintImage ?? null;
  if (!text && !image) return null;
  return { text, source: written ? written.source : (card.hintSource ?? null), image };
}

export function hintShows(
  hint: Hint | null,
  seen: { revealed: boolean; peeked: boolean; shown: boolean },
): boolean {
  if (!hint) return false;
  return seen.peeked || seen.shown || (seen.revealed && !!hint.image);
}
