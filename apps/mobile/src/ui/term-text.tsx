import {
  drawsReadings,
  exampleSegments,
  type KnownReadings,
  markedTerm,
  markKnownReadings,
  stripReadings,
  termReading,
} from "@lymi/core";
import { type ComponentProps, type ReactNode, useMemo } from "react";
import { StyleSheet } from "react-native";
import { textStart } from "../theme/type";
import { Furigana } from "./furigana";
import {
  CodeChip,
  codeOnly,
  FieldInlines,
  notationLabel,
  useFieldNotation,
  useTextLook,
} from "./notation";
import { Text } from "./primitives";

type FuriganaProps = Omit<ComponentProps<typeof Furigana>, "segments" | "room">;

export function TermText({
  card,
  room,
  plain,
  ...props
}: FuriganaProps & {
  card: {
    term: string;
    language?: string | null | undefined;
    pronunciation?: string | null | undefined;
  };
  room?: boolean;
  plain?: (text: string) => ReactNode;
}) {
  const { term, language, pronunciation } = card;
  const notation = useFieldNotation(term);
  const look = useTextLook(props.className, props.style);
  const segments = useMemo(
    () => termReading({ term, language, pronunciation }),
    [term, language, pronunciation],
  );
  const marked = useMemo(
    () => markedTerm({ term, language, pronunciation }),
    [term, language, pronunciation],
  );
  const text = marked !== null && !props.hidden ? marked : term;
  if (notation && plain !== undefined) return plain(term);
  const code = codeOnly(notation);
  if (code !== undefined && !props.after)
    return (
      <CodeChip value={code} look={look} block lines={props.lines} role={props.accessibilityRole} />
    );
  if (notation) {
    return (
      <Text
        className={props.className}
        style={props.style}
        numberOfLines={props.lines}
        lang={language}
        maxFontSizeMultiplier={props.maxFontSizeMultiplier}
        accessibilityRole={props.accessibilityRole ?? "text"}
        accessibilityLabel={notationLabel(term)}
      >
        <FieldInlines nodes={notation} look={look} />
        {props.after}
      </Text>
    );
  }
  if (!segments && plain !== undefined) return plain(text);
  return (
    <Furigana
      segments={segments ?? [{ text }]}
      room={room && drawsReadings(language)}
      lang={language}
      {...props}
    />
  );
}

export function ExampleText({
  text,
  known,
  plain,
  ...props
}: Omit<ComponentProps<typeof Furigana>, "segments" | "after" | "tail"> & {
  text: string;
  known?: KnownReadings | undefined;
  plain?: boolean | undefined;
}) {
  const { lang } = props;
  const notation = useFieldNotation(text);
  const look = useTextLook(props.className, props.style);
  const drawn = useExampleSegments(text, known, lang);
  const written = useMemo(() => [{ text: stripReadings(text, lang) }], [text, lang]);
  if (notation) {
    return (
      <Text
        className={props.className}
        style={[StyleSheet.flatten(props.style), textStart(lang)]}
        numberOfLines={props.lines}
        lang={lang}
        maxFontSizeMultiplier={props.maxFontSizeMultiplier}
        accessibilityRole={props.accessibilityRole ?? "text"}
        accessibilityLabel={notationLabel(text)}
      >
        <FieldInlines nodes={notation} look={look} />
      </Text>
    );
  }
  return (
    <Furigana
      segments={plain ? written : drawn}
      {...props}
      style={[StyleSheet.flatten(props.style), textStart(lang)]}
    />
  );
}

function useExampleSegments(
  text: string,
  known: KnownReadings | undefined,
  lang: string | null | undefined,
) {
  return useMemo(
    () => markKnownReadings(exampleSegments(text, lang), known, lang),
    [text, known, lang],
  );
}
