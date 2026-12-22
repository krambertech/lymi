# Data model and API

What is in D1 and what the API returns. The implementation is authoritative: tables are defined in `packages/core/src/schema`, request bodies in `packages/core/src/types.ts` and responses in `packages/core/src/responses`.

## Entities

```mermaid
erDiagram
  user ||--o{ session : has
  user ||--o{ account : "signs in with"
  user ||--o{ decks : owns
  user ||--o{ series : owns
  series ||--o{ decks : "orders, optionally"
  user ||--o{ cards : owns
  decks ||--o{ cards : contains
  decks ||--o{ sections : "orders, optionally"
  sections ||--o{ cards : "groups, optionally"
  sections ||--o{ section_starts : "opened by each learner"
  decks ||--o{ deck_members : "shared with"
  decks ||--o{ deck_invitations : "join link"
  decks ||--o| deck_publications : "published as"
  user ||--o{ deck_members : "studies"
  cards ||--o{ card_states : "one per learner per review mode"
  cards ||--o{ important_cards : "marked by each learner"
  cards ||--o{ card_corrections : "AI text the owner rewrote"
  cards ||--o{ card_images : "one active picture"
  card_states ||--o{ reviews : "append-only"
  user ||--o{ review_days : "one per local date"
  review_days ||--o{ reviews : "counts toward"
  reviews ||--o| review_undos : "taken back"
  user ||--o{ breaks : "planned breaks"
  user ||--o{ audit_log : "every write"
  user ||--|| user_settings : has
  user ||--o| user_avatars : "photo"
  user ||--o{ imports : "brings in"
  user ||--o{ exports : "takes out"
  user ||--o{ feedback : "writes to Lymi"
  user ||--o{ content_reports : "reports someone else's deck or card"
  decks ||--o{ content_reports : "reported"
  user ||--o| sharing_suspensions : "stopped from sharing after a report"
  user ||--o{ lesson_reads : "counts Smart add"
  user ||--o| readwise_connections : "pulls highlights"
  user ||--o{ readwise_books : "follows"
  imports ||--o{ cards : "added"
  imports ||--o{ decks : "made"
  user ||--o{ apikey : "personal keys"
  user ||--o{ push_subscriptions : "one per subscribed device"
  user ||--o| learner_openings : "last opening"

  series {
    text id PK
    text user_id FK
    text name
    int position "order among the owner's series"
    int archived_at "nullable"
  }
  decks {
    text id PK
    text user_id FK
    text series_id FK "nullable, the owner's series"
    text name
    text description
    text default_language "nullable, convenience only"
    text directions "recognition | production | both"
    int position "order within its series, or within Library"
    text section_progression "automatic | manual | open, default automatic"
    int archived_at "nullable"
    text import_id "nullable, the import that made it"
    text external_id "nullable, the source's key"
    int states_version "raised when members may lack a state"
    text purpose "nullable language | subject | other; null is language with a language, else other"
    json enrich_fields "nullable, fields the AI may fill; null follows the purpose and language's default"
    text enrich_instructions "nullable, the owner's instructions to the AI"
    text enrich_style "nullable, what the AI learned from the owner's cards (ADR 0037)"
    int enrich_style_at "nullable, when the style was last learned"
  }
  sections {
    text id PK
    text deck_id FK
    text name
    int position "order within the deck"
    int archived_at "nullable; cards archived with it share it"
  }
  section_starts {
    text id PK
    text section_id FK
    text user_id FK
    text how "ready | early | auto"
    int started_at
  }
  cards {
    text id PK
    text user_id FK
    text deck_id FK
    text term "what the card asks about"
    text normalized_term "termKey(language, term), duplicate key"
    text meaning "nullable"
    text pronunciation "nullable, in the language's format, else IPA or a respelling"
    text example "nullable"
    text example_translation "nullable, the example in the meaning language; empty is cleared"
    text example_translation_source "nullable lesson | ai | manual"
    text example_translation_of "nullable fingerprint of the example it translates"
    text example_translation_status "nullable working | failed"
    text notes "nullable, grammar etc"
    text hook "nullable hint, not an edition field; the column kept its first name"
    text hook_source "nullable lesson | ai | manual"
    text hook_draft "nullable, the AI's latest draft for the owner's editor, so a hint saved as it is the AI's"
    text language "nullable BCP 47"
    json tags "string array, global per user"
    text source "nullable free text: where it came from"
    text directions "nullable override of the deck setting"
    text meaning_source "lesson | ai | manual"
    text example_source "lesson | ai | manual"
    text pronunciation_source "lesson | ai | manual"
    text notes_source "nullable lesson | ai | manual"
    text enrichment_status "nullable working | failed"
    json enrichment_fields "nullable, what the outstanding run may fill"
    text audio_key "nullable R2 key"
    text audio_source "nullable generated | recorded"
    text example_recording_key "nullable R2 key of the example's recording"
    int example_recording_captured "boolean: a capture tool sent it, owner only"
    text audio_approved_key "retired, never read; a later migration drops it"
    json review_modes "nullable mode keys, read only while directions is set"
    text image_version "nullable opaque token of the last picture write"
    text section_id FK "nullable, a section of its own deck"
    text created_by "user | api | mcp | ai | system"
    int archived_at "nullable"
    text import_id "nullable, the import that added it"
    text external_id "nullable, the source's id"
  }
  exports {
    text id PK
    text user_id FK
    text format "lymi | anki"
    text deck_id "nullable; null is the whole library"
    text file_name "private, never logged"
    text status "exporting | done | failed | expired"
    text failure "nullable too_large | internal"
    text object_key "nullable R2 prefix of the segments"
    int segments "segments that make up the file"
    int byte_size "nullable until done"
    json counts "decks, cards, reviews, pictures, sounds"
    int expires_at "nullable, when the file is deleted"
  }
  imports {
    text id PK
    text user_id FK
    text source "anki | mochi | noji | lymi | quizlet | pleco"
    text file_name "private, never logged"
    int byte_size
    text status "uploading | inspecting | ready | importing | done | failed | cancelled"
    text failure "nullable code"
    text object_key "nullable R2 key, cleared files"
    json summary "decks, note types, counts"
    json choices "language per deck, role per field"
    json counts "what was written"
    int written "chunks written"
    int media_total "pictures and recordings to store"
    int media_done "pictures and recordings handled"
    int confirmed_at "nullable, when writing started"
    int archived_at "nullable, stamped on the cards it archived"
  }
  user_settings {
    text user_id PK
    text app_language "nullable en | uk | ru"
    text meaning_language "default en"
    int daily_goal "recall attempts, default 50"
    int daily_goal_chosen_at "nullable until chosen"
    real recall_level "0.85 | 0.9 | 0.95, default 0.9"
    int recall_level_chosen_at "nullable until chosen"
    text review_timezone "nullable IANA zone"
    text review_timezone_mode "automatic | manual"
    int review_timezone_updated_at "nullable"
    int onboarded_at "nullable until Welcome is finished or skipped"
    text learning_kind "nullable language | test | subject | other"
    text learning_language "nullable BCP 47 tag or typed name"
  }
  user_avatars {
    text user_id PK
    text custom_key "nullable opaque R2 key"
    text custom_version "nullable delivery token"
    int custom_revision "bumped by every learner write"
    text google_key "nullable opaque R2 key"
    text google_version "nullable delivery token"
    int google_fetched_at "nullable, when that fetch began"
  }
  deck_members {
    text id PK
    text deck_id FK
    text user_id FK
    text role "owner | editor | contributor | learner"
    text invitation_id "nullable"
    int joined_at
    int removed_at "nullable, never deleted"
    text removed_by "nullable: owner | self"
    int states_version "the deck version this member's states match"
  }
  deck_invitations {
    text id PK
    text deck_id FK
    text kind "link"
    text token "unique, 32 base64url chars"
    int revoked_at "nullable, permanent"
  }
  deck_publications {
    text id PK
    text deck_id FK "unique"
    text slug "unique, lower-case words and hyphens"
    text status "published | withdrawn"
    text summary
    text meaning_language
    text publisher
    text sources "JSON [{title, url?}]"
    int reviewed_at "nullable"
    int revision "raised on every publish or withdrawal"
    int published_at
    int withdrawn_at "nullable"
  }
  card_states {
    text id PK
    text card_id FK
    text user_id FK
    text direction "recognition | production | picture mode key"
    text mode "mode key; null only on rows an older Worker wrote"
    int due "ms timestamp"
    int state "0 New 1 Learning 2 Review 3 Relearning"
    text fsrs "ts-fsrs Card as JSON"
    int last_review "nullable"
  }
  important_cards {
    text id PK
    text card_id FK
    text user_id FK
    int created_at
  }
  card_corrections {
    text card_id PK "and FK"
    text field PK "meaning | example | notes | pronunciation"
    text user_id FK "the owner who rewrote it"
    text ai_text "what the AI wrote; the learner's side is the card's current text"
    int created_at
  }
  reviews {
    text id PK
    text card_state_id FK
    text card_id FK
    text user_id FK
    text direction
    text mode "mode key; null only on rows an older Worker wrote"
    int rating "1 Forgot 2 Hard 3 Good 4 Easy"
    int state "state before review"
    int elapsed_days
    int scheduled_days
    real stability_after "FSRS memory model after this review"
    real difficulty_after
    int reviewed_at
    text source "web | api | mcp | import"
    text review_day_id FK "nullable: null before daily goals"
    text state_before "nullable JSON card state this grade replaced, for Undo"
    text aid "nullable hint: what the learner used before the reveal"
    int recall_ms "nullable foreground ms from cue to reveal"
    int grade_ms "nullable foreground ms from reveal to grade"
  }
  card_images {
    text id PK
    text card_id FK
    text user_id FK "the card's owner"
    text object_key "private R2 key, never returned"
    text content_type "image/webp"
    int width
    int height
    int byte_size
    text description "nullable; picture modes wait for one"
    text source_kind "upload | url"
    text source_host "nullable, host of an imported link"
    int captured "boolean: a capture tool sent it, owner only"
    text status "active | archived | replaced, one active per card"
    text created_by "user | api | mcp | ai | system"
  }
  review_days {
    text id PK
    text user_id FK
    text date "local YYYY-MM-DD, unique per user"
    int goal "snapshot; follows goal changes while open"
    text timezone "IANA zone the date was taken in"
    int zero_due_confirmed_at "nullable"
    text outcome "open | goal_met | exhausted | nothing_due"
  }
  review_undos {
    text review_id PK
    text user_id FK
    int undone_at
  }
  breaks {
    text id PK
    text user_id FK
    text starts_on "local YYYY-MM-DD"
    text ends_on "local YYYY-MM-DD, included"
  }
  audit_log {
    text id PK
    text user_id FK
    text actor "user | api | mcp | ai | system"
    text actor_client "OAuth client or API key id"
    text actor_client_name "its name at the write"
    text action "create update archive restore grade"
    text entity "deck | series | section | card | review | break | account | import | export"
    text entity_id
    json payload
    int created_at
  }
  learner_openings {
    text user_id PK "FK"
    int opened_at "web push stops a week after it"
  }
  push_subscriptions {
    text id PK
    text user_id FK
    text endpoint "globally unique browser capability"
    text p256dh "browser public key"
    text auth "browser auth secret"
    int expiration_time "nullable"
    text reminder_time "local HH:MM, quarter-hour"
    text timezone "IANA time zone"
    text last_sent_local_date "nullable YYYY-MM-DD"
  }
```

