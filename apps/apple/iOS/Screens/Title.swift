import SwiftUI

struct TitleView: View {
    let card: Card
    @State private var page: Loader<TitlePage>
    @State private var progress: TitleState.Progress?
    @State private var tab = 0
    @State private var more = false
    @State private var trailer: Video?
    @State private var scrolled = false
    /// The page grows out of its poster first. Building the rows below in the middle of that made it stutter
    @State private var isOpen = false
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    @Environment(Preferences.self) private var preferences

    init(card: Card) {
        self.card = card
        _page = State(initialValue: Loader(Catalogue.titlePath(card.href) ?? "title/local/0"))
    }

    /// The card we came from fills the page until the rest is here
    private var shown: Card {
        guard var c = page.value?.card else { return card }
        c.poster = c.poster ?? card.poster; c.backdrop = c.backdrop ?? card.backdrop; c.logo = c.logo ?? card.logo; c.synopsis = c.synopsis ?? card.synopsis
        return c
    }

    var body: some View {
        ScrollView {
            // Few sections, and their rows are lazy themselves. A lazy stack around them kept measuring at the end of the page.
            VStack(alignment: .leading, spacing: sizes.isWide ? 32 : 22) {
                if sizes.isWide { wideTop } else { tallTop }
                if let p = page.value, isOpen { if sizes.isWide { wideBody(p) } else { tallBody(p) } }
                else if page.value == nil, case .failed(let why) = page.state {
                    EmptyState(icon: "exclamationmark.triangle", title: "This page didn’t load", text: why, button: "Try again") { Task { await page.load(again: true) } }
                } else { GhostRow() }
            }
            .padding(.bottom, 40)
        }
        .ignoresSafeArea(edges: .top)
        .scrollIndicators(.hidden)
        .onScrollGeometryChange(for: Bool.self) { $0.contentOffset.y > 220 } action: { _, now in scrolled = now }
        .toolbarTitleDisplayMode(.inline)
        // On an iPad the menu is in the middle of the bar, and the name would float over the page
        .toolbar { if !sizes.isWide { ToolbarItem(placement: .principal) { Text(shown.title).font(.headline).lineLimit(1).opacity(scrolled ? 1 : 0).animation(.easeOut(duration: 0.2), value: scrolled) } } }
        .topShade(scrolled)
        .task {
            async let a: Void = page.load()
            async let b: Void = loadState()
            _ = await (a, b)
            // Whoever stays here a moment is likely to press Play. Then the film starts at once
            try? await Task.sleep(for: .seconds(1))
            if !Task.isCancelled { await getReady() }
        }
        .task { if !isOpen { try? await Task.sleep(for: .milliseconds(550)); isOpen = true } }
        .onChange(of: session.changes) { Task { await loadState() } }
        .fullScreenCover(item: $trailer) { TrailerView(video: $0) }
        .accessibilityIdentifier("title")
    }

    private func getReady() async {
        guard preferences.player != .web, let p = page.value else { return }
        let at = p.place(progress)
        // Exactly what the player will ask, or it could not use the answer
        let quality = PlayerModel.savedQuality, sound = Sound.chosen(p.card.href)
        await Ahead.shared.getReady(p.streams(at.season, at.episode, dub: preferences.dub, quality: quality, audioLang: sound),
                                    p.allStreams(at.season, at.episode, dub: preferences.dub, quality: quality, audioLang: sound))
    }

    private func loadState() async {
        guard let path = Catalogue.titlePath(card.href), let s: TitleState = try? await API.shared.get(path + "/state", fresh: true) else { return }
        progress = s.progress
    }

    private func play() { nav.playing = PlayRequest(href: card.href, title: page.value, season: progress?.s, episode: progress?.e, position: progress?.t) }

    // MARK: Top

