import { type FieldInline, notationText, parseFieldNotation } from "@lymi/core/notation";
import { type ComponentProps, type ReactNode, useMemo } from "react";
import {
  type AccessibilityRole,
  Platform,
  ScrollView,
  type StyleProp,
  StyleSheet,
  type TextStyle,
  useWindowDimensions,
  View,
} from "react-native";
import { SvgXml } from "react-native-svg";
import { useResolveClassNames } from "uniwind";
import { usePalette } from "../theme/palette";
import { fitType } from "../theme/type";
import { Text } from "./primitives";

type Engine = typeof import("./mathjax");

let engine: Engine | undefined;

function mathEngine(): Engine {
  engine ??= require("./mathjax") as Engine;
  return engine;
}

const EX = 0.5;
const FORMULA_SCALE = 1.1;
const CODE_SCALE = 0.86;
const MONO = Platform.OS === "ios" ? "Menlo" : "monospace";
export interface TextLook {
  size: number;
  drawn: number;
  color?: string | undefined;
}

interface FormulaProps {
  tex: string;
  source: string;
  look: TextLook;
  display?: boolean | undefined;
}
export function Formula({ tex, source, look, display = false }: FormulaProps) {
  const p = usePalette();
  const drawn = useMemo(() => mathEngine().drawTex(tex, display), [tex, display]);
  if (!drawn.ok) {
    return <Text style={{ color: p["ink-muted"], fontSize: look.size }}>{source}</Text>;
  }
  const scale = look.drawn * EX * FORMULA_SCALE;
  const svg = (
    <SvgXml
      xml={drawn.xml
        .replace(/^<svg style="[^"]*"/, "<svg")
        .replace(/ width="[^"]*" height="[^"]*"/, "")
        .replace(/currentColor/g, look.color ?? p.ink)}
      width={drawn.width * scale}
      height={drawn.height * scale}
    />
  );
  if (display) {
    return (
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        accessible
        accessibilityLabel={tex}
      >
        {svg}
      </ScrollView>
    );
  }
  return (
    <View
      accessible
      accessibilityLabel={tex}
      style={{ marginBottom: drawn.shift * scale, paddingTop: look.drawn * 0.25 }}
    >
      {svg}
    </View>
  );
}
export function InlineCode({ value, size }: { value: string; size: number }) {
  const p = usePalette();
  return (
    <Text
      style={{
        fontFamily: MONO,
        fontSize: size * CODE_SCALE,
        backgroundColor: p["plate-nested"],
      }}
    >
      {` ${value} `}
    </Text>
  );
}
export function CodeChip({
  value,
  look,
  block = false,
  lines,
  role,
}: {
  value: string;
  look: TextLook;
  block?: boolean;
  lines?: number | undefined;
  role?: AccessibilityRole | undefined;
}) {
  const p = usePalette();
  const size = look.drawn * CODE_SCALE;
  return (
    <View
      style={{
        backgroundColor: p["plate-nested"],
        borderRadius: 6,
        paddingHorizontal: size * 0.35,
        paddingVertical: size * 0.1,
        ...(block ? { alignSelf: "flex-start" } : { marginBottom: -size * 0.465 }),
      }}
    >
      <Text
        maxFontSizeMultiplier={1}
        numberOfLines={lines}
        accessibilityRole={role}
        style={{
          fontFamily: MONO,
          fontSize: size,
          lineHeight: size * 1.25,
          color: look.color ?? p.ink,
        }}
      >
        {value}
      </Text>
    </View>
  );
}
export function CodeBlock({ value, size }: { value: string; size: number }) {
  return (
    <View className="bg-plate-nested" style={{ borderRadius: 10, borderCurve: "continuous" }}>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 8 }}
      >
        <Text className="text-ink" style={{ fontFamily: MONO, fontSize: size * CODE_SCALE }}>
          {value}
        </Text>
      </ScrollView>
    </View>
  );
}

export function FieldInlines({
  nodes,
  look,
}: {
  nodes: readonly FieldInline[];
  look: TextLook;
}): ReactNode {
  const code = codeOnly(nodes);
  if (code !== undefined) return <CodeChip value={code} look={look} />;
  return nodes.map((node, i) => {
    if (node.type === "text") return node.value;
    if (node.type === "code")
      // oxlint-disable-next-line react/no-array-index-key -- a field part has no identity beyond its order
      return <InlineCode key={i} value={node.value} size={look.size} />;
    // oxlint-disable-next-line react/no-array-index-key -- a field part has no identity beyond its order
    return <Formula key={i} tex={node.tex} source={node.source} look={look} />;
  });
}
export function useFieldNotation(text: string): readonly FieldInline[] | null {
  return useMemo(() => {
    const nodes = parseFieldNotation(text);
    return nodes.some((node) => node.type !== "text") ? nodes : null;
  }, [text]);
}
type FieldTextProps = Omit<ComponentProps<typeof Text>, "children" | "className"> & {
  text: string | null | undefined;
  className: string;
};
export function codeOnly(nodes: readonly FieldInline[] | null): string | undefined {
  const only = nodes?.length === 1 ? nodes[0] : undefined;
  return only?.type === "code" ? only.value : undefined;
}
export function FieldText({ text, className, ...props }: FieldTextProps) {
  const nodes = useFieldNotation(text ?? "");
  const look = useTextLook(className, props.style);
  const code = codeOnly(nodes);
  if (code !== undefined)
    return (
      <CodeChip
        value={code}
        look={look}
        block
        lines={props.numberOfLines}
        role={props.accessibilityRole}
      />
    );
  return (
    <Text
      className={className}
      accessibilityLabel={nodes ? notationText(text ?? "") : undefined}
      {...props}
    >
      {nodes ? <FieldInlines nodes={nodes} look={look} /> : text}
    </Text>
  );
}
export function notationLabel(text: string): string | undefined {
  return parseFieldNotation(text).some((node) => node.type !== "text")
    ? notationText(text)
    : undefined;
}
export function useTextLook(className: string | undefined, style?: StyleProp<TextStyle>): TextLook {
  const resolved = useResolveClassNames(className ?? "");
  const { fontScale } = useWindowDimensions();
  const flat = StyleSheet.flatten([resolved, style]);
  const color = typeof flat.color === "string" ? flat.color : undefined;
  const size = flat.fontSize ?? 17;
  return { size, drawn: fitType(size, fontScale).drawn, color };
}
export function NotationRuns({ text, look }: { text: string; look: TextLook }): ReactNode {
  const nodes = useFieldNotation(text);
  return nodes ? <FieldInlines nodes={nodes} look={look} /> : text;
}
