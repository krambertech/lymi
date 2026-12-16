# Web product and backend

Lint holds this app's mechanical rules (kebab-case client files, `useReduceMotion`, `useShortcut`, `composing`, logging through `src/server/log.ts`, caught errors, `AiConsent`), and each failure says what to use instead. This guide keeps what no check holds.

## Client

The service worker precaches the shell and caches audio clips; every other API response goes through TanStack Query, so offline reviews have one data path.

A query's first render can be a copy kept from an earlier visit, days old. A switch flips whatever it shows, so a Settings switch reads through `useFreshSettings` in `lib/fresh-settings.ts` and stays locked until a read made on this visit arrives. A radio sends the option picked, so it can act on the kept copy.

## Server

Routes in `src/server/routes` parse, describe for OpenAPI and return; services in `src/server/services` hold the logic and own database access. Every write goes through `src/server/services/audit.ts`, taking actor and connected app from service context so integration activity stays visible.

`src/server/log.ts` types refuse text, with three gaps a reviewer still checks: `slug` and `language` take any value of their shape, a word field holds one word that a cast or an `any` object carried past the types, and Better Auth prints the raw error of a failed join itself, with its SQL and the ids bound to it. A log line alerts nobody; a failure someone must act on goes to `reportServerException`, or fails its cron job or Workflow step.

An AI request asks for its `AiConsent` in the service, next to the content it sends, and again before each request of a longer run ([ADR 0039](../../docs/adr/0039-the-phone-sends-nothing-to-ai-until-the-learner-allows-it.md)).
