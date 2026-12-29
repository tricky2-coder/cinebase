import Foundation

enum MediaType: String, Codable, Hashable, Sendable { case movie, series, anime }

/// A film, series or anime as it appears in rows, grids and lists
struct Card: Decodable, Hashable, Identifiable, Sendable {
    var href = ""
    var title = ""
    var type = ""
    var genre: String?
    var year: String?
    var rating: Double?
    var synopsis: String?
    var poster: URL?
    var backdrop: URL?
    var logo: URL?
    /// The poster without any lettering, for behind the logo
    var cleanPoster: URL?
    var trailer: String?
    var color: String?
    /// "S2 E6" on the calendar, "Episode 172" in the schedule, a role on a person's page
    var note: String?
    var airingAt: Double?
    /// Its place in somebody's own list
    var entry: Int?

    var id: String { href }

    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        href = f.text("href") ?? ""
        title = f.text("title") ?? f.text("title_en") ?? f.text("title_jp") ?? f.text("name") ?? ""
        type = f.text("type") ?? f.text("format_label") ?? ""
        genre = f.text("genre") ?? f.list("genres", of: String.self).first
        year = (f.text("release_year") ?? f.text("release_date")).map { String($0.prefix(4)) }
        rating = f.number("rating").flatMap { $0 > 0 ? $0 : nil }
        synopsis = f.text("synopsis")
        poster = f.link("poster_large") ?? f.link("poster_url")
        backdrop = f.link("backdrop_url")
        logo = f.link("logo_url")
        cleanPoster = f.link("clean_poster_url")
        trailer = f.text("trailer_key")
        color = f.text("art_color")
        airingAt = f.number("airingAt"); entry = f.int("item_id")
        if let e = f.text("episode") { note = Int(e) == nil ? e : "Episode \(e)" } else { note = f.text("role") ?? f.text("note") }
        guard !href.isEmpty, !title.isEmpty else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "A title without a name or an address"))
        }
    }

    init(href: String, title: String, type: String = "", poster: URL? = nil, backdrop: URL? = nil) {
        self.href = href; self.title = title; self.type = type; self.poster = poster; self.backdrop = backdrop
    }

    var isAnime: Bool { href.hasPrefix("/a/") }
    var isSeries: Bool { mediaType == .series || (isAnime && !type.localizedCaseInsensitiveContains("movie")) }
    var mediaType: MediaType {
        if isAnime { return .anime }
        if href.hasPrefix("/tv/") { return .series }
        return href.hasPrefix("/t/") && type.localizedCaseInsensitiveContains("series") ? .series : .movie
    }
    var mediaID: String { String(href.split(separator: "/").last ?? "") }
    var score: String? { rating.map { String(format: "%.1f", $0) } }
    /// "8.2 • 2026 • Action" without the star
    var facts: [String] { [year, genre].compactMap { $0 } }

    /// What My List and people's own lists store
    var saveBody: [String: JSON] {
        ["media_type": .text(mediaType.rawValue), "media_id": .text(mediaID), "title": .text(title), "href": .text(href),
         "poster_url": JSON(poster?.absoluteString), "release_year": JSON(year), "rating": JSON(rating)]
    }
}

extension Array where Element: Identifiable {
    /// SwiftUI needs every entry of a list to be different
    func unique() -> [Element] {
        var seen = Set<Element.ID>()
        return filter { seen.insert($0.id).inserted }
    }
}

/// Something half watched
struct Watching: Decodable, Hashable, Identifiable, Sendable {
    let card: Card
    let season: Int?
    let episode: Int?
    let position: Double
    let duration: Double
    var id: String { card.href }

    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        card = try Card(from: decoder)
        season = f.int("season"); episode = f.int("episode")
        position = f.number("progress_seconds") ?? 0; duration = f.number("duration_seconds") ?? 0
    }

    var fraction: Double { duration > 0 ? min(1, max(0.02, position / duration)) : 0 }
    var place: String {
        if let episode { return card.isAnime ? "Episode \(episode)" : "S\(season ?? 1) E\(episode)" }
        let left = Int((duration - position) / 60)
        return duration > 0 && left > 0 ? "\(Words.minutes(left)) left" : "Movie"
    }
}

