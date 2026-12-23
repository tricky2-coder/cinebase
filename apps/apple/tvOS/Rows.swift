import SwiftUI

/// Quiet until the remote points at it, then white, as in Apple's own TV app
struct Pill: ButtonStyle {
    var chosen = false
    var dims = true
    func makeBody(configuration: Configuration) -> some View { Face(button: configuration, chosen: chosen, dims: dims) }

    private struct Face: View {
        let button: ButtonStyleConfiguration
        let chosen: Bool, dims: Bool
        @Environment(\.isFocused) private var focused
        @Environment(\.isEnabled) private var enabled
        var body: some View {
            let ink: Color = focused ? .black : button.role == .destructive ? Color(hex: 0xff8a80) : .white
            button.label.font(.callout.weight(.semibold)).lineLimit(1).foregroundStyle(ink)
                .padding(.horizontal, 34).frame(minWidth: 88, minHeight: 68)
                .background(Color.white.opacity(focused ? 1 : chosen ? 0.34 : 0.14), in: .capsule)
                .shadow(color: .black.opacity(focused ? 0.45 : 0), radius: 18, y: 10)
                .scaleEffect(button.isPressed ? 0.98 : focused ? 1.07 : 1).opacity(enabled || !dims ? 1 : 0.4)
                .animation(.easeOut(duration: 0.16), value: focused).animation(.easeOut(duration: 0.1), value: button.isPressed)
        }
    }
}
extension View {
    func pills() -> some View { menuStyle(.button).buttonStyle(Pill()) }
    /// Pages set their own margins, so the system's must not be added to them
    func edgeToEdge() -> some View { ignoresSafeArea(edges: .horizontal) }
}

/// The system lifts and tilts whatever the remote points at; the picture only has to be there
struct PosterCard: View {
    let card: Card
    var width: CGFloat?
    var caption: String?
    var rank: Int?
    @Environment(\.sizes) private var sizes
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav

    var body: some View {
        let w = width ?? sizes.poster.width
        VStack(alignment: .leading, spacing: 18) {
            NavigationLink(value: Route.title(card)) {
                Picture(url: card.poster, width: w, height: (w * 1.5).rounded())
                    .overlay { if card.poster == nil { Text(card.title).font(.caption).multilineTextAlignment(.center).padding(12) } }
            }
            .buttonStyle(.card)
            .contextMenu {
                Button("Play", systemImage: "play.fill") { nav.play(card) }
                Button(session.isSaved(card) ? "Remove from My List" : "Add to My List", systemImage: session.isSaved(card) ? "checkmark" : "plus") { session.toggleSaved(card) }
            }
            .accessibilityLabel(rank.map { "Number \($0), \(card.title)" } ?? card.title).accessibilityIdentifier("poster")
            if let caption { Text(caption).font(.caption2).foregroundStyle(Color.muted).lineLimit(1).frame(width: w, alignment: .leading) }
        }
    }
}

struct Shelfful<Data: RandomAccessCollection, Cell: View>: View where Data.Element: Identifiable {
    let title: String
    let items: Data
    var gap: CGFloat?
    @ViewBuilder let cell: (Data.Element) -> Cell
    @Environment(\.sizes) private var sizes
    var body: some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 22) {
                Text(title).font(.headline).padding(.horizontal, sizes.margin)
                ScrollView(.horizontal) { LazyHStack(alignment: .top, spacing: gap ?? sizes.gap) { ForEach(items) { cell($0) } }.padding(.horizontal, sizes.margin) }
                    .scrollIndicators(.hidden).scrollClipDisabled()
            }.focusSection()
        }
    }
}

struct TopTen: View {
    let title: String
    let items: [Card]
    @Environment(\.sizes) private var sizes
    private struct Ranked: Identifiable { let rank: Int, card: Card; var id: String { card.href } }
    var body: some View {
        let w = sizes.poster.width, h = sizes.poster.height
        Shelfful(title: title, items: Array(items.enumerated().map { Ranked(rank: $0.offset + 1, card: $0.element) }), gap: 20) { r in
            HStack(alignment: .bottom, spacing: -w * 0.14) { BigNumber(n: r.rank, height: h * 0.7); PosterCard(card: r.card, rank: r.rank) }
        }
    }
}

struct WatchingShelf: View {
    let items: [Watching]
    @Environment(\.sizes) private var sizes
    @Environment(Navigator.self) private var nav
    @Environment(Session.self) private var session
    var body: some View {
        let s = sizes.wide
        Shelfful(title: "Continue Watching", items: items) { w in
            VStack(alignment: .leading, spacing: 18) {
                Button { nav.play(w) } label: {
                    Picture(url: w.card.backdrop ?? w.card.poster, width: s.width, height: s.height, alignment: w.card.backdrop == nil ? .top : .center)
                        .overlay { LinearGradient(colors: [.clear, .black.opacity(0.7)], startPoint: .center, endPoint: .bottom) }
                        .overlay(alignment: .bottomLeading) { VStack(alignment: .leading, spacing: 12) { Label(w.place, systemImage: "play.fill").font(.caption.weight(.semibold)); ProgressLine(value: w.fraction, height: 6) }.padding(20) }
                }
                .buttonStyle(.card)
                .contextMenu {
                    Button("Details", systemImage: "info.circle") { nav.open(.title(w.card)) }
                    Button("Remove from this row", systemImage: "xmark", role: .destructive) { Task { await session.forgetWatching(w.card.href) } }
                }
                .accessibilityLabel("Resume \(w.card.title), \(w.place)")
                Text(w.card.title).font(.caption).foregroundStyle(Color.muted).lineLimit(1).frame(width: s.width, alignment: .leading)
            }
        }
    }
}

