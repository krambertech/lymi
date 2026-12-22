# Hint picture

A memory scene on a card's hint, with or without words. It hides behind Peek at your hint, and arrives with the answer after a reveal without a peek. `apps/mobile/src/review/hint.ts` decides when it shows and `src/card/hint-picture.tsx` draws it. [phone.md](../../../../docs/design/system/phone.md#review) owns the rules.

## Reach

A review of a deck holding a card with a hint picture, and that card's page. The phone cannot add one yet, so the setup sends it with `PUT /api/cards/<id>/hint-image`.

## Drive

[`hint-picture.yaml`](hint-picture.yaml), as `learner`: review Scene only, whose hint has no words, peek, reveal, hold the card for its menu, and grade Good. Review Words and scene, reveal without a peek and grade Good. Open both card pages. Run it again after `xcrun simctl ui <udid> appearance dark` for the night screenshots.

## End state

`01-scene-only-cue` and `05-both-cue` show **Peek at your hint** and nothing of the scene. `02-scene-only-peeked` shows the scene beside the life buoy, and `03-scene-only-revealed` keeps it with Easy dimmed under a lock. `04-menu-edit-hint` reads **Edit hint**. `06-both-revealed-without-a-peek` shows the words with the scene under them, no **Show hint**, and Easy open. `07` and `08` show the scene under Hint on the card page. [`hint-picture.mjs`](hint-picture.mjs) finds `aid: hint` on the first grade and no aid on the second.

## Gotchas

- The card is one element to VoiceOver, so Peek is tapped where it sits, and the screenshots are the proof of what the card shows.
- The setup turns the design page's scene into a PNG with macOS's `sips`.
