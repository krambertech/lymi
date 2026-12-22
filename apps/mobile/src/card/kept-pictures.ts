import { apiUrl, type CardImage } from "@lymi/client/api";
import { Directory, File, Paths } from "expo-file-system";
import { useEffect, useMemo, useRef } from "react";
import type { ImageURISource } from "react-native";
import { sessionHeaders, useSessionHeaders } from "../auth/client";
import { picturesPast } from "./pictures-ahead";

const MOST_KEPT = 60;

const folder = () => new Directory(Paths.cache, "card-pictures");
const keptFile = (id: string) => new File(folder(), `${id}.webp`);
const partialFile = (id: string) => new File(folder(), `${id}.part`);

let learnerEra = 0;
let wanted: ReadonlySet<string> = new Set();
const arriving = new Map<string, Promise<void>>();

async function download({ id, url }: CardImage) {
  const era = learnerEra;
  const headers = await sessionHeaders();
  if (era !== learnerEra) return;
  folder().create({ idempotent: true, intermediates: true });
  try {
    await File.downloadFileAsync(apiUrl(url), partialFile(id), {
      headers,
      idempotent: true,
    });
    if (era === learnerEra) await partialFile(id).move(keptFile(id));
  } finally {
    if (partialFile(id).exists) partialFile(id).delete();
  }
  trim();
}

function trim() {
  const files = folder()
    .list()
    .filter((entry) => entry instanceof File);
  for (const file of picturesPast(MOST_KEPT, files, wanted)) file.delete();
}

function keepPicture(image: CardImage) {
  if (arriving.has(image.id) || keptFile(image.id).exists) return;
  const arrival = download(image)
    .catch(() => undefined)
    .finally(() => arriving.delete(image.id));
  arriving.set(image.id, arrival);
}

export function useKeepPictures(images: readonly CardImage[]) {
  const latest = useRef(images);
  latest.current = images;
  const ids = images.map((image) => image.id).join(" ");
  useEffect(() => {
    wanted = new Set(latest.current.map((image) => image.id));
    for (const image of latest.current) keepPicture(image);
  }, [ids]);
}

export function usePictureSource(image: CardImage | null | undefined): ImageURISource | null {
  const headers = useSessionHeaders();
  const id = image?.id;
  const url = image?.url;
  return useMemo(() => {
    if (!id || !url) return null;
    const kept = keptFile(id);
    if (kept.exists) return { uri: kept.uri };
    return headers ? { uri: apiUrl(url), headers } : null;
  }, [id, url, headers]);
}

export function forgetPictures() {
  learnerEra += 1;
  try {
    if (folder().exists) folder().delete();
  } catch {}
}
