import { type NoteBlock, type NoteInline, parseNotes } from "@lymi/core/notes";
import { type ReactNode, useMemo } from "react";
import { Linking, View } from "react-native";
import { CodeBlock, Formula, InlineCode, type TextLook, useTextLook } from "../ui/notation";
import { Text } from "../ui/primitives";

function Inlines({ nodes, look }: { nodes: readonly NoteInline[]; look: TextLook }): ReactNode {
  return nodes.map((node, i) => {
    if (node.type === "text") return node.value;
    // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
    if (node.type === "code") return <InlineCode key={i} value={node.value} size={look.size} />;
    if (node.type === "math") {
      return (
        <Formula
          // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
          key={i}
          tex={node.tex}
          source={node.source}
          look={look}
        />
      );
    }
    if (node.type === "break") return "\n";
    if (node.type === "link") {
      return (
        <Text
          // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
          key={i}
          className="text-ink underline"
          accessibilityRole="link"
          onPress={() => void Linking.openURL(node.href)}
        >
          <Inlines nodes={node.children} look={look} />
        </Text>
      );
    }
    const style = {
      strong: { fontWeight: "600" as const },
      emphasis: { fontStyle: "italic" as const },
      underline: { textDecorationLine: "underline" as const },
      strikethrough: { textDecorationLine: "line-through" as const },
    }[node.type];
    return (
      // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
      <Text key={i} style={style}>
        <Inlines nodes={node.children} look={look} />
      </Text>
    );
  });
}

function spoken(nodes: readonly NoteInline[]): string {
  return nodes
    .map((node) => {
      if (node.type === "text" || node.type === "code") return node.value;
      if (node.type === "math") return node.tex;
      if (node.type === "break") return " ";
      return spoken(node.children);
    })
    .join("");
}

function hasMath(nodes: readonly NoteInline[]): boolean {
  return nodes.some((node) =>
    node.type === "math" ? true : "children" in node ? hasMath(node.children) : false,
  );
}

function Blocks({
  blocks,
  className,
  look,
}: {
  blocks: readonly NoteBlock[];
  className: string;
  look: TextLook;
}) {
  return blocks.map((block, i) => {
    if (block.type === "paragraph") {
      return (
        <Text
          // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
          key={i}
          className={className}
          accessibilityLabel={hasMath(block.children) ? spoken(block.children) : undefined}
        >
          <Inlines nodes={block.children} look={look} />
        </Text>
      );
    }
    if (block.type === "displayMath") {
      return (
        <Formula
          // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
          key={i}
          tex={block.tex}
          source={block.source}
          look={look}
          display
        />
      );
    }
    if (block.type === "codeBlock") {
      // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
      return <CodeBlock key={i} value={block.value} size={look.size} />;
    }
    return (
      // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
      <View key={i} className="gap-1">
        {block.items.map((item, j) => (
          // oxlint-disable-next-line react/no-array-index-key -- a note part has no identity beyond its order
          <View key={j} className="flex-row gap-2">
            <Text className={className}>{block.ordered ? `${block.start + j}.` : "•"}</Text>
            <View className="flex-1 gap-1">
              <Blocks blocks={item} className={className} look={look} />
            </View>
          </View>
        ))}
      </View>
    );
  });
}

/** A card's notes as the web draws them: paragraphs, lists, emphasis, links, formulas and code. */
export function CardNotes({ source, className }: { source: string; className: string }) {
  const blocks = useMemo(() => parseNotes(source, { notation: true }), [source]);
  const look = useTextLook(className);
  return (
    <View className="gap-2">
      <Blocks blocks={blocks} className={className} look={look} />
    </View>
  );
}
