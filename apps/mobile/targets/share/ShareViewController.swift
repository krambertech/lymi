import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// What was shared: selected text for one card, or a page's link for Smart add's pick list.
enum Shared {
  case text(term: String, source: String)
  case link(String)
}

/// Share to Lymi: reads the shared text or link, then shows its sheet.
@objc(ShareViewController)
final class ShareViewController: UIViewController {
  override func viewDidLoad() {
    super.viewDidLoad()
    view.backgroundColor = UIColor(named: "sheet")
    let close = { [weak self] in self?.close() }
    Task { @MainActor in
      let state = ShareState.read()
      let root: AnyView =
        switch await shared() {
        case .text(let term, let source):
          AnyView(
            ShareSheet(
              model: ShareModel(term: term, source: source, state: state), close: { close() }))
        case .link(let link):
          AnyView(LinkSheet(model: LinkModel(link: link, state: state), close: { close() }))
        }
      let host = UIHostingController(rootView: root)
      host.view.backgroundColor = .clear
      addChild(host)
      host.view.frame = view.bounds
      host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
      view.addSubview(host.view)
      host.didMove(toParent: self)
    }
  }

  private func close() {
    extensionContext?.completeRequest(returningItems: nil)
  }

  /// Selected text without a link is one card, as before, with the page's title as its source when
  /// the app sends one. A shared link, or text around one as YouTube and Spotify share, opens the
  /// pick list. Safari sends a page as a link with its title as the item's text, and a selection as
  /// text alone, so an item's text, attached or not, counts only when the item carries no link.
  private func shared() async -> Shared {
    let items = extensionContext?.inputItems.compactMap { $0 as? NSExtensionItem } ?? []
    var text = ""
    var source = ""
    var link: URL?
    for item in items {
      if source.isEmpty, let title = item.attributedTitle?.string { source = title }
      var carriesLink = false
      var itemText = ""
      for provider in item.attachments ?? [] {
        if provider.hasItemConformingToTypeIdentifier(UTType.url.identifier),
          let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL,
          isWeb(url)
        {
          carriesLink = true
          if link == nil { link = url }
          continue
        }
        if itemText.isEmpty, provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier),
          let shared = try? await provider.loadItem(
            forTypeIdentifier: UTType.plainText.identifier) as? String
        {
          itemText = shared
        }
      }
      if itemText.isEmpty, let content = item.attributedContentText?.string { itemText = content }
      if text.isEmpty, !carriesLink { text = itemText }
    }
    let inText = webLink(in: text)
    let term = clean(text, limit: 500)
    if inText == nil && !term.isEmpty { return .text(term: term, source: clean(source, limit: 200)) }
    if let url = link ?? inText {
      return .link(url.absoluteString)
    }
    return .text(term: "", source: clean(source, limit: 200))
  }

  private func isWeb(_ url: URL) -> Bool {
    ["http", "https"].contains(url.scheme?.lowercased() ?? "") && url.host() != nil
  }

  /// The first web address in shared text written with its `http` or `https`, which Smart add
  /// reads rather than adding as a term. A bare domain, such as socket.io, stays a term.
  private func webLink(in text: String) -> URL? {
    guard let detector = try? NSDataDetector(types: NSTextCheckingResult.CheckingType.link.rawValue)
    else { return nil }
    return detector.matches(in: text, range: NSRange(text.startIndex..., in: text))
      .first { match in
        guard let range = Range(match.range, in: text), let url = match.url, isWeb(url) else {
          return false
        }
        let written = text[range].lowercased()
        return written.hasPrefix("http://") || written.hasPrefix("https://")
      }?.url
  }

  /// One line, with the spaces a selection drags along trimmed.
  private func clean(_ text: String, limit: Int) -> String {
    let line = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
    // The server counts UTF-16 units, as JavaScript does, so an emoji costs two.
    var cut = String(line.prefix(limit))
    while cut.utf16.count > limit { cut.removeLast() }
    return cut
  }
}
