import SwiftUI

struct HomeView: View {
    @State private var model = HomeModel()
    @State private var scrolled = false
    @Environment(Session.self) private var session
    @Environment(Preferences.self) private var preferences
    @Environment(Navigator.self) private var nav
    @Environment(\.sizes) private var sizes

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: sizes.isWide ? 34 : 26) {
                if let feed = model.feed {
                    HeroPager(items: feed.hero, isActive: !scrolled && nav.section == .home && (nav.paths[.home] ?? []).isEmpty && nav.playing == nil)
                    if !model.watching.isEmpty { WatchingRow(items: model.watching, model: model) }
                    PosterRow(key: "mylist", title: "My List", items: model.myList, route: .myList)
                    TopTenRow(title: "Top 10 Today", items: feed.top10)
                    if !feed.providers.isEmpty { ServicesRow(list: feed.providers) }
                    FeedRows(model: model)
                } else if let problem = model.problem {
                    EmptyState(icon: "wifi.exclamationmark", title: "Home didn’t load", text: problem, button: "Try again") { Task { await model.retry() } }.padding(.top, 200)
                } else {
                    GhostHero(); GhostRow(); GhostRow()
                }
            }
            .padding(.bottom, 40)
        }
        .ignoresSafeArea(edges: .top)
        .scrollIndicators(.hidden)
        .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.y > 160 } action: { _, now in scrolled = now }
        .refreshable { await model.load(fresh: true) }
        .overlay(alignment: .top) { if session.christmas, preferences.festive, !preferences.calm { Snow().ignoresSafeArea().allowsHitTesting(false) } }
        .toolbar { TopBar() }
        .toolbarTitleDisplayMode(.inline)
        .topShade(scrolled)
        .task { await model.load() }
        .onChange(of: session.changes) { Task { await model.refreshPersonal() } }
        .task(id: model.watching.first) { await getReady() }
        .accessibilityIdentifier("home")
    }
}

private extension HomeView {
    /// Whoever opens the app often goes on with what they watched last. Then its links are here already, and a film server
    /// that had fallen asleep is awake
    func getReady() async {
        guard preferences.player != .web, let w = model.watching.first, let path = Catalogue.titlePath(w.card.href) else { return }
        try? await Task.sleep(for: .seconds(2))
        guard !Task.isCancelled, let p: TitlePage = try? await API.shared.get(path) else { return }
        let e = w.episode ?? 1
        await Ahead.shared.getReady(p.streams(p.season(ofEpisode: e, given: w.season ?? 1), e, dub: preferences.dub, quality: PlayerModel.savedQuality, audioLang: Sound.chosen(p.card.href)), nil)
    }
}

struct WatchingRow: View {
    let items: [Watching]
    let model: HomeModel
    @Environment(Session.self) private var session
    @Environment(\.sizes) private var sizes

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            RowHeader(title: "Continue Watching", route: .history)
            Track(items: items) { w in
                WatchingCard(item: w) { model.removeWatching(w); Task { if await !session.forgetWatching(w.card.href) { await model.refreshPersonal() } } }
            }
            .frame(height: sizes.wide.height + 26, alignment: .top)
        }
    }
}

struct ServicesRow: View {
    let list: [Choice]
    @Environment(\.sizes) private var sizes

    var body: some View {
        let w = sizes.isWide ? 74.0 : 60.0
        VStack(alignment: .leading, spacing: 10) {
            RowHeader(title: "Services")
            Track(items: list, gap: 12) { p in
                if let href = p.href, let route = Route(href: href) {
                    NavigationLink(value: named(route, p.name)) { Picture(url: p.logo, width: w, height: w).clipShape(.rect(cornerRadius: w * 0.23)) }
                        .buttonStyle(PressStyle()).hoverEffect(.lift).accessibilityLabel(p.name)
                }
            }.frame(height: w)
        }
    }
    private func named(_ r: Route, _ name: String) -> Route { if case .browse(let k, let q, _) = r { .browse(k, q, title: name) } else { r } }
}

/// On its own, so that titles that arrive for one row do not draw the rest of the page again
struct FeedRows: View {
    let model: HomeModel
    var body: some View { ForEach(model.rows) { row in FeedRow(row: row, model: model).onAppear { model.need(row.key) } } }
}