Application timestamps use millisecond integers; the schema defines which timestamps each table carries. Application ids are time-prefixed 19-character strings. Cards and decks support archive and restore. Ordinary review history is append-only, but account deletion and content moderation have separate erasure rules. Push subscriptions are device capabilities and are deleted when reminders are disabled or the subscription expires.

The `user`, `session`, `account`, `verification` and `apikey` tables belong to Better Auth and are generated, not hand-written. Application rows are scoped through user ownership or parent and membership relationships. Review schedules and history belong to each learner, including when deck content is shared.

Expired auth rows go on a schedule, not only with their account. Each cron run (`services/auth-retention.ts`) deletes up to 500 `verification` rows past `expires_at` and up to 500 `session` rows more than a day past `expires_at`, which takes the IP address and user agent with them. The session's day of grace exists because deleting a session sets `session_id` to null on its OAuth access tokens, and the provider checks a token's session only when it has one, so an unbound token would answer again until its own hour ran out. Refresh tokens keep their row either way: the provider already drops an expired session from a refresh. KV copies of sessions expire on their own TTL and are not touched.

### Review days

A review day is one learner-local date measured against its streak goal. Attempts are counted from `reviews` less `review_undos`, never stored as a counter. A grade fixes `review_day_id` when it lands, in the review timezone of that moment, so a later timezone change never moves completed history. `outcome` only moves forward on a grade or a lower goal; Undo recomputes it and can reopen a day. Reviews from before daily goals have no day and still count as a reviewed day. A rest day has no column: the streak summary derives it on every read.

