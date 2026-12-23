import SwiftUI

/// Gives way under the finger. No shadow or blur, so rows stay cheap to draw.
struct PressStyle: ButtonStyle {
    var scale: CGFloat = 0.96
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? scale : 1)
            .opacity(configuration.isPressed ? 0.85 : 1)
            .animation(.snappy(duration: 0.18), value: configuration.isPressed)
    }
}

/// The two big buttons of the website: white for playing, glass for everything else
struct MainButton: ButtonStyle {
    var filled = true
    var wide = false
    func makeBody(configuration: Configuration) -> some View {
        let label = configuration.label
            .font(.body.weight(.semibold)).lineLimit(1).minimumScaleFactor(0.8)
            .padding(.horizontal, 22).frame(maxWidth: wide ? .infinity : nil).frame(height: 48)
            .contentShape(.capsule)
        Group {
            if filled { label.foregroundStyle(Color(hex: 0x050506)).background(Color(hex: 0xf4f4f5), in: .capsule) }
            else { label.foregroundStyle(.white).glass(Capsule()) }
        }
        .scaleEffect(configuration.isPressed ? 0.96 : 1)
        .opacity(configuration.isPressed ? 0.8 : 1)
        .animation(.snappy(duration: 0.18), value: configuration.isPressed)
        .hoverEffect(.highlight)
    }
}

struct RoundButton: View {
    let icon: String
    let label: String
    var size: CGFloat = 48
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Image(systemName: icon).font(.system(size: size * 0.4, weight: .semibold)).contentTransition(.symbolEffect(.replace))
                .frame(width: size, height: size).foregroundStyle(.white).glass(Circle()).contentShape(.circle)
        }
        .buttonStyle(PressStyle(scale: 0.9)).hoverEffect(.highlight)
        .accessibilityLabel(label)
    }
}

extension View {
    /// The picture a title page grows out of
    @ViewBuilder func zoomSource(_ id: String, _ space: Namespace.ID?, radius: CGFloat) -> some View {
        if let space { matchedTransitionSource(id: id, in: space) { $0.clipShape(.rect(cornerRadius: radius)) } } else { self }
    }
}

struct PosterCard: View {
    let card: Card
    /// Which row it is in: the same film can be on a page more than once
    let place: String
    var width: CGFloat?
    var caption: String?
    var rank: Int?
    @Environment(\.sizes) private var sizes
    @Environment(\.zoomSpace) private var space

    var body: some View {
        let w = width ?? sizes.poster.width, id = "\(place)|\(card.href)"
        NavigationLink(value: Route.title(card, zoom: id)) {
            VStack(alignment: .leading, spacing: 6) {
                Picture(url: card.poster, width: w, height: (w * 1.5).rounded())
                    .overlay { if card.poster == nil { Text(card.title).font(.footnote.weight(.semibold)).multilineTextAlignment(.center).foregroundStyle(Color.muted).padding(8) } }
                    .clipShape(.rect(cornerRadius: sizes.radius))
                    .zoomSource(id, space, radius: sizes.radius)
                if let caption { Text(caption).font(.caption).foregroundStyle(Color.muted).lineLimit(1).frame(width: w, alignment: .leading) }
            }
            .contentShape(.rect)
        }
        .buttonStyle(PressStyle())
        .hoverEffect(.lift)
        .contextMenu { CardMenu(card: card) }
        .accessibilityLabel(rank.map { "Number \($0), \(card.title)" } ?? card.title)
        .accessibilityIdentifier("poster")
    }
}

struct CardMenu: View {
    let card: Card
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav

    var body: some View {
        Button("Play", systemImage: "play.fill") { nav.play(card) }
        Button(session.isSaved(card) ? "Remove from My List" : "Add to My List", systemImage: session.isSaved(card) ? "checkmark" : "plus") { session.toggleSaved(card) }
        Button("Add to a list…", systemImage: "text.badge.plus") { nav.sheet = .addToList(card) }
        Button("Start a watch party", systemImage: "person.2.wave.2") { nav.playing = PlayRequest(href: card.href, party: "new") }
        ShareLink(item: API.shared.url(card.href)) { Label("Share", systemImage: "square.and.arrow.up") }
    }
}

struct RowHeader<Trailing: View>: View {
    let title: String
    var route: Route?
    @ViewBuilder var trailing: Trailing
    @Environment(\.sizes) private var sizes

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            if let route {
                NavigationLink(value: route) {
                    HStack(spacing: 5) {
                        Text(title).font(sizes.isWide ? .title2.weight(.bold) : .title3.weight(.bold)).foregroundStyle(.white).lineLimit(1)
                        Image(systemName: "chevron.right").font(.footnote.weight(.bold)).foregroundStyle(Color.dim)
                    }.contentShape(.rect)
                }.buttonStyle(PressStyle(scale: 0.98))
            } else {
                Text(title).font(sizes.isWide ? .title2.weight(.bold) : .title3.weight(.bold)).lineLimit(1)
            }
            Spacer(minLength: 0)
            trailing
        }
        .padding(.horizontal, sizes.margin)
        .accessibilityAddTraits(.isHeader)
    }
}
extension RowHeader where Trailing == EmptyView {
    init(title: String, route: Route? = nil) { self.init(title: title, route: route) { EmptyView() } }
}

/// Cards next to each other that stop at a card's edge
struct Track<Data: RandomAccessCollection, Cell: View>: View where Data.Element: Identifiable {
    let items: Data
    var gap: CGFloat?
    @ViewBuilder let cell: (Data.Element) -> Cell
    @Environment(\.sizes) private var sizes

