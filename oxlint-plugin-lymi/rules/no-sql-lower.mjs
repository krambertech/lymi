import { defineRule } from "@oxlint/plugins";

const message =
  "SQLite's lower() folds ASCII only, so Дієслова and дієслова stay different on D1. Fold in " +
  "JavaScript and bind the result, or compare a stored folded column: termKey() writes " +
  "cards.normalized_term and tagKey() writes tags.normalized_name (packages/core/src/terms.ts).";

const pattern = /^sql`.*\blower\s*\(\s*(?:[^h\s]|h[^e]|he[^x]).*$/is;

export default defineRule({
  meta: { type: "problem", schema: [] },
  create(context) {
    return {
      TaggedTemplateExpression(node) {
        if (pattern.test(context.sourceCode.getText(node))) context.report({ node, message });
      },
    };
  },
});
