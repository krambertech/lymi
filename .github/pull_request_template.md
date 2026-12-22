<!-- Title: type(scope): imperative summary. Target 60 characters; maximum 72. Keep the whole body under 600 words; `pnpm pr:check <body file> "<title>"` counts them. Keep each section title's emoji and add no others, except ✅ and ⚠️ in the checks table. Open each section with its result; fold long evidence in <details> under a <summary> that names what is inside, with a blank line after </summary>. -->

## 📝 Summary

<!-- What changes for the learner or developer, in one or two plain sentences, then up to three bullets that each open with a bold phrase: at most 150 words. -->

## 🖼️ Screenshots

<!-- Required when rendered UI changes. For web product or shared CSS changes, publish an original verify step PNG with pnpm pr:media before pnpm pr:check. Show the most telling after image, beside its before image when the surface already existed, and fold the rest in a <details> whose summary names them, such as "3 more screenshots: deck menu at 375 px, night, empty deck". Cover only the affected viewport, theme and state. When UI code changed and nothing looks different, put "No visible change: <why>" here instead. Remove the section when the diff has no UI code. -->

Try it: <!-- preview path or screen, persona, steps to the changed state -->

## 📊 Instrumentation

<!-- Required, in two or three sentences: the question, the new or reused events and their producers, and the evidence that they fire correctly without private content or duplicates. For work that needs no event, state why. -->

## 🧪 Verification

<!-- Open with one bold sentence that gives the result, such as "**6 checks passed; 1 failed on `main` too.**" Then fold the checks table: one row per check that ran, ✅ when it passed or ⚠️ with the note, and "**fails on `main`**" on a regression test. Report a skipped check as its own row. Give the proof this kind of change needs under "Proof matches the change" in AGENTS.md and answer each item `pnpm reliability` prints. A product change names the features driven and the evidence folder; a phone change says whether it was driven on the Mac. Leave out passing checks CI already shows. -->

<details>
<summary>All checks</summary>

| | Check | Result |
| --- | --- | --- |
| ✅ | <!-- check --> | <!-- result and evidence --> |

</details>

Review: <!-- independent reviewer, rounds, verdict and open findings, or why none ran, in one line. Fold the findings of each round in a <details> under it. An independent reviewer adds the live verdict (PASS, PASS+NOTES or FAIL) against the head SHA. -->

<!-- Add "## ⚠️ Risks" or "## 📌 Follow-ups" only when material: one short paragraph or up to three bullets each. -->
