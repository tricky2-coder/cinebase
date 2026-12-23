import SwiftUI

/// Movies, Shows or Anime with the website's filters
struct BrowseView: View {
    let kind: Catalogue
    var name: String?
    @State private var query: [String: String]
    @State private var grid = Grid()
    @State private var filters: Loader<Filters>
    @State private var scrolled = false
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    @Environment(Navigator.self) private var nav

    private let first: [String: String]

    init(kind: Catalogue, query: [String: String] = [:], name: String? = nil) {
        self.kind = kind; self.name = name; first = query
        _query = State(initialValue: query)
        _filters = State(initialValue: Loader(kind.filters))
    }

    private var isPlain: Bool { query.isEmpty }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                Text(name ?? (first.isEmpty ? kind.noun : grid.title ?? kind.noun)).font(.largeTitle.weight(.bold)).lineLimit(2).padding(.horizontal, sizes.margin)
                FilterBar(kind: kind, filters: filters.value, query: $query, first: first)
                if isPlain, kind != .anime, let t = filters.value?.themes, !t.isEmpty { ThemeTiles(title: "Browse by theme", tiles: t, base: kind == .movie ? "/movies" : "/series") }
                content
            }
            .padding(.bottom, 40)
        }
        .scrollIndicators(.hidden)
        .toolbar { TopBar() }
        .toolbarTitleDisplayMode(.inline)
        .refreshable { await grid.start(kind.path, query, again: true) }
        .task(id: query) { await grid.start(kind.path, query) }
        .task { await filters.load() }
        .accessibilityIdentifier("browse")
    }

    @ViewBuilder private var content: some View {
        if let p = grid.problem, grid.items.isEmpty {
            EmptyState(icon: "wifi.exclamationmark", title: "\(kind.noun) didn’t load", text: p, button: "Try again") { Task { await grid.start(kind.path, query, again: true) } }
        } else if grid.items.isEmpty, grid.isDone {
            EmptyState(icon: "film.stack", title: "Nothing matches all of that", text: "Take one of the filters away and look again.", button: "Clear filters") { query = first }
        } else if grid.items.isEmpty {
            GhostRow(titled: false); GhostRow(titled: false); GhostRow(titled: false)
        } else {
            PosterGrid(items: grid.items, place: "grid") { await grid.reached($0) }
            if !grid.isDone { ProgressView().frame(maxWidth: .infinity).padding().task { await grid.more() } }
        }
    }
}

/// Every filter is a menu: one tap opens it, one tap chooses
struct FilterBar: View {
    let kind: Catalogue
    let filters: Filters?
    @Binding var query: [String: String]
    let first: [String: String]
    @Environment(\.sizes) private var sizes

    var body: some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                if query != first { Button { query = first } label: { Image(systemName: "xmark").font(.footnote.weight(.bold)).frame(width: 36, height: 36).background(.white.opacity(0.1), in: .circle) }.foregroundStyle(.white).buttonStyle(PressStyle()).accessibilityLabel("Clear filters") }
                if let f = filters {
                    menu("Sort", "sort", f.sorts, none: nil)
                    menu("Genre", "genre", f.genres)
                    if kind == .anime {
                        menu("Format", "format", f.formats); menu("Status", "status", f.statuses); menu("Season", "season", f.seasons); years(f, "year")
                    } else {
                        menu("Theme", "theme", f.themes); menu("Service", "provider", f.providers); years(f, "year"); menu("Rating", "rating", f.ratings)
                        menu("Length", "length", f.lengths); menu("Age", "cert", f.certs); menu("Language", "language", f.languages)
                    }
                } else { ForEach(0..<5, id: \.self) { _ in Capsule().fill(.white.opacity(0.07)).frame(width: 84, height: 36) } }
            }
        }
        .contentMargins(.horizontal, sizes.margin, for: .scrollContent)
        .scrollIndicators(.hidden).scrollClipDisabled()
        .sensoryFeedback(.selection, trigger: query)
    }

    @ViewBuilder private func menu(_ title: String, _ key: String, _ choices: [Choice], none: String? = "Any") -> some View {
        if !choices.isEmpty {
            let now = choices.first { $0.id == query[key] }
            Menu {
                Picker(title, selection: Binding(get: { query[key] ?? (none == nil ? choices[0].id : "") }, set: { v in query[key] = v.isEmpty || (none == nil && v == choices[0].id) ? nil : v })) {
                    if let none { Text(none).tag("") }
                    ForEach(choices) { Text($0.name).tag($0.id) }
                }
            } label: { chip(now?.name ?? title, on: now != nil) }
            .accessibilityIdentifier("filter-\(key)")
        }
    }

    private func years(_ f: Filters, _ key: String) -> some View {
        Menu {
            Picker("Year", selection: Binding(get: { query[key] ?? "" }, set: { query[key] = $0.isEmpty ? nil : $0 })) {
                Text("Any").tag("")
                ForEach(Array(stride(from: f.maxYear, through: f.minYear, by: -1)), id: \.self) { Text(String($0)).tag(String($0)) }
            }
        } label: { chip(query[key] ?? "Year", on: query[key] != nil) }
    }

    private func chip(_ s: String, on: Bool) -> some View {
        HStack(spacing: 5) { Text(s); Image(systemName: "chevron.down").font(.caption2.weight(.bold)).opacity(0.7) }
            .font(.subheadline.weight(.semibold)).padding(.horizontal, 14).frame(height: 36)
            .foregroundStyle(on ? Color(hex: 0x050506) : .white).background(on ? Color(hex: 0xf4f4f5) : .white.opacity(0.1), in: .capsule).contentShape(.capsule)
            .hoverEffect(.highlight)
    }
}