enum Words {
    static func minutes(_ m: Int) -> String { m >= 60 ? (m % 60 == 0 ? "\(m / 60)h" : "\(m / 60)h \(m % 60)m") : "\(m)m" }
    static func day(_ iso: String) -> String? {
        guard let d = isoDay.date(from: String(iso.prefix(10))) else { return nil }
        return niceDay.string(from: d)
    }
    static let isoDay: DateFormatter = {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(identifier: "UTC"); f.dateFormat = "yyyy-MM-dd"; return f
    }()
    private static let niceDay: DateFormatter = {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_GB"); f.timeZone = TimeZone(identifier: "UTC"); f.dateFormat = "d MMM yyyy"; return f
    }()
}

struct Choice: Decodable, Hashable, Identifiable, Sendable {
    let id: String
    let name: String
    let logo: URL?
    let href: String?
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        let called = f.text("name") ?? ""
        id = f.text("id") ?? f.text("slug") ?? called; name = called
        logo = f.link("logo") ?? f.link("image"); href = f.text("href")
    }
    init(id: String, name: String) { self.id = id; self.name = name; logo = nil; href = nil }
}

/// A row on a page. `items` is nil while the server is still putting it together: ask /rows for it.
struct Row: Decodable, Hashable, Identifiable, Sendable {
    struct Option: Decodable, Hashable, Identifiable, Sendable {
        let label: String, key: String, icon: URL?, href: String?, on: Bool
        var id: String { key }
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            label = f.text("label") ?? ""; key = f.text("key") ?? ""; icon = f.link("icon"); href = f.text("href"); on = f.flag("on")
        }
    }
    let key: String
    let title: String
    let prefix: String?
    let label: String?
    let link: String?
    var items: [Card]?
    let options: [Option]
    let tiles: [Choice]
    let base: String?
    var id: String { key }

    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        key = f.text("key") ?? f.text("title") ?? ""; title = f.text("title") ?? ""; prefix = f.text("prefix"); label = f.text("label"); link = f.text("link")
        items = f.isMissing("items") ? nil : f.list("items", of: Card.self).unique()
        options = f.list("options"); tiles = f.list("tiles"); base = f.text("base")
    }
    init(key: String, title: String, items: [Card], link: String? = nil) {
        self.key = key; self.title = title; self.items = items; self.link = link; prefix = nil; label = nil; options = []; tiles = []; base = nil
    }
}

struct Feed: Decodable, Sendable {
    let christmas: Bool, hero: [Card], top10: [Card], providers: [Choice], continueWatching: [Watching], myList: [Card], rows: [Row]
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        christmas = f.flag("christmas"); hero = f.list("hero", of: Card.self).unique(); top10 = f.list("top10", of: Card.self).unique(); providers = f.list("providers")
        continueWatching = f.list("continueWatching", of: Watching.self).unique(); myList = f.list("myList", of: Card.self).unique()
        rows = f.list("rows", of: Row.self).unique()
    }
}

struct RowsAnswer: Decodable, Sendable {
    let rows: [String: Row?]
    init(from decoder: Decoder) throws {
        rows = try Fields(decoder).object("rows", as: [String: Maybe<Row>].self)?.mapValues(\.value) ?? [:]
    }
}

struct Page: Decodable, Sendable {
    let title: String?, items: [Card], page: Int, pages: Int, total: Int?
    let anime: [Card], local: [Card]
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        title = f.text("title"); items = f.list("items", of: Card.self).unique(); page = f.int("page") ?? 1; pages = f.int("pages") ?? 1; total = f.int("total")
        anime = f.list("anime", of: Card.self).unique(); local = f.list("local", of: Card.self).unique()
    }
}