    private func art(_ height: CGFloat, start: CGFloat) -> some View {
        let c = shown
        return Picture(url: c.backdrop ?? c.poster, width: sizes.width, height: height, alignment: c.backdrop == nil ? .top : .center)
            .overlay { LinearGradient(colors: [.black.opacity(0.45), .clear], startPoint: .top, endPoint: .init(x: 0.5, y: 0.3)) }
            .overlay { Fade(start: start) }
            .visualEffect { view, g in
                let pull = max(0, g.frame(in: .scrollView(axis: .vertical)).minY)
                return view.scaleEffect(1 + pull / max(1, g.size.height), anchor: .bottom)
            }
    }

    private var tallTop: some View {
        VStack(spacing: 14) {
            art((sizes.width * 0.98).rounded(), start: 0.35).overlay(alignment: .bottom) { TitleArt(card: shown, width: sizes.width - 90, height: 96) }
            meta.font(.subheadline.weight(.medium)).foregroundStyle(.white.opacity(0.86))
            rank
            VStack(spacing: 12) {
                playButton(wide: true)
                HStack(spacing: 0) {
                    action(session.isSaved(shown) ? "checkmark" : "plus", "My List") { session.toggleSaved(shown) }
                    action("text.badge.plus", "Add to list") { nav.sheet = .addToList(shown) }
                    if let v = firstTrailer { action("play.rectangle", "Trailer") { trailer = v } }
                    Menu {
                        ShareLink(item: API.shared.url(card.href)) { Label("Share the link", systemImage: "square.and.arrow.up") }
                        Button("Start a watch party", systemImage: "person.2.wave.2") { nav.playing = PlayRequest(href: card.href, title: page.value, season: progress?.s, episode: progress?.e, position: progress?.t, party: "new") }
                    } label: { actionLabel("square.and.arrow.up", "Share") }
                }
                .sensoryFeedback(.success, trigger: session.isSaved(shown)) { _, now in now }
                story.frame(maxWidth: .infinity, alignment: .leading)
            }
            .padding(.horizontal, sizes.margin)
        }
    }

    private var wideTop: some View {
        let height = min(sizes.width * 0.6, 720).rounded()
        return art(height, start: 0.4)
            .overlay { Fade(from: .trailing, to: .leading, start: 0.4).opacity(0.8) }
            .overlay(alignment: .bottomLeading) {
                VStack(alignment: .leading, spacing: 14) {
                    TitleArt(card: shown, width: min(460, sizes.width * 0.45), height: 140, alignment: .bottomLeading)
                    rank
                    meta.font(.subheadline.weight(.medium)).foregroundStyle(.white.opacity(0.86))
                    HStack(spacing: 12) {
                        playButton(wide: false)
                        RoundButton(icon: session.isSaved(shown) ? "checkmark" : "plus", label: session.isSaved(shown) ? "Remove from My List" : "Add to My List") { session.toggleSaved(shown) }
                        RoundButton(icon: "text.badge.plus", label: "Add to a list") { nav.sheet = .addToList(shown) }
                        if let v = firstTrailer { Button { trailer = v } label: { Label("Trailer", systemImage: "play.rectangle") }.buttonStyle(MainButton(filled: false)) }
                        Menu {
                        ShareLink(item: API.shared.url(card.href)) { Label("Share the link", systemImage: "square.and.arrow.up") }
                        Button("Start a watch party", systemImage: "person.2.wave.2") { nav.playing = PlayRequest(href: card.href, title: page.value, season: progress?.s, episode: progress?.e, position: progress?.t, party: "new") }
                    } label: { Image(systemName: "square.and.arrow.up").font(.system(size: 18, weight: .semibold)).frame(width: 48, height: 48).foregroundStyle(.white).glass(Circle()) }.hoverEffect(.highlight).accessibilityLabel("Share")
                    }
                    .sensoryFeedback(.success, trigger: session.isSaved(shown)) { _, now in now }
                    story.frame(maxWidth: min(620, sizes.width * 0.62), alignment: .leading)
                }
                .padding(.horizontal, sizes.margin)
            }
            .padding(.bottom, 4)
    }