struct AnimeView: View {
    @State private var home = Loader<AnimeHome>("anime/home")
    @State private var scrolled = false
    @Environment(\.sizes) private var sizes
    @Environment(Navigator.self) private var nav

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: sizes.isWide ? 34 : 26) {
                if let h = home.value {
                    HeroPager(items: h.hero, isActive: !scrolled && nav.section == .anime && (nav.paths[.anime] ?? []).isEmpty && nav.playing == nil)
                    HStack(spacing: 10) {
                        NavigationLink(value: Route.browse(.anime, [:], title: "All Anime")) { Label("All anime", systemImage: "square.grid.2x2") }.buttonStyle(MainButton(filled: false, wide: !sizes.isWide))
                        NavigationLink(value: Route.schedule) { Label("Schedule", systemImage: "calendar.badge.clock") }.buttonStyle(MainButton(filled: false, wide: !sizes.isWide))
                    }.padding(.horizontal, sizes.margin)
                    TopTenRow(title: "Top 10 in Anime Today", items: h.top10)
                    PosterRow(key: "airing-today", title: "Airing Today", items: h.today, route: .schedule)
                    ForEach(h.rows) { r in PosterRow(key: r.key, title: r.title, items: r.items ?? [], route: r.link.flatMap { Route(href: $0) }) }
                    if !h.genres.isEmpty { genres(h.genres) }
                } else if case .failed(let why) = home.state {
                    EmptyState(icon: "wifi.exclamationmark", title: "Anime didn’t load", text: why, button: "Try again") { Task { await home.load(again: true) } }.padding(.top, 200)
                } else { GhostHero(); GhostRow(); GhostRow() }
            }
            .padding(.bottom, 40)
        }
        .ignoresSafeArea(edges: .top).scrollIndicators(.hidden)
        .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.y > 160 } action: { _, now in scrolled = now }
        .refreshable { await home.load(again: true, fresh: true) }
        .toolbar { TopBar() }.toolbarTitleDisplayMode(.inline).topShade(scrolled)
        .task { await home.load() }
        .accessibilityIdentifier("anime")
    }

    private func genres(_ all: [String]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            RowHeader(title: "Genres")
            LazyVGrid(columns: [GridItem(.adaptive(minimum: sizes.isWide ? 170 : 110), spacing: 8)], spacing: 8) {
                ForEach(all, id: \.self) { g in
                    NavigationLink(value: Route.browse(.anime, ["genre": g], title: g)) {
                        Text(g).font(.subheadline.weight(.semibold)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.8).frame(maxWidth: .infinity, minHeight: 44).background(.white.opacity(0.08), in: .rect(cornerRadius: 12))
                    }.buttonStyle(PressStyle())
                }
            }.padding(.horizontal, sizes.margin)
        }
    }
}

struct SearchView: View {
    @State private var text = ""
    @State private var scope = 0
    @State private var grid = Grid()
    @State private var picking = false
    @FocusState private var typing: Bool
    @Environment(\.sizes) private var sizes
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav

    private var words: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 20) {
                if sizes.isWide { field }
                if words.isEmpty { SurpriseBar(picking: $picking) }
                if let p = grid.problem, grid.items.isEmpty { EmptyState(icon: "wifi.exclamationmark", title: "Search isn’t working right now", text: p, button: "Try again") { Task { await run() } } }
                else if grid.isDone, grid.items.isEmpty, (grid.extra?.anime ?? []).isEmpty, (grid.extra?.local ?? []).isEmpty {
                    EmptyState(icon: "magnifyingglass", title: "Nothing found for “\(words)”", text: "Check the spelling, or try fewer words.")
                } else {
                    PosterRow(key: "local", title: "In your library", items: grid.extra?.local ?? [])
                    if !words.isEmpty { PosterRow(key: "search-anime", title: "Anime", items: grid.extra?.anime ?? [], route: .browse(.anime, ["q": words], title: "“\(words)”")) }
                    if !grid.items.isEmpty {
                        VStack(alignment: .leading, spacing: 10) {
                            RowHeader(title: words.isEmpty ? "Trending today" : "Movies & shows")
                            PosterGrid(items: grid.items, place: "search") { await grid.reached($0) }
                        }
                        if !grid.isDone { ProgressView().frame(maxWidth: .infinity).padding().task { await grid.more() } }
                    } else if grid.isLoading { GhostRow(); GhostRow() }
                }
            }
            .padding(.top, 8).padding(.bottom, 40)
        }
        .scrollIndicators(.hidden).scrollDismissesKeyboard(.immediately)
        .navigationTitle(sizes.isWide ? "" : "Search")
        .modifier(SystemSearch(text: $text, isOn: !sizes.isWide))
        .autocorrectionDisabled()
        .toolbar { TopBar() }
        .task(id: words) {
            // Wait until the typing pauses, so that every letter does not cost a search
            if !words.isEmpty { try? await Task.sleep(for: .milliseconds(280)) }
            if !Task.isCancelled { await run() }
        }
        .accessibilityIdentifier("search")
    }
    private func run() async { await grid.start("find", words.isEmpty ? [:] : ["q": words]) }

    /// On an iPad the menu is in the middle of the bar, and the system would shrink its own field to an icon
    private var field: some View {
        HStack(spacing: 12) {
            Image(systemName: "magnifyingglass").font(.title3.weight(.medium)).foregroundStyle(Color.muted)
            TextField("Movies, shows, anime", text: $text).font(.title3).focused($typing).submitLabel(.search).textInputAutocapitalization(.never).accessibilityIdentifier("search-field")
            if !text.isEmpty { Button { text = ""; typing = true } label: { Image(systemName: "xmark.circle.fill").font(.title3).foregroundStyle(Color.dim).frame(width: 44, height: 44).contentShape(.rect) }.buttonStyle(.plain).accessibilityLabel("Clear") }
        }
        .padding(.leading, 20).padding(.trailing, text.isEmpty ? 20 : 8).frame(height: 56).frame(maxWidth: 680)
        .background(.white.opacity(0.1), in: .capsule).contentShape(.capsule).onTapGesture { typing = true }
        .frame(maxWidth: .infinity).padding(.horizontal, sizes.margin)
    }
    private struct SystemSearch: ViewModifier {
        @Binding var text: String
        let isOn: Bool
        /// iOS 26 puts the field into the bar at the bottom. From iOS 27 on it is under the title, hidden until somebody pulls the page down
        private var place: SearchFieldPlacement { if #available(iOS 27, *) { .navigationBarDrawer(displayMode: .always) } else { .automatic } }
        func body(content: Content) -> some View { if isOn { content.searchable(text: $text, placement: place, prompt: "Movies, shows, anime") } else { content } }
    }
}

/// "Surprise me" from the website
struct SurpriseBar: View {
    @Binding var picking: Bool
    @Environment(\.sizes) private var sizes
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    var body: some View {
        Menu {
            Button("Anything", systemImage: "sparkles") { go("") }
            Button("A movie", systemImage: "film") { go("movie") }
            Button("A show", systemImage: "tv") { go("tv") }
            Button("An anime", systemImage: "sparkles.tv") { go("anime") }
        } label: {
            Label(picking ? "Picking something…" : "Surprise me", systemImage: "dice.fill").font(.body.weight(.semibold)).foregroundStyle(.white)
                .symbolEffect(.bounce, value: picking).frame(maxWidth: sizes.isWide ? 260 : .infinity, minHeight: 48).glass(Capsule())
        }
        .padding(.horizontal, sizes.margin)
    }
    private func go(_ type: String) {
        guard !picking else { return }
        picking = true
        Task {
            do { let c: Card = try await API.shared.get("surprise", type.isEmpty ? [:] : ["type": type], fresh: true); nav.open(.title(c)) }
            catch { session.toast = .init(text: error.localizedDescription) }
            picking = false
        }
    }
}