struct Filters: Decodable, Sendable {
    let sorts, genres, themes, lengths, certs, ratings, languages, providers, formats, statuses, seasons: [Choice]
    let minYear: Int, maxYear: Int
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        sorts = f.list("sorts"); genres = f.list("genres"); themes = f.list("themes"); lengths = f.list("lengths"); certs = f.list("certs"); ratings = f.list("ratings")
        languages = f.list("languages"); providers = f.list("providers"); formats = f.list("formats"); statuses = f.list("statuses"); seasons = f.list("seasons")
        minYear = f.int("minYear") ?? 1950; maxYear = f.int("maxYear") ?? Calendar.current.component(.year, from: .now)
    }
}

struct AnimeHome: Decodable, Sendable {
    let hero: [Card], top10: [Card], today: [Card], genres: [String], rows: [Row]
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        hero = f.list("hero", of: Card.self).unique(); top10 = Array(f.list("top10", of: Card.self).unique().prefix(10)); today = f.list("today", of: Card.self).unique()
        genres = f.list("genres"); rows = f.list("rows", of: Row.self).unique()
    }
}

struct Schedule: Decodable, Sendable {
    struct Day: Decodable, Identifiable, Hashable, Sendable {
        let id: String, dow: String, number: String, isToday: Bool, items: [Card]
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            id = f.text("key") ?? UUID().uuidString; dow = f.text("dow") ?? ""; number = f.text("dayNum") ?? ""; isToday = f.flag("isToday"); items = f.list("items", of: Card.self).unique()
        }
    }
    let days: [Day], today: Int
    init(from decoder: Decoder) throws { let f = try Fields(decoder); days = f.list("days"); today = f.int("todayIndex") ?? 0 }
}

struct CalendarDay: Decodable, Sendable {
    let movies: [Card], shows: [Card], anime: [Card]
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        movies = f.list("movies", of: Card.self).unique(); shows = f.list("shows", of: Card.self).unique(); anime = f.list("anime", of: Card.self).unique()
    }
}

// MARK: - A title

struct Season: Decodable, Hashable, Identifiable, Sendable {
    let n: Int, name: String, episodes: Int?, start: Int?
    var id: Int { n }
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder), number = f.int("n") ?? 1
        n = number; name = f.text("name") ?? "Season \(number)"; episodes = f.int("episodes"); start = f.int("start")
    }
}

struct Episode: Decodable, Hashable, Identifiable, Sendable {
    let n: Int, name: String, still: URL?, runtime: Int?, airDate: String?, aired: Bool, overview: String?
    var id: Int { n }
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder), number = f.int("n") ?? 0
        n = number; name = f.text("name") ?? "Episode \(number)"; still = f.link("still"); runtime = f.int("runtime"); airDate = f.text("air_date")
        aired = f.isMissing("aired") || f.flag("aired"); overview = f.text("overview")
    }
}

struct Person: Decodable, Hashable, Identifiable, Sendable {
    let href: String?, name: String, role: String?, photo: URL?
    var id: String { "\(href ?? "")\(name)\(role ?? "")" }
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        name = f.text("name") ?? ""; role = f.text("character") ?? f.text("role") ?? f.text("job"); photo = f.link("photo")
        href = f.text("href") ?? f.text("id").map { "/person/\($0)" } ?? f.text("vaId").map { "/person/anime/\($0)" }
        guard !name.isEmpty else { throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "A person without a name")) }
    }
    var initials: String { name.split(separator: " ").prefix(2).compactMap(\.first).map(String.init).joined() }
}

