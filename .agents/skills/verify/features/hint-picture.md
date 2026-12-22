# Hint picture

A memory scene attached to a card's hint, separate from the card's own picture. It hides with the hint until a peek and shows with the answer after a reveal without one. `apps/web/src/client/components/recall-aid.tsx` shows it in review, `hint-picture-chin.tsx` adds it in the card form, `hint-editor.tsx` in review, and `/api/cards/<id>/hint-image` stores it.

## Reach

`/library/<deck id>`, **Add** › **New card**, the **Hint** chip, then **Add, drop or paste a picture** at the foot of the hint's box, or **Add a picture** on a phone. In review, `/review?deck=<deck id>`, and after a reveal **Card options** › **Add hint** or **Edit hint**, then **Add a picture**.

## Drive

[`hint-picture.mjs`](hint-picture.mjs), as `learner`: add a card to Lezione 12 whose hint is only a picture, chosen from a file; open its card page; set a hint picture on a due card of another deck with `PUT /api/cards/<id>/hint-image`; review Lezione 12 to the new card, peek, then reveal with Space; review the other deck to its card and reveal without a peek; open **Edit hint** there and replace the picture.

## End state

`GET /api/cards/<id>` returns the scene as `hintImage` with no description, `image` and `hint` null. The card page shows the scene under Hint and History reads **Hint picture set**. In review the peek control reads **Peek at your hint**, the scene appears only after it, and Easy is locked after the reveal. The other card's scene is hidden before the reveal and shown after it, with no **Show hint**, and replacing it from **Edit hint** leaves a hint picture with no description.

## Gotchas

- The recipe draws its pictures on a canvas, so it needs no fixture files.
- A tap on the card straight after the peek is ignored as the peek's own tap doubled; the recipe reveals with Space.
- After the persona reset some decks have nothing due; the recipe picks any other deck that has.
