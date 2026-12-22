import { useLingui } from "@lingui/react/macro";
import type { CardImage } from "@lymi/client/api";
import * as ImagePicker from "expo-image-picker";
import { useRef, useState } from "react";
import { Image, View } from "react-native";
import Animated from "react-native-reanimated";
import { usePictureSource } from "../card/kept-pictures";
import { CROSSFADE } from "../theme/motion";
import { usePalette } from "../theme/palette";
import { alert } from "../ui/alert";
import { Icon, IconButton, Press, Text } from "../ui/primitives";
import type { Picture } from "./model";

async function chooseFromLibrary(): Promise<Picture | null> {
  const { canceled, assets } = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.8,
    preferredAssetRepresentationMode:
      ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
  });
  const asset = assets?.[0];
  if (canceled || !asset) return null;
  return {
    uri: asset.uri,
    name: asset.fileName ?? "picture.jpg",
    type: asset.mimeType ?? "image/jpeg",
    description: "",
    size: { width: asset.width, height: asset.height },
  };
}

interface HintPictureRowProps {
  own?: CardImage | null | undefined;
  chosen: Picture | null | undefined;
  onChange: (picture: Picture | null) => void;
  disabled?: boolean;
}

export function HintPictureRow({ own = null, chosen, onChange, disabled }: HintPictureRowProps) {
  const { t } = useLingui();
  const p = usePalette();
  const current = chosen === undefined ? own : null;
  const saved = usePictureSource(current);
  const source = chosen ? { uri: chosen.uri } : saved;
  const description = (chosen ?? current)?.description;
  const [failed, setFailed] = useState<string | null>(null);
  const choosing = useRef(false);

  const choose = async () => {
    if (choosing.current || disabled) return;
    choosing.current = true;
    try {
      const picture = await chooseFromLibrary();
      if (picture) onChange(picture);
    } catch {
      alert(t`Couldn’t load the picture`);
    } finally {
      choosing.current = false;
    }
  };

  if (!chosen && !current) {
    return (
      <Press
        onPress={() => void choose()}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        className="min-h-11 flex-row items-center gap-2 self-start pe-4"
      >
        <Icon name="addPicture" size={16} colour={p["ink-muted"]} />
        <Text className="text-base text-ink-muted">{t`Add a picture`}</Text>
      </Press>
    );
  }
  return (
    <Animated.View
      entering={CROSSFADE}
      className="min-h-11 flex-row items-center justify-between gap-3"
    >
      <View className="size-8 items-center justify-center overflow-hidden rounded-xs bg-glass-group">
        {source && failed !== source.uri ? (
          <Image
            source={source}
            accessible
            accessibilityLabel={description || t`Picture`}
            accessibilityIgnoresInvertColors
            resizeMode="cover"
            className="size-full"
            onError={() => setFailed(source.uri ?? null)}
          />
        ) : (
          failed && <Icon name="picture" size={16} colour={p["ink-muted"]} />
        )}
      </View>
      <View className="-me-2 flex-row gap-3">
        <IconButton
          size="sm"
          icon="replace"
          label={t`Replace the hint picture`}
          disabled={!!disabled}
          onPress={() => void choose()}
        />
        <IconButton
          size="sm"
          icon="close"
          label={current ? t`Archive the hint picture` : t`Clear the hint picture`}
          disabled={!!disabled}
          onPress={() => onChange(null)}
        />
      </View>
    </Animated.View>
  );
}
