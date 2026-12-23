# The phone app

`apps/mobile` shares tokens, brand assets and motion presets from `packages/design`, along with the web’s component names, Onest and Lucide. This guide documents native layout and interaction differences. Lymi renders the persistent navigation, rows and icons; iOS provides sheets, share sheets, alerts, keyboard, permission prompts and action menus ([ADR 0029](../../adr/0029-the-phone-app-is-expo-react-native-sharing-core.md)). Menu icons use custom symbols generated from Lucide ([Menus](#menus)). [PRODUCT.md](../../../PRODUCT.md#surfaces) defines the phone’s role. The iOS app targets iPhone; on iPad it runs at iPhone size. Use the web app for a wide iPad layout with navigation from 768 px.

## Navigation

- The tabs are iOS's own tab bar, in Onest with Lucide icons: Today, Library, Explore and You, each an icon over its label. The chosen tab is amber on the system's lens, its icon filled in `amber-mark` and its label in `amber-text`, so the choice reads by shape as well as colour ([colour.md](colour.md#amber-means-act)); the rest stay outlined in iOS's monochrome style. `pnpm --filter @lymi/mobile tab-icons` draws both from Lucide. Tapping the current tab returns its stack to the top. Before iOS 26 it is the system's classic bar ([ADR 0034](../../adr/0034-the-phone-uses-the-system-tab-bar-and-captures-from-the-top-bar.md)).
- Pin the top bar and its glass action buttons. Tab titles collapse from large to inline at the start edge; page titles move into the centre over 96 pt of scroll with easing, while named Back becomes a round button. Long titles wrap in the page and fade into the bar as they scroll out of view. Library, decks, Sections and Explore support pull to refresh through `Screen`’s `onRefresh`. Blur and tint the bar only when content scrolls beneath it, using native iOS blur to retain the page’s background colour.
- **You** starts with photo, name and email. Tapping opens a sheet to rename or take, choose or remove a photo. Insights follows, with the month’s recall and thirty-day strip after the first review, then reminder time and learning emails, how much to review with Adapt to my memory, language and theme, Activity, feedback and sign-out. You contains the settings shown in web Settings. App language and meaning language belong to the account; theme and reminders belong to the device.
- **Your data**, between Activity and feedback, contains Import, Export library, AI services, Apps and API keys ([ADR 0036](../../adr/0036-setup-runs-on-the-phone.md)). Export opens a sheet. AI services opens the account switch, three feature rows and privacy-policy link ([ADR 0039](../../adr/0039-the-phone-sends-nothing-to-ai-until-the-learner-allows-it.md)). The other entries push pages.
- **Apps** lists connected apps with Unverified beside unrecognized names, then Add an app chips with Custom MCP last. Its empty state shows the assistant marks, Connect your first app, a description and chips directly on the background. App pages follow the shared header, Settings, Activity, How it connects and Stop structure; an alert confirms Stop ([app-pages.md](../app-pages.md)).
- **API keys** uses the web’s rows, excluding Yomitan’s key. A sheet’s ✓ creates a key and shows it once with Copy key. Revoking from ⋯ asks in an alert. A Docs group links to guides with descriptions. Publishing and deck-report links open the API reference and appear only for accounts with a published deck.
- **Delete account** is the final danger action below sign-out. Its page counts the data to erase, explains decks retained for others, offers Export library and confirms with an emailed code before signing out. Archived is the final entry in Library.
- Capture is an amber glass button at the end of every tab's top bar, beside the streak. A tap opens Add a word as a sheet from below; a long press grows iOS's menu out of it with Add a card, Smart add and New deck, so the tap stays one word's quickest way in. Explore has neither: its bar holds Filter and Search in one glass capsule, because finding a deck there is the job, and holds nothing while no deck is published, and a word is caught from any other tab.
- Library's bar holds what Library is for instead: search, then the amber plus, iOS's own menu growing out of it (Add a card, Smart add, New deck, New series, Import decks, which opens Import). The streak stays on Today.
- Search sits at the foot of the screen and rides on the keyboard, as iOS 26's own search does: a glass field and a round glass close, with a filter between them where the screen has one. The screen above it is empty until the first letters are typed, and a tap or drag that sends the keyboard away from an empty field closes the search. Every search on the phone uses `SearchBar`.
- A deck opens on one summary plate, the count to review beside the deck's size, its cards' states as one bar with their counts under it, then a full-width Review. Once Review scrolls under the bar, the tab bar's accessory takes over, showing how many and a play button as Podcasts shows what is playing; scrolled back, it goes. Before iOS 26 there is no accessory, so the deck's own Review is the only one.
- Under the plate sit Filter and Sort. With filters on, Filter is ink, as a chosen chip is, with how many are on in a `canvas` badge, and the filters themselves are read and removed in its sheet ([Sheets](#sheets)). While the list is filtered, the summary plate, its Review and the accessory still mean the whole deck; the filtered cards are reviewed by Select cards, Select all, then Review due or Review all in its Actions menu, as on the web.

## On Android

Android uses the same screens, tabs, copy and themes, with Material conventions for system navigation and controls. Platform differences belong in `src/ui` and `src/theme`, through `.android.tsx` files or shared constants, rather than branching in screens or data code.

- The tabs are Material's navigation bar in the web rail's colours: `rail` behind, every tab labelled, and the chosen tab on a `rail-chosen` pill with its icon filled and amber, as on iOS, never the wallpaper's colours.
- A page's back is a bare arrow, and its title docks at the start beside it as the page scrolls. A tab's bar keeps the streak and the amber capture.
- Back does what the screen's own close does: in a review it ends on Review done, and Welcome steps back through its questions.
- Android uses Material bottom sheets with the `sheet` background, Lymi row groups and Lymi’s grabber. Form sheets fill the window. Button actions use Lymi menus with the same icons as iOS; Android 12 and later add blur through `ui/blur-root.tsx`. Long-press actions use a sheet. All stacks share the setup in `ui/stack.tsx`.
- Android takes both screen edges for Back, so a swipe that mirrors iOS's edge swipe, such as taking back a grade, starts anywhere on the card (`ui/edge-swipe.ts`).
- A question or notice is Material 3's dialog (`ui/alert.android.tsx`) in the room's `plate` and `ink` with Onest: the safe button in `ink`, a destructive one in `danger`, any other in `amber-text`, and three buttons stack. Back and a tap outside close a notice, or a question with a cancel button. React Native's own alert would draw the theme's AppCompat dialog, so every call goes through `alert` in `ui/alert.tsx`, which is iOS's alert on the iPhone, and Oxlint refuses the import and the global `alert` elsewhere.
- Status-bar icons follow the app theme. The keyboard, time picker and permission prompts use system controls.

## How a screen arrives

| Motion | For | Leaves by |
| --- | --- | --- |
| Push from the side | A page to read or work in: a deck, a card, a series, Insights, Activity, a deck in Explore | The named back, or a swipe from the start edge |
| Sheet from below | A task with an end: Add a word, New deck, Edit card, a choice list such as the daily goal, the card menu in a review, the streak | A swipe down, with detents where the task grows |
| Cover from below | A mode that takes the screen: a review | X, or pulling the top bar down |
| Fade in place | A mode that replaces the screen: Welcome and sign-in | Finishing, or Skip for now |

This is [overlays.md](overlays.md)'s rule in iOS's own navigation: from the side means back, from below means swipe down.

The phone streak opens as a peek sheet showing the current streak and today’s progress; expand it to see the month, then swipe or use the arrows to page back to the first review’s month. On web touch layouts it instead opens as a full-screen page ([streak.md](../streak.md)). Before opening the goal sheet, expand the streak sheet to full height so the new sheet can stack over it. Return to peek height when the goal sheet closes. Apply a preset after dismissal, use − and + for a custom value, and explain when a connection is required.

## Components

The phone's components are in `apps/mobile/src/ui` under the web's names, and follow [forms.md](forms.md), [buttons.md](buttons.md) and [chips-and-marks.md](chips-and-marks.md). They differ in these ways:

- Every control is 44 pt, so a `md` button is at least 44 pt tall and `sm` reaches 44 pt through its hit area. Button heights are floors: a label grown by Dynamic Type grows the button, and a long one wraps.
- `xl` is Today's Review button alone, 64 pt with a 20 pt label as on the web. Buttons that stack at the foot, such as the end of a review and Welcome's Continue, are `lg`, 48 pt, since three at 64 pt outweighed the count above them.
- `Sheet` uses iOS presentation, supports dragging and sizes to its content. Centre the title and description. `SheetHeading`, `SheetNote` and `SheetError` align 16 pt inside a panel; use their shared insets. Row groups are inset 16 pt from the sheet edge and separated by 12 pt, with full-width dividers and 52 pt rows. Reserve icon or check slots consistently within a group. Use red for removal, a check for selection, a muted chevron for navigation and `value` for a trailing count. Peek sheets expand to full height, where iOS makes the background opaque.
- `Select` uses sheet rows with optional descriptions and applies a choice after dismissal. For more than fifteen fixed options, use a searchable list: focus search on open, keep the list height fixed, highlight the first match for Return, dismiss the keyboard on drag and let the first tap select a row even with the keyboard open. [Sheets](#sheets) defines the presentation types.
- A sheet's own controls float on it as glass: a round 44 pt button in each top corner, close at the start and the sheet's action at the end, tinted amber, with a glass pill between them for what the sheet works in, such as the deck.
- Chips come in `sm` and `md`, and a state chip is one size wherever it shows, Forgotten included; the AI badge is the `sm` chip. A due count has one size. The web's `xs` chip, `lg` chip, `lg` due count and `xs` icon button have no phone use yet.
- `Switch` is drawn by Lymi, amber when on, so it sits in a form beside the other controls.
- Every error line is `FieldError` from `ui/field.tsx`: the alert icon centres on the text's first line however it wraps, and VoiceOver reads it as it appears. It starts 4 pt in, where `FieldDescription` and a form's other lines outside a plate start, or flush (`flush`) under a field drawn as a line with no box, as in Add a word. Oxlint refuses a hand-made one.
- Every spring comes from `@lymi/design`: `withSpring(value, spring(PRESET))`, or `springIn(new Builder(), PRESET)` for a layout animation. A single physics value such as `.damping(18)` keeps Reanimated 4's heavy defaults beside it and overshoots, so Oxlint refuses it.
- Tabular figures are for a figure on its own that changes in place or lines up in a column, such as a due count. A number inside a phrase, such as "21 cards", keeps Onest's own figures, or a 1 sits apart from its neighbours.
- React Native ignores `text-end` and `text-start`, so end-aligned text takes `TEXT_END` from `theme/type.ts`, and Oxlint refuses the classes.
- A card's own words, its term, reading and example, pass the card's language to `Text` as `lang`. React Native's text carries no language, so on a non-Japanese iPhone the system's fallback from Onest gives kanji that Chinese shares their Chinese forms; for a card whose language names a script face (`languageScript`), `Text` draws that script's runs in the first face of its `--face-<code>` token, Hiragino Sans for Japanese and PingFang SC or TC for simplified or traditional Chinese, and leaves the rest in Onest, as the web's `:lang()` rules do. A reading written in letters, as pinyin and Jyutping are, keeps a word space's room in all, an eighth of its size each side (`readingInset`), so a syllable wider than its characters never runs into the next. Android's fallback has no family to name, so it keeps the device's choice.
- A card's term is `TermText` and its example `ExampleText`, both from `ui/term-text.tsx`: they choose between drawing a reading and plain text, so no screen asks for a term's reading itself. A screen draws a whole example, with its translation and speaker, through `ExampleLines`, which drops the inset block for an example with no language and no audio, as on the web; review passes `quiet` for its quieter ink. Furigana is `Furigana` from `ui/furigana.tsx`. React Native has no ruby, so each run is a column with its reading over it, and the columns wrap: a run with a reading never breaks, plain kana and kanji break between characters, and a closing mark or small kana stays on the line before. Readings follow [type.md](type.md#languages-readings-and-stress)'s shared proportions, in points and scaled with Dynamic Type, so every line of a Japanese term stands a reading's height taller whether or not it has one. A hidden reading keeps its room and fades in at the reveal. VoiceOver hears the reading in place of the kanji while it shows, and the term as written while it is hidden. A list of Japanese terms keeps the room on rows without one (`room`), as the web's deck does. A term's forms flow after it as `tail` and wrap with it; a row cut at its lines ends in an ellipsis and keeps the ★ (`after`) past the cut. Text with no reading to draw stays one plain `Text`, and only a review cue, which passes `hidden`, sets up the fade. A Russian term whose pronunciation marks its stress is drawn as that marked form, за́мок, in the same plain `Text`; `hidden` draws the plain term instead, with no fade. `ExampleText` given the learner's Known pairs (`known`, from `useKnownReadings`) keeps a reading's height over a word they know, with no width and nothing drawn, and VoiceOver hears that word as written.
- Use `DragList` from `ui/drag-list.tsx` for reordering. A trailing grip starts the drag, other rows shift to show the destination, and dropping saves. Each row also exposes Move up and Move down to VoiceOver. Sections in Edit and Series order use it.
- A bar that floats above the tab bar, such as the selection toolbar, goes through `useFloatingBar`: the root draws it, since only the root knows where the screen ends, it leaves when its screen loses focus, and a toast rises above it. It slides in rather than fading, because glass that starts transparent never draws its effect.
- Use `Screen`’s `list` for lists that can contain hundreds of rows. It mounts nearby rows only; memoization limits redraws to changed cards. Rows with native long-press menus are expensive to mount, so a full deck must not render at once.
- A stepper's − and + repeat while held (`IconButton`'s `repeat`) and dim at the bounds.
- A page's intro sentence is `Screen`'s `description`, held 8 pt under the large title. A page whose header holds its name passes `titleAt`, so the bar's title arrives as the name goes under the bar, and a page with its own `ground` colours its bar with it.

The native design screen at `lymi://design` shows component states, like `/design` on web. Each canvas has its own theme switch.

## Empty states

`EmptyState` in `ui/empty-state.tsx` is every place with nothing to show, following [empty-states.md](empty-states.md)'s rules in one component rather than the web's several. Why the place is empty picks the icon, and where it sits picks the size.

- **Kinds:** `start` for nothing made yet, `noMatch` for a search or filter that matched nothing, `failed` for a read that failed, and `offline` for a place that needs a connection the phone does not have. Only `failed` is red; being offline is no failure. `LoadFailed` in `ui/load-failed.tsx` chooses between those two for a read, or for every read a screen needs.
- **Sizes:** `page` when the whole screen is empty, large and centred in the room the bars leave, with a primary button; `inline` inside a plate already on the screen, which is its surface, with a small secondary button. It never brings a plate of its own.
- The icon sits in a soft disc, never the lantern, and the title names what is missing: "No decks match “map”", not "Nothing here". Still loading is a skeleton, never an empty state.

## Sheets

Sheets present from the bottom and support swipe dismissal. Choose their type from the task’s content; the type determines presentation and background fills:

| Kind | For | Built with | Surface | Fills |
| --- | --- | --- | --- | --- |
| Row sheet | A choice or a one-field edit over the screen: a `Select`, Filter (which saves), a deck's name, a section's name, the learner's name and photo, the hint | `Sheet`, inside the screen | iOS's glass, untinted, at the height of what it holds | On-glass |
| Peek sheet | A screen to glance at that drags up for more: the streak, the cards an Activity row wrote | `Sheet` with `more`, or a route presented as `formSheet` with detents | Glass while it peeks; iOS makes it opaque at full height | On-glass |
| Short form | A form that fits on one screen and is done in seconds: Add a word, Edit card, New deck, New series, Share deck | A route presented as `formSheet`. Add a word, Edit card and New deck open at full height, so iOS draws them opaque; New series sizes to its fields and Share deck peeks | Glass below full height; opaque at full height | On-glass, reading on either |
| Long form | A form that scrolls or holds long text: feedback, Choose decks, Smart add | A route presented as `formSheet` at full height | Opaque, the sheet colour | The room's own, since on-glass fills vanish against an opaque sheet |

- Glass wherever the task is quick; opaque where the learner reads or types at length. A form that grows several sections or a long text field becomes a long form. iOS draws any sheet opaque at full height, so a short form stays glass only while it opens below full height.
- When glass is disabled, Reduce Transparency is enabled or iOS is older than 26, use the opaque sheet background and normal theme fills for groups. Check each sheet in this fallback state.
- Use a row sheet for a one-field edit. Its title names the field, so omit a duplicate label. Use `bg-glass-plate`, 44 pt for one line, and grow with content. Multiline fields use `MULTILINE` from `theme/type.ts` for top alignment. Start paragraph-length fields, such as AI instructions, with a taller input.
- `Sheet` owns the header: a centred `text-md` title and optional description. Forms and multi-select lists use `save` for close at the start and an amber ✓ at the end. ✓ and the keyboard’s done key save; close and swipe cancel. Immediate-choice lists have a title without action buttons and dismiss on selection or swipe. Command sheets and content-led peeks may omit a header. Use the header action rather than a full-width save button below a field. The design screen demonstrates each header state.
- `Sheet`’s optional description is centred below the title and limited to two lines in every language. Explain an effect, rule or connection requirement that the rows cannot convey. Omit instructions that merely describe how to use the rows. Put group-specific guidance in `SheetNote`. Leave 20 pt between the header and first group.
- Use a stepper for numeric choices such as a custom daily goal. It preserves the sheet height and avoids opening a number keyboard with another Done action.
- A form keeps its fields as labelled lines with no box ([Add a word](#add-a-word-and-edit-card)); only a card's term is set large. Once something is typed, a swipe asks before it throws the draft away.
- One of a list runs once the sheet has gone, everywhere. Several of a list are ticked as a draft that ✓ saves, as Filter, a card's tags, how it's asked and the fields AI fills do; close and a swipe leave them as they were.
- Filters sit in one sheet that saves, titled Filter, with how many cards the drafted filters keep centred under the title as `Sheet`'s `subtitle`; its ✓ applies them. Every filter is a `SheetHeading` over one plate of rows whose labels share a line: State's checkboxes, Due's Any time, Today and This week as a radio, each with the cards it keeps, then Section and Tags, each shown only when the deck has some, as one row each, its icon in the slot and its label naming what is picked or Any section and Any tag, that opens its list on a second level of the same sheet. There a back chevron takes close's place, the list keeps the first level's height and scrolls within it, since iOS snaps a sheet to a new height rather than gliding, and it fades in from the side the learner is going toward; past fifteen rows a search field leads, as a long `Select`'s does. Under the last group, Reset filters is a centred text action with its icon, set apart from the sections because it acts on the whole sheet, shown once anything is drafted. Filter is the one sheet with a second level.
- A row sheet never opens a sheet, the camera or the photo library over itself, and never moves to another screen while it is open. A row that needs one closes the sheet and acts once it has gone. Two sheets are the exception, because what is chosen comes back to them: iOS's camera and photo picker open over Add a word's picture sheet, where the picture is described, and the photo picker opens over the hint's sheet in review. A form may open a row sheet over itself, which stacks on it, and so may a part-height sheet, which first rises to full height, as the streak does for its daily goal, because iOS pushes it out of view under the new one otherwise.
- A `formSheet` route lays out at most a header and one scroll view. A header beside the scroll view takes `collapsable={false}`, or iOS lays the scroll view over it.
- Every row sheet has a title in its header. A peek sheet and a form carry their controls as glass in the top corners, as a sheet that saves does.
- A form's header is one shared row: close at the start, named Cancel when leaving discards something and Close when it does not; its name centred at `text-md`, or a pill for what it works in, such as Add a word's deck; the one action at the end. Nothing under it repeats the name as a large title; a line saying what the sheet is for comes first in the content.
- A field or search box on a sheet iOS has made opaque at full height fills with `glass-group`, as Add a word's deck search and picture description do, since `glass-plate` vanishes there.
- A row sheet grows to the available screen height, subtracting the keyboard while visible, then scrolls. Fade the content edge only where more content is outside the visible area.
- Animate content-height and `sheetAllowedDetents` changes through UIKit’s `animateChanges`. Patches cover `@expo/ui`’s `Sheet` and react-native-screens’ `formSheet` routes. Do not mask snapping with a fixed height. Initial presentation, Reduce Motion and a `Sheet` following a moving keyboard apply changes immediately. A `Sheet` with `more` uses `presentationDetents` and keeps its peek height fixed while open ([motion.md](motion.md#timing)).
- A row sheet's groups fill with `glass-group`, a faint ink tint in light theme and the glass plate's white in dark theme, with no border, so they still read when iOS turns the sheet opaque at full height.

## After an action

The phone keeps the web's rule ([overlays.md](overlays.md)): what can be undone happens at once and offers Undo, and a question comes only before what cannot. Archiving a card or a deck, moving a deck between series and restoring from Archived never ask. Leaving a shared deck and deleting a series ask in the system's alert (`alert` from `ui/alert.tsx`), the safe button named for what stays and the destructive one last.

- Toasts are 44 pt glass capsules with at least 90% text-colour opacity over blur, preserving 4.5:1 text contrast. Position them 12 pt above the bottommost controls or safe area. `ToastFloor` measures this clearance; screens presented above the root provide `ToastScope` and `ToastHost`. Use one sentence on at most two lines, one optional amber action, usually Undo, and an icon. Display for ten seconds with an action or five without (`ACTION_TIMEOUT`); pause while touched, support downward or sideways dismissal and stack like web toasts. Dark-theme toasts use a light fill. Announce them through `AccessibilityInfo.announceForAccessibility`.
- A toast follows the learner off the screen the action closed, so archiving a deck lands on Library with its Undo.
- `Notice` in `ui/notice.tsx` is a message inside a screen, in `neutral`, `good`, `warning` or `danger`. iOS ignores `accessibilityLiveRegion`, so it announces itself; a screen never builds its own notice.
- Where the screen itself is the answer, it changes in place instead: Explore's Add settles into In Library and Archived keeps a restored row with Undo. A sheet that stays open for more, such as Add a word, hosts its own toasts over its chips, since the app's sit under the sheet. The toast for a failed write that has no message of its own goes to the host in front; a sheet with no host covers it, so a write made there shows its error inside.
- An error is a toast with a red icon, named for what failed ("Couldn’t move “Verbi”."), and its action retries when retrying can help. A field that will not take its value says so under the field. The alert is kept for a question the learner must answer, such as signing out with work not yet sent.
- A write that queues offline says once that it is saved on this phone, where Saved would show. A row that needs a connection is dimmed with Needs a connection as its detail before it is tapped: the label and icon fade, and the detail keeps its contrast.

## Menus

Commands from a button are iOS's own menu, `ActionMenu`: it grows out of its button in Liquid Glass, a drag through it picks, and VoiceOver reads it as a menu. The bar's ⋯ and Library's plus are `bar` and `primary` glass buttons; a list row's ⋯ is a bare `row` glyph. Its rows run from the most to the least used, and a removal (Archive, Leave, Remove) sits last in a group of its own, which iOS draws red. The same thing has the same rows in the same order wherever its menu opens, and the same job has one label everywhere. iOS draws the menu, so each Lucide icon in `ui/icons.tsx` is also a custom SF Symbol: `pnpm --filter @lymi/mobile symbols` (with SwiftDraw installed) draws the new and changed ones into `assets/symbols`, a config plugin copies them into the app at prebuild, and `pnpm check` fails when an icon has no symbol or a symbol no icon. A new icon therefore needs that command and a native build. A menu has no title when the thing it acts on stays in view.

A sheet takes over from the menu when a choice needs a second line, a long or searched list, or editing; when the trigger is the content itself, as a revealed card in review is; or when it is a filter.

A list row also opens iOS's context menu on a long press, through `RowMenu`: Library's and Today's deck rows, a card in a deck and in search, a section's heading, and a deck in Explore. Its rows are the ones that thing's ⋯ or page offers, in the same order, and only those the learner may take: a member's card has no Edit, Move or Archive. Its icons are the same custom symbols. Where it helps, the row lifts a preview: a deck's page, an Explore deck's page, a card's revealed side, sized to what the card holds. Each menu row is also a VoiceOver action on the row, since a long press is never found by ear, and a tap on the preview opens what it shows. Archived rows have none, since Restore already sits on the row.

## Add a word and Edit card

Adding and editing use the same form. Add a word opens a sheet with close, deck and Add in its header, then a large term field and meaning with the keyboard open. Fields have small labels above unboxed lines and wrap as needed. Return moves from term to meaning, submits from meaning and inserts a line break in notes.

The card's other text fields, pronunciation, example, notes, hint and source, show only once they hold something. While empty, each is a chip over the keyboard, after the AI's fill, and a tap adds that field after the fields already shown, with the keyboard on it, so a field appears where the learner is looking and a learner who never uses a field never sees it. It arrives as a plate does, the form scrolls to keep it in view, and it stays in view as it grows. Every chip looks the same whether it holds a value or not; its label is the value, and a chosen picture shows small in place of its icon. Only AI's chip takes a colour, since it is a switch. The example's translation has no chip and no name of its own: once the example holds text, a block indented under it behind a 2 pt `edge` hairline holds its own small Translation name, with the AI's mark beside it, over the translation at the fields' size in `ink-secondary`, its hint in `ink-faint`, so it reads as part of the example and still as text to edit. With nothing typed it says the AI translates it after the save where the deck lets it, and otherwise offers to add one. A hint's picture has no chip or name either: it sits at the end of the hint's first line, so it reads as part of that field. A 20 pt picture-with-a-plus in `ink-muted`, 44 pt to touch, opens the photo library in one tap with no crop. A 36 pt thumbnail then takes its place, ending on the form's margin; pressing it replaces the picture, and a small × on its top corner archives it, or clears one not saved yet. Words wrap beside it, never under it, in room kept in both states, so the field never changes height. It has no description field; one an app sent stays until the picture is replaced. A hint that is only a picture shows the field. The card page keeps the fixed order. The chips run from the one used last on this phone, read once as the form opens so none moves under the finger; AI's fill stays first.

The deck, the section when the deck has any, the picture, how it's asked and the tags are choices rather than text. Each opens from its chip, the deck from its pill, as a row sheet over the form, sized to what it holds. The keyboard leaves while the form holds its place, and the chips sink and fade as the sheet rises; once the sheet has gone, the keyboard returns on the term and the chips rise back one after another ([motion.md](motion.md)). A deck or a section is chosen with a tap, which closes the sheet; how it's asked is the deck's modes or modes ticked here, kept with ✓; unticking the last one goes back to the deck's. The picture modes show once the card has a picture, or while one is still ticked, and a ticked one says it waits for a picture or its description ([ADR 0014](../../adr/0014-review-modes-use-explicit-cues-and-targets.md)). Tags use the same list as Select cards' Tags ([library-decks-and-cards.md](../library-decks-and-cards.md)): a field finds a tag or offers Create for a new name, the tag typed listed first and then those starting with it, and Return takes it; below, the card's tags, then the deck's, then the learner's others, each ticked on or off as a draft that ✓ keeps. A card at twenty tags offers only taking one off. The deck sheet searches past fifteen decks, as a `Select` does. The picture is taken or chosen in its sheet with a description that does not name the answer, and uploads once the card exists; one chosen offline is dropped with a line that says so. A description that names the term or the meaning says so under it, and Add or ✓ opens the picture's sheet rather than sending it. Autocorrect is off wherever the text is in the language being learned: the term, the example and the pronunciation.

Add stays dim until there is a term. The sheet stays for the next card: a toast over the chips says where the last one went, with Undo, or which deck already has it, and each add replaces the last one's. A picture that did not reach its card, its own or its hint's, says so in a toast with Try again, which sends only what is missing. A duplicate keeps the form with the term selected, as on the web. The deck, the AI choice, the picture until it is added, the source and the tags carry over.

Edit card is the same form over a card that exists, with close and an amber ✓ in place of Add, and the picture, how it's asked and the tags as chips that open the same sheets; the card's own picture can be described again, replaced or cleared; a picture that fails to save keeps the form as it was left; ✓ or Return in the last field saves, and close or a swipe down leaves the card as it was. It opens from ⋯ on the card page and from the card's menu in a review, and a tap on any field of the card page opens it with the keyboard on that field, or on Asked or Tags with that sheet open. A field the AI wrote keeps the AI's mark until it is changed, and is the learner's once saved. Only a deck's owner sees Edit card; a member reads the card.

Offer Enrich only in the card page’s ⋯ under the shared [enrichment rules](../library-decks-and-cards.md). Omit it from long-press and review menus and while enrichment is running, since iOS menus do not show disabled rows. Ask for AI permission when needed. Show field shimmers, announce start and outcome through VoiceOver, and use one failure message below the fields, including translation failures.

Archive is in the same ⋯ and the same menu. On the card page archiving goes back to the deck with Undo in a toast; in a review the card leaves at once, with Undo in a toast over the grades. Archived, the last row of Library, lists archived decks and cards with Restore, and a restored row keeps its place with Undo until the page is left.

## Smart add

Smart add opens from capture's long press, Library's plus, a deck's ⋯ and Welcome's Turn your notes into cards, as a long form at full height ([Sheets](#sheets)). Its steps are the web's, each taking the sheet's one scroll view and rising into place as the last fades: the lesson, the reading, any questions, then the list. The header carries each step's way back at the start, Smart add and its Beta chip in the middle, and the step's one action as the amber ✓ at the end, as every form's is: Find terms, Show terms, then Add with the count in its name. On the list the middle is the deck, as a glass pill that opens its `Select`.

- **The lesson** is a plate of what was added, then the sources as rows; the beta's daily limit shows only once the day's lessons are used: Scan pages, iOS's document camera, which finds each page's edges and flattens several in one go, shown only where the device has a camera; Photos; Files, for a PDF, a photo or a text file such as a transcript, whose words join the text; and Text, a tall box with the keyboard up. Photos are shrunk on the phone before they go. With no connection the sources dim with Needs a connection, and once the day's lessons are used the amber notice of the web's sits above them.
- **The reading** is the web's lamp over the pages, the count rolling up and the stage under it, with the term just found rising in beneath them so the list is seen to fill. Stop goes back to the lesson, which is kept. Finishing is a success haptic and a beat on the finished pages.
- **The list** rises row by row. A tap anywhere on a row ticks it; holding it opens a row sheet with the term, its meaning and the line of the lesson it was read from, saved with ✓, which ticks it, and VoiceOver offers Edit term as an action. An edited term says Edited at the end of its line, so the row keeps its height. A meaning the learner writes is theirs; one emptied is left for the AI. Adding closes the sheet with a toast saying where the cards went.
- Once anything is added, closing or a swipe down asks before discarding the lesson.

## Review

- The card keeps the web's balance on the phone's ramp. The question is the word at 38 pt medium, a term as the answer 28 pt medium, and a meaning 22 pt. When the two don't fit the card, both step down together, at most twice: the question to 34 and 28, a term to 22 and 20, a meaning to 20 and 17. The steps are measured before the reveal, so the question keeps its size when the answer appears. The question is never so large its longest word must break, and grows with the text size up to 1.4×; the answer grows at most 1.3×, so it always stays below the question. The speaker follows the answer's last word and wraps with it, centred on the line at the size it is drawn, and stands whole at every text size. The example is one inset block (`ExampleLines` in `ui/example-lines.tsx`), as on the web: the sentence over its translation a step smaller in `ink-muted`, and in the top corner a speaker as a bare `ink-muted` glyph a size down from the term's; a tap on the sentence also reads it aloud, its colour unchanged, and a hold still opens the card's menu. An example with no language and no audio has no block: the sentence in `ink-secondary` over its translation. The card page draws the speaker over the same corner from outside the row's edit button, so VoiceOver reaches both; its AI badge by the label names both when the AI wrote both, and reads AI translation in full when the AI wrote only that, since a badge drawn inside a wrapping line of text lands on the words. Notes are base and muted. A long deck name shortens beside the state, and the two stack only at large text sizes.
- Grades are four plates under the card, 80 pt tall and nearly square, and the card shrinks to make room. VoiceOver says each grade's next interval in words, such as "Good, next in 3 days".
- X is a plain icon button with a 44 pt target and no glass disc, because leaving is rare.
- Pulling the top bar down follows the finger and, past a third of the screen, ends the review on the end screen, as X does. Today shows behind it as it moves.
- Native review presents a card stack; web updates the text inside one panel ([motion.md](motion.md#review)). After a grade, the next card slides from the end edge over the graded card and straightens from a slight rotation. The previous card and grades remain underneath. Reduce Motion uses a crossfade.
- A swipe from the start edge drags the top card off the same way and uncovers the last graded card, revealed with its grades and waiting for a grade, and removes that grade. It goes back one card. The pointing hand shows it once, on a learner's second card ever; VoiceOver offers it as an action on the card.
- A revealed card longer than its plate scrolls, and the hint offer floats in iOS's clear glass over its foot, so the notes show through it, where regular glass frosted them to a flat white pill, so the last line scrolls clear above it. The text fades at an edge only while more is hidden there, except under the offer, whose glass blurs it instead. The offer is one 48 pt line, the bare life buoy and "Try a hint", and what a hint is stays in VoiceOver's hint. The hold that opens the menu sits inside the scroll, since a hold on the whole plate stops a native scroll.
- **Peek at your hint** is a `ghost` `sm` Button, as quiet as Show hint, as on the web. It floats over the card's foot. The hint takes no room under the cue until it shows: peeking at it, or showing it after the reveal, glides the cue and the answer apart to make its place, rather than holding an empty gap the height of the hint.
- A hint's picture follows the web's rules ([library-decks-and-cards.md](../library-decks-and-cards.md)): it sits under the hint's words, or alone beside the life buoy, at up to 120 pt or 16% of the screen, and Peek at your hint reads the same with or without one. A peek shows words and picture and locks Easy; after a reveal without a peek a hint with a picture shows by itself, and words alone wait for Show hint. The card page shows it under Hint at up to 140 pt. A picture that cannot load says so in its place. The menu says Edit hint for a hint that is only a picture, and such a card is never offered one. A picture with neither words nor a description is named Picture to VoiceOver.
- Holding a revealed card opens its menu as a sheet of rows; a tap does nothing, so the menu never opens by accident. A hint is written in a sheet with the keyboard up rather than in place under the word, which the keyboard would cover; its header's ✓ and the keyboard's done key save it, as every sheet that saves does. Draft under the field puts the AI's hint in it to edit, and reads Another draft while the field still holds that draft; it is one `ghost` `sm` Button throughout, as on the web, whose label reads Drafting… while its loader turns in the sparkle's place. Under a hairline at the foot of the same plate, one 44 pt row holds Add a picture, then a 32 pt thumbnail with Replace and Archive or Clear, so Draft stays with the words it writes. A picture with no words is a hint; ✓ asks for one only when there is neither and there was no picture to remove. Once saved, the card on screen shows it without leaving the review. A picture that fails to save says so and keeps the sheet with the words and the picture in it. A swipe down keeps what was typed, as every one-field sheet does. Pressing Easy after a peek says why in a tip over the grades.
- After each grade, use the shared flame pulse and particle animation.
- At the end the lantern's light reaches the edges of the screen. Review forgotten leads with the Forgot mark, as on the web.

## Insights

Insights retains the web’s chart order ([insights.md](../insights.md)). Recall has its own panel with period control and chart. Consistency, Cards and Ahead are rows in one panel, with explanatory text below each number and figure. Cards uses one segmented state bar; Ahead shows seven unlabelled bars. Day by day shows two months, opens on today and supports swiping through the year. A tap updates the day description below the grid, initially today’s. Often forgotten follows with term, forgetting frequency and a link to the card’s deck.

## Activity

Activity is the web's list ([activity.md](../activity.md)): day headings over plates of rows. On the phone the next page loads as the end of the list comes near, with a spinner at the foot and Try again only when it failed, and the last row waits for the next page while it may continue there, so no count above the foot grows. A row that wrote cards opens them in a sheet over the list rather than in place, so the day keeps its shape; it peeks at the first six and drags up for the rest. A card or a deck opens its deck in Library. An import opens its page and an export its sheet, as on the web ([ADR 0036](../../adr/0036-setup-runs-on-the-phone.md)). A kind of row a newer server sends reads as a change to its deck, and a file's stage or format it does not know is named neutrally, never as finished or as a Lymi file. Activity is not kept on the phone, so opened with no connection it says it needs one.

## Welcome

On the phone, Welcome asks its questions as full-screen steps that fade in place of Today: one question to a screen with its answers as whole plates, no progress bar, and Continue as the `lg` button at the foot, where the thumb is. The web starts directly on Today with its first-run guide; [onboarding.md](../onboarding.md#on-the-phone) owns both entry flows. Until the first review, Today draws the getting started guide as a path from the lantern, with the current step as its one plate, then the Ready-made decks banner and the offer to connect an AI assistant.

## Opening

The launch artwork is an unlit lantern on each theme’s background, generated by `apps/mobile/scripts/splash-images.mjs`. During a cold start it lights, expands the background light, then moves into Today or signed-out Welcome while the background contracts. Deep links to other screens crossfade in place. [motion.md](motion.md#opening-the-phone-app) specifies timing. Do not wait for data; the destination handles loading. Returning from the background does not replay the sequence.

## Update Lymi

When the Worker no longer serves the installed release, the whole app becomes one screen: the lantern, Update Lymi, a line saying unsent reviews and cards are kept when there are any, and one amber Update that opens TestFlight or the App Store. It has no close and no way back, because every request would be refused. It is a route guarded ahead of every other, so an open review closes under it and a widget or notification link lands on it. ADR 0032 owns when it shows.

## Offline

The phone keeps its query cache in MMKV for 30 days, as long as an unused session lasts, and fetches every deck's cards, sections and draw once while online, as the web does ([ADR 0023](../../adr/0023-offline-writes-queue-on-the-device-and-replay-in-order.md)). A cold launch with no connection opens Today, Library and each deck as of the last sync, and a review runs on the kept draw. A refresh that fails keeps the last good copy on disk, and warming that the connection cut short picks up on reconnect and on return to the front. Each query is kept under its own key and a write stores only the queries whose data changed, so a library of thousands of cards is not written again on every grade. The cache is versioned by the shapes the screens read rather than by the app's version, so an update fetched online never empties the next launch offline; it belongs to one learner and one Worker, and is forgotten when either changes.

A review downloads the pictures of the card on screen and the next three, the card's own and its hint's, into the phone's cache folder, so they show with no connection. It keeps the newest 60 and drops them all when the learner signs out or changes. A replaced picture has a new id, so an old copy is never shown.

While a screen shows what was kept, one muted line with a cloud at its top says so and since when: "You’re offline. Showing your cards as of 14:05." It is not an error and asks nothing. Today counts what is due from the kept draw and this phone's grades, because the decks' counts miss everything since the last sync. With nothing kept yet, Today says it couldn't load and offers to try again. Coming back online says nothing: queued grades and writes send, the screens refresh, and the line goes.

Signing out asks first when grades or changes made offline have not landed, as the web does, then forgets this learner's cache, outboxes and Add a word's choices; the theme and the reminder stay with the phone.

## Haptics

A haptic answers a touch or marks the goal. These are all of them, each a moment in `src/theme/haptics.ts`, which plays the iOS haptic below and, on Android, the system constant nearest it; an ordinary press stays still on Android, as Material's controls do:

| Moment | Haptic |
| --- | --- |
| Reveal | Light impact |
| Every grade, Forgot included | Soft impact |
| Undo, or crossing the line while pulling to end | Selection |
| The daily goal | Success |
| The end of a review | A faint tick under each ember; when the day has just turned, a tick as the spark leaves the flame, a tap as it lands in today's light and one warm pulse as the run's flame catches, through Core Haptics. Under Reduce Motion only the pulse, at once |
| Starting a review | Medium impact |
| Choosing a row in a sheet, or a New deck purpose | Selection |
| Picking up a row to drag, such as a section in Edit | Medium impact |
| A dragged row passing a slot | Selection |

## Sound

One sound, when the daily goal is reached. It follows the silent switch, and You has a setting to turn sound off entirely.

## Glass

Use Liquid Glass for navigation and overlays: the tab bar, top-bar buttons and sheets. The capture action is tinted amber. Reading content, including review cards, uses opaque panels. Additional tinted-glass uses need evaluation on a device. Reduce Transparency and iOS before 26 use opaque fallbacks ([surfaces.md](surfaces.md#on-glass)).

## Platform constraints

What iOS, Android, React Native, Reanimated, expo-router and Material require of the shared components in `apps/mobile/src/ui`. A constraint that a wrong call could break is held by the component's props or by a rule in `oxlint-plugin-lymi`, and this section names only its reason; the rest has no check, so keep it when changing the component.

### Screen

`ui/screen.tsx`. `titleAt` and `actionsArrive` follow the measured header, so their types require `header`: without one the bar's actions would never arrive. `scrollKey` moves the scroll view, so it excludes `list`.

- Where the title rests is a React style, and the animated style adds only what scrolling changes, which is nothing at the top of the page. Android can drop the first write of an animated style after mount, which left titles missing until the page scrolled (#762). The bar's title stays hidden until the header is measured, and a short header still starts with it hidden, so it never flashes in.
- A worklet copies what it closes over, so the title's worklet reads `hasHeader` rather than the header's elements; Oxlint refuses an element inside a worklet.
- `contentInsetAdjustmentBehavior` is `never`: the pinned bar already clears the status bar, and iOS's tab bar would add the inset again.
- Android ends content above Material's tab bar instead of running it underneath, so a page leaves `END_ROOM`, 64 pt, for the floating bar there.
- Back's name is measured again when the name or the text size changes, so it is never clipped to a stale width, and stops at 42% of the screen, so it never pushes the bar's actions off.
- A long-press preview is drawn inside its page's own scroll view, where a list cannot nest, so it lays out the first twelve rows. It has no status bar to clear, and nothing in it can be tapped, so it has no bar.
- iOS blurs what scrolls under the bar through a mask that reads only its gradient's alpha. Over a page's own `ground` the bar takes that colour, so it lays no grey band across it.
- `past` reports its first value too, so a page already scrolled says so when its point moves.

### Sheet

`ui/sheet.tsx`, `ui/sheet-frame.tsx`, `ui/sheet-frame.android.tsx`, `ui/sheet-focus.ts`. The header draws only under a `title`, and the back chevron only in a header that saves, so the types require them.

- iOS lifts a sheet over a keyboard its field brings up. The sheet gives up that room frame by frame as the keyboard rises, and what no longer fits scrolls.
- A sheet with `more` fills its frame rather than sizing to its rows, so its top shows while it peeks. At full height iOS turns the glass opaque, `plate` by day and `sheet` at night, so the scroll's soft edges take those colours.
- Android's sheet is its own window, where `autoFocus` raises no keyboard: a field spreads `useSheetFocus`, which focuses it once the sheet has risen. Oxlint refuses `autoFocus` inside a `Sheet`.
- On Android a hidden sheet does not rise again, so one reopened while still sliding away mounts anew. The app's own slide and the learner's swipe can both end a sheet, and only the first counts.
- What a row chose runs after the sheet has gone and the screen's window has its focus back (`ui/window-focus.ts`, at most half a second), or the screen or field it opens gets no insets or keyboard.
- Material's drag handle takes a 48 dp row above the sheet's padding, so Lymi's grabber floats over it, as iOS's does.

### Picture uploads

`capture/picture-writes.ts`. Add a word, Edit card and the hint's sheet all save a card's pictures through it.

- Expo's `fetch` refuses React Native's `{ uri }` form parts, so an upload sends a file object from `expo-file-system`.
- A full-size photo can pass the server's 10 MB, so a hint's picture over 2048 px on its longest side is scaled down as it uploads.
- Both pictures share the card's `imageVersion`, so they go one after the other, each against the version the last one left.
- The first upload or archive names the version the learner saw when they chose, never the one a save of the words returned, so a picture added elsewhere meanwhile is refused rather than replaced unseen. The card is read again, the alert says the picture changed, and the next save goes through. An upload whose answer was lost is read back too, so a picture that landed can still be taken off.

### Form sheets

`ui/stack.tsx`, `ui/form-header.tsx`. Oxlint holds the header's `collapsable={false}`, a full-height sheet to `FULL_SHEET` and a stack that presents form sheets to `SHEET_STACK`.

- React Native flattens a view that draws nothing, and iOS then lays the sheet's scroll view over the header.
- react-native-screens sizes a full-height sheet on Android from a top inset it can miss after a live theme switch, which leaves its foot under the keyboard, so the sheet covers the window and is padded below the status bar.
- Android's form sheets are square unless given Material's 28 dp corner.
- The stack calls its screen layout as a function, so `androidSheetLayout` uses no hooks. Its lower-case name makes `rules-of-hooks` refuse one.

### Menus

`ui/action-menu.tsx`, `ui/action-menu.android.tsx`, `ui/row-menu.tsx`, `ui/row-menu.android.tsx`, `ui/blur-root.android.tsx`.

- The SwiftUI host has a fixed size that React Native lays out. A host that measures itself keeps a stale place when the list around it moves, and its button drifts off its row; Oxlint refuses `matchContents` on one.
- Each row sets its own tint, so an amber button's tint stays on the button. A `row` button's `target` has no meaning on the other looks, so the type refuses it there.
- Android blurs only what sits inside a blur target in the same window. `BlurRoot` wraps the screens in one, and what floats over them, the open menu included, is drawn in `over`, outside it. expo-blur divides its intensity by four on Android, so 48 is the web's 12 px; before Android 12 the menu is the plain plate.
- The Android menu is drawn at the root, takes Back before the screen in front, closes once however often it is asked, and goes when its button unmounts.
- iOS's preview view hides a row's own text from VoiceOver, so `RowMenu` takes a `label`. expo-router's link menu and preview exist on iOS alone; on Android the rows are a sheet, mounted on the long press so a long list carries none.

### Alert

`ui/alert.android.tsx`.

- One dialog shows at a time, and a second waits, so neither covers the other. The dialog closes only once React commits, so a second tap or Back before then counts for nothing.
- Compose takes Onest as one regular face and ignores a weight, so the text style's type has no `fontWeight`.
- Material caps the text slot's height to keep the buttons on screen but does not scroll it, so the message scrolls itself.

### Keyboard

`ui/keyboard.tsx`, `ui/search-bar.tsx`. Oxlint refuses React Native's and react-native-keyboard-controller's own keyboard views outside `ui/keyboard.tsx`.

- `KeyboardRoom` reads the keyboard's own height instead of measuring itself, which a sheet's offset from the top of the screen would throw.
- iOS insets a scroll view for the keyboard itself; Android's edge-to-edge window needs it done (`KeyboardScroll`).
- Android has no interactive dismissal, so a list under a search field takes `DISMISS_ON_DRAG`, and no `clearButtonMode`, so a field that sets it draws `ClearText` too. Oxlint holds both.
- Closing search blurs its field as the screen leaves, which must not close it a second time.

### Toasts and messages

`ui/toast.tsx`, `ui/notice.tsx`, `ui/sheet.tsx`, `ui/field.tsx`.

- iOS ignores `accessibilityLiveRegion`, so a component that sets it announces its words with `announceForAccessibility` too. Oxlint holds this in `ui`.
- A toast's pill is the other theme's colour, so its red is too.

### Text with a control after it

`ui/inline-control.tsx`. iOS cuts an inline view off at its text's edge, and a 32 pt button stands taller than its line. `TextWithControl` gives the text that room and takes it back as a negative margin, joins the control to the last word so it never wraps alone, and lifts it from the baseline an inline view stands on to the middle of the line as drawn. Its parts are not exported, so a control cannot be placed without the room.

### Text in a script

`ui/primitives.tsx`, `ui/furigana.tsx`.

- iOS orders a right-to-left term from its language tag, so one that opens with a Latin word still reads right. It stays on the app's start edge unless a block of it asks for `textStart`.
- Furigana's boxes set their own `direction`, since a row follows the app's. React Native cannot raise a run inside a line, so a Jyutping tone number is its own text at the top of the row.
- A box can report its place before the line has a width, so the cut at `lines` settles again for each width.
- Every screen's text is `Text`, which sets the Dynamic Type ramp and cap; Oxlint refuses React Native's own.

### Tab bar

`ui/tab-bar.tsx`. iOS keeps 49 pt for its tab bar over the home indicator, Material 80 dp over the navigation bar, and a deck's accessory 56 pt; `useAboveTabBar` adds what shows. The accessory needs iOS 26. Which decks have scrolled their own Review away is kept per deck, since a second deck page can be pushed over a scrolled one.

### Glass and surfaces

`ui/glass.tsx`, `ui/seven-lights.tsx`, `ui/drag-list.tsx`, `ui/overlay.tsx`.

- Dark glass greys a translucent amber to brown, so amber glass is opaque amber at night.
- A screen presented as a sheet gets iOS's clear glass, which shows too much through, so `useFrost` lays the sheet colour over it at 50%.
- A shadow on a clipped child breaks its corners, so the light along a glass's top edge is a border.
- A lifted row's shadow is black: `ink` glows at night, and the row fills its plate, so a token's negative spread would hide it.
- react-native-screens' full-window overlay is a view with no size on Android, so a layer over every screen is `Overlay`; Oxlint refuses the raw one.
- A floating bar leaves with its screen's focus, since another tab keeps the screen mounted behind it.

### Back and edge swipes

`ui/system-back.ts`, `ui/edge-swipe.ts`. `useSystemBack` listens only while its screen is in front, and Oxlint refuses React Native's back handler elsewhere. A swipe that mirrors iOS's back swipe takes its hit slop from `edgeSwipeSlop`, 28 pt from the start edge on iOS and the whole view on Android; Oxlint refuses a slop held to an edge.

## Outside the app

- **Widget:** one widget, two sizes. Small is the lantern with what is due; medium is the Week, the run and seven glasses with the due count. Both open a review. In a tinted or clear Home Screen the lantern has its own one-colour drawing.
- **Lock Screen:** a ring for today's goal around the due count, and a line with the count, the goal and the run.
- **Share to Lymi:** Lymi in the share sheet for selected text, from Safari, Notes or a transcript. It is Add a word inside the share sheet, with the term filled in, the page's title as the source, the meaning left for the AI, and close, the deck and Add in the top corners; Add closes it after a moment on the line that says where the card went. It opens on the deck it added to last, then moves to the learner's deck in the term's language with a short amber glow and a line that says so; a deck chosen by hand stays. A term already in the decks keeps the sheet open with the line saying which deck has it. Signed out, it says to sign in to Lymi first ([ADR 0035](../../adr/0035-share-to-lymi-is-a-swiftui-extension-on-the-apps-session.md)).
- **Controls:** Add a word and Review, for Control Center, the Lock Screen and the Action button, drawn as the lantern with a plus or a play in its glass, the metal a shade dimmer, since iOS sizes a bare plus or play to fill the button. Review's value reads "13 due · 19/25" until today's goal is met, then "Goal met"; it never mentions the streak.
- **Siri, Shortcuts and Spotlight:** Add a word, which can take the term from Shortcuts; Add a card, which saves a term, an optional meaning and an optional deck without opening the app and says “Added … to …” or “… is already in …”, picking the deck for the term’s language when none is given and continuing in Add a word when signed out or offline; Review; and Cards due, which answers how many cards are due and how the goal stands without opening the app. A Shortcut set to show in the share sheet passes another app’s text to Add a card.
- **App icon:** a long press offers Add a word, Review and Search.
- Every entry point opened while signed out lands on sign-in and then continues to where it was going.
- **Reminder:** one ordinary notification at the learner's time, only while the day is open and something is due. Its message follows how the day went ([How a review works](../../review.md#one-reminder-a-day-follows-how-the-day-went)), and it offers Review now and In an hour. The one message that names the streak is the morning after a rest day, after the fact; PRODUCT.md rules out streak pressure. Scheduling stops a week ahead, so a learner who stays away stops hearing from Lymi. It is off until the learner turns it on, in You or at the reminder question a review ends on once ([Getting started](../onboarding.md#on-the-phone)).
- No Live Activity for now.
