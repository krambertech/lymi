import { useLingui } from "@lingui/react/macro";
import type { CardImage } from "@lymi/client/api";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef, useState } from "react";
import { Image, useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";
import { usePictureSource } from "../card/kept-pictures";
import { CROSSFADE } from "../theme/motion";
import { usePalette } from "../theme/palette";
import { inputCap } from "../theme/type";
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

interface HintPictureProps {
  own?: CardImage | null | undefined;
  chosen: Picture | null | undefined;
  onChange: (picture: Picture | null) => void;
  disabled?: boolean;
}

function useHintPicture({ own = null, chosen, onChange, disabled }: HintPictureProps) {
  const { t } = useLingui();
  const current = chosen === undefined ? own : null;
  const saved = usePictureSource(current);
  const source = chosen ? { uri: chosen.uri } : saved;
  const description = (chosen ?? current)?.description;
  const choosing = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const choose = async () => {
    if (choosing.current || disabled) return;
    choosing.current = true;
    try {
      const picture = await chooseFromLibrary();
      if (picture && mounted.current) onChange(picture);
    } catch {
      alert(t`Couldn’t load the picture`);
    } finally {
      choosing.current = false;
    }
  };

  return {
    filled: !!chosen || !!current,
    source,
    description,
    choose,
    removeLabel: current ? t`Archive the hint picture` : t`Clear the hint picture`,
  };
}

function Thumbnail({
  source,
  label,
}: {
  source: ReturnType<typeof useHintPicture>["source"];
  label?: string;
}) {
  const p = usePalette();
  const [failed, setFailed] = useState<string | null>(null);
  return source && failed !== source.uri ? (
    <Image
      source={source}
      accessible={!!label}
      accessibilityLabel={label}
      accessibilityIgnoresInvertColors
      resizeMode="cover"
      className="size-full"
      onError={() => setFailed(source.uri ?? null)}
    />
  ) : (
    failed && <Icon name="picture" size={16} colour={p["ink-muted"]} />
  );
}

export function HintPictureRow(props: HintPictureProps) {
  const { t } = useLingui();
  const p = usePalette();
  const { filled, source, description, choose, removeLabel } = useHintPicture(props);

  if (!filled) {
    return (
      <Press
        onPress={() => void choose()}
        accessibilityRole="button"
        accessibilityState={{ disabled: !!props.disabled }}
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
        <Thumbnail source={source} label={description || t`Picture`} />
      </View>
      <View className="-me-2 flex-row gap-3">
        <IconButton
          size="sm"
          icon="replace"
          label={t`Replace the hint picture`}
          disabled={!!props.disabled}
          onPress={() => void choose()}
        />
        <IconButton
          size="sm"
          icon="close"
          label={removeLabel}
          disabled={!!props.disabled}
          onPress={() => props.onChange(null)}
        />
      </View>
    </Animated.View>
  );
}

const LINE = 17 * 1.3;
const LINE_TOP = 6;
const BOX = 36;

export function HintPictureButton(props: HintPictureProps) {
  const { t } = useLingui();
  const p = usePalette();
  const { fontScale } = useWindowDimensions();
  const { filled, source, choose, removeLabel } = useHintPicture(props);
  const line = LINE * Math.min(fontScale, inputCap(17));
  const marginTop = Math.max(0, LINE_TOP + line / 2 - BOX / 2);

  if (!filled) {
    return (
      <Press
        onPress={() => void choose()}
        disabled={!!props.disabled}
        accessibilityRole="button"
        accessibilityLabel={t`Add a picture`}
        hitSlop={4}
        className="size-9 items-end justify-center"
        style={{ marginTop }}
      >
        <Icon name="addPicture" size={20} colour={p["ink-muted"]} />
      </Press>
    );
  }
  return (
    <Animated.View entering={CROSSFADE} className="size-9" style={{ marginTop }}>
      <Press
        onPress={() => void choose()}
        disabled={!!props.disabled}
        accessibilityRole="button"
        accessibilityLabel={t`Replace the hint picture`}
        hitSlop={4}
        className="size-9 items-center justify-center overflow-hidden rounded-xs bg-glass-group"
      >
        <Thumbnail source={source} />
      </Press>
      <Press
        onPress={() => props.onChange(null)}
        disabled={!!props.disabled}
        accessibilityRole="button"
        accessibilityLabel={removeLabel}
        className="absolute size-11 items-start justify-end"
        style={{ top: -28, end: -24, paddingStart: 6, paddingBottom: 2 }}
      >
        <View className="size-[22px] items-center justify-center rounded-full border-2 border-plate bg-ink">
          <Icon name="close" size={12} colour={p.plate} />
        </View>
      </Press>
    </Animated.View>
  );
}
