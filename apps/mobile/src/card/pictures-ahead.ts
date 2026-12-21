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
