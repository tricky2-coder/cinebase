import SwiftUI

struct HomeView: View {
    @State private var model = HomeModel()
    @Environment(Session.self) private var session
    @Environment(Preferences.self) private var preferences
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 64) {
                if let f = model.feed {
                    if !f.hero.isEmpty { Hero(items: f.hero) }
                    WatchingShelf(items: model.watching)
                    Shelfful(title: "My List", items: model.myList) { PosterCard(card: $0) }
                    TopTen(title: "Top 10 Today", items: f.top10)
                    ForEach(model.rows) { r in
                        if let items = r.items { if r.tiles.isEmpty { Shelfful(title: r.title, items: items) { PosterCard(card: $0) } } else { Tiles(title: r.title, tiles: r.tiles, base: r.base ?? "/movies") } }
                        else { Color.clear.frame(height: 430).onAppear { model.need(r.key) } }
                    }
                } else if let p = model.problem { EmptyState(icon: "wifi.exclamationmark", title: "Home didn’t load", text: p, button: "Try again") { Task { await model.retry() } }.padding(.top, 300) }
                else { ProgressView().frame(maxWidth: .infinity, minHeight: 900) }
            }.padding(.bottom, 80)
        }
        .ignoresSafeArea()
        .overlay { if session.christmas, preferences.festive, !preferences.calm { Snow().ignoresSafeArea().allowsHitTesting(false) } }
        .task { await model.load() }
        .onChange(of: session.changes) { Task { await model.refreshPersonal() } }
        .accessibilityIdentifier("home")
    }
}

struct Tiles: View {
    let title: String
    let tiles: [Choice]
    let base: String
    var body: some View {
        Shelfful(title: title, items: tiles) { t in
            if case .browse(let k, let q, _)? = Route(href: "\(base)?theme=\(t.id)") {
                NavigationLink(value: Route.browse(k, q, title: t.name)) {
                    Picture(url: t.logo, width: 340, height: 192).overlay { Color.black.opacity(0.4); Text(t.name).font(.headline).multilineTextAlignment(.center).padding(12) }
                }.buttonStyle(.card)
            }
        }
    }
}

struct BrowseView: View {
    let kind: Catalogue
    var name: String?
    @State private var query: [String: String]
    @State private var grid = Grid()
    @State private var filters: Loader<Filters>
    @Environment(\.sizes) private var sizes
    init(kind: Catalogue, query: [String: String] = [:], name: String? = nil) { self.kind = kind; self.name = name; _query = State(initialValue: query); _filters = State(initialValue: Loader(kind.filters)) }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 44) {
                Text(name ?? kind.noun).font(.title2.weight(.bold)).padding(.horizontal, sizes.margin)
                if let f = filters.value {
                    ScrollView(.horizontal) {
                        HStack(spacing: 22) {
                            menu("Sort", "sort", f.sorts); menu("Genre", "genre", f.genres)
                            if kind == .anime { menu("Format", "format", f.formats); menu("Status", "status", f.statuses); menu("Season", "season", f.seasons) }
                            else { menu("Theme", "theme", f.themes); menu("Service", "provider", f.providers); menu("Rating", "rating", f.ratings); menu("Length", "length", f.lengths); menu("Age", "cert", f.certs); menu("Language", "language", f.languages) }
                            menu("Year", "year", stride(from: f.maxYear, through: f.minYear, by: -1).map { Choice(id: String($0), name: String($0)) })
                        }.pills().padding(.horizontal, sizes.margin)
                    }.scrollIndicators(.hidden).scrollClipDisabled().focusSection()
                }
                if let p = grid.problem, grid.items.isEmpty { EmptyState(icon: "wifi.exclamationmark", title: "\(kind.noun) didn’t load", text: p, button: "Try again") { Task { await grid.start(kind.path, query) } } }
                else if grid.items.isEmpty, grid.isDone { EmptyState(icon: "film.stack", title: "Nothing matches all of that", text: "Take one of the filters away and look again.") }
                else { PosterGrid(items: grid.items) { await grid.reached($0) } }
            }.padding(.top, 30).padding(.bottom, 80)
        }
        .edgeToEdge()
        .task(id: query) { await grid.start(kind.path, query) }.task { await filters.load() }
        .accessibilityIdentifier("browse")
    }
    @ViewBuilder private func menu(_ title: String, _ key: String, _ choices: [Choice]) -> some View {
        if !choices.isEmpty {
            Menu(choices.first { $0.id == query[key] }?.name ?? title) {
                Picker(title, selection: Binding(get: { query[key] ?? "" }, set: { query[key] = $0.isEmpty ? nil : $0 })) { Text("Any").tag(""); ForEach(choices) { Text($0.name).tag($0.id) } }
            }
        }
    }
}

