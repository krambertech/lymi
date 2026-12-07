import Foundation

/// A term on Smart add's pick list, as `LessonTermOut` in `packages/core/src/responses/lessons.ts`.
struct LinkTerm: Decodable, Equatable, Identifiable {
  struct Match: Decodable, Equatable {
    let term: String
    let deckName: String
  }

  let id: String
  let term: String
  let gloss: String
  let meaning: String?
  let pronunciation: String?
  let heading: String?
  let example: String?
  let keep: Double?
  let ticked: Bool
  let existing: Match?
  let formOf: Match?
}

/// An article over one read's 15,000 words, which Smart add reads only once the learner says yes.
struct LongRead: Equatable {
  let reads: Int
  let words: Int
  let left: Int?
}

/// Today's reads, once they are used up.
struct DailyLimit: Equatable {
  let limit: Int
  let resetsAt: Date
}

/// Why a shared link gives no pick list, or its cards could not be added.
enum LinkNotice: Equatable {
  case youtube(title: String?)
  case drm(service: String?)
  case noTranscript(title: String?)
  case siteRefused
  case invalid
  case unreadable
  case tooLong
  case limit(DailyLimit?)
  case aiOff
  case signedOut
  case update
  case unreachable
  case readFailed
  case addFailed
}

enum LinkStage: Equatable {
  case reading
  case long(LongRead)
  case stopped(LinkNotice)
  case picking
  case adding
  case added(Int)
}

enum LinkEvent {
  case deck(id: String, name: String)
  case source(title: String, url: String)
  case term(LinkTerm)
  /// The terms the questions' default answers leave off, since the sheet asks none.
  case questions(drops: Set<String>)
  case done
  case long(LongRead)
  case stopped(LinkNotice)
  case readLong
  case toggle(String)
  case toggleAll
  case choose(deckId: String, name: String)
  case add
  case added(Int)
  case addFailed(LinkNotice)
}

/// Smart add's read of a shared link, from the first line of the stream to the cards added.
struct LinkRead: Equatable {
  var stage = LinkStage.reading
  var title: String?
  var url: String?
  var deckId: String?
  var deckName: String?
  var deckChosen = false
  var terms: [LinkTerm] = []
  var ticked: Set<String> = []
  /// Terms the learner ticked or cleared, which a question's default answer leaves alone.
  var touched: Set<String> = []
  var problem: LinkNotice?

  var fresh: [LinkTerm] { terms.filter { $0.existing == nil } }
  var existing: [LinkTerm] { terms.filter { $0.existing != nil } }
  var chosen: [LinkTerm] { fresh.filter { ticked.contains($0.id) } }
  var listing: Bool { stage == .reading || stage == .picking || stage == .adding }
  var canAdd: Bool { stage == .picking && deckId != nil && !chosen.isEmpty }
}

/// The read's one move per event; an event the stage does not allow leaves it as it was.
func reduce(_ read: LinkRead, _ event: LinkEvent) -> LinkRead {
  var next = read
  let editable = read.stage == .reading || read.stage == .picking
  switch event {
  case .deck(let id, let name):
    guard read.stage == .reading, !read.deckChosen else { return read }
    next.deckId = id
    next.deckName = name
  case .source(let title, let url):
    guard read.stage == .reading else { return read }
    next.title = title
    next.url = url
  case .term(let term):
    guard read.stage == .reading, !read.terms.contains(where: { $0.id == term.id }) else {
      return read
    }
    next.terms.append(term)
    if term.ticked && term.existing == nil { next.ticked.insert(term.id) }
  case .questions(let drops):
    guard read.stage == .reading else { return read }
    next.ticked.subtract(drops.subtracting(read.touched))
  case .done:
    guard read.stage == .reading else { return read }
    next.stage = .picking
  case .long(let long):
    guard read.stage == .reading else { return read }
    next.stage = .long(long)
  case .stopped(let notice):
    guard read.stage == .reading else { return read }
    next.stage = .stopped(notice)
  case .readLong:
    guard case .long = read.stage else { return read }
    next = LinkRead(deckId: read.deckId, deckName: read.deckName, deckChosen: read.deckChosen)
  case .toggle(let id):
    guard editable, read.fresh.contains(where: { $0.id == id }) else { return read }
    if next.ticked.remove(id) == nil { next.ticked.insert(id) }
    next.touched.insert(id)
    next.problem = nil
  case .toggleAll:
    guard editable else { return read }
    let ids = Set(read.fresh.map(\.id))
    next.ticked = ids.isSubset(of: read.ticked) ? [] : ids
    next.touched.formUnion(ids)
    next.problem = nil
  case .choose(let deckId, let name):
    guard editable else { return read }
    next.deckId = deckId
    next.deckName = name
    next.deckChosen = true
  case .add:
    guard read.canAdd else { return read }
    next.stage = .adding
    next.problem = nil
  case .added(let count):
    guard read.stage == .adding else { return read }
    next.stage = .added(count)
  case .addFailed(let notice):
    guard read.stage == .adding else { return read }
    next.stage = .picking
    next.problem = notice
  }
  return next
}

