# Formulas and code on cards

A card field draws `$…$` as a formula and `` `…` `` as code, and notes also draw `$$…$$` as a display formula and a fenced block as code. The phone draws formulas with MathJax into SVG, inline on the text's baseline at 1.1× its size; code is Menlo on a `plate-nested` chip or tray. MathJax loads in the render of the first formula, so the line is laid out once. A formula MathJax refuses shows its source in muted ink. Speech leaves notation out, and a term that is all notation gets no speaker. Accessibility labels read a formula's TeX without its dollar signs.

## Reach

No persona on the phone has notation, so [`notation.mjs`](notation.mjs) adds three recognition decks to `learner`: Physics with a formula meaning, example and notes, a price whose dollar signs stay text, and a broken formula; Electricity with one card whose meaning is `$V = IR$`; and JavaScript with a code term whose notes hold a fenced block. The web persona `exam` holds the same kinds of card.

## Drive

[`notation.yaml`](notation.yaml): open Physics and then Kinetic energy. Review Electricity and reveal. Review JavaScript, check the cue has no speaker, reveal, end the review and open the card.

## End state

`01-deck-rows` draws the formula meaning, shows the price as typed and the broken formula as muted source. `02-card-page` draws the meaning, the example's inline formula, the notes' start-aligned display formula and the `J` chip. `03-review-formula` draws `V = IR` after the reveal. `04-code-cue` shows the code term on a chip with no speaker, `05-code-revealed` shows the code block on its tray, and `06-code-card-page` draws the term as code in the page's heading. Check every shot in light and dark.

## Gotchas

- A line holding a formula is read by its TeX without dollar signs, and a card or row joins its lines into one label, so the flow matches `Ohm’s law, V = IR` and `.*Returns a new array.*`, not a line on its own.
- Maestro reads every flow value as a regular expression, so [`notation.mjs`](notation.mjs) escapes the dots and brackets in `Array.prototype.map()`.
- A deck's **Review** sometimes takes no tap right after the deck page opens, so the flow retries it.
- Loading MathJax after the first layout made React Native relayout lines inside baseline-aligned rows and abort a debug build with "Attempt to mutate a sealed object"; it loads synchronously for that reason.
- An inline formula needs room above it: without its top padding, iOS cuts the top of a fraction or superscript at the top of the first line.
