# Components

Look here before building anything: if a component below does the job, use it, and if one nearly does, extend it rather than drawing a second. Paths are under `apps/web/src/client`. `pnpm check:design` fails when a design doc names a component nothing exports, or a variant its source lacks.

## Primitives: components/ui

`components/ui` holds shadcn components on Base UI, one file per primitive, added with `pnpm dlx shadcn@latest add <name>` from `apps/web`. The file is ours once added.

- Keep its export names, parts, data attributes and `render` composition; rewrite its classes to Lymi's tokens. Never add shadcn's colour variables: `ink-muted` already names a text colour here, and two vocabularies would drift.
- The state variants generated classes use, such as `data-open:` and `data-horizontal:`, are copied from `shadcn/tailwind.css` into `styles.css`, because without them those classes match nothing and fail silently. Each matches Base UI's presence attributes, such as an empty `data-selected`, as well as Radix-style values.
- `pnpm dlx shadcn@latest add <name> --diff` shows what changed upstream, and an update is merged by hand.
- A primitive that changes shape by device keeps both shapes in its own file, behind shadcn's part names, and tests every part in both.

The primitives: `Checkbox`, `Combobox`, `CommandPalette`, `Dialog`, `Drawer`, `DropdownMenu`, `Field`, `Input`, `Popover`, `RadioGroup`, `Select`, `Separator`, `Slider`, `SlidingPlate`, `Switch`, `Textarea`, `Toast`, `ToggleGroup`, `Tooltip`. `Drawer` is the touch shape inside `Dialog`, `DropdownMenu` and `Select`; a call site uses those rather than `Drawer` directly. See [ADR 0017](../../adr/0017-interface-primitives-are-shadcn-components-on-base-ui.md).

## Product components: components

Lymi-owned components compose the primitives. The ones every screen reaches for:

