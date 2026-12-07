import Observation
import SwiftUI

/// Smart add inside the share sheet: reads the shared link and lets the learner pick its terms.
@MainActor @Observable
final class LinkModel {
  let link: String
  let state: ShareState?
  let strings: Strings
  let api: LymiAPI?
  private(set) var read = LinkRead()
  /// Why the sheet cannot read at all, decided once as it opens.
  let unavailable: String?
  @ObservationIgnored private var reading: Task<Void, Never>?

  init(link: String, state: ShareState?) {
    self.link = link
    self.state = state
    let strings = Strings(state?.strings, plurals: state?.plurals, locale: state?.locale)
    self.strings = strings
    api = state?.headers == nil ? nil : state.map(LymiAPI.init)
    unavailable =
      api == nil
      ? strings["signedOut"]
      : (state?.decks ?? []).isEmpty
        ? strings["noDecks"] : state?.ai == false ? strings["aiNeeded"] : nil
  }

  var decks: [ShareDeck] { state?.decks ?? [] }

  func send(_ event: LinkEvent) {
    withAnimation(.easeOut(duration: 0.2)) { read = reduce(read, event) }
  }

  /// Starts the read, leaning towards the deck the learner added to last.
  func start(reads: Int? = nil) {
    guard unavailable == nil, let api else { return }
    let hint = [LastShareDeck.id, state?.deckId].compactMap { $0 }.first { id in
      decks.contains { $0.id == id }
    }
    reading?.cancel()
    let link = self.link
    reading = Task {
      await api.readLink(link, reads: reads, hint: hint) { [weak self] event in self?.send(event) }
    }
  }

  func readLong() {
    guard case .long(let long) = read.stage else { return }
    send(.readLong)
    start(reads: long.reads)
  }

  func stop() { reading?.cancel() }

  /// True once the cards are added, so the sheet can close.
  func add() async -> Bool {
    guard let api, read.canAdd, let deckId = read.deckId else { return false }
    let terms = read.chosen
    let source = read.url
    send(.add)
    do {
      let added = try await api.addCards(terms, deckId: deckId, source: source)
      LastShareDeck.id = deckId
      send(.added(added))
      return true
    } catch let error as ShareError {
      let notice: LinkNotice =
        switch error {
        case .signedOut: .signedOut
        case .update: .update
        case .unreachable: .unreachable
        case .failed: .addFailed
        }
      send(.addFailed(notice))
    } catch {
      send(.addFailed(.addFailed))
    }
    return false
  }

  func message(_ notice: LinkNotice) -> String {
    switch notice {
    case .youtube(let title):
      title.map { strings.text("youtubeTitled", ["title": $0]) } ?? strings["youtube"]
    case .drm(let service): strings.text("drm", ["service": service ?? strings["drmService"]])
    case .noTranscript(let title):
      title.map { strings.text("noTranscriptTitled", ["title": $0]) } ?? strings["noTranscript"]
    case .siteRefused: strings["siteRefused"]
    case .invalid: strings["linkInvalid"]
    case .unreadable: strings["unreadable"]
    case .tooLong: strings["tooLong"]
    case .limit(let daily):
      daily.map { strings.count("limit", $0.limit) } ?? strings["limitUsed"]
    case .aiOff: strings["aiNeeded"]
    case .signedOut: strings["signedOut"]
    case .update: strings["update"]
    case .unreachable: strings["unreachable"]
    case .readFailed: strings["readFailed"]
    case .addFailed: strings["addCardsFailed"]
    }
  }

  /// When more reads open, as Smart add's own notice says it.
  func limitWait(_ daily: DailyLimit) -> String {
    let minutes = max(1, Int((daily.resetsAt.timeIntervalSinceNow / 60).rounded(.up)))
    return minutes < 60
      ? strings.count("limitMinutes", minutes)
      : strings.count("limitHours", max(1, Int((Double(minutes) / 60).rounded())))
  }
}

/// The link's sheet: its title, the pick list as it fills, and the add.
struct LinkSheet: View {
  @State var model: LinkModel
  let close: () -> Void
  @State private var picking = false
  @State private var addedTick = 0

  private var s: Strings { model.strings }
  private var read: LinkRead { model.read }

  var body: some View {
    VStack(spacing: 0) {
      header
      if let unavailable = model.unavailable {
        Notice(text: unavailable)
        Spacer()
      } else {
        ScrollView {
          VStack(alignment: .leading, spacing: 20) {
            source
            content
          }
          .frame(maxWidth: .infinity, alignment: .leading)
          .padding(.horizontal, 20)
          .padding(.top, 8)
          .padding(.bottom, 32)
        }
      }
    }
    .background(Color("sheet"))
    .sheet(isPresented: $picking) {
      DeckPicker(title: s["deck"], decks: model.decks, chosen: read.deckId) { deck in
        model.send(.choose(deckId: deck.id, name: deck.name))
        picking = false
      }
    }
    .sensoryFeedback(.success, trigger: addedTick)
    .task { model.start() }
    .onDisappear { model.stop() }
  }