    private var firstTrailer: Video? { page.value?.facts?.videos.first ?? shown.trailer.map { Video(id: $0, name: "Trailer") } }

    @ViewBuilder private var rank: some View {
        if let r = page.value?.rank {
            HStack(spacing: 7) {
                Text("TOP 10").font(.caption2.weight(.heavy)).padding(.horizontal, 6).padding(.vertical, 3).background(theme.accent, in: .rect(cornerRadius: 4)).foregroundStyle(theme.ink)
                Text("#\(r) in \(shown.isAnime ? "Anime" : shown.isSeries ? "Shows" : "Movies") today").font(.subheadline.weight(.semibold))
            }
        }
    }

    private var meta: some View {
        let p = page.value
        return HStack(spacing: 8) {
            if let s = shown.score { HStack(spacing: 3) { Image(systemName: "star.fill").foregroundStyle(Color.star).imageScale(.small); Text(s) } }
            if let y = shown.year { Text(y) }
            if let c = p?.facts?.certificate { Text(c).font(.caption.weight(.semibold)).padding(.horizontal, 5).padding(.vertical, 2).overlay { RoundedRectangle(cornerRadius: 4).stroke(.white.opacity(0.45), lineWidth: 1) }.fixedSize() }
            if let p, p.isSeries, !shown.isAnime { Text(p.seasons.count == 1 ? "1 season" : "\(p.seasons.count) seasons") }
            else if let p, shown.isAnime, let n = p.facts?.episodes, n > 1 { Text("\(n) episodes") }
            else if let m = p?.minutes { Text(Words.minutes(m)) }
            if let g = shown.genre { Text(g) }
        }
        .lineLimit(1).frame(minHeight: 22)
    }

    private func playButton(wide: Bool) -> some View {
        VStack(spacing: 9) {
            Button(action: play) { Label(progress?.label ?? "Play", systemImage: "play.fill").frame(minWidth: 110) }.buttonStyle(MainButton(wide: wide)).accessibilityIdentifier("play")
            if let p = progress, p.d > 0, p.t > 30 { ProgressLine(value: p.t / p.d, height: 3).frame(maxWidth: wide ? .infinity : 150) }
        }
    }

    private func action(_ icon: String, _ text: String, _ run: @escaping () -> Void) -> some View {
        Button(action: run) { actionLabel(icon, text) }.buttonStyle(PressStyle())
    }
    private func actionLabel(_ icon: String, _ text: String) -> some View {
        VStack(spacing: 6) {
            Image(systemName: icon).font(.system(size: 21, weight: .medium)).frame(height: 26).contentTransition(.symbolEffect(.replace))
            Text(text).font(.caption).foregroundStyle(Color.muted)
        }
        .foregroundStyle(.white).frame(maxWidth: .infinity, minHeight: 52).contentShape(.rect)
    }

