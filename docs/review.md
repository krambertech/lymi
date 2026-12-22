# How a review works

The rules of the daily goal, the streak, the draw, the end of a review and the recall level. They apply on the web, the phone and through the API alike. The words are defined in [CONTEXT.md](../CONTEXT.md); how the streak looks is in [the streak's design](design/streak.md), and the flame is in [the brand rules](design/system/brand.md#flame).

## The daily goal and the streak are one mechanic

The learner chooses how many recall attempts they want to complete per learner-local day. Reaching that number satisfies the day's streak goal; if fewer reviews are available than the goal, finishing all of them also satisfies it. Lymi does not pull future cards forward.

A new account starts on 25 attempts from its first visit to Today; the phone's Welcome still offers the choice, and skipping it leaves 25. An account from before either keeps 50 until the learner chooses. The same control later lives in the streak modal, with quick choices of 10, 25, 50, and 100 plus a custom whole number from 1 to 200. The saved choice applies on later days; Today and Settings do not introduce separate goal editors.

Every accepted, non-undone grade counts exactly once toward the daily goal, including Forgot and every later attempt at the same card. The goal counts recall attempts, not distinct cards or correct answers, so forgetting never increases the required work. Reviews already completed that day count toward the total, and Undo removes the undone attempt.

## A short day is a rest day once a week

The streak counts consecutive learner-local days whose goal was satisfied. A day that ends without satisfying the goal becomes a rest day when the current run has had no other rest day in the six days before it: the run carries on through it without growing. Any other short day resets the current streak to zero, while the learner's review history remains intact.

Lymi works out rest days each time it reads the history, so they apply to all of it. A miss from before the run began doesn't count, and nothing counts rest days down or warns about them. When zero cards are eligible, opening Lymi and letting it confirm that nothing is due protects the current streak without increasing it; not opening still makes the day missed.

## A planned break keeps the streak

A learner can plan one break ahead, from today or a later day to an end day, at most 30 days in all, both ends included. Only one break is planned or running at a time, and there is no yearly allowance. A day inside the break keeps the run without adding to it, like a nothing-due day; a day inside it whose goal is met still adds, as any day does. A break day is never a rest day and leaves the week's rest day unused. Past breaks are kept, because the streak is worked out from the whole history each time it is read.

The learner can change the dates of a planned break, or the end of a running one; a running break keeps its start and cannot end before today. Ending a break that has not started cancels it. Ending a running break makes today its last day, so ending it never costs that night's streak. Assistants and API keys read breaks in the streak but cannot plan, change or end one. Lymi does not stop time: cards keep their schedule through a break and are due when the learner returns. `summariseStreak` in `packages/core/src/streak.ts` holds the rule, and `services/breaks.ts` the dates. Planning a break is on the web for now; the phone shows the streak a break kept but does not yet keep its own scheduled reminders quiet through one.

## One reminder a day follows how the day went

Each device with a reminder gets at most one notification a day, at the learner's time, and the message depends on the day. The choice is `reminderFor` in `packages/core/src/reminders.ts`, shared by web push and the phone.

| The day | Message |
| --- | --- |
| Not started, cards ready | “10 cards are ready” |
| Started, short of the goal | “6 cards to today’s goal”, “Finish if you have a moment.” The number is what is left of the goal, or the cards left if fewer. |
| The morning after a rest day, not started | “Yesterday was a rest day”, “Your streak carried on. 12 cards are ready.” |
| The day after a first review, not started | “Your next cards are ready”, “10 cards for today.” Only new cards and cards still being learned can be due then, so it never says their words came back. |
| Goal met, cards ran out, nothing to review, or a day inside a break | Silence. |

A started day counts toward the goal even after a rest day, because the learner has already seen Today say so. A streak that ended gets no mention, and nothing warns in advance. After 7 days without opening Lymi, reminders stop until the learner returns: web push counts an opening on any client, and the phone schedules only a week past its own last opening. Web push also counts the last day of a break as an opening, so the morning after a long break still gets its reminder. No notification carries card text, and none states minutes, because Lymi has no reliable measure of a learner's own pace, least of all before their second review.

The phone schedules a week ahead on the device, so it chooses each message when it schedules, reading the days ahead as days the learner stays away, and plans again on launch, after a grade and on returning to the front. A grade made on another device reaches the phone's plan only at its next launch, so until then it can still say what it planned.

## The day follows the learner's timezone

The learner-local day initially uses the current device timezone without asking during setup. While the timezone remains automatic, the most recently foregrounded device may update it when its timezone changes during travel; a background device cannot overwrite that choice. A timezone chosen explicitly in Settings becomes a manual override and is not changed automatically until the learner returns it to automatic. Timezone changes affect current and future day boundaries without rewriting completed review history.

Every open client turns the day at the learner's midnight on any screen, or on returning to the front after it: it refetches the decks, rounds, streak, draw and Insights, the same set an offline grade or write refreshes when it lands (`packages/client/src/sync.ts`). Only a client in front asks the server to settle the new day, because a background tab is not an opening.

## The next card is recomputed, never stored

Lymi recomputes the next card from the cards, today's reviews, and the date. The same synced state gives the same next card after a reload, offline, on another device, or in another scope. A grade from another device can change the next card, and an offline grade that arrives after a later grade of the same card does not count. The rules are in [ADR 0019](adr/0019-the-review-queue-is-a-deterministic-weighted-draw.md).

Cards are drawn with weighted randomness rather than a strict order, so capture or edit order does not become a memorisation cue and a large deck cannot hide new material. When both reviews and new cards are available, one attempt in five is a new card. If either runs out, the other fills the goal. The draw favours reviews you still know, recently added cards, and cards the learner marked important, but anything eligible can appear. An important card is four times as likely to come up, as a review and as a new card, and its schedule is unchanged ([the proposal](proposals/important-cards.md)). Every fourth new card is the oldest not yet started, so a large deck keeps moving. These proportions are internal rules, not settings or quotas.

## The schedule tunes itself to the learner

Every learner starts on FSRS-6's default weights. Once they have 64 unaided grades of a card at least a day after its previous one, a server Workflow fits weights to their own grades and adopts them only when they predict the newest fifth of those grades better than the weights in use; an Anki import's FSRS weights are scored the same way ([the proposal](proposals/scheduler-tuned-to-the-learner.md)). A hinted grade stays in a card's history but is never predicted, and an undone grade is left out. Fits run after an import with a review log, when a learner's grade count doubles, and at most monthly otherwise, and Lymi says nothing when one is adopted. If a fit stalls for over six hours, another run can take its place. Only the run that still owns the job can save a result or release the job.

Adopted weights schedule the next grade of each card and set every card's retrievability at once, so the draw, the grade buttons and `review_graded` read them, but no due date moves until its card is graded. Each review mode of a card is its own memory, so a fit reads each card state's grades apart. The learner's `tunedSchedule` setting, on by default and shown as Adapt to my memory in web Settings and on the phone's You tab, turns this off: off schedules with the default weights and stops fitting, and on again uses the last adopted weights. Tuning changes how fast the learner forgets, not the chance aimed for: adopted weights schedule at the learner's recall level, below.

## A forgotten card comes back the same day

A forgotten card returns in the same direction once that day, after about 20 other attempts ([ADR 0031](adr/0031-a-forgotten-card-returns-once-after-a-while.md)); when the draw runs out first, it waits in Review forgotten. Hard on a card still being learned waits until tomorrow too; only Forgot owes a return today. A card left in learning from an earlier day returns early in the next review. Once one direction of a card is reviewed, the other waits until tomorrow, because the answer would give it away. A card starts one direction at a time in its deck's order, which begins with production by default.

## A review runs to its end and stops once at the goal

A review runs until what it was opened for is empty: the whole day from the Review button, one deck, one section of a deck, one series, or a round. Only the day's draw stops, once, at the goal when it began below it, and Continue carries on from there to the end of the day. Crossing the goal in a deck, a section, a series or a round shows in the flame and never stops it. The header counts the goal while the day's draw is heading for it, and the leg's own cards otherwise. The rules are in [ADR 0021](adr/0021-a-review-runs-to-its-end-and-stops-once-at-the-goal.md).

Every ending is the same completion screen, whether the leg reached the goal, ran out, or the learner pressed X after grading: it shows today's total rolling up from the last screen, embers for what was added, and the streak ticking when the day just turned. On the web, **Done** is always the last and primary action. **Continue** is secondary and, where known, states how many reviews reach the goal or how many cards remain. The phone also keeps Done as its primary completion action. **Nothing left in** a deck leaves the day open while other decks have cards; **You're done for today** means every deck ran out, and the day counts. **Review forgotten** is offered at any end with forgotten cards. Continuing is optional and cannot make a completed streak goal incomplete.

When zero cards are due, the empty state protects but does not increase the streak and offers **Add cards**; adding alone does not count toward the review goal. Running out of cards while offline or after a failed refresh is not evidence that all useful reviews are finished.

## Today offers three rounds beside the day's draw

**New cards** starts unseen cards in the order the draw introduces them. **Forgotten today** is the same set as Review forgotten. **Often forgotten** holds slipping cards: the first grade of the day was Forgot on at least 3 of the last 5 days the card was reviewed, before today ([ADR 0024](adr/0024-returns-widen-and-an-often-forgotten-card-returns-once.md)). A slipping card comes whether or not it is due and is graded like any review, so its schedule moves and the attempt counts toward the goal. Each card comes once per round, and a card already reviewed today waits for tomorrow.

## Each card is scheduled at the learner's recall level

Every grade schedules the card's next review for the learner's recall level: 85%, 90% (the default) or 95% chance of recalling it then ([CONTEXT.md](../CONTEXT.md), [the proposal](proposals/scheduler-tuned-to-the-learner.md)). The four dates the grade buttons preview use the same level, so a preview and the grade after it agree. A new level changes nothing at once: each card keeps its due date and moves to the new level at its next grade, because rescheduling every card in bulk can bury a learner in reviews. The level is one setting across every deck, chosen under How much to review in web Settings or on the phone's You tab, where the choice opens in a sheet, or set with `PATCH /api/settings` or MCP `update_settings`; 90% is the standard schedule. Both show each level's average reviews a day from the forecast below, and for the chosen level how many of the next 30 days go past the daily goal.

A higher level brings cards back sooner, so the same cards ask for more reviews a day. Lymi never pulls cards forward, so a level that asks for more than the daily goal shows up as cards still waiting at the end of the day.

`GET /api/review/forecast` estimates that load before the learner chooses. It runs the learner's own started cards from their due dates, and their pace of new cards over the last 14 days while unseen cards last, forward 30 days at each level, and returns the expected reviews on each day beside the daily goal. Cards waiting in a locked section, archived cards and decks are left out, and anything overdue counts into today. A card that comes up is recalled with the chance FSRS gives it on that day, under the learner's adopted weights when tuning is on; a recalled card is graded Hard, Good or Easy in the shares FSRS's simulator assumes (22%, 63%, 14%), and a new card's first grade is Forgot, Hard, Good or Easy in 24%, 9%, 50% and 17%. As in the draw, a forgotten card comes back once that day, anything else due the same day waits until tomorrow, a card is asked in one direction a day, and a card already reviewed today waits until tomorrow unless it still owes its return. The result is an expected value with no randomness, so the same cards give the same forecast. Today counts only what is still to come, not attempts already made, and a card that comes back the same day is counted as recalled then, because FSRS gives a card seen minutes ago full recall. `forecastReviews` in `packages/core/src/forecast.ts` holds the model and rounds stability and difficulty a little so that equal states are worked out once, which keeps 20,000 cards at three levels inside one request.