struct AnimeView: View {
    @State private var home = Loader<AnimeHome>("anime/home")
    @Environment(\.sizes) private var sizes
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 64) {
                if let h = home.value {
                    if !h.hero.isEmpty { Hero(items: h.hero) }
                    TopTen(title: "Top 10 in Anime Today", items: h.top10)
                    Shelfful(title: "Airing Today", items: h.today) { PosterCard(card: $0, caption: $0.note) }
                    ForEach(h.rows) { r in Shelfful(title: r.title, items: r.items ?? []) { PosterCard(card: $0) } }
                    NavigationLink("All anime", value: Route.browse(.anime, [:], title: "All Anime")).pills().padding(.horizontal, sizes.margin)
                } else if case .failed(let why) = home.state { EmptyState(icon: "wifi.exclamationmark", title: "Anime didn’t load", text: why, button: "Try again") { Task { await home.load(again: true) } }.padding(.top, 300) }
                else { ProgressView().frame(maxWidth: .infinity, minHeight: 900) }
            }.padding(.bottom, 80)
        }.ignoresSafeArea().task { await home.load() }
    }
}

struct SearchView: View {
    @State private var text = ""
    @State private var grid = Grid()
    private var words: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 56) {
                if grid.isDone, grid.items.isEmpty, (grid.extra?.anime ?? []).isEmpty { EmptyState(icon: "magnifyingglass", title: "Nothing found for “\(words)”") }
                if !words.isEmpty { Shelfful(title: "Anime", items: grid.extra?.anime ?? []) { PosterCard(card: $0) } }
                PosterGrid(items: grid.items) { await grid.reached($0) }
            }.padding(.vertical, 40)
        }
        .edgeToEdge()
        .searchable(text: $text, prompt: "Movies, shows, anime")
        .task(id: words) {
            if !words.isEmpty { try? await Task.sleep(for: .milliseconds(350)) }
            if !Task.isCancelled { await grid.start("find", words.isEmpty ? [:] : ["q": words]) }
        }
    }
}

struct TitleView: View {
    let card: Card
    @State private var page: Loader<TitlePage>
    @State private var progress: TitleState.Progress?
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    @Environment(Preferences.self) private var preferences
    init(card: Card) { self.card = card; _page = State(initialValue: Loader(Catalogue.titlePath(card.href) ?? "title/local/0")) }