  private func submit() {
    Task {
      if await model.add() {
        addedTick += 1
        try? await Task.sleep(for: .seconds(1.2))
        close()
      }
    }
  }

  // MARK: Header

  private var header: some View {
    HStack(spacing: 12) {
      GlassCircle(label: s["close"], action: close) {
        LucideIcon(icon: .close, size: 18).foregroundStyle(Color("text"))
      }
      Spacer(minLength: 0)
      if let name = read.deckName, model.unavailable == nil, read.stage != .reading || !read.terms.isEmpty {
        Button { picking = true } label: { DeckPill(name: name) }
          .buttonStyle(.plain)
          .disabled(!(read.stage == .reading || read.stage == .picking))
          .accessibilityLabel(s["deck"])
          .accessibilityValue(name)
      }
      Spacer(minLength: 0)
      if model.unavailable == nil && read.listing {
        GlassCircle(
          label: s.count("addCards", read.chosen.count), primary: true, action: submit
        ) {
          if read.stage == .adding {
            ProgressView().tint(Color("amberInk"))
          } else {
            LucideIcon(icon: .check, size: 20, weight: 2.25).foregroundStyle(Color("amberInk"))
          }
        }
        .disabled(!read.canAdd)
        .opacity(read.canAdd || read.stage == .adding ? 1 : 0.5)
      } else {
        Color.clear.frame(width: 44, height: 44)
      }
    }
    .padding(.horizontal, 16)
    .padding(.top, 20)
    .padding(.bottom, 8)
  }

  // MARK: Source

  private var source: some View {
    VStack(alignment: .leading, spacing: 4) {
      if let title = read.title, !title.isEmpty {
        Text(title)
          .font(.onest(22, .semibold, relativeTo: .title2))
          .foregroundStyle(Color("text"))
          .lineLimit(3)
          .fixedSize(horizontal: false, vertical: true)
      }
      Text(host)
        .font(.onest(15, relativeTo: .subheadline))
        .foregroundStyle(Color("muted"))
        .lineLimit(1)
    }
    .accessibilityElement(children: .combine)
  }

  private var host: String {
    let url = URL(string: read.url ?? model.link)
    let host = url?.host() ?? model.link
    return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
  }

  // MARK: Content

  @ViewBuilder private var content: some View {
    switch read.stage {
    case .long(let long):
      longRead(long)
    case .stopped(.limit(let daily?)):
      plate(title: model.message(.limit(daily)), body: model.limitWait(daily), amber: true)
    case .stopped(let notice):
      Notice(text: model.message(notice), padded: false)
    case .reading, .picking, .adding, .added:
      list
    }
  }

  @ViewBuilder private var list: some View {
    if read.terms.isEmpty && read.stage == .reading {
      progress(s["readingArticle"])
    } else if read.fresh.isEmpty && read.stage != .reading {
      VStack(alignment: .leading, spacing: 4) {
        Text(s["nothingNew"])
          .font(.onest(17, .medium, relativeTo: .body))
          .foregroundStyle(Color("text"))
        Text(s["nothingNewBody"])
          .font(.onest(16, relativeTo: .body))
          .foregroundStyle(Color("text2"))
      }
    } else {
      VStack(alignment: .leading, spacing: 12) {
        HStack {
          Text(
            s.text(
              "chosen", ["n": "\(read.chosen.count)", "total": "\(read.fresh.count)"])
          )
          .font(.onest(15, relativeTo: .subheadline))
          .foregroundStyle(Color("text2"))
          .monospacedDigit()
          Spacer()
          Button {
            model.send(.toggleAll)
          } label: {
            Text(read.chosen.count == read.fresh.count ? s["clearAll"] : s["selectAll"])
              .font(.onest(15, .medium, relativeTo: .subheadline))
              .foregroundStyle(Color("text2"))
              .underline()
              .frame(minHeight: 44)
          }
          .buttonStyle(.plain)
          .disabled(!(read.stage == .reading || read.stage == .picking))
        }
        LazyVStack(spacing: 0) {
          ForEach(Array(read.fresh.enumerated()), id: \.element.id) { index, term in
            if index > 0 { Rectangle().fill(Color("edge")).frame(height: 1) }
            row(term)
          }
        }
        .background(RoundedRectangle(cornerRadius: 22, style: .continuous).fill(Color("group")))
      }
    }
    if read.stage == .reading && !read.terms.isEmpty {
      progress(s["choosing"])
    }
    if !read.existing.isEmpty { existing }
    if case .added(let count) = read.stage {
      StatusLine(
        icon: .check, colour: "good",
        text: count > 0
          ? s.count("added", count, ["deck": read.deckName ?? ""]) : s["noneAdded"])
    } else if let problem = read.problem {
      StatusLine(icon: .alert, colour: "danger", text: model.message(problem))
    }
  }

