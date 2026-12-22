# Plan a break

A learner plans up to a few weeks away from learning. Days inside the break keep the streak without growing it, and no reminder is sent. One break is planned or running at a time. The rules are in [docs/review.md](../../../../docs/review.md) and `PUT`/`DELETE /api/break`.

## Reach

The streak dialog from Today's streak card or the streak count in the header: the **Plan a break** row (its name goes on with “Keep your streak while you’re away.”), then the month as a date picker.

## Drive

[`plan-a-break.mjs`](plan-a-break.mjs), as `streak` from Today: open the streak, choose **Plan a break**, press tomorrow and the fifth day from it, press **Plan break**, then **Cancel**.

## End state

After **Plan break**, the dialog shows **Break, <dates>** and `/api/stats/streak` lists one break. After **Cancel**, **Plan a break** is back and `breaks` is empty.

## Gotchas

- While picking, a chosen future day is named **<day>: on a break** and pressed; the others stay **<day>: not yet**, so the list of open days shrinks after the first press.
- Near the end of a month the recipe picks the last open day of the month rather than turning the page.
- A running break shows **End break** instead of **Cancel**; ending one keeps today covered.