    private var shown: Card {
        guard var c = page.value?.card else { return card }
        c.poster = c.poster ?? card.poster; c.backdrop = c.backdrop ?? card.backdrop; c.logo = c.logo ?? card.logo
        return c
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 60) {
                top
                if let p = page.value {
                    if p.isSeries { Episodes(page: p, progress: progress) }
                    Shelfful(title: p.castTitle, items: p.cast) { person in
                        VStack(spacing: 16) {
                            NavigationLink(value: person.href.flatMap { Route(href: $0) } ?? .title(card)) { Picture(url: person.photo, width: 190, height: 190, alignment: .top).overlay { if person.photo == nil { Text(person.initials).font(.title3) } }.clipShape(.circle) }.buttonStyle(.borderless).disabled(person.href == nil)
                            Text(person.name).font(.caption).lineLimit(1); Text(person.role ?? " ").font(.caption2).foregroundStyle(Color.dim).lineLimit(1)
                        }.frame(width: 210)
                    }
                    Shelfful(title: "Seasons & related", items: p.related) { PosterCard(card: $0) }
                    Shelfful(title: "More like this", items: p.similar) { PosterCard(card: $0) }
                } else if case .failed(let why) = page.state { EmptyState(icon: "exclamationmark.triangle", title: "This page didn’t load", text: why, button: "Try again") { Task { await page.load(again: true) } } }
            }.padding(.bottom, 80)
        }
        .ignoresSafeArea()
        .task {
            async let a: Void = page.load()
            async let b: Void = loadState()
            _ = await (a, b)
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { await getReady() }
        }
        .task(id: session.changes) { await loadState() }
        .accessibilityIdentifier("title")
    }

    private func loadState() async {
        guard let path = Catalogue.titlePath(card.href), let s: TitleState = try? await API.shared.get(path + "/state", fresh: true) else { return }
        progress = s.progress
    }

    private func getReady() async {
        guard let p = page.value else { return }
        let at = p.place(progress)
        await Ahead.shared.getReady(p.streams(at.season, at.episode, dub: preferences.dub), p.allStreams(at.season, at.episode))
    }

    private var top: some View {
        let c = shown, p = page.value
        return ZStack(alignment: .bottomLeading) {
            Picture(url: c.backdrop ?? c.poster, width: 1920, height: 960, alignment: .top)
            Fade(start: 0.45); Fade(from: .trailing, to: .leading, start: 0.3).opacity(0.9)
            VStack(alignment: .leading, spacing: 26) {
                TitleArt(card: c, width: 640, height: 220, alignment: .bottomLeading, font: .system(size: 76, weight: .heavy))
                if let r = p?.rank { Text("#\(r) in \(c.isAnime ? "Anime" : c.isSeries ? "Shows" : "Movies") today").font(.callout.weight(.semibold)).foregroundStyle(theme.accent) }
                FactsLine(card: c, extra: [p?.facts?.certificate, p.flatMap { $0.isSeries && !c.isAnime ? "\($0.seasons.count) season\($0.seasons.count == 1 ? "" : "s")" : $0.minutes.map(Words.minutes) }].compactMap { $0 }).font(.callout.weight(.medium)).foregroundStyle(.white.opacity(0.86))
                if let s = c.synopsis { Text(s).font(.callout).foregroundStyle(.white.opacity(0.8)).lineLimit(4).frame(width: 960, alignment: .leading) }
                if let d = p?.director { Text("\(c.isSeries ? "Created" : "Directed") by \(d)").font(.caption).foregroundStyle(Color.dim).lineLimit(1) }
                HStack(spacing: 24) {
                    Button { nav.playing = PlayRequest(href: card.href, title: p, season: progress?.s, episode: progress?.e, position: progress?.t) } label: { Label(progress?.label ?? "Play", systemImage: "play.fill") }.accessibilityIdentifier("play")
                    Button { session.toggleSaved(c) } label: { Label("My List", systemImage: session.isSaved(c) ? "checkmark" : "plus") }
                    if let href = p?.animeHref, let r = Route(href: href) { NavigationLink("Watch as anime", value: r) }
                }.pills()
                if let g = progress, g.d > 0, g.t > 30 { ProgressLine(value: g.t / g.d, height: 6).frame(width: 420) }
            }.padding(.horizontal, sizes.margin).padding(.bottom, 30)
        }.frame(width: 1920, height: 960).focusSection()
    }
}

struct Episodes: View {
    let page: TitlePage
    let progress: TitleState.Progress?
    @State private var season = 0
    @State private var list: [Episode] = []
    @State private var problem: String?
    @State private var seen = Seen()
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    @Environment(Navigator.self) private var nav

