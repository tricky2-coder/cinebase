import Foundation

enum Catalogue: String, Hashable, CaseIterable, Sendable {
    case movie, tv, anime
    var path: String { self == .anime ? "anime/browse" : "browse/\(rawValue)" }
    var filters: String { self == .anime ? "anime/filters" : "browse/\(rawValue)/filters" }
    var noun: String { switch self { case .movie: "Movies"; case .tv: "Shows"; case .anime: "Anime" } }
    /// Address of a title -> /title/<source>/<id>
    static func titlePath(_ href: String) -> String? {
        let p = href.split(separator: "/").map(String.init)
        guard p.count >= 2, let source = ["m": "movie", "tv": "tv", "a": "anime", "t": "local"][p[0]], !p[1].isEmpty, p[1].allSatisfy(\.isNumber) else { return nil }
        return "title/\(source)/\(p[1])"
    }
}

/// Where a tap leads. The same addresses as on the website, so links from anywhere in the API work.
enum Route: Hashable {
    case title(Card, zoom: String? = nil)
    case person(source: String, id: String, name: String)
    case browse(Catalogue, [String: String], title: String? = nil)
    case lists, list(String, name: String), myList, history, calendar, schedule, notifications, following

    init?(href: String) {
        guard let parts = URLComponents(string: href) else { return nil }
        let p = parts.path.split(separator: "/").map(String.init)
        let query = Dictionary((parts.queryItems ?? []).compactMap { i in i.value.flatMap { $0.isEmpty ? nil : (i.name, $0) } }, uniquingKeysWith: { $1 })
        switch p.first {
        case "movies"?: self = .browse(.movie, query)
        case "series"?: self = .browse(.tv, query)
        case "anime"? where p.count > 1 && p[1] == "browse": self = .browse(.anime, query)
        case "anime"? where p.count > 1 && p[1] == "schedule": self = .schedule
        case "person"? where p.count == 2: self = .person(source: "tmdb", id: p[1], name: "")
        case "person"? where p.count == 3: self = .person(source: p[1] == "anime" ? "anime" : "tmdb", id: p[2], name: "")
        case "lists"? where p.count == 2: self = .list(p[1], name: "")
        case "lists"?: self = .lists
        case "calendar"?: self = .calendar
        case "watchlist"?: self = .myList
        case "history"?: self = .history
        default:
            guard Catalogue.titlePath(href) != nil else { return nil }
            self = .title(Card(href: parts.path, title: ""))
        }
    }

    /// cinebase://m/123, or the website's own https links
    init?(link: URL) {
        let s = link.absoluteString
        if link.scheme == "cinebase" { self.init(href: "/" + s.replacingOccurrences(of: "cinebase://", with: "").replacingOccurrences(of: "cinebase:/", with: "")) }
        else { self.init(href: link.path() + (link.query().map { "?\($0)" } ?? "")) }
    }
}
