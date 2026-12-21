import { useLingui } from "@lingui/react/macro";
import type { CardImage } from "@lymi/client/api";
import { useState } from "react";
import { Image, View, type ViewStyle } from "react-native";
import { usePalette } from "../theme/palette";
import { Icon, Text } from "../ui/primitives";
import { usePictureSource } from "./kept-pictures";

export function pictureBox(image: CardImage, tall: number): ViewStyle {
  const shape = image.width / Math.max(1, image.height);
  return { width: "100%", maxWidth: tall * shape, maxHeight: tall, aspectRatio: shape };
}

interface HintPictureProps {
  image: CardImage;
  tall: number;
  alone?: boolean;
}

export function HintPicture({ image, tall, alone = false }: HintPictureProps) {
  const { t } = useLingui();
  const p = usePalette();
  const source = usePictureSource(image);
  const [settled, setSettled] = useState<{
    id: string;
    as: "loading" | "shown" | "failed";
  }>({ id: "", as: "loading" });
  const status = settled.id === image.id ? settled.as : "loading";
  const { description } = image;

  if (status === "failed") {
    return (
      <View className="flex-row items-center gap-2 self-start rounded-lg bg-plate-nested px-4 py-3">
        <Icon name="picture" size={16} colour={p["ink-muted"]} />
        <Text className="shrink text-sm text-ink-muted">{t`Couldn’t load the picture`}</Text>
      </View>
    );
  }
  return (
    <View
      className={`overflow-hidden rounded-lg ${status === "loading" ? "bg-plate-nested" : ""}`}
      style={pictureBox(image, tall)}
    >
      {source && (
        <Image
          source={source}
          accessible
          accessibilityLabel={
            alone
              ? description
                ? t`Hint: ${{ text: description }}`
                : t`Hint`
              : (description ?? undefined)
          }
          resizeMode="contain"
          className="size-full"
          onLoad={() => setSettled({ id: image.id, as: "shown" })}
          onError={() => setSettled({ id: image.id, as: "failed" })}
        />
      )}
    </View>
  );
}
