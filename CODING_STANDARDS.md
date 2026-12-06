# Coding standards

These rules apply to every app and package; a rule for one app lives in that app's guide. Lint rules (`lymi/*` in `.oxlintrc.json`) and `pnpm check` hold the mechanical rules, and each failure says what to do instead; this page keeps only what no check can hold.

## Put code where it is shared

`packages/core` holds shared schema, validation and scheduling; `packages/client` holds API calls, queries, outboxes and the review draw; `packages/design` holds tokens, brand geometry and motion. TanStack Query owns reads and caches, so offline reviews and every screen share one data path.

## Take types from the schema

API payloads come from the Zod schemas in `packages/core/src/types.ts`; parse with the schema and infer its type.

## Give a flow one state

A flow with steps or phases holds one value: a union tagged by `status` or `kind`, whose members carry only the fields that state has. Its moves live in one pure reducer with a declared return type and no `default`, so a new state or event fails to compile until the reducer handles it; an event the current state does not allow returns the state unchanged. Unit-test the reducer and keep the hook or store to wiring effects. `packages/client/src/review-flow` and `uploadReducer` in `packages/client/src/imports.ts` are the models.

Async work that something newer can replace checks that it still owns the state before it writes. On the server, a status moves through `moveState` in `apps/web/src/server/state-moves.ts`; an update that moves any other state names the state it leaves in its `WHERE`.

## Say when a write fails

A mutation that fails shows the app's standard toast unless it declares otherwise (`lymi/failed-write-said` names the options). An inline failure still gets the toast once its component has gone or `reset()` has run, so a sheet resets its mutation as it closes.

## Play sound through one owner

Audio plays through `useClip()`. The Estonian lessons keep `lib/learn/player.ts`, because iOS lets a sequence of clips play only on one element that a tap has started.

## Localize whole sentences

English is the source message: `<Trans>` in JSX, `t` from `useLingui()` for attributes and handlers, `msg` for module constants, and `<Plural>` or `plural` for counts. Localize each complete sentence; never build one from fragments or a ternary on `=== 1`, because Ukrainian and Russian need their own word order and three plural forms. Format dates and numbers with `i18n.date()`, `i18n.number()` or `Intl` with `i18n.locale`.

## Write for D1 and Workers, not Node

A multi-row insert binds every value it inserts, and D1 refuses more than 100 bound parameters in one statement; split a large insert.

## Write no comments

Source files carry no comments. Say a reason in a name, a type, a test or a check; record a non-obvious decision or an outside constraint in the owning doc or an ADR, and link the code from there. [The delete-comment skill](.agents/skills/delete-comment/SKILL.md) works through the comments older files still hold.
