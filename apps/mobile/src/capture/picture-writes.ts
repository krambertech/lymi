import { ApiError, api, type Card, type PictureRole } from "@lymi/client/api";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { pictureWrite } from "./form";
import type { Picture } from "./model";

export type PictureChanges = { [R in PictureRole]?: Picture | null | undefined };

const ROLES: readonly PictureRole[] = ["picture", "hint"];
const LONGEST_SIDE = 2048;

async function uploadFile({ uri, type, size }: Picture): Promise<File> {
  const original = new File(uri);
  if (!size || Math.max(size.width, size.height) <= LONGEST_SIDE) return original;
  try {
    const wide = size.width >= size.height;
    const smaller = await ImageManipulator.manipulate(uri)
      .resize(wide ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE })
      .renderAsync();
    const saved = await smaller.saveAsync({
      format: type === "image/png" ? SaveFormat.PNG : SaveFormat.JPEG,
      compress: 0.85,
    });
    return new File(saved.uri);
  } catch {
    return original;
  }
}

async function sendPicture(
  card: Card,
  write: ReturnType<typeof pictureWrite>,
  role: PictureRole,
): Promise<Card | null> {
  if (!write) return null;
  if (write.kind === "archive") return api.archiveCardImage(card.id, card.imageVersion, role);
  if (write.kind === "describe")
    return api.describeCardImage(
      card.id,
      { description: write.description, version: card.imageVersion },
      role,
    );
  return api.uploadCardImage(
    card.id,
    await uploadFile(write.picture),
    card.imageVersion,
    write.picture.description.trim() || undefined,
    role,
  );
}

const withPicturesOf = (card: Card, { image, hintImage, imageVersion }: Card): Card => ({
  ...card,
  image,
  hintImage,
  imageVersion,
});

async function storedCard(card: Card): Promise<Card | null> {
  const rows = await api.deckCards(card.deckId).catch(() => []);
  return rows.find((row) => row.card.id === card.id)?.card ?? null;
}

export const seenAgain = (seen: Card, stored: Card): Card => ({
  ...seen,
  image: seen.image && stored.image,
  hintImage: seen.hintImage && stored.hintImage,
  imageVersion: stored.imageVersion,
});

export const seeing = (seen: Card | null, shown: Card, role: PictureRole): Card => ({
  ...(seen ?? shown),
  ...(role === "hint" ? { hintImage: shown.hintImage } : { image: shown.image }),
});

export async function afterFailure(
  error: unknown,
  card: Card,
  seen: Card,
  changes: PictureChanges,
): Promise<{ card: Card; seen: Card; conflict: boolean } | null> {
  const status = error instanceof ApiError ? error.status : 0;
  const conflict = status === 409;
  if (status >= 400 && status < 500 && !conflict) return null;
  const stored = await storedCard(card);
  if (!stored) return null;
  return {
    card: withPicturesOf(card, stored),
    seen: conflict
      ? seenAgain(seen, stored)
      : {
          ...seen,
          image: seen.image ?? (changes.picture ? stored.image : null),
          hintImage: seen.hintImage ?? (changes.hint ? stored.hintImage : null),
        },
    conflict,
  };
}

export async function savePictures(
  card: Card,
  seen: Card,
  changes: PictureChanges,
  onSaved: (card: Card, role: PictureRole) => void,
): Promise<void> {
  let latest = withPicturesOf(card, seen);
  for (const role of ROLES) {
    const saved = await sendPicture(latest, pictureWrite(seen, changes[role], role), role);
    if (!saved) continue;
    latest = withPicturesOf(latest, saved);
    onSaved(latest, role);
  }
}

export async function addPictures(
  card: Card,
  pictures: PictureChanges,
): Promise<{ card: Card; missed: PictureChanges | null }> {
  let latest = card;
  const missed: PictureChanges = {};
  for (const role of ROLES) {
    try {
      const write = pictureWrite(latest, pictures[role], role);
      latest = (await sendPicture(latest, write, role)) ?? latest;
    } catch {
      const stored = await storedCard(latest);
      if (stored) latest = withPicturesOf(latest, stored);
      const landed = role === "hint" ? latest.hintImage : latest.image;
      if (!landed) missed[role] = pictures[role];
    }
  }
  return { card: latest, missed: Object.keys(missed).length ? missed : null };
}