/// A row of the feed, grey until its titles are there
struct FeedRow: View {
    let row: Row
    let model: HomeModel
    @Environment(\.sizes) private var sizes

    var body: some View {
        if let items = row.items {
            if !row.tiles.isEmpty { ThemeTiles(title: row.title, tiles: row.tiles, base: row.base ?? "/movies") }
            else if !items.isEmpty {
                let option = model.current(row)
                VStack(alignment: .leading, spacing: 10) {
                    let route = (option?.href ?? row.link).flatMap { Route(href: $0) }
                    if row.options.count > 1, let option { heading(row.prefix ?? row.title, option, route) }
                    else { RowHeader(title: option == nil ? row.title : row.prefix ?? row.title, route: route) }
                    Posters(items: items, place: row.key)
                }
            }
        } else {
            GhostRow()
        }
    }

    /// "Movies on Netflix": the choice is part of the heading, as on the website
    private func heading(_ text: String, _ now: Row.Option, _ route: Route?) -> some View {
        HStack(spacing: 2) {
            Text(text).font(sizes.isWide ? .title2.weight(.bold) : .title3.weight(.bold)).lineLimit(1).accessibilityAddTraits(.isHeader)
            picker(now).padding(.leading, 8)
            if let route {
                NavigationLink(value: route) { Image(systemName: "chevron.right").font(.footnote.weight(.bold)).foregroundStyle(Color.dim).frame(width: 34, height: 34).contentShape(.rect) }
                    .buttonStyle(PressStyle()).hoverEffect(.highlight).accessibilityLabel("All of \(text) \(now.label)")
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, sizes.margin)
    }

    private func picker(_ now: Row.Option) -> some View {
        Menu {
            Picker("Show", selection: Binding(get: { now.key }, set: { k in if let o = row.options.first(where: { $0.key == k }) { Task { await model.pick(o, in: row) } } })) {
                ForEach(row.options) { Text($0.label).tag($0.key) }
            }
        } label: {
            HStack(spacing: 5) { Text(now.label); Image(systemName: "chevron.down").font(.caption2.weight(.bold)) }
                .font(.subheadline.weight(.semibold)).foregroundStyle(.white).padding(.horizontal, 13).padding(.vertical, 7)
                .background(.white.opacity(0.1), in: .capsule).contentShape(.capsule)
        }
        .hoverEffect(.highlight)
    }
}

struct ThemeTiles: View {
    let title: String
    let tiles: [Choice]
    let base: String
    @Environment(\.sizes) private var sizes

    var body: some View {
        let w = (sizes.wide.width * 0.72).rounded(), h = (w * 9 / 16).rounded()
        VStack(alignment: .leading, spacing: 10) {
            RowHeader(title: title)
            Track(items: tiles) { t in
                if let route = Route(href: "\(base)?theme=\(t.id)") {
                    NavigationLink(value: named(route, t.name)) {
                        Picture(url: t.logo, width: w, height: h)
                            .overlay { Color.black.opacity(0.38) }
                            .overlay { Text(t.name).font(.subheadline.weight(.bold)).foregroundStyle(.white).multilineTextAlignment(.center).padding(6) }
                            .clipShape(.rect(cornerRadius: sizes.radius))
                    }.buttonStyle(PressStyle()).hoverEffect(.lift)
                }
            }.frame(height: h)
        }
    }
    private func named(_ r: Route, _ name: String) -> Route { if case .browse(let k, let q, _) = r { .browse(k, q, title: name) } else { r } }
}

/// Full-screen artwork you swipe through
struct HeroPager: View {
    let items: [Card]
    let isActive: Bool
    @State private var current: String?
    @State private var touching = false
    @Environment(\.sizes) private var sizes
    @Environment(\.accessibilityReduceMotion) private var reduce
    @Environment(Preferences.self) private var preferences

    static func height(_ sizes: Sizes) -> CGFloat {
        let screen = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.bounds.height }.first ?? 800
        return sizes.isWide ? min(screen * 0.74, sizes.width * 0.62).rounded() : min(screen * 0.8, sizes.width * 1.72).rounded()
    }

