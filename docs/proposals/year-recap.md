---
status: exploration
date: 2026-12-06
decision: none; a dev-only prototype runs at /design/recap on real data
---

# Lymi Remembered, a year recap

Once a year, a learner gets a full-screen story of their year in Lymi: what they added, how often they reviewed, what they now know, and a card they can share. The goal is a reason to come back and a picture worth posting, without a quiz or a grade. It should be easy to remove after the season.

Not decided: whether to ship it this year, when it opens, how learners reach it, the notification and email copy, the share image, and Ukrainian and Russian wording.

## The prototype

`/design/recap` (development only, English only like the other design pages) plays the story for the signed-in learner from `GET /api/dev/recap?year=&tz=`, which exists only where dev tools are on. `?year=` picks another year. The concept rounds, with options side by side, are on a [private page](https://claude.ai/artifact/5e25878b-9054-421b-a8b0-39692c78ae69).

The story is a 390 pt phone frame on a laptop and the full screen on a phone. Each slide runs 7 seconds; tap the right two thirds for next and the left third for back, hold to pause, and use the arrow keys, Space and Escape on a keyboard. The lantern stays in one place at the top across slides, and sparks rise only from its flame when a number lands.

| Slide | Shows | Shown when |
| --- | --- | --- |
| Intro | Lymi Remembered, your year | Always |
| First card | The year's first card added | A card added |
| Cards added | Total, split by who wrote them or by deck | More than one |
| Reviews | Total and month bars, busiest month lit | Always |
| Grades | Cards remembered and the Forgot, Hard, Good, Easy split | 20 reviews |
| Learned | Known, Learning and New as three cards | A Known card |
| Days | Days studied, one row of days per month | 2 days |
| Learner type | Night Owl, Early Bird and others from the peak hour | 5 days |
| Longest streak | A wall-calendar sheet; the run lights | A run of 2 days |
| Stubborn card | The card forgotten most, and whether it is Known now | Forgotten 3 times |
| Busiest day | That day's count against its month | 2 days |
| Deck of the year | Top deck and the top three by reviews | 2 decks |
| Share | A summary card with Share and Back to Today | Always |

Counts leave out imported reviews and undone reviews, and days and hours fall in the learner's review time zone. The streak reuses the streak's own rules, so a rest day bridges a run.

## Decided in the concept rounds

- The name is Lymi Remembered. Other names were rejected.
- The look is the night room with the lantern's light; no other glow or sparkles.
- No quizzes.
- Reviews and grades are two slides; one slide with both was too busy.
- The streak keeps the month grid, drawn as a minimal wall calendar. A page-a-day block was rejected.
- Numbers use proportional digits; tabular digits left wide gaps.

## Removing it

Everything sits in `apps/web/src/client/recap/`, `routes/design_.recap.tsx`, `services/recap.ts` with its test, `packages/core/src/responses/recap.ts` with its test, `longestStreakRun` in `packages/core/src/streak.ts`, the `/recap` route in `routes/dev.ts`, `devApi.recap`, and the `/design/recap` line in `scripts/check-agent-docs.mjs`. Deleting those, the export line in `responses/index.ts` and the `export` on `collection` in `stats.ts` removes it.

## If it ships

- A real endpoint under the learner's own API, cached per learner and year, since the heavy test learner takes about 1.5 seconds.
- Known, Learning and New, and the stubborn card's stage, are today's counts, not the year's end; a past year needs them as of 31 December.
- Days and the streak use the zone each day was recorded in, while totals and hours use today's zone; a learner who moved can see the two disagree near New Year.
- One state for slide, pause and hold, and an offline read that shows an error with a retry instead of waiting.
- An entry point on Today for December and early January, a push notification and an email, each opened once.
- Events: recap opened (from Today, push or email), reached the share slide, and shared. Add them to [the analytics catalogue](../analytics.md) with the build.
- The same story on the phone app.
- Copy in Ukrainian and Russian.