struct Video: Decodable, Hashable, Identifiable, Sendable {
    let id: String, name: String, type: String
    init(from decoder: Decoder) throws { let f = try Fields(decoder); id = f.text("key") ?? ""; name = f.text("name") ?? "Trailer"; type = f.text("type") ?? "" }
    init(id: String, name: String) { self.id = id; self.name = name; type = "Trailer" }
    var image: URL? { URL(string: "https://i.ytimg.com/vi/\(id)/mqdefault.jpg") }
}

struct PlayerOption: Decodable, Hashable, Identifiable, Sendable {
    let id: String, label: String, isDirect: Bool, template: String?, startParam: String?
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        id = f.text("key") ?? ""; label = f.text("label") ?? ""; isDirect = f.text("kind") == "direct"; template = f.text("urlTemplate"); startParam = f.text("startParam")
    }
    /// The address of the web player for an episode, starting where the viewer left off when it can
    func url(season: Int, episode: Int, at position: Double, audio: String? = nil) -> URL? {
        guard var s = template?.replacingOccurrences(of: "{s}", with: String(season)).replacingOccurrences(of: "{e}", with: String(episode)) else { return nil }
        while let c = s.last, c == "&" || c == "?" { s.removeLast() }
        if let startParam, position > 5 {
            // Vidy's address says "progress=0" already, and with two of them Vidy starts from the beginning
            let start = "\(startParam)=\(Int(position))"
            if let old = s.range(of: "(?<=[?&])\(startParam)=[^&]*", options: .regularExpression) { s.replaceSubrange(old, with: start) }
            else { s += (s.contains("?") ? "&" : "?") + start }
        }
        guard let u = URL(string: s), u.scheme == "https" else { return nil }
        if let audio, !audio.isEmpty, u.host()?.lowercased() == "embed.pstream.cfd", u.path().contains("/anime/") {
            if var parts = URLComponents(url: u, resolvingAgainstBaseURL: false) {
                var items = (parts.queryItems ?? []).filter { $0.name != "audio" }
                items.append(URLQueryItem(name: "audio", value: audio))
                parts.queryItems = items
                return parts.url.flatMap { $0.scheme == "https" ? $0 : nil }
            }
        }
        return u
    }
}