extension LymiAPI {
  /// Smart add's read of `link`, at `POST /api/lesson-reads`, each line sent as it arrives. A
  /// refusal comes before the stream opens; a stream that ends without `done` failed.
  func readLink(
    _ link: String, reads: Int?, hint: String?, send: @MainActor (LinkEvent) -> Void
  ) async {
    do {
      var request = try request("/api/lesson-reads", timeout: 130)
      var fields = [("link", link)]
      if let reads { fields.append(("reads", String(reads))) }
      if let hint { fields.append(("hint", hint)) }
      request.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "content-type")
      request.httpBody = Data(formEncoded(fields).utf8)
      let (bytes, response) = try await URLSession.shared.bytes(for: request)
      let status = (response as? HTTPURLResponse)?.statusCode ?? 0
      guard status == 200 else {
        var data = Data()
        for try await byte in bytes { data.append(byte) }
        await send(await refusal(status, data))
        return
      }
      for try await line in bytes.lines {
        guard let event = Self.event(line) else { continue }
        await send(event)
      }
      await send(.stopped(.readFailed))
    } catch ShareError.signedOut {
      await send(.stopped(.signedOut))
    } catch {
      if !Task.isCancelled { await send(.stopped(.unreachable)) }
    }
  }

  /// Adds the ticked terms as Smart add's pick list does, each with its sentence and the link.
  func addCards(_ terms: [LinkTerm], deckId: String, source: String?) async throws -> Int {
    let cards: [[String: Any]] = terms.map { term in
      var card: [String: Any] = ["deckId": deckId, "term": term.term]
      if let meaning = term.meaning {
        card["meaning"] = meaning
        card["meaningSource"] = "lesson"
      }
      if let pronunciation = term.pronunciation {
        card["pronunciation"] = pronunciation
        card["pronunciationSource"] = "lesson"
      }
      if let example = term.example {
        card["example"] = example
        card["exampleSource"] = "lesson"
      }
      if let source = source ?? term.heading { card["source"] = source }
      return card
    }
    let outcome = try await post("/api/cards/batch?from=lesson", ["cards": cards])
    let results = outcome["results"] as? [[String: Any]] ?? []
    return results.filter { $0["status"] as? String == "added" }.count
  }

  private func refusal(_ status: Int, _ data: Data) async -> LinkEvent {
    let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] ?? [:]
    let issues = body["issues"] as? [String: Any] ?? [:]
    let detail = { (key: String) in (issues[key] as? String).flatMap { $0.isEmpty ? nil : $0 } }
    let number = { (key: String) in detail(key).flatMap { Int($0) } }
    switch (status, body["code"] as? String) {
    case (401, _): return .stopped(.signedOut)
    case (426, _): return .stopped(.update)
    case (_, "link_refused"):
      switch detail("refused") {
      case "youtube": return .stopped(.youtube(title: detail("title")))
      case "drm": return .stopped(.drm(service: detail("service")))
      case "no_transcript": return .stopped(.noTranscript(title: detail("title")))
      case "robots", "tdm": return .stopped(.siteRefused)
      default: return .stopped(.unreadable)
      }
    case (_, "link_invalid"): return .stopped(.invalid)
    case (_, "link_unreadable"): return .stopped(.unreadable)
    case (_, "too_long"): return .stopped(.tooLong)
    case (_, "long_read"):
      guard let reads = number("reads") else { return .stopped(.unreadable) }
      return .long(LongRead(reads: reads, words: number("words") ?? 0, left: number("left")))
    case (_, "daily_limit"): return .stopped(.limit(await daily()))
    case (_, "ai_consent_required"): return .stopped(.aiOff)
    default: return .stopped(.readFailed)
    }
  }

  /// Today's limit and when it starts again, for the notice that says how long until then.
  private func daily() async -> DailyLimit? {
    guard let request = try? request("/api/lesson-reads/access", method: "GET"),
      let (data, _) = try? await URLSession.shared.data(for: request),
      let body = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
      let daily = body["daily"] as? [String: Any], let limit = daily["limit"] as? Int,
      let at = daily["resetsAt"] as? String
    else { return nil }
    let format = ISO8601DateFormatter()
    format.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    guard let resetsAt = format.date(from: at) ?? ISO8601DateFormatter().date(from: at) else {
      return nil
    }
    return DailyLimit(limit: limit, resetsAt: resetsAt)
  }

  private struct Line: Decodable {
    struct Question: Decodable {
      struct Option: Decodable { let drop: [String] }
      let options: [Option]
      let `default`: Int
    }

    let type: String
    let deckId: String?
    let deckName: String?
    let title: String?
    let url: String?
    let term: LinkTerm?
    let questions: [Question]?
  }

  private static func event(_ line: String) -> LinkEvent? {
    guard let data = line.data(using: .utf8),
      let line = try? JSONDecoder().decode(Line.self, from: data)
    else { return nil }
    switch line.type {
    case "deck":
      guard let id = line.deckId, let name = line.deckName else { return nil }
      return .deck(id: id, name: name)
    case "source":
      guard let title = line.title, let url = line.url else { return nil }
      return .source(title: title, url: url)
    case "term":
      return line.term.map(LinkEvent.term)
    case "questions":
      let drops = (line.questions ?? []).flatMap { question in
        question.options.indices.contains(question.default)
          ? question.options[question.default].drop : []
      }
      return .questions(drops: Set(drops))
    case "done": return .done
    case "error": return .stopped(.readFailed)
    default: return nil
    }
  }

  private func formEncoded(_ fields: [(String, String)]) -> String {
    let allowed = CharacterSet(
      charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
    return fields.map { name, value in
      "\(name)=\(value.addingPercentEncoding(withAllowedCharacters: allowed) ?? "")"
    }.joined(separator: "&")
  }
}
