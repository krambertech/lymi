# Formulas and code on cards

Math, chemistry and code in a card's fields, drawn instead of shown as typed. Inline math is `$…$` or `\(…\)` and inline code a single-backtick pair, in every field; notes also take display math, `$$…$$` or `\[…\]`, and fenced code blocks. KaTeX draws math on the web, with its mhchem extension for `\ce{…}`, loaded the first time a field holds notation. Inline code is the reader's monospace on a `plate-nested` chip; a display formula starts where the note's text starts, and a code block sits on a tray that scrolls sideways. A malformed formula shows its source in `ink-muted` in place. A dollar amount such as `$5 and $10` stays text. The web draws notation only in development and on app previews until the phone release that draws it is live; `notationRenders` in `apps/web/src/client/lib/notation-switch.ts` is the switch.

## Reach

The `exam` persona holds Physics, Chemistry and JavaScript decks with notation in each field, one broken formula, Gravitational force, and a price, Course fee. The card page is `/library/<deck>?card=<id>`, review `/review?deck=<id>`, search the command menu on any screen.

## Drive

[`notation.mjs`](notation.mjs): open Kinetic energy's card page, the Physics deck list, Gravitational force's card page, `Array.prototype.map()`'s card page, a Physics review revealed, and a command menu search for Ohm.

## End state

Kinetic energy's card page holds KaTeX formulas in its meaning, example and notes, one start-aligned display formula, and a `J` code chip, with no `$` source showing; KaTeX's MathML annotation carries the TeX for a screen reader. The deck list draws formulas, keeps "$5 a month or $50 a year" as text, and shows the broken formula's source muted. The code term's heading is a code chip with no speaker, since speech skips notation and nothing else is left to say, and its notes hold a `pre` block. Review draws the answer's formula after the reveal. The command menu draws Ohm's law's meaning, `V = IR`.

## Gotchas

- KaTeX arrives in its own chunk the first time a field holds notation, so a field shows its source in muted ink for a moment; wait for `.katex`, never assert on the first paint.
- The hidden copy that sizes the review card holds the answer before the reveal, so filter for visible elements.
- KaTeX writes each formula twice, as HTML and as MathML; count `.katex`, not glyphs.