struct PosterGrid: View {
    let items: [Card]
    var captions = false
    var reached: ((Card) async -> Void)?
    @Environment(\.sizes) private var sizes
    var body: some View {
        LazyVGrid(columns: Array(repeating: GridItem(.fixed(220), spacing: sizes.gap, alignment: .top), count: 7), spacing: 48) {
            ForEach(items) { c in PosterCard(card: c, width: 220, caption: captions ? c.note ?? c.title : nil).task { await reached?(c) } }
        }.padding(.horizontal, sizes.margin).focusSection()
    }
}

/// The whole screen for one title at a time
struct Hero: View {
    let items: [Card]
    @State private var index = 0
    /// 0 is Play
    @FocusState private var spot: Int?
    /// Somebody is at the buttons, or on a page they opened from here
    @State private var inside = false
    @Environment(\.sizes) private var sizes
    @Environment(Session.self) private var session
    @Environment(Preferences.self) private var preferences
    @Environment(Navigator.self) private var nav

    var body: some View {
        let card = items[min(index, items.count - 1)]
        ZStack(alignment: .bottomLeading) {
            ZStack { Picture(url: card.backdrop ?? card.poster, width: 1920, height: 920, alignment: .top).id(card.id).transition(.opacity) }
            Fade(start: 0.45); Fade(from: .trailing, to: .leading, start: 0.35).opacity(0.85)
            VStack(alignment: .leading, spacing: 26) {
                TitleArt(card: card, width: 620, height: 210, alignment: .bottomLeading, font: .system(size: 76, weight: .heavy)).id(card.id).transition(.opacity)
                FactsLine(card: card).font(.callout.weight(.medium)).foregroundStyle(.white.opacity(0.86))
                if let s = card.synopsis { Text(s).font(.callout).foregroundStyle(Color.muted).lineLimit(3).frame(width: 860, alignment: .leading) }
                HStack(spacing: 24) {
                    Button { nav.play(card) } label: { Label("Play", systemImage: "play.fill") }.focused($spot, equals: 0).accessibilityIdentifier("hero-play")
                    // From the menu or the rows you always land on Play: until then nothing else can be chosen
                    Group {
                        Button { session.toggleSaved(card) } label: { Image(systemName: session.isSaved(card) ? "checkmark" : "plus") }.focused($spot, equals: 1).accessibilityLabel(session.isSaved(card) ? "Remove from My List" : "Add to My List")
                        Button { nav.open(.title(card)) } label: { Image(systemName: "info") }.focused($spot, equals: 2).accessibilityLabel("More about \(card.title)")
                        if items.count > 1 { Button { go(1) } label: { Image(systemName: "chevron.right") }.focused($spot, equals: 3).accessibilityLabel("Next title") }
                    }.disabled(!inside)
                    HStack(spacing: 10) { ForEach(items.indices, id: \.self) { i in Capsule().fill(.white.opacity(i == index ? 1 : 0.3)).frame(width: i == index ? 32 : 10, height: 10) } }.padding(.leading, 20).accessibilityHidden(true)
                }.buttonStyle(Pill(dims: false))
                // As wide as the page, so that down from any menu entry ends up here. Not the whole artwork: it reaches up behind the menu, and what is behind the menu is not below it.
                .frame(maxWidth: .infinity, alignment: .leading).focusSection().defaultFocus($spot, 0, priority: .userInitiated)
            }.padding(.horizontal, sizes.margin).padding(.bottom, 40)
        }
        .frame(width: 1920, height: 920)
        .task(id: spot == nil) {
            if spot != nil { inside = true; return }
            try? await Task.sleep(for: .milliseconds(300))
            if !Task.isCancelled, nav.playing == nil, (nav.paths[nav.section] ?? []).isEmpty { inside = false }
        }
        .task(id: Turn(index: index, still: spot != nil)) {
            // Turns by itself until somebody is choosing: Play must not change under their thumb
            guard items.count > 1, !preferences.calm, spot == nil else { return }
            if items.indices.contains((index + 1) % items.count) { Pictures.shared.prepare([items[(index + 1) % items.count].backdrop], pixels: 1920 * UIScreen.main.scale) }
            try? await Task.sleep(for: .seconds(10))
            if !Task.isCancelled { go(1) }
        }
    }
    private struct Turn: Equatable { let index: Int, still: Bool }
    private func go(_ by: Int) { withAnimation(.easeInOut(duration: 0.6)) { index = (index + by + items.count) % items.count } }
}
