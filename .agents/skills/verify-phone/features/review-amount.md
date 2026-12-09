# How much to review

The recall level and the Adapt to my memory switch on the You tab, which web Settings, the API and MCP change too. The levels and the forecast's rules are in [How a review works](../../../../docs/review.md#each-card-is-scheduled-at-the-learners-recall-level).

## Reach

The **You** tab, in the rows under the reminder: **How much to review** shows the chosen level and opens a sheet of the three levels, each with its reviews a day; **Adapt to my memory** is a switch with its state written under the rows.

## Drive

[`review-amount.yaml`](review-amount.yaml) opens the sheet, waits for the forecast, chooses Remember more, closes the sheet and turns Adapt to my memory off.

## End state

`/api/settings` answers `recallLevel: 0.95` and `tunedSchedule: false`, and the row reads **How much to review, Remember more**.

## Gotchas

- Each level's line is its average from `/api/review/forecast`, rounded; a level that rounds to 0 shows no line, and an account with nothing to review shows none at all. `env()` passes the Balanced line only when the persona has one.
- The sheet saves each tap at once and stays open, so the line under the levels changes to the new level.
- For the offline state, turn the Mac's network off before opening the sheet: the levels show no lines and the sheet says it couldn’t work out reviews a day.
