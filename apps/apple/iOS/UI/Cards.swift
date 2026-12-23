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
        if let space { zoomSource(id, space, radius: radius) } else { self }
    }
    func zoomSource(_ id: String, _ space: Namespace.ID, radius: CGFloat) -> some View {
        matchedTransitionSource(id: id, in: space) { $0.clipShape(.rect(cornerRadius: radius)) }
    }
}

/// A row makes many of these while it scrolls in, and every stack, overlay and `if` in here is made again for each one.
/// So a plain poster is only a picture.
struct PosterCard: View {
    let card: Card
    /// Which row it is in: the same film can be on a page more than once
    let place: String
    var width: CGFloat?
    var caption: String?
    var rank: Int?
    @Environment(\.sizes) private var sizes
    @Environment(\.zoomSpace) private var page
    /// Stands in where nothing can grow out of the picture. Cheaper than an `if` around every picture.
    @Namespace private var none
    @Environment(Navigator.self) private var nav

    var body: some View {
        let w = width ?? sizes.poster.width, id = "\(place)|\(card.href)"
        // Not a NavigationLink: that is a button too, with more around it
        Button { open(id) } label: {
            label(w, id)
        }
        .buttonStyle(PressStyle())
        .hoverEffect(.lift)
        .contextMenu { CardMenu(card: card) }
        .accessibilityLabel(rank.map { "Number \($0), \(card.title)" } ?? card.title)
        .accessibilityIdentifier("poster")
    }

    private func open(_ id: String) {
        let page = Route.title(card, zoom: id)
        // Two quick taps open it once
        if nav.paths[nav.section]?.last != page { nav.open(page) }
    }

    @ViewBuilder private func label(_ w: CGFloat, _ id: String) -> some View {
        if let caption {
            VStack(alignment: .leading, spacing: 6) {
                face(w, id)
                Text(caption).font(.caption).foregroundStyle(Color.muted).lineLimit(1).frame(width: w, alignment: .leading)
            }.contentShape(.rect)
        } else { face(w, id) }
    }

    @ViewBuilder private func face(_ w: CGFloat, _ id: String) -> some View {
        let picture = Picture(url: card.poster, width: w, height: (w * 1.5).rounded())
        if card.poster == nil {
            cut(picture.overlay { Text(card.title).font(.footnote.weight(.semibold)).multilineTextAlignment(.center).foregroundStyle(Color.muted).padding(8) }, id)
        } else { cut(picture, id) }
    }

    private func cut(_ face: some View, _ id: String) -> some View {
        let space = page ?? none
        return face.clipShape(.rect(cornerRadius: sizes.radius)).zoomSource(id, space, radius: sizes.radius)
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

extension Sizes {
    /// How many cards of this width a row shows before anybody swipes, the cut-off one at the edge included
    func count(_ card: CGFloat) -> Int { max(1, Int(((width - margin) / (card + gap)).rounded(.up))) }
}

/// Work that would make a frame late if it were done all at once: every frame does one piece of it
@MainActor
final class Turns: NSObject {
    static let shared = Turns()
    private var waiting: [() -> Bool] = []
    private var link: CADisplayLink?

    /// `work` says whether it had anything to do. If not, the next one gets its turn in the same frame
    func next(_ work: @escaping () -> Bool) {
        waiting.append(work)
        guard link == nil else { return }
        link = CADisplayLink(target: self, selector: #selector(tick)); link?.add(to: .main, forMode: .common)
    }
    @objc private func tick() {
        while !waiting.isEmpty { if waiting.removeFirst()() { return } }
        link?.invalidate(); link = nil
    }
}

/// Building all the cards of a row takes longer than a frame lasts. So a new row only shows `stills`, which look the same,
/// and the cards come on top of them, two with every frame. After that it is a row like any other.
struct InTurns<Stills: View, Cards: View>: View {
    /// How many cards are in view
    let count: Int
    @ViewBuilder let stills: () -> Stills
    /// The row with only its first cards
    @ViewBuilder let cards: (Int) -> Cards
    @State private var built = 0
    @State private var isNear = false
    @Environment(\.sizes) private var sizes

    var body: some View {
        ZStack { Color.clear; if built > 0 { cards(built) } }
            .background(alignment: .topLeading) { if built < count { stills().padding(.leading, sizes.margin).accessibilityHidden(true) } }
            .onAppear { isNear = true; build() }
            .onDisappear { isNear = false }
    }
    private func build() {
        guard built < count else { return }
        Turns.shared.next {
            // Flung past before it was its turn
            guard isNear, built < count else { return false }
            built = built + 2 < count ? built + 2 : .max
            build()
            return true
        }
    }
}

/// A poster and nothing else: the picture if it is in memory, grey if it is not
struct Still: View {
    let url: URL?
    let width: CGFloat
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    @Environment(\.displayScale) private var scale

    var body: some View {
        let height = (width * 1.5).rounded()
        if let image = url.flatMap({ Pictures.shared.ready($0, pixels: (width * scale).rounded()) }) {
            Image(uiImage: image).resizable().aspectRatio(contentMode: .fill).frame(width: width, height: height).clipShape(.rect(cornerRadius: sizes.radius))
        } else { RoundedRectangle(cornerRadius: sizes.radius).fill(theme.surface).frame(width: width, height: height) }
    }
}

/// The posters of a row, without its title
struct Posters: View {
    let items: [Card]
    let place: String
    @Environment(\.sizes) private var sizes
    @Environment(\.displayScale) private var scale

    var body: some View {
        let w = sizes.poster.width, count = sizes.count(w)
        InTurns(count: count) {
            HStack(spacing: sizes.gap) { ForEach(items.prefix(count)) { Still(url: $0.poster, width: w) } }
        } cards: { n in
            Track(items: items.prefix(n)) { PosterCard(card: $0, place: place) }
        }
        .frame(height: sizes.poster.height)
        // All of them at once, and not when it is the turn of their card
        .task { await Pictures.shared.loadAll(items.prefix(count).compactMap(\.poster), pixels: (w * scale).rounded()) }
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
                Posters(items: items, place: key)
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
                let ranked = items.enumerated().map { Ranked(rank: $0.offset + 1, card: $0.element) }, count = sizes.count(w * 1.4)
                InTurns(count: count) {
                    HStack(spacing: 4) { ForEach(ranked.prefix(count)) { r in numbered(r.rank, w, h) { Still(url: r.card.poster, width: w) } } }
                } cards: { n in
                    Track(items: ranked.prefix(n), gap: 4) { r in numbered(r.rank, w, h) { PosterCard(card: r.card, place: "top-\(title)", width: w, rank: r.rank) } }
                }
                .frame(height: h)
            }
        }
    }
    private func numbered(_ n: Int, _ w: CGFloat, _ h: CGFloat, @ViewBuilder poster: () -> some View) -> some View {
        HStack(alignment: .bottom, spacing: -(w * 0.17)) { BigNumber(n: n, height: h * 0.72); poster() }.frame(height: h, alignment: .bottom)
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
            // Only as many as there is room for: an iPhone shows four
            HStack(spacing: sizes.gap) { ForEach(0..<sizes.count(sizes.poster.width), id: \.self) { _ in RoundedRectangle(cornerRadius: sizes.radius).fill(theme.surface).frame(width: sizes.poster.width, height: sizes.poster.height) } }
                .padding(.leading, sizes.margin).frame(width: sizes.width, alignment: .leading)
        }
        .accessibilityHidden(true)
    }
}