    @ViewBuilder private var story: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let s = shown.synopsis {
                Text(s).font(.callout).foregroundStyle(.white.opacity(0.82)).lineLimit(more ? nil : 3)
                    .onTapGesture { withAnimation(.snappy) { more.toggle() } }
                    .accessibilityHint("Double-tap to read \(more ? "less" : "more")")
            }
            if let d = page.value?.director { Text("\(shown.isSeries ? "Created" : "Directed") by \(Text(d).foregroundStyle(.white))").font(.footnote).foregroundStyle(Color.dim).lineLimit(2) }
            if let href = page.value?.animeHref, let r = Route(href: href) { NavigationLink(value: r) { Label("Watch as anime", image: "StrawHat").font(.footnote.weight(.semibold)) }.padding(.top, 2) }
        }
    }

    // MARK: Phone: three tabs, as thumbs know them

    @ViewBuilder private func tallBody(_ p: TitlePage) -> some View {
        let names = (p.isSeries ? ["Episodes"] : []) + (p.similar.isEmpty && p.related.isEmpty ? [] : ["More Like This"]) + ["Details"]
        let now = names[min(tab, names.count - 1)]
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 24) {
                ForEach(Array(names.enumerated()), id: \.element) { i, n in
                    Button { withAnimation(.snappy(duration: 0.25)) { tab = i } } label: {
                        Text(n).font(.subheadline.weight(.bold)).foregroundStyle(n == now ? .white : Color.dim).padding(.vertical, 12)
                            .overlay(alignment: .top) { if n == now { Capsule().fill(theme.accent).frame(height: 3) } }
                            .contentShape(.rect)
                    }.buttonStyle(.plain).accessibilityAddTraits(n == now ? .isSelected : [])
                }
            }.padding(.horizontal, sizes.margin)
            Rectangle().fill(Color.line).frame(height: 0.5)
        }
        switch now {
        case "Episodes": EpisodesView(page: p, progress: progress)
        case "More Like This":
            PosterRow(key: "related", title: "Seasons & related", items: p.related)
            if !p.similar.isEmpty { PosterGrid(items: p.similar, place: "similar") }
        default:
            CastRow(title: p.castTitle, people: p.cast)
            VideosRow(videos: p.facts?.videos ?? []) { trailer = $0 }
            FactsView(page: p).padding(.horizontal, sizes.margin)
        }
    }

    // MARK: iPad: everything below each other

    @ViewBuilder private func wideBody(_ p: TitlePage) -> some View {
        if p.isSeries { EpisodesView(page: p, progress: progress) }
        CastRow(title: p.castTitle, people: p.cast)
        VideosRow(videos: p.facts?.videos ?? []) { trailer = $0 }
        PosterRow(key: "related", title: "Seasons & related", items: p.related)
        PosterRow(key: "similar", title: "More like this", items: p.similar)
        FactsView(page: p).padding(.horizontal, sizes.margin)
    }
}

/// One season at a time. A list on a phone, cards on an iPad.
struct EpisodesView: View {
    let page: TitlePage
    let progress: TitleState.Progress?
    @State private var season = 0
    @State private var episodes: [Episode] = []
    @State private var problem: String?
    @State private var newestFirst = false
    /// Chosen by hand: do not jump back to where the viewer left off
    @State private var picked = false
    @State private var seen = Seen()
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    @Environment(Navigator.self) private var nav

    private var now: Season? { page.seasons.first { $0.n == season } }

    var body: some View {
        let list = newestFirst ? episodes.reversed() : episodes
        LazyVStack(alignment: .leading, spacing: sizes.isWide ? 14 : 18) {
            HStack(spacing: 10) {
                if page.seasons.count > 1 {
                    Menu {
                        Picker("Season", selection: Binding(get: { season }, set: { season = $0; picked = true })) { ForEach(page.seasons) { Text(name($0)).tag($0.n) } }
                    } label: {
                        HStack(spacing: 6) { Text(now.map(name) ?? "Episodes"); Image(systemName: "chevron.down").font(.caption.weight(.bold)) }
                            .font(sizes.isWide ? .title2.weight(.bold) : .headline).foregroundStyle(.white).contentShape(.rect)
                    }.accessibilityIdentifier("season")
                } else { Text(now?.name ?? "Episodes").font(sizes.isWide ? .title2.weight(.bold) : .headline) }
                Spacer()
                Button(newestFirst ? "Newest first" : "Oldest first", systemImage: "arrow.up.arrow.down") { withAnimation(.snappy) { newestFirst.toggle() } }
                    .font(.subheadline.weight(.medium)).foregroundStyle(Color.muted).buttonStyle(.plain)
            }
            .padding(.horizontal, sizes.margin)
            if let problem, episodes.isEmpty {
                EmptyState(icon: "exclamationmark.triangle", title: "The episodes didn’t load", text: problem, button: "Try again") { Task { await load() } }
            } else if episodes.isEmpty {
                ProgressView().frame(maxWidth: .infinity, minHeight: 160)
            } else if sizes.isWide {
                ScrollViewReader { reader in
                    Track(items: list) { e in EpisodeCard(episode: e, size: sizes.wide, art: page.card.backdrop, watched: watched(e), part: part(e), isNext: isNext(e)) { play(e) }.contextMenu { menu(e) } }
                        .frame(height: sizes.wide.height + 92, alignment: .top)
                        .onAppear { if let e = progress?.e, season == (progress?.s ?? season) { reader.scrollTo(e, anchor: .leading) } }
                }
            } else {
                ForEach(list) { e in EpisodeRow(episode: e, art: page.card.backdrop, watched: watched(e), part: part(e), isNext: isNext(e)) { play(e) }.contextMenu { menu(e) } }
                    .padding(.horizontal, sizes.margin)
            }
        }
        .task(id: season) {
            if season == 0 {
                seen.open(page.card.href)
                season = place ?? (page.seasons.first { $0.n > 0 } ?? page.seasons.first)?.n ?? 1
            } else { await load() }
        }
        .onChange(of: progress) { if !picked, let place { season = place } }
    }

