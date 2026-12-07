import Foundation
import Security

/// The app group the app and its extensions share, named after the app: this is `<app>.share`.
let appGroup = "group." + (Bundle.main.bundleIdentifier ?? "").split(separator: ".").dropLast()
  .joined(separator: ".")

struct ShareDeck: Decodable, Identifiable, Equatable {
  let id: String
  let name: String
}

/// What the app keeps for this sheet in the shared keychain: `apps/mobile/src/share/sync.tsx`.
struct ShareState: Decodable {
  let apiUrl: String
  let headers: [String: String]?
  let decks: [ShareDeck]
  let deckId: String?
  let enrich: Bool
  /// Missing from a state an older app wrote, which predates reading links here.
  let ai: Bool?
  let locale: String?
  let strings: [String: String]
  let plurals: [String: [String: String]]?

  static func read() -> ShareState? {
    let query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      // expo-secure-store names the service after the key chain service and the item's authentication.
      kSecAttrService as String: "lymi-share:no-auth",
      kSecAttrAccount as String: Data("state".utf8),
      kSecAttrAccessGroup as String: appGroup,
      kSecReturnData as String: true,
      kSecMatchLimit as String: kSecMatchLimitOne,
    ]
    var item: CFTypeRef?
    guard SecItemCopyMatching(query as CFDictionary, &item) == errSecSuccess,
      let data = item as? Data
    else { return nil }
    return try? JSONDecoder().decode(ShareState.self, from: data)
  }
}

/// The sheet's text, formatted by the app in the learner's language; English until it has run.
struct Strings {
  private let table: [String: String]
  private let plurals: [String: [String: String]]
  private let locale: String

  init(_ table: [String: String]?, plurals: [String: [String: String]]? = nil, locale: String? = nil)
  {
    self.table = table ?? [:]
    self.plurals = plurals ?? [:]
    self.locale = locale ?? "en"
  }

  private static let english = [
    "close": "Close",
    "add": "Add to {deck}",
    "deck": "Deck",
    "term": "Term",
    "meaning": "Meaning",
    "meaningByAi": "Leave it empty and the AI fills it in",
    "meaningByHand": "What it means",
    "source": "Source",
    "aiOn": "AI fills in",
    "aiOff": "AI off",
    "aiLabel": "Fill in the rest with AI",
    "moved": "Moved to {deck}, the deck for this language",
    "added": "Added “{term}” to {deck}",
    "skipped": "“{term}” is already in {deck}",
    "signedOut": "Open Lymi and sign in to add words from other apps.",
    "noDecks": "Create a deck on the web first, then add cards here.",
    "noText": "Select a word or phrase, then share it to Lymi.",
    "unreachable": "Lymi can’t be reached. Check your connection and try again.",
    "update": "Update Lymi to add words from other apps.",
    "failed": "Couldn’t add the card. Try again.",
    "readingArticle": "Reading the article",
    "choosing": "Choosing the terms worth a card",
    "checking": "Checking your decks for duplicates",
    "chosen": "{n} of {total} chosen",
    "selectAll": "Select all",
    "clearAll": "Clear all",
    "nothingNew": "Nothing new in this article",
    "nothingNewBody": "Every term worth a card is already in your decks.",
    "existingHeading": "Already in your decks",
    "existingDeck": "In {deck}",
    "formOf": "Another form of {term}, in {deck}",
    "anotherCard": "May belong on another card",
    "youtubeTitled":
      "YouTube doesn’t let apps read the captions of “{title}”. To learn from it, paste its transcript into Smart add on a computer.",
    "youtube":
      "YouTube doesn’t let apps read its captions. To learn from a video, paste its transcript into Smart add on a computer.",
    "drm": "{service} doesn’t let apps read what it plays. Paste the text instead.",
    "drmService": "This service",
    "noTranscriptTitled":
      "“{title}” doesn’t publish a transcript, so Smart add can’t read it. Try another episode.",
    "noTranscript":
      "This episode doesn’t publish a transcript, so Smart add can’t read it. Try another episode.",
    "siteRefused": "This site doesn’t allow apps to read it. Paste the text instead.",
    "linkInvalid": "Share a link to a public web page. It starts with https://.",
    "unreadable": "Smart add couldn’t read this page. Paste its text instead.",
    "tooLong": "This article is too long for Smart add. Paste the part you want to learn from.",
    "readFailed": "Couldn’t read the article. Try again.",
    "addCardsFailed": "Couldn’t add the cards. Try again.",
    "aiNeeded": "Open Lymi and turn on AI to read links here.",
    "limitUsed": "You’ve used today’s lessons.",
    "noneAdded": "Those terms are already in your decks",
  ]