struct TitlePage: Decodable, Sendable {
    struct Facts: Decodable, Sendable {
        let genres: [Choice], certificate: String?, status: String?, from: String?, to: String?, running: Bool, episodes: Int?, networks: [Choice], videos: [Video]
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            genres = f.list("genres", of: Choice.self).filter { !$0.name.isEmpty }; certificate = f.text("certificate"); status = f.text("status"); from = f.text("from"); to = f.text("to")
            running = f.flag("running"); episodes = f.int("episodes"); networks = f.list("networks"); videos = f.list("videos", of: Video.self).unique()
        }
    }
    let card: Card
    let director: String?, language: String?, kindLabel: String?, platform: String?, minutes: Int?, seasonCount: Int?
    /// Under which number the website stores how far somebody got
    let historyID: String
    let tmdbID: String?, imdbID: String?, anilistID: String?
    let facts: Facts?
    let rank: Int?
    let cast: [Person], castTitle: String
    let related: [Card], similar: [Card]
    let animeHref: String?
    let seasons: [Season]
    let firstEpisodes: [Episode]
    let episodesFrom: String?
    let players: [PlayerOption]

    private struct Item: Decodable {
        let director, language, kind, platform, tmdb, imdb, anilist, id: String?, minutes, seasons: Int?
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            director = f.text("director"); language = f.text("language"); kind = f.text("kind"); platform = f.text("platform")
            tmdb = f.text("tmdb_id"); imdb = f.text("imdb_id"); anilist = f.text("anilist_id"); id = f.text("id"); minutes = f.int("duration_min"); seasons = f.int("seasons")
        }
    }
    /// The API gives the address next to the item, not in it
    private struct Bare: Decodable {
        var card: Card
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            card = Card(href: "", title: f.text("title") ?? "", type: f.text("type") ?? "", poster: f.link("poster_large") ?? f.link("poster_url"), backdrop: f.link("backdrop_url"))
            card.genre = f.text("genre"); card.year = f.text("release_year").map { String($0.prefix(4)) }; card.rating = f.number("rating").flatMap { $0 > 0 ? $0 : nil }
            card.synopsis = f.text("synopsis"); card.logo = f.link("logo_url"); card.trailer = f.text("trailer_key"); card.color = f.text("art_color")
        }
    }

    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        guard let href = f.text("href"), var card = f.object("item", as: Bare.self)?.card, let item = f.object("item", as: Item.self) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "No title"))
        }
        card.href = href
        self.card = card
        director = item.director; language = item.language; kindLabel = item.kind; platform = item.platform; minutes = item.minutes; seasonCount = item.seasons
        tmdbID = item.tmdb; imdbID = item.imdb; anilistID = item.anilist
        historyID = item.anilist ?? item.tmdb ?? item.imdb ?? item.id ?? card.mediaID
        facts = f.object("facts"); rank = f.int("rank"); cast = f.list("cast", of: Person.self).unique(); castTitle = f.text("castTitle") ?? "Cast"
        related = f.list("related", of: Card.self).unique(); similar = f.list("similar", of: Card.self).unique()
        animeHref = f.text("animeHref"); seasons = f.list("seasons", of: Season.self).unique(); firstEpisodes = f.list("initialEpisodes", of: Episode.self).unique()
        episodesFrom = f.text("episodesFrom"); players = f.list("playerOptions", of: PlayerOption.self).unique()
    }

    var isSeries: Bool { !seasons.isEmpty }
    /// Anime episodes are numbered straight through; the "seasons" are ranges like 1–100
    func season(ofEpisode e: Int, given s: Int) -> Int {
        guard card.isAnime else { return s }
        return seasons.first { let from = $0.start ?? 1; return e >= from && ($0.episodes.map { e < from + $0 } ?? true) }?.n ?? 1
    }
    func step(from s: Int, _ e: Int, by way: Int) -> (s: Int, e: Int)? {
        guard let i = seasons.firstIndex(where: { $0.n == s }) else { return nil }
        let here = seasons[i], first = here.start ?? 1, last = here.episodes.map { first + $0 - 1 } ?? .max, to = e + way
        if to >= first && to <= last { return (s, to) }
        guard seasons.indices.contains(i + way) else { return nil }
        let other = seasons[i + way], start = other.start ?? 1
        if way > 0 { return (other.n, start) }
        return other.n == 0 ? nil : (other.n, start + (other.episodes ?? 1) - 1)
    }
}

struct TitleState: Decodable, Sendable {
    struct Progress: Decodable, Hashable, Sendable {
        let s: Int?, e: Int?, t: Double, d: Double, label: String
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder); s = f.int("s"); e = f.int("e"); t = f.number("t") ?? 0; d = f.number("d") ?? 0; label = f.text("label") ?? "Play"
        }
    }
    let progress: Progress?, saved: Bool
    init(from decoder: Decoder) throws { let f = try Fields(decoder); progress = f.object("progress"); saved = f.flag("saved") }
}

struct Marker: Decodable, Hashable, Sendable {
    let type: String, label: String, start: Double, end: Double
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder); type = f.text("type") ?? "intro"; label = f.text("label") ?? "Skip Intro"; start = f.number("start") ?? 0; end = f.number("end") ?? 0
    }
}
struct Markers: Decodable, Sendable {
    let markers: [Marker]
    init(from decoder: Decoder) throws { markers = try Fields(decoder).list("markers", of: Marker.self).filter { $0.end > $0.start } }
}