    var body: some View {
        VStack(alignment: .leading, spacing: 26) {
            if page.seasons.count > 1 {
                ScrollView(.horizontal) {
                    HStack(spacing: 18) { ForEach(page.seasons) { s in Button(page.card.isAnime ? "Episodes \(s.name)" : s.name) { season = s.n }.buttonStyle(Pill(chosen: s.n == season)) } }.padding(.horizontal, sizes.margin)
                }.scrollIndicators(.hidden).scrollClipDisabled().focusSection()
            }
            if let problem, list.isEmpty { Text(problem).foregroundStyle(Color.muted).padding(.horizontal, sizes.margin) }
            Shelfful(title: page.seasons.first { $0.n == season }.map { page.card.isAnime ? "Episodes \($0.name)" : $0.name } ?? "Episodes", items: list) { e in
                VStack(alignment: .leading, spacing: 16) {
                    Button { nav.playing = PlayRequest(href: page.card.href, title: page, season: season, episode: e.n, position: progress?.e == e.n && (page.card.isAnime || progress?.s == season) ? progress?.t : 0) } label: {
                        Picture(url: e.still ?? page.card.backdrop, width: sizes.wide.width, height: sizes.wide.height)
                            .overlay { if e.still == nil { Color.black.opacity(0.45); Text("\(e.n)").font(.system(size: 90, weight: .black, design: .rounded)) } }
                            .overlay(alignment: .topTrailing) { if seen.has(season, e.n) { Image(systemName: "checkmark.circle.fill").foregroundStyle(theme.accent).padding(14) } }
                    }.buttonStyle(.card).disabled(!e.aired)
                    .contextMenu { Button(seen.has(season, e.n) ? "Mark as not watched" : "Mark as watched") { seen.toggle(season, e.n) } }
                    .accessibilityIdentifier("episode")
                    Text(e.name == "Episode \(e.n)" ? e.name : "\(e.n). \(e.name)").font(.caption.weight(.semibold)).lineLimit(1)
                    Text(e.overview ?? [e.runtime.map(Words.minutes), e.airDate.flatMap(Words.day)].compactMap { $0 }.joined(separator: " · ")).font(.caption2).foregroundStyle(Color.dim).lineLimit(2)
                }.frame(width: sizes.wide.width, alignment: .leading)
            }
        }
        .task(id: season) {
            if season == 0 {
                seen.open(page.card.href)
                season = place ?? (page.seasons.first { $0.n > 0 } ?? page.seasons.first)?.n ?? 1
                return
            }
            if page.card.isAnime, season == page.seasons.first?.n, !page.firstEpisodes.isEmpty { list = page.firstEpisodes; return }
            guard let from = page.episodesFrom else { return }
            list = [] // the old ones would start in the wrong season
            do { let e: Entries<Episode> = try await API.shared.get("episodes/\(from)/\(season)"); list = e.items.unique(); problem = nil } catch is CancellationError {} catch { problem = error.localizedDescription }
        }
        .onChange(of: progress) { if let place { season = place } }
    }
    private var place: Int? {
        guard let progress else { return nil }
        if page.card.isAnime { return progress.e.map { page.season(ofEpisode: $0, given: 1) } }
        return progress.s.flatMap { s in page.seasons.contains { $0.n == s } ? s : nil }
    }
}

struct PersonView: View {
    let source: String
    let id: String
    @State private var page: Loader<PersonPage>
    @Environment(\.sizes) private var sizes
    init(source: String, id: String) { self.source = source; self.id = id; _page = State(initialValue: Loader("person/\(source)/\(id)")) }
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 56) {
                if let p = page.value {
                    HStack(alignment: .top, spacing: 50) {
                        Picture(url: p.person.photo, width: 280, height: 380, alignment: .top).clipShape(.rect(cornerRadius: 24))
                        VStack(alignment: .leading, spacing: 16) {
                            Text(p.person.name).font(.title.weight(.bold)); Text(p.person.department ?? "").foregroundStyle(Color.muted)
                            Text(p.person.biography ?? "").font(.callout).foregroundStyle(.white.opacity(0.8)).lineLimit(7).frame(width: 1100, alignment: .leading)
                        }
                    }.padding(.horizontal, sizes.margin)
                    Shelfful(title: "Known for", items: p.knownFor) { PosterCard(card: $0) }
                    Shelfful(title: "Films", items: p.films) { PosterCard(card: $0, caption: $0.note) }
                    Shelfful(title: "Shows", items: p.shows) { PosterCard(card: $0, caption: $0.note) }
                } else if case .failed(let why) = page.state { EmptyState(icon: "person.slash", title: "This page didn’t load", text: why, button: "Try again") { Task { await page.load(again: true) } } }
                else { ProgressView().frame(maxWidth: .infinity, minHeight: 700) }
            }.padding(.vertical, 40)
        }.edgeToEdge().task { await page.load() }
    }
}