  private func row(_ term: LinkTerm) -> some View {
    let on = read.ticked.contains(term.id)
    return Button {
      model.send(.toggle(term.id))
    } label: {
      HStack(alignment: .top, spacing: 12) {
        RoundedRectangle(cornerRadius: 6, style: .continuous)
          .strokeBorder(on ? Color("text") : Color("faint"), lineWidth: 2)
          .background(
            RoundedRectangle(cornerRadius: 6, style: .continuous).fill(on ? Color("text") : .clear)
          )
          .frame(width: 22, height: 22)
          .overlay {
            if on { LucideIcon(icon: .check, size: 14, weight: 3).foregroundStyle(Color("sheet")) }
          }
          .padding(.top, 1)
        VStack(alignment: .leading, spacing: 2) {
          Text(term.term)
            .font(.onest(17, .medium, relativeTo: .body))
            .foregroundStyle(Color("text"))
          Text(term.gloss)
            .font(.onest(16, relativeTo: .body))
            .foregroundStyle(Color("text2"))
          if let example = term.example {
            Text(example)
              .font(.onest(15, relativeTo: .subheadline))
              .foregroundStyle(Color("muted"))
              .lineLimit(2)
          }
          if let note = note(term) {
            Text(note)
              .font(.onest(15, relativeTo: .subheadline))
              .foregroundStyle(Color("muted"))
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
      .padding(.vertical, 12)
      .padding(.leading, 16)
      .padding(.trailing, 14)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(!(read.stage == .reading || read.stage == .picking))
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(on ? [.isToggle, .isSelected] : .isToggle)
  }

  private func note(_ term: LinkTerm) -> String? {
    if let form = term.formOf {
      return s.text("formOf", ["term": form.term, "deck": form.deckName])
    }
    return term.keep != nil && !term.ticked ? s["anotherCard"] : nil
  }

  private var existing: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(s["existingHeading"])
        .font(.onest(15, relativeTo: .subheadline))
        .foregroundStyle(Color("muted"))
        .padding(.top, 8)
        .padding(.bottom, 4)
        .accessibilityAddTraits(.isHeader)
      ForEach(read.existing) { term in
        HStack(alignment: .top, spacing: 12) {
          LucideIcon(icon: .check, size: 16).foregroundStyle(Color("faint")).padding(.top, 3)
          VStack(alignment: .leading, spacing: 0) {
            Text(term.term)
              .font(.onest(17, relativeTo: .body))
              .foregroundStyle(Color("muted"))
            Text(s.text("existingDeck", ["deck": term.existing?.deckName ?? ""]))
              .font(.onest(15, relativeTo: .subheadline))
              .foregroundStyle(Color("muted"))
          }
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
      }
    }
  }

  // MARK: Notices

  private func progress(_ text: String) -> some View {
    HStack(spacing: 10) {
      ProgressView().tint(Color("muted"))
      Text(text)
        .font(.onest(15, relativeTo: .subheadline))
        .foregroundStyle(Color("text2"))
      if !read.terms.isEmpty {
        Spacer(minLength: 0)
        Text("\(read.terms.count) \(s.count("found", read.terms.count))")
          .font(.onest(15, relativeTo: .subheadline))
          .foregroundStyle(Color("muted"))
          .monospacedDigit()
      }
    }
    .accessibilityElement(children: .combine)
  }

  private func longRead(_ long: LongRead) -> some View {
    let left = long.left.map { " " + s.count("longLeft", $0) } ?? ""
    let enough = long.left.map { $0 >= long.reads } ?? true
    return VStack(alignment: .leading, spacing: 16) {
      plate(
        title: s.count("longReads", long.reads),
        body: s.count("longWords", long.words) + left, amber: false)
      if enough {
        Button {
          model.readLong()
        } label: {
          Text(s.count("readAs", long.reads))
            .font(.onest(17, .medium, relativeTo: .body))
            .foregroundStyle(Color("amberInk"))
            .padding(.horizontal, 20)
            .frame(minHeight: 48)
            .glass(Capsule(), tint: Color("amber"))
        }
        .buttonStyle(.plain)
      }
    }
  }

  private func plate(title: String, body: String, amber: Bool) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(title)
        .font(.onest(17, .medium, relativeTo: .body))
        .foregroundStyle(Color(amber ? "amberText" : "text"))
      Text(body)
        .font(.onest(16, relativeTo: .body))
        .foregroundStyle(Color("text2"))
    }
    .fixedSize(horizontal: false, vertical: true)
    .padding(16)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(
      RoundedRectangle(cornerRadius: 16, style: .continuous)
        .fill(Color(amber ? "amberSoft" : "group"))
    )
    .accessibilityElement(children: .combine)
  }
}