A break is a range of learner-local dates, both ends included, whose days keep the streak without growing it. A learner has at most one break still planned or running, which `services/breaks.ts` replaces on an edit, and every past break stays, because the streak is derived from the whole history on every read. Ending a break not yet started deletes it; ending a running one moves `ends_on` to today. The rules are in [How a review works](review.md#a-planned-break-keeps-the-streak). The rules are in [How a review works](review.md); `nextOutcome` in `packages/core/src/streak.ts` decides each move, and `settleDay` in `services/review-days.ts` writes it only while the outcome, goal and attempts it was decided from still hold, deciding again when another grade, undo or visit moved one first.

### Sections

A section is an optional, ordered part of one deck, and every learner of the deck sees it. `cards.section_id` points at a section of the card's own deck; moving a card to another deck clears it. Archiving a section with `cards: keep` leaves `section_id` on its cards, and a card in an archived section reads as having none, so Restore regroups it. Archiving with `cards: archive` stamps the cards with the section's own `archived_at`.

Unless `decks.section_progression` is `open`, each learner opens sections in order, and the rules live in `packages/core/src/sections.ts`. Open sections are always a prefix of the deck: every section up to the last one the learner has a `section_starts` row for, or has started a card in, plus the first section with cards. The next section is ready once every card of the current one has left New and 80% of them, rounded up, are Known by the state the deck's list shows. That state is the card's mode the draw teaches first, `introductionOrder` in `packages/core/src/modes.ts`, so a two-way card counts once its meaning → term side reaches Review and its other side, which waits a day, never holds a section shut. Start writes a row for the target and every section before it that was not open, with `on conflict do nothing`, so a retry or a second device lands the same, and rows are never removed. In an `automatic` deck, `gradeCard` writes that row itself, `how = 'auto'`, on the grade that makes the next section ready and on its retries; readiness is only a grade away, so nothing else has to look. Writing it once is what keeps a section open after the learner later forgets cards below 80%. The draw in `services/draw.ts` leaves out a card in a section that is not open unless the learner has already started it, so Today, deck and series review, rounds, reminders and the offline draw all agree.

### Shared decks

A deck's owner is `decks.user_id`. Everyone else who studies it has a `deck_members` row. Leaving or being removed sets `removed_at` and keeps the row; `removed_by = 'owner'` keeps them out for good: no join link or named invitation admits them. A named invitation is spent once its address joins; after that its link opens the deck only for somebody still in it, so a member who leaves comes back through the join link or a new invitation. `invitationState` in `services/invitations.ts` is the one reading of a link's columns. `card_states` is unique per `(card_id, user_id, direction)`, so each learner of a shared card has their own schedule. A change to the cards writes the owner's states at once and raises `decks.states_version`; a member whose `deck_members.states_version` is behind gets their missing states on their next request that reads progress ([ADR 0022](adr/0022-a-member-catches-up-on-card-states-at-their-next-request.md)). Every read goes through `memberOf` in `services/members.ts`; every write to a deck's content requires the owner. An `important_cards` row is the learner's own mark, so a member writes one for a shared card; unmarking deletes the row, and the draw multiplies the card's weight by `IMPORTANT_ODDS` without touching its `card_states`. Marks outlive leaving a shared deck, like the member's reviews, so rejoining brings them back; only deleting the card removes them. [ADR 0011](adr/0011-a-shared-deck-is-one-deck-with-many-learners.md).

A deck has at most one unrevoked `deck_invitations` link, enforced by a partial unique index. Turning the link off sets `revoked_at` for good, and turning it on again inserts a new row with a new token. The token is a capability: it appears in the join URL and nowhere else, never in audit payloads, logs or error messages. `/join/<token>` is rendered by the product Worker; it shows up to three recent cards, and its title and Open Graph tags carry none. A signed-out visitor's link rides through sign-in in a ten-minute HttpOnly cookie, and `session.create.after` completes the membership. Repeated joins make one membership and one audit row.

A deck has at most one `deck_publications` row. Publishing inserts or updates it and raises `revision`; withdrawing sets `status` and `withdrawn_at` and keeps the row, so publishing again brings the same slug back. Only an owner on `PUBLISHER_EMAILS` publishes. `/add/<slug>` admits sign-up the way a join link does: the slug rides in the same cookie with a `p.` prefix, and the membership write re-checks that the deck is still published and not archived. The join audit row records `via: publication`. ADR 0020. The public site reads a publication only through `loadPublicDeck` in `packages/core/src/catalog.ts`: the publication's page fields, each active card's term and meaning under its active section, and the card IDs and display metadata its media needs. ADR 0016.

`deck_page_views` holds one row per published deck, UTC day and page locale, with the number of requests the site Worker counted for that page. `countDeckPageView` in `packages/core/src/catalog.ts` writes it and counts nothing for a withdrawn or archived deck. Publisher reports read it beside the join audit rows and `reviews`. ADR 0028.

The database refuses to delete an account that owns an unarchived deck another active member studies: `decks.user_id` cascades through every member's `card_states` and `reviews`, and only `deleteAccount` gives them copies first. The guard is a `BEFORE DELETE` trigger on `user` (migration `0064`, which replaced `0028`'s guard on published decks), so it also stops a manual `wrangler d1 execute`; archive the deck or delete through the app. The dev persona reset deletes the persona's decks before its account.

`ERASURE` (`services/erasure.ts`) declares what account deletion does to each table, and a new table fails to compile until it is listed; a table no cascade reaches carries the statement that erases it, which `deleteAccount` runs, and a row that stays names the columns where the account's id, address, name or content remains, why, and which cron job clears one held for a while, such as a sealed Apple token. `STORED` (`server/storage.ts`) declares each R2 prefix and what erases it. The server's buckets have no `put`: a write goes through `putObject` or `startUpload`, whose key names its `STORED` entry and compiles only with that entry's bucket. A key built on a stored one, such as an import's note chunk, is refused when it is not under its entry's prefix; casts and the Worker's raw `Env` are not guarded. Pictures, photos, imports and exports get random keys that name neither the learner nor the file. `erasure.test.ts` fills every table and prefix for one learner, deletes the account through the route and checks the database and the buckets against both.