    var body: some View {
        ScrollView(.horizontal) {
            LazyHStack(alignment: .top, spacing: gap ?? sizes.gap) { ForEach(items) { cell($0) } }.scrollTargetLayout()
        }
        .scrollIndicators(.hidden)
        .scrollTargetBehavior(.viewAligned)
        .contentMargins(.horizontal, sizes.margin, for: .scrollContent)
        .scrollClipDisabled()
    }
}

struct PosterRow: View {
    let key: String
    let title: String
    let items: [Card]
    var route: Route?
    @Environment(\.sizes) private var sizes
    @Environment(\.displayScale) private var scale

    var body: some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                RowHeader(title: title, route: route)
                Track(items: items) { PosterCard(card: $0, place: key) }.frame(height: sizes.poster.height)
            }
            // The first ones past the edge are ready before anybody swipes
            .onAppear { Pictures.shared.prepare(items.prefix(8).map(\.poster), pixels: (sizes.poster.width * scale).rounded()) }
        }
    }
}

/// Ten posters with their number behind them
struct TopTenRow: View {
    let title: String
    let items: [Card]
    @Environment(\.sizes) private var sizes

    var body: some View {
        let w = (sizes.poster.width * 1.06).rounded(), h = (w * 1.5).rounded()
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                RowHeader(title: title)
                Track(items: Array(items.enumerated().map { Ranked(rank: $0.offset + 1, card: $0.element) }), gap: 4) { r in
                    HStack(alignment: .bottom, spacing: -(w * 0.17)) {
                        BigNumber(n: r.rank, height: h * 0.72)
                        PosterCard(card: r.card, place: "top-\(title)", width: w, rank: r.rank)
                    }
                    .frame(height: h, alignment: .bottom)
                }
                .frame(height: h)
            }
        }
    }
    private struct Ranked: Identifiable { let rank: Int, card: Card; var id: String { card.href } }
}

/// Half watched: a wide picture with how far you got. A tap goes straight on.
struct WatchingCard: View {
    let item: Watching
    var onRemove: () -> Void
    @Environment(\.sizes) private var sizes
    @Environment(Navigator.self) private var nav

    var body: some View {
        let s = sizes.wide
        Button { nav.play(item) } label: {
            VStack(alignment: .leading, spacing: 7) {
                Picture(url: item.card.backdrop ?? item.card.poster, width: s.width, height: s.height, alignment: item.card.backdrop == nil ? .top : .center)
                    .overlay { LinearGradient(colors: [.clear, .black.opacity(0.65)], startPoint: .center, endPoint: .bottom) }
                    .overlay(alignment: .bottomLeading) {
                        VStack(alignment: .leading, spacing: 7) {
                            HStack(spacing: 6) { Image(systemName: "play.fill").imageScale(.small); Text(item.place) }.font(.footnote.weight(.semibold)).foregroundStyle(.white)
                            ProgressLine(value: item.fraction)
                        }.padding(10)
                    }
                    .clipShape(.rect(cornerRadius: sizes.radius))
                Text(item.card.title).font(.footnote.weight(.medium)).foregroundStyle(Color.muted).lineLimit(1)
            }
            .frame(width: s.width, alignment: .leading).contentShape(.rect)
        }
        .buttonStyle(PressStyle())
        .hoverEffect(.lift)
        .contextMenu {
            Button("Resume", systemImage: "play.fill") { nav.play(item) }
            Button("Details", systemImage: "info.circle") { nav.open(.title(item.card)) }
            ShareLink(item: API.shared.url(item.card.href)) { Label("Share", systemImage: "square.and.arrow.up") }
            Button("Remove from this row", systemImage: "xmark", role: .destructive, action: onRemove)
        }
        .accessibilityLabel("Resume \(item.card.title), \(item.place)")
        .accessibilityIdentifier("watching")
    }
}

/// A wrapped grid of posters that loads more as you go
struct PosterGrid: View {
    let items: [Card]
    let place: String
    var captions = false
    var reached: ((Card) async -> Void)?
    @Environment(\.sizes) private var sizes

    var body: some View {
        let count = max(3, Int((sizes.width - sizes.margin * 2 + sizes.gap) / (sizes.poster.width * 0.96 + sizes.gap)))
        let w = ((sizes.width - sizes.margin * 2 - sizes.gap * CGFloat(count - 1)) / CGFloat(count)).rounded(.down)
        LazyVGrid(columns: Array(repeating: GridItem(.fixed(w), spacing: sizes.gap, alignment: .top), count: count), spacing: captions ? 14 : sizes.gap) {
            ForEach(items) { c in
                PosterCard(card: c, place: place, width: w, caption: captions ? c.note ?? c.title : nil)
                    .task { await reached?(c) }
            }
        }
        .frame(maxWidth: .infinity)
    }
}

/// Grey shapes where cards will be. They do not move: a shimmer on every card costs frames.
struct GhostRow: View {
    var titled = true
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if titled { RoundedRectangle(cornerRadius: 5).fill(theme.surface).frame(width: 170, height: 20).padding(.leading, sizes.margin) }
            HStack(spacing: sizes.gap) { ForEach(0..<9, id: \.self) { _ in RoundedRectangle(cornerRadius: sizes.radius).fill(theme.surface).frame(width: sizes.poster.width, height: sizes.poster.height) } }
                .padding(.leading, sizes.margin).frame(width: sizes.width, alignment: .leading).clipped()
        }
        .accessibilityHidden(true)
    }
}
