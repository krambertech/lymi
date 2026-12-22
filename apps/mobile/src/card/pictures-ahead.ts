import type { CardImage, QueueItem } from "@lymi/client/api";

const LOOKAHEAD = 3;

export function picturesAhead(
  current: QueueItem | null,
  upcoming: readonly QueueItem[],
): CardImage[] {
  const next = upcoming.slice(0, LOOKAHEAD);
  return (current ? [current, ...next] : next).flatMap(({ card }) =>
    [card.image, card.hintImage].filter((image) => !!image),
  );
}

export function picturesPast<F extends { name: string; lastModified: number | null }>(
  most: number,
  files: readonly F[],
  wanted: ReadonlySet<string>,
): F[] {
  return [...files]
    .sort((a, b) => (b.lastModified ?? 0) - (a.lastModified ?? 0))
    .slice(most)
    .filter((file) => !wanted.has(file.name.replace(/\.\w+$/, "")));
}
