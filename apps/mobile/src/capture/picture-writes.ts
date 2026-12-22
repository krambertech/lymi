import { api, type Card, type PictureRole } from "@lymi/client/api";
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

async function writePicture(
  card: Card,
  picture: Picture | null | undefined,
  role: PictureRole,
): Promise<Card | null> {
  const write = pictureWrite(card, picture, role);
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

export async function withStoredPictures(card: Card): Promise<Card> {
  const rows = await api.deckCards(card.deckId).catch(() => []);
  const stored = rows.find((row) => row.card.id === card.id)?.card;
  return stored ? withPicturesOf(card, stored) : card;
}

export async function savePictures(
  card: Card,
  changes: PictureChanges,
  onSaved: (card: Card, role: PictureRole) => void,
): Promise<void> {
  let latest = card;
  for (const role of ROLES) {
    const saved = await writePicture(latest, changes[role], role);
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
      latest = (await writePicture(latest, pictures[role], role)) ?? latest;
    } catch {
      latest = await withStoredPictures(latest);
      const landed = role === "hint" ? latest.hintImage : latest.image;
      if (!landed) missed[role] = pictures[role];
    }
  }
  return { card: latest, missed: Object.keys(missed).length ? missed : null };
}
