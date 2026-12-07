# Share a link

Share to Lymi in another app's share sheet. Selected text with no web link adds one card, as before ([ADR 0035](../../../../docs/adr/0035-share-to-lymi-is-a-swiftui-extension-on-the-apps-session.md)). A shared web page, or text around an `http(s)` link as YouTube and Spotify share it, runs Smart add's read of the link inside the sheet and shows its pick list, without opening the app (#1195). A link Lymi may not read says why and adds nothing.

## Reach

In Safari, **Share** then **Lymi** in the row of apps. In Notes, select a word, then **Share** in the edit menu, then **Lymi**.

## Drive

By hand, as `learner` with AI on (`PUT /api/settings/ai-consent` with `{"allowed":true,"version":1,"updated_at":<Date.now()>}`, the same body as [`card-enrich.mjs`](card-enrich.mjs)), since Maestro cannot reach Safari's page menu by label. Open the signed-in app once, then open each link with `xcrun simctl openurl <udid> <link>` and, in Safari, tap the page menu left of the address, **Share**, then **Lymi**:

- `https://youtu.be/dQw4w9WgXcQ` for YouTube's refusal, `https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT` for Spotify's.
- An article, such as `https://it.wikipedia.org/wiki/Abbaio`, for the read.
- On any page, long-press a word, choose **Share…** in the edit menu, then **Lymi**, for the one-card sheet.

A pick list needs the Worker to reach the model: put a real `ANTHROPIC_API_KEY` in `apps/web/.dev.vars` and touch `apps/web/wrangler.jsonc` so the Worker reloads it. Without one the read shows the page's title and host, then stops with **Couldn’t read the article. Try again.**, which proves the stream and its error but not the list.

`footprint -p $(pgrep -f LymiShare.appex/LymiShare)` on the Mac gives the extension's memory while the sheet is open; iOS stops a share extension near 120 MB.

## End state

The YouTube share shows that YouTube doesn't let apps read its captions, with the video's title from oEmbed, and adds nothing. With a key, the article share shows the title, the host, “N of M chosen” and the terms ticked; **Add N cards** adds them with their example and the page as their source, says “Added N cards to …” and closes. A refusal adds no card.

## Gotchas

- The sheet reads the session the app writes to the keychain, so open the signed-in app after a persona reset, or the sheet says to sign in.
- The sheet starts with AI off until the app has loaded settings with the learner's AI consent; the `learner` persona must have AI on.
- Safari's share row lists apps by recent use; scroll the row or tap **More** when Lymi is not in sight.
- Safari sends a page as a `public.url` item whose text is the page title, and a selection as text with no link, so the sheet treats an item's text as a selection only when the item carries no web link. Other apps' payloads are not logged yet.
- The extension's strings are the app's language at its last sync; switch the app's language and reopen it before checking Ukrainian or Russian.