struct Streams: Decodable, Sendable {
    struct Source: Decodable, Hashable, Sendable {
        struct Marks: Decodable, Hashable, Sendable {
            let preferredAudio: String?
            let language: String?
            let audioLabel: String?
            init(from decoder: Decoder) throws {
                let f = try Fields(decoder)
                preferredAudio = f.text("preferredAudio")
                language = f.text("language")
                audioLabel = f.text("audioLabel")
            }
        }
        let url: String, direct: String?, needsProxy: Bool, label: String
        let isM3U8: Bool
        /// "1080p", or nil when nobody said
        let quality: String?
        let language: String?
        let audioLabel: String?
        let preferredAudio: String?
        let audio: String?
        let marks: Marks?
        /// The same stream at its own host, and the headers that host wants to see. Without it the video goes through a small
        /// server, which is slower and may only pass on a few films a month
        let own: String?, headers: [String: String]
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            url = f.text("url") ?? ""; direct = f.text("directUrl"); needsProxy = f.flag("hasReferer")
            isM3U8 = f.flag("isM3U8")
            label = f.text("label") ?? f.text("quality") ?? "Auto"
            quality = f.text("quality").flatMap { raw in
                let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
                guard trimmed.range(of: #"^(?:\d{3,4}p|4k|uhd)$"#, options: [.regularExpression, .caseInsensitive]) != nil else { return nil }
                let lower = trimmed.lowercased()
                return lower == "4k" || lower == "uhd" ? "4K" : lower
            }
            language = f.text("language")
            audioLabel = f.text("audioLabel")
            preferredAudio = f.text("preferredAudio")
            audio = f.text("audio")
            marks = f.object("marks", as: Marks.self)
            let at: Own? = f.object("withHeaders")
            own = at?.url; headers = at?.headers ?? [:]
            guard !url.isEmpty else { throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "No address")) }
        }
    }
    private struct Own: Decodable { let url: String, headers: [String: String] }
    struct Subtitle: Decodable, Hashable, Identifiable, Sendable {
        let url: String, name: String, isDefault: Bool
        let code: String?, label: String?, providerName: String?
        var id: String { url }
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            url = f.text("url") ?? ""
            let rawLabel = f.text("label")
            let rawLang = f.text("lang")
            label = rawLabel
            code = f.text("code")
            providerName = f.text("providerName")
            name = rawLabel ?? rawLang ?? "Subtitles"
            isDefault = f.flag("default")
        }
    }
    let sources: [Source], subtitles: [Subtitle]
    init(from decoder: Decoder) throws { let f = try Fields(decoder); sources = f.list("sources"); subtitles = f.list("subtitles", of: Subtitle.self).filter { !$0.url.isEmpty }.unique() }
}

struct SubtitlesResponse: Decodable, Sendable {
    let configured: Bool
    let lang: String
    let subtitles: [Streams.Subtitle]
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        configured = f.flag("configured")
        lang = f.text("lang") ?? "en"
        subtitles = f.list("subtitles", of: Streams.Subtitle.self).filter { !$0.url.isEmpty }.unique()
    }
}

// MARK: - People