struct MyListView: View {
    @State private var saved = Loader<SavedList>("watchlist")
    @Environment(Session.self) private var session
    @Environment(\.sizes) private var sizes
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 40) {
                Text("My List").font(.title2.weight(.bold)).padding(.horizontal, sizes.margin)
                if let all = saved.value?.items {
                    let items = all.filter { session.saved.contains($0.href) }
                    if items.isEmpty { EmptyState(icon: "plus.rectangle.on.rectangle", title: "My List is empty", text: "Choose the plus on anything you want to watch later.") } else { PosterGrid(items: items) }
                } else if case .failed(let why) = saved.state { EmptyState(icon: "wifi.exclamationmark", title: "My List didn’t load", text: why, button: "Try again") { Task { await saved.load(again: true) } } }
                else { ProgressView().frame(maxWidth: .infinity, minHeight: 500) }
            }.padding(.vertical, 40)
        }.edgeToEdge().task(id: session.changes) { await saved.load(again: true, fresh: true) }
    }
}

struct HistoryView: View {
    @State private var history = Loader<HistoryList>("history")
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    var body: some View {
        List {
            if let items = history.value?.items {
                if items.isEmpty { EmptyState(icon: "clock.arrow.circlepath", title: "Nothing here yet", text: "What you start watching waits here for you.") }
                ForEach(items) { w in
                    Button { nav.play(w) } label: { HStack(spacing: 30) { Picture(url: w.card.poster, width: 90, height: 135).clipShape(.rect(cornerRadius: 10)); VStack(alignment: .leading, spacing: 12) { Text(w.card.title).font(.headline); Text(w.place).font(.caption); ProgressLine(value: w.fraction, height: 6).frame(width: 420) }; Spacer() } }
                        .contextMenu { Button("Remove", systemImage: "trash", role: .destructive) { Task { await session.forgetWatching(w.card.href) } } }
                }
            } else if case .failed(let why) = history.state { EmptyState(icon: "wifi.exclamationmark", title: "This didn’t load", text: why, button: "Try again") { Task { await history.load(again: true) } } }
            else { ProgressView().frame(maxWidth: .infinity, minHeight: 500) }
        }.padding(.horizontal, 80).task(id: session.changes) { await history.load(again: true, fresh: true) }
    }
}

