---
status: accepted
date: 2026-11-17
decision: fit FSRS weights per learner on the server and adopt them only when they predict better, then offer three recall levels with a load preview; free
---

# A scheduler tuned to the learner

Every learner gets the same FSRS-6 weights and the same 90% recall level from [`fsrs.ts`](../../packages/core/src/fsrs.ts). A learner who forgets faster than the defaults assume gets intervals that are too long, and nobody can trade reviews for recall. This proposal fits the weights to each learner's own grades, then lets them pick one of three recall levels. [The shaping page](https://claude.ai/artifact/PgJwZQSbK7gY6ho1LZXqpi) has the research, option mockups and a cost calculator. Kateryna settled its four open questions on 7 December 2026; they are recorded under Decision.

**Recall level** is the chance of recalling a card when it comes up, which FSRS calls desired retention. It needs its own term because [CONTEXT.md](../../CONTEXT.md) lists "target" as a word to avoid for the daily goal.

## Evidence

**How Lymi schedules (17 November 2026).** Only the server runs FSRS: `schedule()` on each accepted grade and `preview()` for the grade buttons, both in `apps/web/src/server/services/review.ts`. The `reviews` table keeps `rating`, `reviewed_at`, `elapsed_days` and `aid` for every grade, which is all a fit needs. A shared deck already gives each member their own `card_states` ([ADR 0011](../adr/0011-a-shared-deck-is-one-deck-with-many-learners.md)). Imports with a review log are Anki (four grades) and Mochi (pass or fail); Noji, Pleco and Quizlet bring none ([importing](importing-from-other-apps.md)).

**What a fit buys.** In srs-benchmark (about 10,000 Anki users, January 2026), FSRS-6 fitted per user cut calibration error from 0.092 to 0.065 and log loss from 0.366 to 0.346 against default weights. One fit per user beat one fit per deck (0.3554).

**What a fit costs.** fsrs-rs compiled to WASM (fsrs-browser 6.6.0) fitted 5,000 synthetic reviews in 67 ms of CPU and 100,000 in 2.5 s on a laptop, and recovered the weights the synthetic learner was built with. At list prices one fit costs about €0.00004 with VAT even when nothing falls inside the Workers plan's allowance; workflow steps are most of that.

**Fitting inside the Worker (spike, 7 December 2026).** fsrs-browser 6.6.0 fits FSRS-6 inside the product Worker's production build under local workerd. A Worker has no `Worker` constructor, so the package's thread pool cannot start, but `computeParameters` runs on the request's own thread without it. For a synthetic learner, 100,000 reviews took about 0.5 s on a laptop with 12 MiB of WebAssembly memory and about 25 MiB of JavaScript heap, most of it the reviews themselves; 5,000 took 30 ms and 1.7 MiB. Both fits beat the default weights on the newest 20% of grades, and the larger one recovered the weights the learner was built with. `ts-fsrs` 5.4.2 keeps the 21 weights exactly and within its bounds, and reaches the same stability as fsrs-rs for the same history to within one part in a million. The package adds 135 KB gzipped to the Worker's 2.06 MB upload. `@open-spaced-repetition/binding`'s single-thread WASI build also fits, faster, but its module reserves 61 MiB before any data, and at 100,000 reviews it held 110 MiB of WebAssembly memory and 265 MiB of heap, past a Worker's 128 MB. A plain WebAssembly build of fsrs-rs was not needed. Not yet checked: whether Cloudflare's servers allow the shared WebAssembly memory fsrs-browser asks for, which local workerd does; the fit Workflow's preview deployment answers that. The proof is on the branch `kateryna/do-not-merge-fsrs-wasm-worker`.

**What a recall level costs.** A simulated year of 10 new cards a day gives 74 reviews a day at 80%, 107 at 90% and 152 at 95%, with 89%, 95% and 97% of all cards recallable at the end. Above 90% each point costs more reviews; below 85% the savings shrink.

**Other apps (checked 17 November 2026).** Anki and RemNote fit weights; Anki keeps the old ones when a new fit is not better. Anki and Mochi expose retention. On the Anki forum, raising retention from 90% to 95% with rescheduling turned one learner's 150 daily reviews into 4,000.

## Decision