    /// The season the viewer is in
    private var place: Int? {
        guard let progress else { return nil }
        if page.card.isAnime { return progress.e.map { page.season(ofEpisode: $0, given: 1) } }
        return progress.s.flatMap { s in page.seasons.contains { $0.n == s } ? s : nil }
    }
    private func name(_ s: Season) -> String { page.card.isAnime ? "Episodes \(s.name)" : s.name }
    private func play(_ e: Episode) {
        guard e.aired else { return }
        nav.playing = PlayRequest(href: page.card.href, title: page, season: season, episode: e.n, position: isNext(e) ? progress?.t : 0)
    }
    private func isNext(_ e: Episode) -> Bool { progress?.e == e.n && (page.card.isAnime || progress?.s == season) }
    private func part(_ e: Episode) -> Double? { isNext(e) ? progress.flatMap { $0.d > 0 && $0.t > 30 ? $0.t / $0.d : nil } : nil }
    private func watched(_ e: Episode) -> Bool { seen.has(season, e.n) }
    @ViewBuilder private func menu(_ e: Episode) -> some View {
        if e.aired { Button("Play", systemImage: "play.fill") { play(e) } }
        Button(watched(e) ? "Mark as not watched" : "Mark as watched", systemImage: watched(e) ? "eye.slash" : "eye") { seen.toggle(season, e.n) }
        Button("Mark everything up to here", systemImage: "checkmark.circle") { episodes.filter { $0.n <= e.n }.forEach { seen.set(season, $0.n) } }
    }

    private func load() async {
        problem = nil
        let s = season
        if page.card.isAnime, s == page.seasons.first?.n, !page.firstEpisodes.isEmpty { episodes = page.firstEpisodes; return }
        guard let from = page.episodesFrom else { return }
        if episodes.isEmpty == false { withAnimation(.easeOut(duration: 0.15)) { episodes = [] } }
        do {
            let e: Entries<Episode> = try await API.shared.get("episodes/\(from)/\(s)")
            if s == season { withAnimation(.easeOut(duration: 0.2)) { episodes = e.items.unique() } }
        } catch is CancellationError {
        } catch { problem = error.localizedDescription }
    }
}

struct EpisodeStill: View {
    let episode: Episode
    let size: CGSize
    let art: URL?
    let watched: Bool
    let part: Double?
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    var body: some View {
        Picture(url: episode.still ?? art, width: size.width, height: size.height)
            .overlay { if episode.still == nil { Color.black.opacity(0.45); Text("\(episode.n)").font(.system(size: size.height * 0.36, weight: .black, design: .rounded)).foregroundStyle(.white.opacity(0.85)) } }
            .overlay {
                if !episode.aired { Color.black.opacity(0.55); Image(systemName: "clock").font(.title3) }
                else if episode.still != nil { Image(systemName: "play.fill").font(.system(size: 13)).foregroundStyle(.white).frame(width: 34, height: 34).background(.black.opacity(0.5), in: .circle).overlay { Circle().stroke(.white.opacity(0.8), lineWidth: 1) } }
            }
            .overlay(alignment: .topTrailing) { if watched { Image(systemName: "checkmark.circle.fill").symbolRenderingMode(.palette).foregroundStyle(theme.ink, theme.accent).padding(7) } }
            .overlay(alignment: .bottom) { if let part { ProgressLine(value: part, height: 3).padding(6) } }
            .clipShape(.rect(cornerRadius: sizes.radius))
    }
}