| Need | Component | File | Rules |
| --- | --- | --- | --- |
| An action | `Button`, `IconButton` | `button.tsx` | [buttons.md](buttons.md) |
| A screen | `Screen`, `PlaceBar`, `ShellChrome` | `layout/` | [layout.md](layout.md) |
| A way back, the top bar | `BackButton`, `TopBar` | `views/shell.tsx` | [layout.md](layout.md#back) |
| The desktop navigation | `Sidebar`, built from `RailNav`, `RailRow`, `RailHeading` | `views/shell.tsx`, `rail-nav.tsx` | [rail.md](rail.md) |
| A form row and its controls | `Field` and the primitives | `ui/` | [forms.md](forms.md) |
| Two to four views | `Segmented` | `segmented.tsx` | [forms.md](forms.md#choice-controls) |
| A choice with a sentence each | `RadioCard` inside `RadioGroup` | `radio-card.tsx` | [forms.md](forms.md#choice-controls) |
| A group on a settings screen | `SettingsGroup` | `settings-group.tsx` | |
| A string to copy (an API key) | `CopyField` | `copy-field.tsx` | [type.md](type.md#monospace) |
| A card term or example, with its language's reading, stress and direction | `TermText`, `ExampleText` | `term-text.tsx` | [type.md](type.md#languages-readings-and-stress) |
| A card's example with its translation: an inset block with its speaker when it has a language or audio, plain text otherwise | `ExampleLines` | `example-lines.tsx` | [layout.md](layout.md) |
| A label | `Chip`, `StateChip`, `SourceChip`, `DueCount`, `Kbd`, `StateIcon` | `chip.tsx` and others | [chips-and-marks.md](chips-and-marks.md) |
| A notice inside a screen, or a few sentences behind an info button | `Notice` (`neutral`, `warning`), `InfoTip` | `notice.tsx`, `info-tip.tsx` | [colour.md](colour.md#amber-means-act) for the warning |
| Today before the first review | `FirstRunGuide` (web), `StartGuide` (phone) | `first-run.tsx`; phone: `apps/mobile/src/welcome/start-guide.tsx` | [empty-states.md](empty-states.md#first-run-guide) |
| Nothing to show yet | `StartPanel`, `EmptySection`, `NoResults`, `ErrorState`, `Skeleton` | `empty-state.tsx` and others | [empty-states.md](empty-states.md) |
| A row that goes somewhere | `NextSteps`, `NextStep`, `Go`, `NewCardsRow` | `next-steps.tsx` | [buttons.md](buttons.md#which-control) |
| A figure | `StatPlate` (with `ghost`), `Progress`, `SectionProgress`, `SectionRing`, `TrendLine`, `DayGrid`, `RunStrip` | | |
| A table | `Table`, `Th`, `Td` | `table.tsx` | |
| A person | `Avatar`, `AvatarEditor` | `avatar.tsx` | |
| The brand | `Lantern`, `Flame`, `Wordmark`, `Lockup`, `AppTile` | `lantern.tsx`, `flame.tsx`, `logo.tsx` | [brand.md](brand.md) |
| Another app's mark | `AppMark`, `GoogleMark`, `PublisherMark` | | [colour.md](colour.md#use-a-token-never-a-value) |

## Feature components

These belong to one feature and are listed so nothing is drawn twice.

- Cards: `CardForm`, `AddCardSheet`, `EditCardSheet`, `FieldChipButton`, `FieldChipRow`, `SectionChip`, `TagsChip`, `ModesChip`, `LanguageChip`, `CardPictureField`, `CardPicture`, `CardNotes`, `CardStream`, `ReviewTimeline`, `RecallTally`, `GradeMark`.
- Decks: `DeckCard`, `NewDeckSheet`, `NewDeckForm`, `LanguageField`, `PurposeField`, `DirectionField`, `DirectionSelect`, `LibraryBoard`, `DeckTray`, `DeckTile`, `ReadyDecks`, `LeaveDeckDialog`.
- Sections and series: `SectionManager`, `SectionNameDialog`, `ArchiveSectionDialog`, `ArchivedSectionsDialog`, `MoveToSectionDialog`, `StartEarlyDialog`, `SeriesSheet`, `SeriesForm`, `DeleteSeriesDialog`, `MoveToSeriesDialog`.
- Sharing: `InviteDialog`, `RemoveMemberDialog`, `TurnOffLinkDialog`, `CancelInvitationDialog`.
- The streak: `StreakButton`, `StreakPanel`, `StreakPlace`, `StreakWeek`, `StreakCalendar`, `SevenLights`, `GoalPicker`, `RestDayBanner`.
- Navigation: `NavLink`, `PillNav`, `AddMenu`, `LearnerMenu`, `AssistantOffer`, `AssistantMenuItem`.
- Settings: `AccountSection`, `ApiKeysSection`, `AppsSection`, `NotificationsSection`, `ExportSheet`, `ImportSources`.
- Auth: `AuthFrame`, `AuthNotice`, `PasswordField`, `Connection`, `PublicPolicyLinks`.
- Dialogs: `FeedbackDialog`, `InstallDialog`, `ShortcutsDialog`.
- Motion helpers: `FluidHighlight` (the sliding hover fill), `ErrorTip`.

## Views

`views/` holds the screens as prop-driven components, so the design page and the component tests can render them with sample data. A view takes data and callbacks as props and never fetches; its route does. Views lay out by container query ([layout.md](layout.md#container-queries)).

## Marketing site: apps/site

The pages on lymi.app share their own set of components under `apps/site/src/components`, shown live with sample content, a theme switch and a phone width at [lymi.app/components](https://lymi.app/components). That page is unlisted: it is left out of the sitemap and marked `noindex`. Build a new page from these before writing a section by hand, and add a component to the gallery in `gallery/ComponentGallery.tsx` when a page needs a new one.

- The frame: `LandingLayout` around a hero and a stack of sections, closed by `Questions` and `SignUpSection`.
- Heroes: `CardsHero` and `LanguageHero` are ready-made. A hero with its own visual is built from the compound `Hero`: `Hero.Copy` holds `Hero.Badges`, `Hero.Title`, `Hero.Lede` and `Hero.Actions` in that order, and `Hero.Visual` holds the picture. `Hero.Actions` always leads with Get started and reports its links as the `hero` place.
- Sections: `FeatureSection` puts one claim beside its demo and `Wide` puts the heading above a demo the column's width; both keep props, because their fixed order is what keeps pages alike. Anything else is the compound `Section`, with `Section.Header`, `Section.Title`, `Section.Body`, `Section.After` and `Section.Action`. `Section.Title` gives the section its accessible name, so every section has one; a heading of its own reads `useSectionTitleId`.
- Building blocks: `UseCases`, `Assurances`, `Steps`, `LanguageBento` with `Tile`, `ArrowLink`, `Breadcrumb`, `FreeBadge`, `WorksWith`. A tray takes its colour from `trayStyle` in `lib/tray.ts`.
- Demo pieces: `AssistantChat`, `LearnerBubble`, `AssistantAvatar`, `ToolCall`, `WordForms`, `SpokenWords`, `Pick`, `ReturnLane`.
- One look for each thing a demo shows, so pages read as one product. A chat is the learner in an ink `LearnerBubble` and the assistant in plain text, with `ToolCall` for its call to Lymi. The use-case showcase is the exception: each row there carries a `Speaker` mark, and the assistant's reply sits on a plate so it never reads as one of Lymi's cards. A card shown small is `SmallCard`, its label in the product's uppercase. A switch between a few options is `Picker`, its plate sliding to the chosen one. A field's source is `SourceMark`, the site's copy of the product's `SourceChip` badge, so AI keeps its one violet mark.