Deleting an account (`services/account-deletion.ts`) deletes the `user` row and lets it cascade, after a fresh emailed code in `verification` or a fresh Sign in with Apple. It refuses one of Lymi's own publisher accounts on `PUBLISHER_EMAILS` with 409 `publisher`, which the summary reports as `blocked`. Its sign-offs on other accounts' content keep their status and lose the name: `deck_editions.published_by` and each localization's `approved_by` are set to null, since they have no delete rule.

An owned, unarchived deck with an active member first moves, with its cards and their `card_images`, to the `former-owner` user, which migration 0051 seeds and which cannot sign in; its series, instructions, publication, editions and the cards' hint drafts go, every invitation is revoked, and a `former_deck_copies` row queues it. `copyFormerDecks` (`services/deck-copies.ts`), run after the response and by the cron, then gives each member one batch, up to 25 members per call, passing over a member whose batch fails: their states caught up, a new private deck with its sections and cards in the edition the member pinned (`deck_copy_ids` maps old ids to new ones for the length of the batch), `card_images` rows sharing the original objects, and the member's `card_states`, `reviews`, `important_cards` and `section_starts` moved onto the copy, then their membership deleted. Tags, audio and the owner's hint drafts are not copied; speech is made again on play. Every statement waits on the membership, so a repeated run writes nothing. A term taken from an edition gets its `normalized_term` from `termKey` in the same batch. The batch reads the decks to keep through a subquery, never a list of ids, so an owner of many studied decks stays within D1's 100 bound parameters. An archived deck, and one nobody else studies, cascades away with the account.

Named invitations to the address are deleted, whatever their state, and so are its `beta_signups` row and the account's `apikey` rows, which name it in `reference_id` without a foreign key; each owner of a deck the learner studied gets a `leave` audit row, and one `account_deletions` row keeps the user id, the client, how it was confirmed, the account's creation time and counts, and nothing that names the person. All of that is one batch; every session, including the KV copies, ends only after it lands. R2 objects the cascade cannot reach (the photo, card pictures no other account's row shares, each card's current audio clip, import uploads and export files) are deleted after the response, with the PostHog person.

For an account that signs in with Apple the deletion batch writes an `apple_revocations` row: the phone's fresh authorization code is traded for a refresh token and revoked after the response, or the refresh token web sign-in stored is sealed into the row with a key derived from `APPLE_PRIVATE_KEY`, and the cron retries a refused revoke with backoff for eight attempts before marking it `failed`. A row is `skipped` when no key is configured or nothing could revoke the grant, and the goodbye email then tells the person to remove Lymi in their Apple Account settings.

The deletion batch also queues every card that goes in `card_audio_purges`, and the cron clears up to 90 of those cards' `cards/<card_id>/` audio folders a run, recordings and superseded speech included, keeping a card queued while R2 refuses it. The cron deletes a former owner's deck once no member is left, with the pictures no copy shares, queues its cards' audio, and deletes the former owner's tags left on no card; a deck kept before copies existed waits for its last member to leave.

A published deck's cards carry their pictures and stored pronunciation into public view with the deck; there is no separate approval step. The product Worker serves an object's bytes without authentication at `/public/media/card/<card_id>/<kind>`, and only while the publication, the deck, the card and the asset are all live: an active `card_images` row with a description for a picture, and `cards.audio_key` for stored pronunciation. A speakable card's missing pronunciation is generated there on its first play, within a budget (see [the stack](stack.md#audio-first-play-then-r2)), and a private object key never enters the public projection. Responses use `no-store` so withdrawal, archiving and replacement stop new reads immediately, though browser copies already obtained cannot be recalled. A recording is public with its deck like any other stored pronunciation, and a card whose recording is missing from R2 stays silent rather than generated. The publisher is responsible for the public-use rights of every picture and recording on a deck they publish.

### Editions

A published deck's own fields are its original edition, in `deck_publications.meaning_language`. Every further edition is one `deck_editions` row plus typed localizations in `series_localizations`, `deck_localizations`, `section_localizations` and `card_localizations`, each unique per `(entity_id, language)` and holding only the fields an edition may change: the deck's name, description and public summary, a section's name, a series' name, and a card's term, meaning, pronunciation, example, example translation and notes. A field left null keeps the original, except the example translation, which a reader of the edition sees only while its row is approved and current and otherwise not at all, since the original's is in another language. A card's own `example_translation` is not text an edition translates, so it never raises `revision`. Everything else - the card's language, tags, picture, audio and review modes, and the deck's ordering and sources - is canonical and shared. An ordinary or community deck writes no rows here. [ADR 0015](adr/0015-published-decks-use-pinned-localized-editions.md).

Staleness is a comparison, not a scan. `series`, `decks`, `sections` and `cards` each carry `revision`, raised only by an edit that changes text an edition translates, and each localization stores the `source_revision` it was written from. A row written from a lower revision is stale. `provenance` says who wrote the text and `status` how far it has got; an import lands every row as `draft`, and only a publisher with actor `user` or `api` moves one to `approved`, which also re-reads it against the revision as it stands now. A write-scoped key of the deck's publisher account may approve and publish an edition, which is how Lymi releases its own; an MCP client, an AI job and a read-only key cannot, and the audit row's `actor`, `actor_client` and `actor_client_name` keep an API release apart from a person's and name the key after it is revoked. `publishEdition` refuses an edition with any missing or stale unit and returns what is holding it back. `deck_publications.edition_fields` names the card fields each edition owes, `["meaning"]` by default; a deck whose terms are not in a language being learned adds `term`. It also gates the write: a card localization carrying `term` is refused unless the publication names it, because a localized term on a language deck would replace the prompt with its own answer. A republished publication that leaves the field out keeps what it had, so the gate cannot be widened or narrowed by accident.

A reader sees an edition only through a pin. `deck_members.meaning_language` is written when the learner adds the deck and is never moved again, so app-language changes leave learned prompts alone. `presentCards` overlays approved card text for pinned decks, `deckAccess`, `listDecks` and `listSections` join the deck's and sections' names the same way, and an owner, who has no membership row, always reads the original. Card search matches the overlaid card, so a learner finds the words on their screen rather than the deck's own; a localized term carries a folded key computed for the match and never written back. The public page passes its locale to `loadPublicDeck`, which shows an edition only while `deck_editions.status` is `published` and reports `editions` so the page can link its siblings. Withdrawing an edition stops new adds and leaves the learners who pinned it reading it; approved text that has since gone stale still shows, because it is the best that language has and publishing already refused staleness.