struct PersonPage: Decodable, Sendable {
    struct Info: Decodable, Sendable {
        let name: String, department: String?, birthday: String?, deathday: String?, age: Int?, birthplace: String?, biography: String?, photo: URL?
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            name = f.text("name") ?? ""; department = f.text("department"); birthday = f.text("birthday"); deathday = f.text("deathday"); age = f.int("age"); birthplace = f.text("birthplace")
            photo = f.link("photo"); biography = (f.text("biography_html") ?? f.text("biography")).map(PersonPage.plain)
        }
    }
    let person: Info, knownFor: [Card], films: [Card], shows: [Card]
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        guard let p: Info = f.object("person") else { throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "No person")) }
        person = p; knownFor = f.list("knownFor", of: Card.self).unique(); films = f.list("films", of: Card.self).unique(); shows = f.list("tvShows", of: Card.self).unique()
    }
    /// The biography is kept as simple HTML for the website
    static func plain(_ html: String) -> String {
        var s = html
        for (a, b) in [("</p>", "\n\n"), ("<br>", "\n"), ("<br/>", "\n"), ("<br />", "\n"), ("<li>", "• "), ("</li>", "\n"), ("</ul>", "\n")] { s = s.replacingOccurrences(of: a, with: b) }
        s = s.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
        for (a, b) in [("&lt;", "<"), ("&gt;", ">"), ("&quot;", "\""), ("&#39;", "’"), ("&nbsp;", " "), ("&amp;", "&")] { s = s.replacingOccurrences(of: a, with: b) }
        return s.replacingOccurrences(of: "\n{3,}", with: "\n\n", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
struct FollowState: Decodable, Sendable {
    let following: Bool, alerts: Bool
    init(from decoder: Decoder) throws { let f = try Fields(decoder); following = f.flag("following"); alerts = f.flag("notifyEnabled") }
}
struct Followed: Decodable, Identifiable, Hashable, Sendable {
    let id: String, source: String, name: String, photo: URL?, href: String, latest: String?
    var alerts: Bool
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        id = f.text("person_id") ?? ""; source = f.text("source") ?? "tmdb"; name = f.text("name") ?? ""; photo = f.link("photo"); href = f.text("href") ?? ""
        latest = f.text("last_known_work_title"); alerts = f.flag("notify_enabled")
    }
}
struct FollowedPeople: Decodable, Sendable {
    let items: [Followed]
    init(from decoder: Decoder) throws { items = try Fields(decoder).list("items", of: Followed.self).unique() }
}
struct Notice: Decodable, Identifiable, Hashable, Sendable {
    let id: Int, person: String, work: String, poster: URL?, href: String, date: String?
    var isRead: Bool
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        id = f.int("id") ?? 0; person = f.text("person_name") ?? ""; work = f.text("work_title") ?? ""; poster = f.link("poster_url"); href = f.text("href") ?? ""
        date = f.text("release_date"); isRead = f.flag("is_read")
    }
}
struct Notices: Decodable, Sendable {
    let unread: Int, items: [Notice]
    init(from decoder: Decoder) throws { let f = try Fields(decoder); unread = f.int("unreadCount") ?? 0; items = f.list("notifications", of: Notice.self).unique() }
}

// MARK: - Lists

struct ListCard: Decodable, Identifiable, Hashable, Sendable {
    let id: String, name: String, by: String, count: Int?, posters: [URL], needsBuilding: Bool, isPrivate: Bool, isMine: Bool
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        id = f.text("id") ?? ""; name = f.text("name") ?? ""; by = f.text("by") ?? ""; count = f.int("count")
        posters = f.list("posters", of: String.self).compactMap(Remote.url); needsBuilding = f.flag("load"); isPrivate = f.flag("priv"); isMine = f.flag("mine")
    }
}
struct ListIndex: Decodable, Sendable {
    let cards: [ListCard], tabs: [Choice], sorts: [Choice]
    init(from decoder: Decoder) throws { let f = try Fields(decoder); cards = f.list("cards", of: ListCard.self).unique(); tabs = f.list("tabs"); sorts = f.list("sorts") }
}
struct ListPage: Decodable, Sendable {
    let id: String, name: String, by: String, about: String?, isPublic: Bool, items: [Card], own: Bool, canDelete: Bool, canSave: Bool
    private struct Head: Decodable {
        let id, name, by: String, about: String?, isPublic: Bool
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder); id = f.text("id") ?? ""; name = f.text("name") ?? ""; by = f.text("by") ?? ""; about = f.text("description"); isPublic = f.flag("isPublic")
        }
    }
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        guard let h: Head = f.object("list") else { throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "No list")) }
        id = h.id; name = h.name; by = h.by; about = h.about; isPublic = h.isPublic
        items = f.list("items", of: Card.self).unique(); own = f.flag("own"); canDelete = f.flag("canDelete"); canSave = f.flag("canSave")
    }
}
struct MyLists: Decodable, Sendable {
    struct Entry: Decodable, Identifiable, Hashable, Sendable {
        let id: String, name: String, isPublic: Bool
        var has: Bool
        init(from decoder: Decoder) throws { let f = try Fields(decoder); id = f.text("id") ?? ""; name = f.text("name") ?? ""; isPublic = f.flag("isPublic"); has = f.flag("has") }
    }
    var lists: [Entry]
    init(from decoder: Decoder) throws { lists = try Fields(decoder).list("lists") }
}