- **Per learner, on the server.** One fit covers all of a learner's decks. Each member of a shared deck is fitted from their own grades. The fit runs in a Cloudflare Workflow step, one learner per step. The phone cannot fit on the device because Hermes has no WebAssembly.
- **FSRS-6.** The fit matches the 21 weights `ts-fsrs` 5.4.2 schedules with. FSRS-7 is a separate change.
- **What it reads.** Each card's grades in order, without undone grades (a `review_undos` row), since an undo and its regrade would otherwise count as two reviews. A hinted grade stays in the card's history, because it reset the interval, but is never a prediction target: a hint is not unaided recall.
- **When it runs.** The 15-minute cron queues a learner after an import that brought a log, once they have 64 unaided targets (fsrs-rs fits all weights from 64), then at most monthly or when their review count doubles.
- **Adopt only a better fit.** The fit trains on the older 80% of targets and scores the new and current weights on the newest 20%, which it has not seen. When the new weights score better, it refits on everything and adopts that. Weights are clipped to FSRS bounds.
- **Due dates never move in bulk.** A new fit or a new recall level changes a card's interval only at its next grade. Bulk rescheduling is the step that buried the Anki learner above.
- **Retrievability moves at once.** The decay is one of the fitted weights, so an adopted fit changes every card's retrievability immediately. The draw order ([ADR 0019](../adr/0019-the-review-queue-is-a-deterministic-weighted-draw.md)), Insights, the `review_graded` band and the load preview all read retrievability with the learner's current weights, so a new fit reorders the queue the same day.
- **Three recall levels.** Confirmed 7 December 2026. "How much to review" offers Fewer reviews (85%), Balanced (90%, the default) and Remember more (95%). Beside them, a preview runs the learner's own cards, weights and recent pace of new cards forward 30 days and shows reviews a day against the daily goal. A higher level shows up as cards waiting at the end of a day, because the goal counts attempts and Lymi never pulls cards forward ([review.md](../review.md)).
- **In Settings, not the streak modal.** The choice sits in a Review group in Settings, decided 7 December 2026. The daily goal stays alone in the streak modal.
- **Tuning is silent.** Lymi says nothing when it adopts a fit: no Insights line, toast or notification, decided 7 December 2026. Due dates never jump, so there is nothing sudden to explain, and `schedule_fitted` is how the team sees fits.
- **Anki's own weights are a candidate.** When an imported collection's deck config carries FSRS weights, they are scored with the same holdout as a fit and adopted only if they beat the current ones, decided 7 December 2026. Anki keeps weights per preset and older collections hold 19 FSRS-5 weights, so a copy is never trusted as it is. Without them, the fit runs on the imported log.
- **Way back.** "Use the standard schedule" returns to default weights and 90%.
- **Learner data.** Weights and recall level go into export and leave with the account.
- **Free.** Scheduling stays on the free plan. A paywall would save a fraction of a cent per learner, and [the payments proposal](premium-subscription-and-payments.md) keeps review free.
- **Exam dates.** The exam-date shaping may raise one deck's recall level near a test. That layer sits on top of this one and is owned there.

Anki-style controls (a retention slider, an Optimize button, the 21 weights) are rejected: the forum confusions come from them, and [PRODUCT.md](../../PRODUCT.md) avoids excessive settings. Weights or levels per deck wait, because the benchmark found per-deck fits worse and exam decks get their own layer.

## Instrumentation

| Question | Event |
| --- | --- |
| Does a tuned schedule predict recall better? | `review_graded` gains `scheduler` (`default`, `tuned`) and a retrievability band; compare expected and actual recall on review-state cards. |
| Do fits run, and do they help? | New server event `schedule_fitted`: `outcome` (`adopted`, `kept`, `too_little_history`, `failed`), `trigger` (`import`, `monthly`, `doubled`), a review-count bucket, the rounded change in score. |
| Do learners pick a level, and does it change return? | New server event `recall_level_set`: `value`, `is_change`; the level as a person property for the retention charts. |

Each goes into [analytics.md](../analytics.md) with its slice.

## Delivery

1. **Measure.** Add `scheduler` and the retrievability band to `review_graded`, so the gap between default weights and real recall is known before anything changes.
2. **Quiet tuning.** First a spike: run an fsrs-rs WASM build in a Worker. fsrs-browser uses threads and shared memory, which Workers may refuse; `@open-spaced-repetition/binding` has a single-thread WASI build that is still beta; building fsrs-rs 7 for plain WASM is the fallback. Then the fit Workflow, per-learner weights in D1, Anki's weights as a candidate on import, `schedule_fitted`, export and deletion. Done when a learner with an Anki import is fitted within an hour of it and the next grade uses the new weights. Built in December 2026: `FitWorkflow` fits with fsrs-browser 6.6.0, whose shared WebAssembly memory Cloudflare accepted on the pull request's preview (a learner with 1,558 reviews fitted and adopted in one Workflow step), weights live in `learner_schedulers`, and the `tunedSchedule` setting turns tuning off. A fit reads each card state's grades apart, because each review mode is its own memory, and the first fit counts as `doubled`, from no reviews to 64. Insights reads no retrievability yet, so only the draw, the grade buttons and `review_graded` use the weights.
3. **Recall levels.** The Review group in Settings with the choice, its preview and `recall_level_set` on the web, then the phone in a linked issue. Update [review.md](../review.md), CONTEXT.md and the public scheduling page in the same change.

## Decided questions

Settled by Kateryna on 7 December 2026:

1. Three levels at 85%, 90% and 95%, as leaned.
2. The choice lives in a Review group in Settings, not the streak modal the proposal leaned towards.
3. Lymi says nothing when it tunes, not even the Insights line the proposal leaned towards.
4. Anki's fitted weights are read on import as a candidate and scored with the holdout before adoption, a step beyond the lean.