    var body: some View {
        let height = Self.height(sizes)
        ScrollView(.horizontal) {
            LazyHStack(spacing: 0) {
                ForEach(items) { HeroSlide(card: $0, size: CGSize(width: sizes.width, height: height)) }
            }
            .scrollTargetLayout()
        }
        .scrollTargetBehavior(.paging)
        .scrollIndicators(.hidden)
        .scrollPosition(id: $current)
        .onScrollPhaseChange { _, new in touching = new == .interacting || new == .tracking }
        .frame(height: height)
        .overlay(alignment: sizes.isWide ? .bottomTrailing : .bottom) { dots }
        // Pulling the page down makes the picture grow instead of leaving a gap above it
        .visualEffect { view, g in
            let pull = max(0, g.frame(in: .scrollView(axis: .vertical)).minY)
            return view.scaleEffect(1 + pull / max(1, g.size.height), anchor: .bottom)
        }
        .task(id: Turn(current: current, active: isActive && !touching && !reduce && !preferences.calm)) {
            guard isActive, !touching, !reduce, !preferences.calm, items.count > 1 else { return }
            try? await Task.sleep(for: .seconds(8))
            guard !Task.isCancelled else { return }
            let i = items.firstIndex { $0.id == current } ?? 0
            withAnimation(.smooth(duration: 0.7)) { current = items[(i + 1) % items.count].id }
        }
        .accessibilityIdentifier("hero")
    }
    private struct Turn: Equatable { let current: String?, active: Bool }

    private var dots: some View {
        HStack(spacing: 6) {
            ForEach(items) { c in
                let on = c.id == (current ?? items.first?.id)
                Capsule().fill(.white.opacity(on ? 1 : 0.35)).frame(width: on ? 18 : 6, height: 6)
            }
        }
        .animation(.snappy, value: current)
        .padding(.bottom, sizes.isWide ? 34 : 8).padding(.trailing, sizes.isWide ? sizes.margin : 0)
        .accessibilityHidden(true)
    }
}

struct HeroSlide: View {
    let card: Card
    let size: CGSize
    @Environment(\.sizes) private var sizes
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    @Environment(\.zoomSpace) private var space

    var body: some View {
        let wide = sizes.isWide
        ZStack(alignment: wide ? .bottomLeading : .bottom) {
            // Upright artwork on a phone, wide artwork where there is room for it
            Picture(url: wide ? card.backdrop ?? card.poster : card.cleanPoster ?? card.poster ?? card.backdrop, width: size.width, height: size.height, alignment: .top)
                .zoomSource("hero|\(card.href)", space, radius: 0)
            LinearGradient(colors: [.black.opacity(0.5), .clear], startPoint: .top, endPoint: .init(x: 0.5, y: 0.22)).allowsHitTesting(false)
            Fade(start: wide ? 0.42 : 0.4)
            if wide { Fade(from: .trailing, to: .leading, start: 0.45).opacity(0.75) }
            info(wide)
        }
        .frame(width: size.width, height: size.height)
        .contentShape(.rect)
        .onTapGesture { open() }
        .clipped()
    }

    private func open() { nav.open(.title(card, zoom: "hero|\(card.href)")) }

    private func info(_ wide: Bool) -> some View {
        let w = wide ? min(430, size.width * 0.42) : size.width - 90
        return VStack(alignment: wide ? .leading : .center, spacing: 14) {
            TitleArt(card: card, width: w, height: wide ? 130 : 112, alignment: wide ? .bottomLeading : .bottom)
            FactsLine(card: card).font(.subheadline.weight(.medium)).foregroundStyle(.white.opacity(0.86))
            if wide, let s = card.synopsis { Text(s).font(.callout).foregroundStyle(Color.muted).lineLimit(3).frame(width: min(520, size.width * 0.5), alignment: .leading) }
            HStack(spacing: 12) {
                if !wide { RoundButton(icon: session.isSaved(card) ? "checkmark" : "plus", label: session.isSaved(card) ? "Remove from My List" : "Add to My List") { session.toggleSaved(card) } }
                Button { nav.play(card) } label: { Label("Play", systemImage: "play.fill").frame(minWidth: 84) }.buttonStyle(MainButton())
                if wide { RoundButton(icon: session.isSaved(card) ? "checkmark" : "plus", label: session.isSaved(card) ? "Remove from My List" : "Add to My List") { session.toggleSaved(card) } }
                RoundButton(icon: "info", label: "More about \(card.title)") { open() }
            }
            .sensoryFeedback(.success, trigger: session.isSaved(card)) { _, now in now }
        }
        .padding(.horizontal, sizes.margin)
        .padding(.bottom, wide ? 28 : 34)
        .frame(maxWidth: .infinity, alignment: wide ? .leading : .center)
    }
}

