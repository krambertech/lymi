---
status: exploration
date: 2026-12-06
decision: none; a dev-only prototype runs at /design/recap on real data
---

# Lymi Remembered, a year recap

Once a year, a learner gets a full-screen story of their year in Lymi: what they added, how often they reviewed, what they now know, and a card they can share. The goal is a reason to come back and a picture worth posting, without a quiz or a grade. It should be easy to remove after the season.

Not decided: whether to ship it this year, when it opens, which Today entry to keep, the notification and email copy, the share image, and Ukrainian and Russian wording.

## The prototype

`/design/recap` (development only, English only like the other design pages) plays the story for the signed-in learner from `GET /api/dev/recap?year=&tz=`, which exists only where dev tools are on. `?year=` picks another year. The concept rounds, with options side by side, are on a [private page](https://claude.ai/artifact/5e25878b-9054-421b-a8b0-39692c78ae69).

The story is a 390 pt phone frame on a laptop and the full screen on a phone. Each slide runs 8 seconds, and every slide but the last has a Next button; tap the right two thirds for next and the left third for back, hold to pause, and use the arrow keys, Space and Escape on a keyboard. The lantern stays in one place at the top across slides, its light fills the room as on the review end, and sparks rise only from its flame when a number lands.

The slides are built from the product's own parts: `Button` and `IconButton`, list plates with `GradeMark` and `StateIcon`, the `StreakCalendar` from the streak sheet, a card plate with the deck `Chip`, `RoomLight` and `LanternLight`. No gradients, pill buttons or chart styles of their own.

| Slide | Shows | Shown when |
| --- | --- | --- |
| Intro | Lymi Remembered, your year | Always |
| First card | The year's first card added | A card added |
| Cards added | Total, split by who wrote them (wrote, assistant, imported, other) or by deck | More than one |
| Reviews | Total and month bars, busiest month lit | Always |
| Grades | Cards remembered and the Forgot, Hard, Good, Easy split | 20 reviews |
| Learned | Known, Learning and New as a list with the state marks | A Known card |
| Days | Days studied, one bar per month from the learner's first month | 2 days |
| Learner type | Night Owl, Early Bird and others from the peak hour | 5 days |
| Longest streak | The streak calendar on the run's last month, run and rest days marked | A run of 2 days |
| Stubborn card | The card forgotten most, and whether it is Known now | Forgotten 3 times |
| Busiest day | The date and its count | 2 days |
| Deck of the year | Top deck and the top three by reviews | 2 decks |
| Share | A summary card with Share your year and Done | Always |

### Where Today offers it

The design page has a "How Today offers it" panel on a laptop that picks one of two entries and opens Today with it. It sets `lymi-dev-recap-entry` in local storage, so a phone can set it in the console. Both link to `/design/recap` and show only in development.

- **Banner above Today**: a quiet row above the Review card, like the rest-day banner, with the lantern, "Your 2026, remembered", Open and a dismiss cross.
- **Card under Review**: a lit plate under the Review and streak cards with "See your year".

Counts leave out imported reviews and undone reviews, and days and hours fall in the learner's review time zone. The streak reuses the streak's own rules, so a rest day bridges a run.

## Decided in the concept rounds

- The name is Lymi Remembered. Other names were rejected.
- The look is the night room with the lantern's light; no other glow or sparkles.
- No quizzes.
- Reviews and grades are two slides; one slide with both was too busy.
- The streak keeps the month grid, drawn as a minimal wall calendar. A page-a-day block was rejected.
- Numbers use proportional digits; tabular digits left wide gaps.
- The first build's own look (gradient wash, pill buttons, custom charts) was rejected; the story uses the product's components and tokens.

## Removing it

Everything sits in `apps/web/src/client/recap/`, the two `Recap` lines and the `useRecapEntry` import in `views/today-view.tsx`, `RECAP_ENTRY_KEY` in `lib/storage-keys.ts`, `routes/design_.recap.tsx`, `services/recap.ts` with its test, `packages/core/src/responses/recap.ts` with its test, `longestStreakRun` in `packages/core/src/streak.ts`, the `/recap` route in `routes/dev.ts`, `devApi.recap`, and the `/design/recap` line in `scripts/check-agent-docs.mjs`. Deleting those, the export line in `responses/index.ts` and the `export` on `collection` in `stats.ts` removes it.

## If it ships

- A real endpoint under the learner's own API, cached per learner and year, since the heavy test learner takes about 1.5 seconds.
- Known, Learning and New, and the stubborn card's stage, are today's counts, not the year's end; a past year needs them as of 31 December.
- Days and the streak use the zone each day was recorded in, while totals and hours use today's zone; a learner who moved can see the two disagree near New Year.
- One state for slide, pause and hold, and an offline read that shows an error with a retry instead of waiting.
- The chosen Today entry for December and early January, dismissed for good once opened or closed, plus a push notification and an email.
- Events: recap opened (from Today, push or email), reached the share slide, and shared. Add them to [the analytics catalogue](../analytics.md) with the build.
- The same story on the phone app.
- Copy in Ukrainian and Russian.