  private static let englishPlurals = [
    "addCards": ["one": "Add {n} card", "other": "Add {n} cards"],
    "added": ["one": "Added {n} card to {deck}", "other": "Added {n} cards to {deck}"],
    "found": ["one": "term found", "other": "terms found"],
    "longReads": [
      "one": "This article counts as {n} lesson", "other": "This article counts as {n} lessons",
    ],
    "longWords": [
      "one": "It’s about {n} word long, and one lesson covers up to 15,000.",
      "other": "It’s about {n} words long, and one lesson covers up to 15,000.",
    ],
    "longLeft": [
      "one": "You have {n} lesson left today.", "other": "You have {n} lessons left today.",
    ],
    "readAs": ["one": "Read as {n} lesson", "other": "Read as {n} lessons"],
    "limit": [
      "one": "You’ve used today’s {n} lesson", "other": "You’ve used today’s {n} lessons",
    ],
    "limitMinutes": [
      "one": "You can add more lessons in {n} minute.",
      "other": "You can add more lessons in {n} minutes.",
    ],
    "limitHours": [
      "one": "You can add more lessons in {n} hour.",
      "other": "You can add more lessons in {n} hours.",
    ],
  ]

  subscript(_ key: String, term term: String = "", deck deck: String = "") -> String {
    text(key, ["term": term, "deck": deck])
  }

  func text(_ key: String, _ values: [String: String] = [:]) -> String {
    fill(table[key] ?? Self.english[key] ?? key, values)
  }

  /// The form for `n` in the learner's language, with `{n}` as the app's Smart add writes counts.
  func count(_ key: String, _ n: Int, _ values: [String: String] = [:]) -> String {
    let own = plurals[key]
    let forms = own ?? Self.englishPlurals[key] ?? [:]
    let category = Self.category(n, language: own == nil ? "en" : locale)
    let form = forms[category] ?? forms["other"] ?? forms.values.first ?? key
    return fill(
      form, values.merging(["n": n.formatted(.number.locale(Locale(identifier: locale)))]) { a, _ in a })
  }

  /// CLDR's categories for whole numbers in the app's languages: English, Ukrainian and Russian.
  static func category(_ n: Int, language: String) -> String {
    switch language.prefix(2) {
    case "uk", "ru":
      let (tens, hundreds) = (n % 10, n % 100)
      if tens == 1 && hundreds != 11 { return "one" }
      if (2...4).contains(tens) && !(12...14).contains(hundreds) { return "few" }
      return "many"
    default:
      return n == 1 ? "one" : "other"
    }
  }

  private func fill(_ text: String, _ values: [String: String]) -> String {
    values.reduce(text) { $0.replacingOccurrences(of: "{\($1.key)}", with: $1.value) }
  }
}

/// The deck this sheet added to last, which wins over the app's own last deck.
enum LastShareDeck {
  private static let key = "share.deck"
  static var id: String? {
    get { UserDefaults(suiteName: appGroup)?.string(forKey: key) }
    set { UserDefaults(suiteName: appGroup)?.set(newValue, forKey: key) }
  }
}

enum AddOutcome {
  case added(term: String)
  case skipped(term: String, deckName: String)
}

enum ShareError: Error {
  case signedOut, update, unreachable, failed
}

/// The calls the sheet makes, as the phone app makes them, with the app's session.
struct LymiAPI {
  let state: ShareState

  /// A request with the app's session; `entry=share` tells the Worker's events this came from the
  /// share sheet, not the app.
  func request(_ path: String, method: String = "POST", timeout: TimeInterval = 20) throws
    -> URLRequest
  {
    guard let url = URL(string: state.apiUrl + path), var headers = state.headers else {
      throw ShareError.signedOut
    }
    headers["x-lymi-client"] = headers["x-lymi-client"].map { $0 + "; entry=share" }
    var request = URLRequest(url: url, timeoutInterval: timeout)
    request.httpMethod = method
    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
    return request
  }

  func post(_ path: String, _ body: [String: Any]) async throws -> [String: Any] {
    var request = try request(path)
    request.setValue("application/json", forHTTPHeaderField: "content-type")
    request.httpBody = try JSONSerialization.data(withJSONObject: body)
    let data: Data
    let response: URLResponse
    do {
      (data, response) = try await URLSession.shared.data(for: request)
    } catch {
      throw ShareError.unreachable
    }
    switch (response as? HTTPURLResponse)?.statusCode ?? 0 {
    case 200..<300: break
    case 401: throw ShareError.signedOut
    case 426: throw ShareError.update
    case 500...: throw ShareError.unreachable
    default: throw ShareError.failed
    }
    return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
  }

  /// The learner's deck in the term's language, or nil to keep the one chosen.
  func chooseDeck(term: String, source: String?) async -> String? {
    var body: [String: Any] = ["term": term]
    if let source, !source.isEmpty { body["source"] = source }
    return try? await post("/api/cards/deck-choice", body)["deckId"] as? String
  }

  func addCard(deckId: String, term: String, meaning: String, source: String, enrich: Bool)
    async throws -> AddOutcome
  {
    var body: [String: Any] = ["deckId": deckId, "term": term, "enrich": enrich]
    if !meaning.isEmpty {
      body["meaning"] = meaning
      body["meaningSource"] = "manual"
    }
    if !source.isEmpty { body["source"] = source }
    let outcome = try await post("/api/cards", body)
    if outcome["status"] as? String == "skipped" {
      let existing = outcome["existing"] as? [String: Any]
      return .skipped(
        term: existing?["term"] as? String ?? term, deckName: outcome["deckName"] as? String ?? "")
    }
    let card = outcome["card"] as? [String: Any]
    return .added(term: card?["term"] as? String ?? term)
  }
}