// MARK: - Account

struct User: Decodable, Hashable, Sendable {
    let name: String, username: String, isAdmin: Bool
    init(from decoder: Decoder) throws { let f = try Fields(decoder); name = f.text("name") ?? ""; username = f.text("username") ?? ""; isAdmin = f.text("role") == "admin" }
}
struct Profile: Decodable, Hashable, Identifiable, Sendable {
    let id: Int, name: String, avatar: String, isKids: Bool, hasPin: Bool
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder); id = f.int("id") ?? 0; name = f.text("name") ?? ""; avatar = f.text("avatar") ?? ""; isKids = f.flag("is_kids"); hasPin = f.flag("has_pin")
    }
    /// The avatars ship with the app under the same names as on the website
    var picture: String { Profile.picture(avatar) }
    static func picture(_ path: String) -> String { "avatar-" + ((path.split(separator: "/").last ?? "robot").replacingOccurrences(of: ".svg", with: "")) }
}
struct Avatar: Decodable, Hashable, Identifiable, Sendable {
    let id: String, name: String, path: String
    init(from decoder: Decoder) throws { let f = try Fields(decoder), at = f.text("path") ?? ""; path = at; id = f.text("id") ?? at; name = f.text("name") ?? "" }
}
struct Profiles: Decodable, Sendable {
    let profiles: [Profile], avatars: [Avatar]
    init(from decoder: Decoder) throws { let f = try Fields(decoder); profiles = f.list("profiles"); avatars = f.list("avatars") }
}
struct SignIn: Decodable, Sendable {
    let access: String, refresh: String?, lifetime: Double
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        guard let a = f.text("accessToken") else { throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "No sign-in")) }
        access = a; refresh = f.text("refreshToken"); lifetime = f.number("expiresIn") ?? 900
    }
}
struct Bootstrap: Decodable, Sendable {
    let user: User?, profiles: [Profile], active: Profile?, saved: [String], unread: Int, christmas: Bool, continueWatching: [Watching]
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        user = f.object("user"); profiles = f.list("profiles"); active = f.object("activeProfile"); saved = f.list("watchlistHrefs"); unread = f.int("unreadNotificationCount") ?? 0
        christmas = f.flag("christmas"); continueWatching = f.list("continueWatching", of: Watching.self).unique()
    }
}
struct DeviceCode: Decodable, Sendable {
    let device: String, user: String, address: String, complete: String, interval: Double, lifetime: Double
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder), page = f.text("verificationUri") ?? ""
        device = f.text("deviceCode") ?? ""; user = f.text("userCode") ?? ""; address = page; complete = f.text("verificationUriComplete") ?? page
        interval = f.number("interval") ?? 5; lifetime = f.number("expiresIn") ?? 600
    }
}
struct Made: Decodable, Sendable {
    let id: String
    init(from decoder: Decoder) throws { id = try Fields(decoder).text("id") ?? "" }
}
struct Removed: Decodable, Sendable {
    let removed: [JSON]
    init(from decoder: Decoder) throws { removed = try Fields(decoder).list("removed") }
}
struct SavedList: Decodable, Sendable {
    let items: [Card]
    init(from decoder: Decoder) throws { items = try Fields(decoder).list("items", of: Card.self).unique() }
}
struct HistoryList: Decodable, Sendable {
    let items: [Watching]
    init(from decoder: Decoder) throws { items = try Fields(decoder).list("items", of: Watching.self).unique() }
}
