# Hint picture

A memory scene on a card's hint, with or without words, added in the card form or in review. It hides behind Peek at your hint, and arrives with the answer after a reveal without a peek. `apps/mobile/src/review/hint.ts` decides when it shows and `src/card/hint-picture.tsx` draws it; `src/capture/hint-picture-field.tsx` is how both editors add one. [phone.md](../../../../docs/design/system/phone.md#review) owns the rules.

## Reach

A review of a deck holding a card with a hint picture, and that card's page. To add one: the **Hint** chip in **Add a card** or **Edit card**, or **Add hint** in a revealed card's menu, then **Add a picture**.

## Drive

[`hint-picture.yaml`](hint-picture.yaml), as `learner`: review Scene only, whose hint has no words, peek, reveal, hold the card for its menu, and grade Good. Review Words and scene, reveal without a peek and grade Good. Open both card pages. [`hint-picture-add.yaml`](hint-picture-add.yaml), as `learner`: in **Add a card** open **Hint**, add the first photo, write the hint past one line and add the card. Open **Edit card** on a card with words and a picture, take the picture off and cancel, then open it on one with only a picture. In a review, open **Add hint**, press ✓ with nothing in it, add the first photo and save it alone, then open **Edit hint**, write the words and save.

Run either again after `xcrun simctl ui <udid> appearance dark` for the night screenshots.

## End state

`01-scene-only-cue` and `05-both-cue` show **Peek at your hint** and nothing of the scene. `02-scene-only-peeked` shows the scene beside the life buoy, and `03-scene-only-revealed` keeps it with Easy dimmed under a lock. `04-menu-edit-hint` reads **Edit hint**. `06-both-revealed-without-a-peek` shows the words with the scene under them, no **Show hint**, and Easy open. `07` and `08` show the scene under Hint on the card page. [`hint-picture.mjs`](hint-picture.mjs) finds `aid: hint` on the first grade and no aid on the second.

In the second flow, `01` to `03` keep the hint at one height, with the picture where its icon was, and in `04` the words wrap beside it. `07-edit-picture-only` shows Hint with no words. `08`, `09` and `11` keep the sheet at one height with and without Draft. `10` and `12` show the picture, then the words over it, on the card still in review. [`hint-picture-add.mjs`](hint-picture-add.mjs) finds words and a hint picture on both cards, and no picture of their own.

## Gotchas

- The card is one element to VoiceOver, so Peek is tapped where it sits, and the screenshots are the proof of what the card shows.
- iOS's photo picker is its own process, so [`_first-photo.yaml`](_first-photo.yaml) taps the first photo by position. For a scene in the screenshots, add one with `xcrun simctl addmedia <udid> <png>` first.
- A failed upload: `stack.mjs stop` with the sheet open, then ✓.
- The setup turns the design page's scene into a PNG with macOS's `sips`.
