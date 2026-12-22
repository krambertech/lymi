---
name: verify
description: Prove a change to the web product works by driving the running app as a learner and keeping the evidence. Use before calling a product change done, when reviewing a pull request on its app preview, or when asked whether a feature works in the real app. Skip changes with no product effect; the phone app has its own verify-phone skill.
---

# Verify the web product

A change is verified when the feature it touches has been driven in a running product, by its ARIA names, and the stored state agrees with the screen. Typechecks, unit tests and green CI are not this proof, and neither is reading the code. [`local-dev`](../local-dev/SKILL.md) puts the product in a state; this skill runs a feature from the map against it and keeps what happened.

## Pick the features

[`features/`](features) has one entry per learner-facing feature: what it is, how a learner reaches it, how to drive it, the end state that proves it, and its gotchas. Drive every entry the diff can reach. When the diff touches a feature with no entry, write its entry and its `.mjs` recipe in the same pull request. Every product route needs an entry that names its path, such as `/library/<deck id>`, or a reason in `UNMAPPED_ROUTES` in [`check-agent-docs.mjs`](../../../scripts/check-agent-docs.mjs), and `pnpm check:agent-docs` fails on a route with neither.

| Feature | Entry |
| --- | --- |
| Sign in | [sign-in.md](features/sign-in.md) |
| Review | [review.md](features/review.md) |
| The day turns at the end of a review | [day-turns.md](features/day-turns.md) |
| First review | [first-review.md](features/first-review.md) |
| Reveal nudge | [reveal-nudge.md](features/reveal-nudge.md) |
| Hint | [hint.md](features/hint.md) |
| Hint picture | [hint-picture.md](features/hint-picture.md) |
| Furigana | [furigana.md](features/furigana.md) |
| Adaptive pronunciation | [adaptive-pronunciation.md](features/adaptive-pronunciation.md) |
| Add a card | [add-card.md](features/add-card.md) |
| Smart add | [smart-add.md](features/smart-add.md) |
| Library and the deck page | [deck-page.md](features/deck-page.md) |
| Select cards | [select-cards.md](features/select-cards.md) |
| Create a deck | [new-deck.md](features/new-deck.md) |
| Deck settings | [deck-settings.md](features/deck-settings.md) |
| Account name | [account-name.md](features/account-name.md) |
| Deck invitation | [deck-invitation.md](features/deck-invitation.md) |
| Learning email | [learning-email.md](features/learning-email.md) |
| Report a shared deck or card | [report-content.md](features/report-content.md) |
| Import from Anki | [import.md](features/import.md) |
| Import from Pleco | [import-pleco.md](features/import-pleco.md) |
| Import from Quizlet | [import-quizlet.md](features/import-quizlet.md) |
| Import recordings, pitch and translations | [import-recordings.md](features/import-recordings.md) |
| Import an HSK-shaped Chinese Anki deck | [import-chinese.md](features/import-chinese.md) |
| Offline writes | [offline-writes.md](features/offline-writes.md) |
| Offline grades | [offline-grades.md](features/offline-grades.md) |
| Apps in Settings and the assistants' pages | [apps.md](features/apps.md) |
| Readwise highlights | [readwise.md](features/readwise.md) |
| Yomitan through AnkiConnect | [yomitan.md](features/yomitan.md) |
| Japanese cards | [japanese.md](features/japanese.md) |
| Chinese cards | [chinese.md](features/chinese.md) |
| Cantonese cards | [cantonese.md](features/cantonese.md) |
| Korean cards | [korean.md](features/korean.md) |
| Filipino, Vietnamese, Georgian, Armenian and Tamil | [configured-languages.md](features/configured-languages.md) |
| Russian cards | [russian.md](features/russian.md) |
| Ukrainian cards | [ukrainian.md](features/ukrainian.md) |
| Tamil cards | [tamil.md](features/tamil.md) |
| Right-to-left cards: Arabic direction, mixed runs, inputs and isolated toasts | [right-to-left.md](features/right-to-left.md) |
| Example audio | [example-audio.md](features/example-audio.md) |
| Example translation | [example-translation.md](features/example-translation.md) |
| Rest day | [rest-day.md](features/rest-day.md) |
| Plan a break | [plan-a-break.md](features/plan-a-break.md) |
| Daily reminder | [reminders.md](features/reminders.md) |
| First run | [first-run.md](features/first-run.md) |
| First run for a Japanese beginner | [first-run-japanese.md](features/first-run-japanese.md) |
| First run for a Chinese beginner | [first-run-chinese.md](features/first-run-chinese.md) |
| First run for a Ukrainian beginner | [first-run-ukrainian.md](features/first-run-ukrainian.md) |
| First run for a Russian beginner | [first-run-russian.md](features/first-run-russian.md) |
| First run for a Polish beginner | [first-run-polish.md](features/first-run-polish.md) |
| Formulas and code on cards | [notation.md](features/notation.md) |
| AI services | [ai-services.md](features/ai-services.md) |
| Assistant offer | [assistant-offer.md](features/assistant-offer.md) |