An edition withdrawn between a signed-out visitor's hold and their sign-in admits them to the original rather than to nothing: the join cookie lasts a day, and `session.create.after` adds with `fallBackToOriginal`. The API refuses an unpublished language outright, because a caller naming one is asking for something that does not exist.

Export is the one read that stays canonical: a member's Lymi or Anki file carries the deck's own words, not their edition. Changing that means threading the overlay through the segmented export writer, a follow-up to [issue #103](https://github.com/krambertech/lymi/issues/103).

### Series

A series belongs to `series.user_id` and holds only that owner's decks through `decks.series_id`; a deck is in at most one. Every deck read returns `seriesId` from `effectiveSeriesId` in `services/series-access.ts`, which is null for a member and while the series is archived, so a member never learns a series exists. `decks.position` orders a deck within its active series and joins it last; every other deck sorts as 0 and so by creation date, which keeps a Library without series exactly as it was and returns a deck that leaves a series to its old place. Order writes send the whole list (`PUT /api/series/{id}/decks`, `PUT /api/series/order`) as one JSON parameter to a single statement, so a retry lands the same order and D1's 100-parameter cap never splits the write.

Deleting a series sets its `archived_at`, which keeps the row for the audit trail while taking it out of every list; nothing restores it. With `decks: archive` its active decks take the series' own `archived_at` first, and a deck archived earlier keeps the time it already had. Either way every deck of the series then has `series_id` cleared and `position` reset, so no deck points at a series no one can reach and a deck restored later comes back loose. Migration `0025` released the decks of series archived before Delete replaced Restore, which deleting again would have skipped. Reviewing a series is the ordinary draw over the rows of its active decks (ADR 0019).

### Avatars

The learner's upload and the Google fallback sit in separate columns, and the upload wins while it exists. Both are 320 px WebP objects in the private `PRIVATE_IMAGES` bucket, re-encoded by the Images binding so no metadata survives, under random keys that name neither the learner nor the source. `/api/avatar/<version>` serves only the active version, with `private, no-store`; the client holds the bytes in memory through TanStack Query, so sign-out clears them. An upload or removal sends `If-Match` with `custom_revision` and gets 409 if the photo changed since. Each Google sign-in refreshes the fallback from the ID token's `picture`, fetched only from `*.googleusercontent.com`; a refresh that started earlier than the stored one is dropped, and a failed one keeps the previous photo and never blocks sign-in.

### Why the scheduling state is JSON

`card_states.fsrs` holds the full ts-fsrs Card object (stability, difficulty, reps, lapses, learning step, due, last review). `due` and `state` are copied out into real columns so the day's candidates can be selected without parsing JSON. If ts-fsrs adds a field, nothing needs a migration.

The scheduler has one 10-minute learning and relearning step. A row written under the earlier two-step ladder is clamped to the single step when it is read, so a miss on it stays in learning rather than graduating.

Each grade, and the four dates its buttons preview, is scheduled with the learner's `SchedulingProfile`: `retention` from `user_settings.recall_level`, on the standard weights until per-learner fits ship. `schedulerFor` in `packages/core/src/fsrs.ts` keeps one ts-fsrs instance per distinct profile. Changing the level writes no `card_states` row, so a card's due date moves only at its next grade. Imported history is replayed at the standard level.

### The review draw

Nothing about a review is stored. `services/draw.ts` loads every asked state due before the learner-local day ends or reviewed today, with its sibling direction, plus today's non-undone reviews in every scope, and hands them to `draw` in `packages/core`. The queue, each deck's count, day exhaustion and the reminder count are that one function over the same rows, so they cannot disagree. The rules are in [ADR 0019](adr/0019-the-review-queue-is-a-deterministic-weighted-draw.md).

Every number in `packages/core/src/draw.ts` is a named constant that the docs page and the simulations read, and `draw.simulation.test.ts` pins the order itself, because a changed hash or weight reorders every learner's day on deploy. A group is sorted by Efraimidis–Spirakis weighted sampling, `log(u) / weight` with `u` hashed from the date, card and mode, so a weight of w is w times as likely and every scope agrees; the hash ends in an avalanche so nearby ids do not draw nearby keys. `drawOrder` lists the queue as if every grade succeeds, so a client that draws recomputes after each grade. `drawableCount` counts a waiting return only when the attempts still to come reach its gap, and a return it serves counts as one of them. `DrawPolicy` and `ReturnRule` have one production value each; the simulations pass others to compare the rules ADR 0019 rejected. A day starts at the first instant the zone formats as its date, since a zone that changes clocks at midnight has no 00:00 that night; an unknown zone is UTC.

The four grades are previewed from the last review when that is ahead of the device's clock, since FSRS throws on negative elapsed time. Retrievability is 0 for a mode never reviewed, which has nothing to come back from.

### Recall aids

A grade names what helped it as `aid`, today only `hint` for a peek before the reveal, and the grade route refuses an aided Easy with 400, because Easy means recall without help. The column is an enum so a later hint joins it. Undo marks the review undone like any other, so its aid goes with it; the offline outbox stores the aid with the queued grade and sends it on replay.

A grade from the app also carries `recallMs`, the time from the cue appearing to the reveal, and `gradeMs`, from the reveal to the grade, in whole milliseconds. `RecallClock` in `packages/client` measures both for the web and the phone and counts only foreground time, pausing on what pauses Query: a hidden tab or a backgrounded app. A time over 10 minutes no longer measures thinking and is left out, a grade with no reveal before it is all recall time, and a peek does not stop the clock. The route refuses a negative, fractional or over-limit time with 400; a grade without them, from an older client, the API, MCP or an import, stores nulls. They ride the outbox and leave with Undo like the aid, and nothing reads them yet: the schedule, the draw, often forgotten and the daily goal are the same with or without them.

### Review modes

A review mode is a cue and a target: `term_to_meaning` (recognition), `meaning_to_term` (production), `image_to_term` or `image_to_meaning`. Picture modes are set on cards only; a deck refuses them. The API sends a list of `{ cue, target }` as `reviewModes` on decks and cards, and a card's list overrides its deck's. Each mode a card is asked in gets its own `card_states` row with its own schedule, because recognising and producing are different skills. Turning a mode on creates the missing rows due now, for members at their next request; turning one off leaves them uncounted (ADR 0007). A picture mode is asked only while the card has an active picture with a description. A card whose list holds only picture modes stores the text mode with the same target in `directions` and is asked in it until it has such a picture; that fallback is never asked beside the picture mode. ADR 0014 is the decision. A card asked in several modes starts them one at a time, meaning → term first, and only one of its modes is reviewed on any day (ADR 0019).

The move from directions is expand and contract, and it is in the expand phase. `decks.directions` stores a deck's list, since a text-mode list maps one-to-one onto it, and `cards.directions` stores a card's text modes. `cards.review_modes` adds a card's order and picture modes, and `effectiveModes` in `packages/core/src/modes.ts` heals a list an older Worker left stale by writing only `directions`. A legacy `directions` write replaces a card's text modes and keeps its picture modes. `directions` stays in the API as the legacy spelling. `card_states.direction` and `reviews.direction` stay the identity a grade finds: `recognition` and `production` for text modes, the mode key for picture modes, so the legacy unique index covers every mode; `mode` is written beside them and read as `coalesce(mode, mapping of direction)`, so a row an older Worker writes during a deploy still reads correctly. Migration 0012 adds `mode` and backfills it idempotently without touching schedules or review facts. Grades may name `mode` or the legacy `direction`, so queued offline grades replay onto the same schedule. Queue items carry `direction` for text modes only, so an app from before modes cannot grade a picture mode as its text sibling.

Contraction is a later, separate migration, once apps and offline outboxes from before modes are gone. Run the backfill updates at the end of 0012 again first. Do not rebuild `card_states` or `reviews` with `DROP TABLE`: D1 keeps foreign keys on, and dropping `card_states` cascades into `reviews`.

### Pictures

A card has at most one active `card_images` row per `role`: `picture`, the card's own picture that picture review modes ask, and `hint`, the hint's picture, a memory scene review shows with the hint when the learner peeks. A replaced picture keeps its row and its R2 object, and an archived one comes back with restore; each write, replace, archive and restore touches only its own role's rows. Pictures share the private `PRIVATE_IMAGES` bucket and the Images binding with avatars, re-encoded to WebP of at most 1600 px a side under random keys, and `/api/cards/:id/image/:imageId` serves only the active one with `private, no-store`. Every picture write claims `cards.image_version` with a fresh token in the same batch as the change, and the batch's other statements run only if the claim landed; the claim's own row count says which write won, and only the loser deletes its uploaded object and gets a 409. A link import fetches once within 10 seconds and 10 MB, over http or https on the default port, with no credentials in the URL, and checks every redirect against private hosts. A picture an assistant hands over from its conversation, the `file` input of MCP `set_card_image`, is downloaded under the same limits from the host's temporary link and stored as `source_kind = 'upload'` with no `source_host`, because the learner's conversation is the source and the link's host says nothing about it; Lymi stores neither the link nor the file id and writes neither to its logs, errors or analytics, though a sampled Cloudflare trace of the download may keep the link's host and path. Callers may send the `imageVersion` they read as `version`. Descriptions that contain the term or the whole meaning are refused, except a hint picture's, which shows only after a peek. One `image_version` covers both roles, so any picture write, the hint's included, makes a version read earlier stale.

A hint picture is private card content like the hint text. It never asks a picture mode: `askedSql` reads only `role = 'picture'`, and a hint picture write adds no review state. `livePublicationMedia` leaves it off a published deck's page and byte route; where a reader's edition has approved text for the card, `presentCards` gives `hintImage: null` and the picture route answers 404, as the hint's words follow, and its audit actions are `set_hint_image`, `update_hint_image`, `archive_hint_image` and `restore_hint_image`. A deck copy takes it with the hint text. Lymi and Anki exports, AnkiConnect and imports carry only the card's own picture; a Lymi file does not carry a hint picture yet. Account deletion and the dev reset delete both roles' objects. Object keys, descriptions and source URLs never go into logs or errors, and only the host of an imported link is kept.

### Imports

An import writes ordinary decks, cards, states and reviews, and marks what it made with `import_id` and the source's `external_id`: an Anki note's guid for a basic or reversed note, the guid with the cloze number for each cloze card, and a Mochi card's id. A card whose external id the learner already has is not added again; a later import fills only its empty fields and tags and adds none of its newer log, because replaying a source's grades between the learner's Lymi grades would give one schedule two histories. A term already active in the same language is skipped under ADR 0004.

A field's role is guessed from its name in `packages/core/src/import.ts`, and the learner corrects it in the preview. A name of several words is read by its last, so Expression Reading is a reading; a run-together name is split into words first. A named term wins, else the first field is the term; a named meaning wins, else the first unclaimed field; each other role goes to one field and the rest are notes. Media, sort, frequency and rank fields, switches such as Lapis's `IsSentenceCard`, and a furigana copy of another field are skipped. Script names such as Traditional and Trad mean characters only in a note type with a field that only Chinese uses, because Trad is as often a French or Italian translation; the script the term is not in becomes notes, and a sentence's own pinyin never becomes the term's Reading. One pitch field is kept and a second, such as a graph, is left out.

An HTML field becomes plain text with line breaks where blocks and `<br>` were, adjacent block edges counting as one. Ruby annotations are dropped, since they would run into the text they annotate, and a bold or underlined Cyrillic vowel inside a word becomes that vowel with U+0301, as many decks mark stress. A meaning past its limit keeps what fits and moves whole to the top of the notes. Anki's `marked` and `leech` tags are dropped.

A pasted text import (`import-text.ts`) is Quizlet's Copy text: one card a row, split on the learner's two separators, with no quoting, except that a row quoted as CSV reads as CSV when the separator is a comma. The client's preview and the server's adapter use the same functions, so they never disagree. Detection takes the separators that split most rows into two sides, and Tab and New line win a tie because Quizlet writes them by default. One-sided rows are skipped, blank rows dropped, and a repeated term is imported each time. The upload is a line naming the format, a line of JSON with the learner's choices, then the text as pasted; a .txt without that header is read with detected separators.

Each imported grade replays through the scheduler in order and is stored as a `reviews` row with `source = 'import'`, no `review_day_id` and no `state_before`, so Undo refuses it. The mode's state keeps the replayed memory and takes the source's due date. Of two recalls at one moment the lower grade is kept, so the file's order cannot change the result, and a recall dated after the import is left out. A mode with a schedule and no log starts from the source's stability and difficulty; a mode the source reset stays new with its log as history. Imported rows light days in Insights and are left out of the streak, today's draw log and the goal.

A Lymi file brings back what other sources cannot: each card's own language where it differs from its deck's, the meaning and example sources it had, its free-text source, its picture description and picture modes, and an archived deck arrives archived. Its imported text keeps those recorded sources rather than `manual`, because Lymi wrote them. Sections and series are in the file but are not restored yet.

A write's progress counts each chunk of cards and each picture or recording as one unit: `media_total` is counted when the decks are made, and `media_done` moves with every step of pictures, which store six at a time. An import waiting on the learner expires after three days; a write with no step landing for an hour is failed as `internal` by the cron sweep and reported to Error Tracking.

A term's own recording becomes the card's audio: `audio_key` under `cards/<card_id>/recorded/` with `audio_source = 'recorded'`, and a `set_audio` audit row. The adapter picks one clip per note, the first in a field named for audio and not for a sentence, then one in the term, reading or meaning field; a cloze note's clip in a field named for a sentence, or else in the field the cloze is written in, goes to the example, and any other, such as a word's in Back Extra, is left out. The writer reads the bytes, keeps MP3, M4A, AAC and WAV up to 2 MB, and counts the rest as `recordingsSkipped`; second clips, and a sentence clip on a card with no example, are `soundsLeftOut`, and an Anki file's `lymi-*-speech` clips, Lymi's own generated speech, are neither. A recording is never regenerated or replaced by `AUDIO_CACHE_VERSION`; an edit that changes the normalised term drops it, and every other edit, the language included, keeps it. Generated speech (`audio_source = 'generated'`) fills only a card without audio, and a re-import puts a recording in place of generated speech without reading clips for cards already recorded. `CardOut.audioSource` lets the apps play a recording on a card with no language (`canPlayPronunciation`). A Lymi file carries recordings in `media/` and no generated speech; an Anki export names them `lymi-<id>-recording` and `lymi-<id>-speech` so either imports back the same way.

An example's own recording is `example_recording_key` under `cards/<card_id>/example-recorded/`, with a `set_audio` audit row whose details say `kind: example`. The adapter takes the first clip in a field named for both a sentence and audio, such as Kaishi's Sentence Audio, then one in the example field, so choosing a field as the example in Change fields gives it that field's clip; a card left without an example leaves the clip out. It is kept by the same format and size rules as the term's and counted as `exampleRecordings` and `exampleRecordingsSkipped`. An edit drops it only when `sameExample` says the sentence changed, so a reading, stress or spacing fix keeps it, and a re-import gives one to a card without one whose example is missing or is the file's sentence; a cleared example stays cleared. The clip is stored only while the card still says the sentence it was imported with. The example's play control serves it before any generated clip, free of the daily allowance and the owner's AI choice; a missing object is unavailable rather than replaced. Card responses carry `exampleRecorded` instead of the key, so the apps show the example's play control on a card with no language (`canPlayExample`). A deck copy leaves it behind, account deletion deletes it with the card's audio, and a Lymi file carries it as `media/<id>-example.*`, an Anki export as `lymi-<id>-example-recording.*` in an `Example audio` field.

Captured media is what a learner's capture tool sends through AnkiConnect: the note type's Sentence audio becomes the example's recording with `example_recording_captured = 1`, and its Picture becomes the card's picture with `card_images.captured = 1`, both by the rules above (recordings up to 2 MB in MP3, M4A, AAC or WAV; pictures as any picture write, re-encoded to WebP). Their `set_audio` and `set_image` audit rows say `captured: true`. Only the card's owner gets them: `presentCards` reports `exampleRecorded: false` and no `image` to anyone else, the example's play control gives anyone else generated speech, the picture route answers 404, `askedSql` asks a captured picture's modes of the owner's states alone, `livePublicationMedia` leaves the picture off a published deck's page and its byte route, and a deck copy takes neither. A new sentence clears the flag with the recording, and a new captured clip replaces a captured one, deleting the old object; it never replaces a recording an import brought. A clip whose guarded write changed no row, because the sentence changed or another clip landed first, is deleted and not counted. A file sent inside a note (`audio` or `picture`, one object or a list) and aimed at Audio is left out, because the term's recording is shared with the deck. A captured picture takes the card's picture only when it has none or only an earlier captured one; a picture the learner chose or an import brought, active or archived, stays. A request uploads at most 20 files, read and kept one note at a time. Uploads an `addNote` used are deleted at once; those an `updateNoteFields` used wait for the hourly sweep, because asbplayer sends the same files to every card on the same line. A Lymi file marks each with `captured: true` on its `picture` or `exampleRecording`, and a Lymi import keeps it.

A pitch accent field (`isPitchField`: "Pitch Accent", "PitchPosition") is read from Yomitan's overline and downstep marks. Where it names the card's Reading, or is a bare position, its positions join the Reading, `はし [1]`; otherwise it stays one notes line, such as `はꜜし [1]`. A field of graphs alone is left out and counted as `pitchSkipped`. A field translating the example sentence ("Sentence Meaning", "Sentence-English") becomes the example's translation, on one line. An example longer than 250 characters as shown, or a translation without an example, moves to the end of the notes with its translation rather than being cut. Frequency, rank and sort fields are skipped. Notes from several fields join one per line.

Archiving an import stamps its own `archived_at` on every card it added that is still active, and on each deck it made that has no active card left; restore clears exactly the rows carrying that moment, so a card the learner archived or a suspended card that arrived archived stays archived.

### Exports

An export reads only decks the learner owns, archived ones included, or one owned deck. Library exports omit decks owned by someone else. Cards and pictures are the deck's; states and reviews are the exporting learner's own, and undone reviews are left out. A Lymi file's `lymi.json` carries the learner's `recallLevel`; importing a file leaves the importing learner's level as it is. Every export writes a `create` and a `complete` audit row with entity `export`, so Activity lists it. `downloadUrl` is set only while the file exists; object keys never leave the server. `POST /api/exports` takes the read scope, since it reads.

### Feedback

A note a learner sends from the learner menu is stored before it is emailed, so a provider that is down loses nothing; the row keeps the delivery it ended with. It carries the screen, the app version, the browser and the app language, which the message repeats for whoever reads it. The learner-local date of each row carries the cap of 20 notes a day, and the audit row names the kind and the delivery only.

### Smart add reads

`lesson_reads` holds one row per Smart add read and nothing from the lesson: its learner-local date carries the beta's limit of 5 reads a day (`LESSON_READS_PER_DAY`). The row is written just before the model starts, after every other refusal, and deleted when the read fails, so a lesson Lymi couldn't read doesn't count. The insert carries its own count, so two reads started together can't both take the last one. Checking a learner's own answer to a read's question needs a read in the last two hours and adds nothing to the count. Operators have no limit.

### Readwise

`readwise_connections` holds one row per learner who pasted a Readwise token: the token sealed with AES-GCM under a key derived from `BETTER_AUTH_SECRET`, its last four characters, its status (`active`, `refused` or `unreadable`), the deck for each language keyed by primary subtag, and where the hourly pull stands, with Readwise's page cursor when a pull stopped at its ten-page cap so the next one carries on. `readwise_books` holds the learner's Readwise books with the language read from their highlights, or chosen by the learner when Lymi could not tell, and whether Lymi follows them. A book followed for the first time since the last pull is `pending`: the next pull that has a live deck for its language reads all its highlights since connecting, so highlights that arrived while its language was unknown are not lost. `ever_followed` keeps a book turned off and on again to new highlights only. A pull holds `pulling_until` on the connection for up to five minutes, so the cron, Check now and a follow never pull at once and add the same highlight twice. Disconnect deletes both; the cards a pull added keep `created_by` `system` and an `external_id` of `readwise:<highlight id>`, which stops a later pull adding the same highlight twice. Rotating the auth secret makes stored tokens unreadable: the next pull marks each connection `unreadable`, and its page asks the learner to paste the token again rather than saying Readwise refused it.

### Tags and source

Tags are labels on a card, up to 20 of 40 characters, and the same name is one tag across every deck the learner studies ([proposal](proposals/tags.md)). `tags` holds each owner's names, unique by `tagKey(name)` (NFC, trimmed, lower-cased in JavaScript, since SQLite folds only ASCII), and `card_tags` links a card to its tags in order. The move is expand and contract, in the expand phase: `cards.tags` stays the API's list of names and is written back from `card_tags` in the same batch as every card write (`syncTagStatements` in `services/tags.ts`), so readers and an older Worker during a deploy keep working. Migration 0049 keyed existing tags with SQLite's ASCII-only `lower()`; `scripts/backfill-tag-keys.ts` re-keys them and merges tags that then match, once per database after it. A link keeps `archived_at` when its tag is archived from the card's deck, so Restore puts the tag back where it was; `cards.tags` holds only active links, and putting the tag on the card again makes its link active. A reader of a pinned non-original edition sees no tags until editions name them. Contraction, reading names from `card_tags` and dropping the column, is a later migration. `source` is free text saying where the card came from; it is a label on the card, and a deck is grouped by its sections, not by source. Smart add records read limits in `lesson_reads`, not a stored copy of the lesson. Cards retain their source label.

### Why language is on the card

Decks can mix languages or hold non-vocabulary cards. `cards.language` is nullable. A null language disables generated speech and language-specific behavior; an imported recording can still play. Other card and review features remain available. `decks.default_language` only prefills new cards.

## API

The API is documented by the running app: [`lymi.app/docs`](https://lymi.app/docs) is the documentation site, [`lymi.app/docs/api`](https://lymi.app/docs/api) its reference, and [`my.lymi.app/api/openapi.json`](https://my.lymi.app/api/openapi.json) the OpenAPI 3.1 document the reference renders. The OpenAPI document is generated from the route descriptions in `apps/web/src/server/routes` and the Zod schemas in `packages/core/src/types.ts` (request bodies) and `packages/core/src/responses` (responses), so it cannot drift from the code. This page keeps only what the document does not say.

Three ways in, one shape on the server. A session cookie is the learner in the app, actor `user`, scope `write`. An `x-api-key` header is a personal key, actor `api`, with the key's scope. An OAuth bearer token is an MCP client, actor `mcp`. `apps/web/src/server/principal.ts` resolves all three into `{ user, actor, scope }`.

### Rules the API enforces

- Reads need any credential. Writes need the `write` scope, or 403.
- Grading, key management, planning or ending a break and the learner's photo are the learner's alone. Any key or token gets 403, whatever its scope; a key or token still reads breaks in the streak.
- Join links are managed and followed only from the app. Reading, turning on, or turning off a deck's link needs the owner's session; joining needs the learner's session. Any key or token gets 403.
- A series is its owner's alone. Any other caller gets 404 for it, and a member's deck carries `seriesId: null`. Only the owner's own active decks can go in one; a deck they joined gets 403.
- A section is its deck's owner's to change; a member gets 403 and a stranger 404. A member reads the same sections with their own standing. Starting a section is learner-only, like grading, so a key or MCP token gets 403.
- A deck's content is the owner's alone. A member who edits, archives, or adds a card, or changes the deck, gets 403 whatever the credential. Deck responses carry `role` and `owner` so a client can tell.
- A duplicate (same normalised term and language as an active card anywhere in the learner's decks) is skipped and reported with the existing card, never rejected. Adds return one outcome per card sent. ADR 0004.
- A grade older than the state's last review is ignored and reported as `duplicate`. This is what makes offline replay safe. A replay of a grade the server already stored is a `duplicate` that names the stored attempt, so a device whose response was lost can still undo it. A device undoing a grade whose send got no answer, or a 5xx, sends it again first, so the attempt is undone on the server rather than forgotten on the device. A grade only lands on the state it was scheduled from; one overtaken by another grade reads the state again.
- A card or deck create may carry its own `id`. The same create sent again returns what the first one made, so an offline write replays once; an id another learner holds is a 409. ADR 0023.
- Every write appends to `audit_log` with its actor, and every card carries `created_by`, so Activity can show what integrations and the AI wrote. A write by an app or a key also keeps that caller's id and its name as it stood, so revoking a key does not erase it from the log.
- `language` on a new card defaults to the deck's `default_language` when not given.
- Validation failures return `400 { error, issues }` with the Zod issues. Missing or bad credentials return `401 { error }`.

## Card fields

A card has one meaning string. Tags use `tags` and `card_tags`, with the legacy JSON list maintained during the compatibility period described above. These are current schema choices, not open pre-release questions.