struct GhostHero: View {
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    var body: some View { theme.surface.opacity(0.6).frame(width: sizes.width, height: HeroPager.height(sizes)).overlay { Fade(start: 0.3) }.overlay { ProgressView().controlSize(.large) } }
}

extension View {
    /// Page content behind the clock and the buttons stays readable once it scrolls under them
    func topShade(_ on: Bool) -> some View { modifier(TopShade(on: on)) }
}

struct TopShade: ViewModifier {
    let on: Bool
    @Environment(\.theme) private var theme
    /// With this setting the system puts a solid band there, cut off in the middle of the artwork. Ours is as dark, but it fades out
    @Environment(\.accessibilityReduceTransparency) private var solid

    func body(content: Content) -> some View {
        edge(content.overlay(alignment: .top) {
            LinearGradient(stops: solid ? [.init(color: theme.background, location: 0), .init(color: theme.background.opacity(0.94), location: 0.5), .init(color: .clear, location: 1)]
                           : [.init(color: .black.opacity(0.72), location: 0), .init(color: .clear, location: 1)], startPoint: .top, endPoint: .bottom)
                .frame(height: solid ? 130 : 120).ignoresSafeArea()
                .opacity(on ? 1 : 0).animation(.easeOut(duration: 0.2), value: on).allowsHitTesting(false)
        }.toolbarBackgroundVisibility(.hidden, for: .navigationBar))
    }
    /// iOS 27 draws its own dark strip with a hard edge below the bar, also over artwork that nobody has scrolled yet
    @ViewBuilder private func edge(_ page: some View) -> some View {
        if #available(iOS 27, *) { page.scrollEdgeEffectHidden(!on || solid, for: .top).scrollEdgeEffectStyle(.soft, for: .top) } else { page }
    }
}

/// CB on the left; the calendar and your picture on the right, on every section
struct TopBar: ToolbarContent {
    @Environment(Session.self) private var session
    @Environment(Preferences.self) private var preferences
    @Environment(Navigator.self) private var nav

    var body: some ToolbarContent {
        ToolbarItem(placement: .topBarLeading) { Logo(size: 27, hat: session.christmas && preferences.festive).fixedSize() }.plain()
        ToolbarItem(placement: .topBarTrailing) { Button("Calendar", systemImage: "calendar") { nav.open(.calendar) }.tint(.white) }
        ToolbarItem(placement: .topBarTrailing) { ProfileButton() }
    }
}
extension ToolbarContent {
    /// The mark is not a button, so it gets no glass behind it
    @ToolbarContentBuilder func plain() -> some ToolbarContent {
        if #available(iOS 26, *) { sharedBackgroundVisibility(.hidden) } else { self }
    }
}

struct ProfileButton: View {
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav

    var body: some View {
        Menu {
            Section {
                Button("My List", systemImage: "plus.rectangle.on.rectangle") { nav.open(.myList) }
                Button("Lists", systemImage: "square.stack") { nav.open(.lists) }
                Button("Continue Watching", systemImage: "clock.arrow.circlepath") { nav.open(.history) }
                Button("Calendar", systemImage: "calendar") { nav.open(.calendar) }
                Button("Join a watch party", systemImage: "person.2.wave.2") { nav.sheet = .joinParty }
            }
            Section {
                Button(session.unread > 0 ? "Notifications (\(session.unread))" : "Notifications", systemImage: session.unread > 0 ? "bell.badge" : "bell") { nav.open(.notifications) }
                Button("People you follow", systemImage: "person.2") { nav.open(.following) }
            }
            Section(session.active?.name ?? "") {
                Button("Switch profile", systemImage: "person.crop.circle") { session.askWhoIsWatching() }
                Button("Settings", systemImage: "gearshape") { nav.sheet = .settings }
            }
        } label: {
            AvatarView(path: session.active?.avatar ?? "", size: 30)
                .overlay(alignment: .topTrailing) { if session.unread > 0 { Circle().fill(.red).frame(width: 9, height: 9).offset(x: 3, y: -3) } }
        }
        .accessibilityLabel("Your profile, lists and settings")
        .accessibilityIdentifier("profile")
    }
}
