---
status: accepted
date: 2026-12-23
supersedes: 0033 language always filled
---

# A term in the meaning language has no language

Enrichment sets a card's language only when the term is in a language being learned: any term in a language deck, and a term not in the account's meaning language in a subject or other deck. A term in the meaning language in a subject or other deck stays without a language, so Lymi does not read it aloud and its example shows as plain text. This supersedes only [ADR 0033](0033-a-deck-decides-what-enrichment-fills.md)'s rule that the language is always filled; its field list and defaults still hold.

A missing language alone no longer counts as something left to fill, so Enrich on one card is not offered for it. A learner can still set a card's language by hand on the card form, and a card added through the API or MCP can still name one.

## Context

The language decides whether a card can generate speech, and since [#1452](https://github.com/krambertech/lymi/pull/1452) whether its example sits in a block with a speaker. The prompt told the model to always fill it, so "Opportunity cost" in an Economics deck came back as English and offered to read itself aloud to an English speaker. A recording plays whatever the language, so audio a learner recorded is unaffected.

## Considered options

- **Decide by deck purpose alone, no language for any subject or other deck:** rejected. A learner who collects Spanish words in a deck called "Words" left as "other" still wants them read aloud.
- **Decide by the term against the meaning language:** accepted. The model already reads both, and it handles a mixed deck card by card.
- **Keep filling the language and hide the speaker for subject decks:** rejected. The language would still be wrong data, and an export, an edition or a later deck move would carry it.

## Consequences

- `ENRICHMENT_PROMPT_VERSION` 21 and a recorded evaluation run with cases for both sides of the rule in subject and other decks.
- `enrichment_finished` gains `no_language`, the cards in a run the model left without a language, so the share of such cards per run can be watched against the prompt version.
- A learner studying the language they also read meanings in, such as English words with the app in English, gets no speech on a subject or other deck. Setting the deck's language gives every new card that language, and the deck's instructions to the AI come first in the prompt.
- A card added with its meaning typed still queues a run for its language, as before; the model now returns none for a term in the meaning language, which `no_language` counts.
- Cards enriched before this keep their stored language. Telling an AI-set language from one a person chose needs the audit history, so any cleanup is a separate, explicit decision.