## Launch

On the desktop app, start the `lymi` launch configuration with the Browser pane and use the port it reports. Anywhere else, such as a cloud session, run `node .agents/skills/verify/scripts/server.mjs start`: from a fresh clone after `pnpm install` it writes `apps/web/.dev.vars` from the example when there is none, migrates the local D1 (rebuilding it with `pnpm local db:fresh` when a migration fails), starts the product on 5241 or the next free port, and prints the origin once `/api/health` answers. The first page after a cold start waits while Vite bundles the dependencies, and each route compiles on its first visit; the runner allows the first page 90 seconds and every later action and assertion 15.

Each recipe signs in through `/api/dev/sign-in?as=<persona>&reset=1`, so it starts from the persona's own data whatever ran before. Personas are in [Become a persona](../../../docs/local-dev.md#become-a-persona).

## Doctor

```bash
node .agents/skills/verify/scripts/doctor.mjs --url http://localhost:5241 --persona learner
```

One read-only check that the instance is worth driving. `/api/health` must name `lymi-product` and serve the commit under test. A local server carries no version tag, so the doctor finds the process listening on the port and requires it to run from this worktree at `--sha`, which defaults to `HEAD`. A pull request's app preview carries no tag either: pass `--version` with the Worker version its app preview job uploaded for the head commit, and the doctor requires `/api/health` to report that version. `/api/dev/state` must report the expected persona; the runner calls the doctor with its own session after signing in and stops before driving when any check fails. Run alone, the doctor reads the persona only with `--session`, a Playwright storage state, and otherwise checks health and commit, which is enough to tell whether a failing recipe met the wrong server.

## Drive

```bash
node .agents/skills/verify/scripts/run.mjs review add-card --pr <n>
```

The runner opens Chromium at 1280 px with a pointer, or at 393 px with touch under `--phone`, with reduced motion. For each feature it signs in, runs the doctor, then the feature's recipe in `features/<feature>.mjs`, which drives by role and accessible name, never by CSS or test id. Add `--url` for another origin; a pull request's app preview also takes `--entry`, its preview link, which the runner opens first for the preview cookie, and `--version`. A recipe's `step(action, run)` takes one learner action and its check; write a new one the same way and keep each step to what a learner does.

A diff that touches `transition`, `animate`, `motion/` or a view transition also needs a run with `--motion`, which keeps full motion and records `motion.webm`; reduced motion cannot show a jump or a flash. Watch the recording.

## Evidence

Each step saves a screenshot, an ARIA snapshot of the open dialog or `main` and a second read of stored state. The state file pairs the recipe’s API results with `/api/dev/state`, or with the session check when signed out. `verdict.md` lists the doctor’s checks, the files saved and any errors. Missing evidence, failed assertions, uncaught exceptions, unexpected console errors and unexpected 5xx responses fail the run. A recipe that simulates a failed request uses `failRequest(route, failure)` to record the exact abort or response separately. On local servers and app previews, the runner recognizes the missing reminder configuration and the Example audio recipe’s missing speech provider by their exact 503 responses. A TIMEOUT means Playwright waited out its limit. Rerun that feature alone to rule out load from another session.