struct ListsView: View {
    @State private var index: ListIndex?
    @State private var built: [String: ListCard] = [:]
    @State private var problem: String?
    @State private var tab = "new"
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 44) {
                if let i = index {
                    ScrollView(.horizontal) { HStack(spacing: 18) { ForEach(i.tabs) { t in Button(t.name) { tab = t.id }.buttonStyle(Pill(chosen: t.id == tab)) } }.padding(.horizontal, sizes.margin) }.scrollIndicators(.hidden).scrollClipDisabled().focusSection()
                    LazyVGrid(columns: Array(repeating: GridItem(.fixed(400), spacing: 40, alignment: .top), count: 4), spacing: 50) {
                        ForEach(i.cards) { c in
                            let l = built[c.id] ?? c
                            VStack(alignment: .leading, spacing: 16) {
                                NavigationLink(value: Route.list(l.id, name: l.name)) {
                                    ZStack { theme.surface; HStack(spacing: 0) { ForEach(Array(l.posters.prefix(3).enumerated()), id: \.offset) { _, u in Picture(url: u, width: 400 / 3, height: 200) } } }.frame(width: 400, height: 200)
                                }.buttonStyle(.card).accessibilityLabel(l.name)
                                Text(l.name).font(.caption.weight(.semibold)).lineLimit(2)
                            }.task { if c.needsBuilding, built[c.id] == nil, let a: ListIndex = try? await API.shared.get("lists/cards", ["ids": c.id]), let d = a.cards.first { built[c.id] = d } }
                        }
                    }.padding(.horizontal, sizes.margin).focusSection()
                } else if let problem { EmptyState(icon: "wifi.exclamationmark", title: "Lists didn’t load", text: problem) }
                else { ProgressView().frame(maxWidth: .infinity, minHeight: 600) }
            }.padding(.vertical, 40)
        }.edgeToEdge().task(id: tab) { do { index = try await API.shared.get("lists/index", ["tab": tab], fresh: true) } catch is CancellationError {} catch { problem = error.localizedDescription } }
    }
}

struct ListView: View {
    @State private var page: Loader<ListPage>
    @Environment(\.sizes) private var sizes
    init(id: String) { _page = State(initialValue: Loader("lists/\(id)")) }
    var body: some View {
        ScrollView {
            if let l = page.value { VStack(alignment: .leading, spacing: 30) { Text(l.name).font(.title2.weight(.bold)).padding(.horizontal, sizes.margin); Text("By \(l.by) · \(l.items.count) titles").foregroundStyle(Color.dim).padding(.horizontal, sizes.margin); PosterGrid(items: l.items) }.padding(.vertical, 40) }
            else if case .failed(let why) = page.state { EmptyState(icon: "square.stack", title: "This list didn’t load", text: why) } else { ProgressView().frame(maxWidth: .infinity, minHeight: 600) }
        }.edgeToEdge().task { await page.load() }
    }
}

struct CalendarView: View {
    @State private var day = 0
    @State private var data: CalendarDay?
    @State private var problem: String?
    @Environment(\.sizes) private var sizes
    private func date(_ d: Int) -> Date { Calendar.current.date(byAdding: .day, value: d, to: Calendar.current.startOfDay(for: .now)) ?? .now }
    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 54) {
                ScrollView(.horizontal) { HStack(spacing: 18) { ForEach(-3..<12, id: \.self) { d in Button(d == 0 ? "Today" : date(d).formatted(.dateTime.weekday(.abbreviated).day())) { day = d }.buttonStyle(Pill(chosen: d == day)) } }.padding(.horizontal, sizes.margin) }.scrollIndicators(.hidden).scrollClipDisabled().focusSection()
                if let d = data {
                    Shelfful(title: "Movies", items: d.movies) { PosterCard(card: $0, caption: $0.title) }
                    Shelfful(title: "Shows", items: d.shows) { PosterCard(card: $0, caption: $0.note) }
                    Shelfful(title: "Anime", items: d.anime) { PosterCard(card: $0, caption: $0.note) }
                    if d.movies.isEmpty, d.shows.isEmpty, d.anime.isEmpty { EmptyState(icon: "calendar", title: "Nothing comes out on this day") }
                } else if let problem { EmptyState(icon: "wifi.exclamationmark", title: "The calendar didn’t load", text: problem) } else { ProgressView().frame(maxWidth: .infinity, minHeight: 500) }
            }.padding(.vertical, 40)
        }
        .edgeToEdge()
        .task(id: day) {
            data = nil; problem = nil
            let c = Calendar.current.dateComponents([.year, .month, .day], from: date(day))
            do { data = try await API.shared.get("calendar/\(String(format: "%04d-%02d-%02d", c.year ?? 2026, c.month ?? 1, c.day ?? 1))", ["tz": String(TimeZone.current.secondsFromGMT() / 60)]) } catch is CancellationError {} catch { problem = error.localizedDescription }
        }
    }
}