private func about(_ e: Episode) -> String {
    [e.runtime.map(Words.minutes), e.airDate.flatMap(Words.day).map { e.aired ? $0 : "Airs \($0)" }].compactMap { $0 }.joined(separator: " · ")
}

struct EpisodeRow: View {
    let episode: Episode
    let art: URL?
    let watched: Bool
    let part: Double?
    let isNext: Bool
    let play: () -> Void
    @Environment(\.theme) private var theme
    var body: some View {
        Button(action: play) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 12) {
                    EpisodeStill(episode: episode, size: CGSize(width: 132, height: 74), art: art, watched: watched, part: part)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(episode.name == "Episode \(episode.n)" ? episode.name : "\(episode.n). \(episode.name)").font(.subheadline.weight(.semibold)).foregroundStyle(isNext ? theme.accent : .white).lineLimit(2)
                        Text(about(episode)).font(.caption).foregroundStyle(Color.dim)
                    }
                    Spacer(minLength: 0)
                }
                if let o = episode.overview { Text(o).font(.footnote).foregroundStyle(Color.muted).lineLimit(3) }
            }
            .multilineTextAlignment(.leading).contentShape(.rect)
        }
        .buttonStyle(PressStyle(scale: 0.98)).disabled(!episode.aired)
        .accessibilityIdentifier("episode")
    }
}

struct EpisodeCard: View {
    let episode: Episode
    let size: CGSize
    let art: URL?
    let watched: Bool
    let part: Double?
    let isNext: Bool
    let play: () -> Void
    @Environment(\.theme) private var theme
    var body: some View {
        Button(action: play) {
            VStack(alignment: .leading, spacing: 6) {
                EpisodeStill(episode: episode, size: size, art: art, watched: watched, part: part)
                Text(episode.name == "Episode \(episode.n)" ? episode.name : "\(episode.n). \(episode.name)").font(.subheadline.weight(.semibold)).foregroundStyle(isNext ? theme.accent : .white).lineLimit(1).padding(.top, 2)
                if let o = episode.overview { Text(o).font(.caption).foregroundStyle(Color.muted).lineLimit(2, reservesSpace: true) }
                Text(about(episode)).font(.caption).foregroundStyle(Color.dim)
            }
            .multilineTextAlignment(.leading).frame(width: size.width, alignment: .leading).contentShape(.rect)
        }
        .buttonStyle(PressStyle()).hoverEffect(.highlight).disabled(!episode.aired)
        .accessibilityIdentifier("episode")
    }
}

struct CastRow: View {
    let title: String
    let people: [Person]
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    var body: some View {
        let w: CGFloat = sizes.isWide ? 104 : 82
        if !people.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                RowHeader(title: title)
                Track(items: people, gap: 14) { p in
                    if let href = p.href, let r = Route(href: href) { NavigationLink(value: r) { face(p, w) }.buttonStyle(PressStyle()).hoverEffect(.lift) } else { face(p, w) }
                }.frame(height: w + 50, alignment: .top)
            }
        }
    }
    private func face(_ p: Person, _ w: CGFloat) -> some View {
        VStack(spacing: 3) {
            Picture(url: p.photo, width: w, height: w, alignment: .top)
                .overlay { if p.photo == nil { Text(p.initials).font(.title2.weight(.semibold)).foregroundStyle(Color.dim) } }
                .clipShape(.circle).padding(.bottom, 4)
            Text(p.name).font(.caption.weight(.semibold)).foregroundStyle(.white)
            if let r = p.role { Text(r).font(.caption2).foregroundStyle(Color.dim) }
        }
        .lineLimit(1).frame(width: w + 6).accessibilityElement(children: .combine)
    }
}