After each step the runner measures what is on screen: controls in one row whose heights or centres are 1 to 6 px apart, an icon more than 1 px off its text's first line, a control wider than its parent, a heading larger than the h1, and content that moved without input. Findings go under Geometry in `verdict.md` with their sizes and a 3x crop, and make the result PASS+NOTES. A measurement error fails the run. A layout finding alone leaves it at PASS+NOTES. Open each crop, fix what your diff caused and report the rest as findings about `main`.

A passing run that starts and ends on the same clean commit writes `manifest.json` with that commit and the Git hash of each step PNG. A dirty checkout still gives local feedback. [Upload an original step PNG](../open-pr/references/screenshots.md#upload) from a clean run for web UI proof.

Evidence goes to `/mnt/project-files/evidence/pr-<n>/<feature>-<where>[-phone][-motion]-<sha>-<run>/` when the project folder exists, else to the temp directory, so it outlives the worktree and the server. Name the folder in the pull request's Verification section and attach the screenshots a reviewer needs; [Proof matches the change](../../../AGENTS.md#before-you-push) says when a run is the proof and what else it needs. Persona data is local and seeded, so the files carry no private content; never drive a real account to produce them.

## Cleanup

The runner closes the browser it opened and prints a hand-over for each feature: a sign-in link to where the run ended, one to its start, and the steps between. **Give that hand-over whenever you ask someone to look, and leave the server up and that persona alone until they have answered.** Otherwise stop it with `node .agents/skills/verify/scripts/server.mjs stop`, which ends only the process group `start` recorded; a server another worktree or the launch configuration started stays up. Keep the evidence. A failing step is a finding to report or fix, never a reason to delete its files.

## Answer feedback

When someone has looked and listed what is wrong, drive the same feature again and answer point by point, in their order: fixed or not, with a crop of the same screen, state and width recaptured from the new build. A point without its crop is not fixed. Give a point you decline its reason, and end with the hand-over again.

## Review a pull request

An independent reviewer gives every product pull request a live verdict before it merges. Green CI is not a verdict, and neither is a run by the author.

1. Pick the map entries for every feature the diff can reach. A pull request that changes no product behavior gets no live verdict and says so.
2. Read the head commit's app preview from its CI run: the **app preview** job logs the preview link (`APP_PREVIEW_ENTRY_URL`, also the `app-preview` deployment's link) and the Worker version (`PREVIEW_VERSION_ID`). A job from an older commit is the wrong build; wait for the head's.
3. Drive them on the preview, `run.mjs <features> --url <preview origin> --entry <preview link> --version <id> --sha <head> --pr <n>`, and on `main` in a local worktree with `server.mjs start`, so a failure the pull request did not cause shows up on both.
4. Post the verdict on the pull request against the head SHA: **PASS** when every step passed on the preview with no unexpected console error or 5xx, **PASS+NOTES** when it passed but the run surfaced something worth a look, such as a geometry note `main` does not have or another difference from `main`, and **FAIL** when the preview run failed and `main` passed. A step that fails on both is a finding about `main`, reported separately. Name the features, the evidence folder and, for anything but PASS, the failing step and its error.

A push that changes the patch voids the verdict; a merge of `main` that leaves the diff the same keeps it. The preview link carries a key: the runner drops query strings from every URL it writes, except that the hand-over keeps the product's own, such as `?card=`, without the key. Nothing else should paste the link into a comment. A cloud session needs network access to `workers.dev` to reach a preview. The preview's personas are reset by each run, so never drive a preview while someone is trying it by hand. Phone pull requests get a run on the Mac or a verdict saying they were not driven.