struct VideosRow: View {
    let videos: [Video]
    let open: (Video) -> Void
    @Environment(\.sizes) private var sizes
    var body: some View {
        let s = sizes.wide
        if !videos.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                RowHeader(title: "Trailers & videos")
                Track(items: videos) { v in
                    Button { open(v) } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            Picture(url: v.image, width: s.width, height: s.height)
                                .overlay { Image(systemName: "play.fill").font(.title3).foregroundStyle(.white).frame(width: 46, height: 46).background(.black.opacity(0.5), in: .circle) }
                                .clipShape(.rect(cornerRadius: sizes.radius))
                            Text(v.name).font(.footnote.weight(.medium)).foregroundStyle(.white).lineLimit(1)
                            Text(v.type).font(.caption2).foregroundStyle(Color.dim)
                        }.frame(width: s.width, alignment: .leading).contentShape(.rect)
                    }.buttonStyle(PressStyle()).hoverEffect(.lift)
                }.frame(height: s.height + 42, alignment: .top)
            }
        }
    }
}

struct FactsView: View {
    let page: TitlePage
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme

    private var facts: [(String, String)] {
        let f = page.facts, series = page.card.isSeries
        var out: [(String, String)] = []
        func add(_ k: String, _ v: String?) { if let v, !v.isEmpty { out.append((k, v)) } }
        add("Status", f?.status); add("Language", page.language)
        add(series ? "First aired" : "Released", f?.from.flatMap(Words.day))
        if f?.to != f?.from { add(f?.running == true ? "Latest episode" : "Last aired", f?.to.flatMap(Words.day)) }
        if series { add("Seasons", page.seasonCount.map(String.init)); add("Episodes", f?.episodes.map(String.init)) }
        add(series ? "Episode length" : "Runtime", page.minutes.map(Words.minutes))
        if !series, let m = page.minutes { add("Finishes at", Date.now.addingTimeInterval(Double(m) * 60).formatted(date: .omitted, time: .shortened)) }
        add(page.card.isAnime ? "Studio" : "Streaming on", page.platform)
        if let n = f?.networks, !n.isEmpty { add("Network", n.map(\.name).joined(separator: ", ")) }
        return out
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            if let g = page.facts?.genres, !g.isEmpty {
                ScrollView(.horizontal) {
                    HStack(spacing: 8) {
                        ForEach(g.unique()) { c in
                            if let href = c.href, let r = Route(href: href) { NavigationLink(value: r) { chip(c.name) }.buttonStyle(PressStyle()) } else { chip(c.name) }
                        }
                    }
                }.scrollIndicators(.hidden).scrollClipDisabled()
            }
            let all = facts, across = sizes.isWide ? 4 : 2
            VStack(alignment: .leading, spacing: 14) {
                ForEach(Array(stride(from: 0, to: all.count, by: across)), id: \.self) { from in
                    HStack(alignment: .top, spacing: 12) {
                        ForEach(0..<across, id: \.self) { i in
                            Group {
                                if from + i < all.count {
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(all[from + i].0).font(.caption).foregroundStyle(Color.dim)
                                        Text(all[from + i].1).font(.subheadline.weight(.medium))
                                    }.accessibilityElement(children: .combine)
                                } else { Color.clear.frame(height: 1) }
                            }.frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                }
            }
        }
        .padding(16).frame(maxWidth: .infinity, alignment: .leading)
        .background(theme.surface.opacity(0.7), in: .rect(cornerRadius: 16))
        .accessibilityIdentifier("facts")
    }
    private func chip(_ s: String) -> some View { Text(s).font(.footnote.weight(.semibold)).foregroundStyle(.white).padding(.horizontal, 13).padding(.vertical, 8).background(.white.opacity(0.1), in: .capsule) }
}
