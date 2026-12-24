import Foundation

/// Streams asked for before somebody presses Play, so that a film starts at once. The title's page asks for the film it
/// would play, and the player asks for the next episode while this one ends.
@MainActor
final class Ahead {
    static let shared = Ahead()

    struct Question: Hashable, Sendable { let path: String, query: [String: String] }
    struct Answer: Sendable { let streams: Streams, at: Date }

    /// The links in an answer last about two hours. This is short, because a better one may have turned up
    static let fresh = 600.0
    private var answers: [Question: Answer] = [:]
    private var asking: [Question: Task<Answer, Error>] = [:]
    private let load: @Sendable (Question) async throws -> Streams

    /// Always fresh: the system would keep answers as well, and then nobody knows how old the links in them are
    init(load: @escaping @Sendable (Question) async throws -> Streams = { try await API.shared.get($0.path, $0.query, fresh: true) }) { self.load = load }

    /// Never an answer without streams: then it throws. Whoever asks while the same question is on its way waits for that answer.
    func ask(_ q: Question, again: Bool = false) async throws -> Answer {
        if !again, let a = answers[q], a.at.timeIntervalSinceNow > -Self.fresh { return a }
        if let running = asking[q] { return try await running.value }
        let task = Task { [load] in
            let s = try await load(q)
            if s.sources.isEmpty { throw APIError(kind: .server, message: "No stream was found for this right now.") }
            return Answer(streams: s, at: .now)
        }
        asking[q] = task
        defer { if asking[q] == task { asking[q] = nil } }
        let a = try await task.value
        guard asking[q] == task else { return a } // forgotten meanwhile: another person is watching now
        if answers.count > 20 { answers = answers.filter { $0.value.at.timeIntervalSinceNow > -Self.fresh } }
        answers[q] = a
        return a
    }

    /// Not more than two at a time: somebody who walks from title to title should not keep the server busy
    func prepare(_ q: Question) {
        guard asking.count < 2 else { return }
        Task { _ = try? await ask(q) }
    }

    /// Another person, or another server
    func forget() { asking.values.forEach { $0.cancel() }; asking = [:]; answers = [:] }
}

extension TitlePage {
    /// Where Play goes on: the episode the viewer was at, or the first one
    func place(_ p: TitleState.Progress?) -> (season: Int, episode: Int) {
        let first = seasons.first { $0.n > 0 } ?? seasons.first
        let e = p?.e ?? first?.start ?? 1
        return (season(ofEpisode: e, given: p?.s ?? first?.n ?? 1), e)
    }

    func streams(_ season: Int, _ episode: Int, dub: Bool) -> Ahead.Question {
        var q = ["title": card.title, "type": card.isSeries || isSeries ? "Series" : "Movie"]
        q["year"] = card.year; q["tmdbId"] = tmdbID
        if let anime = anilistID {
            q["audio"] = dub ? "dub" : "sub"
            return .init(path: "streams/anime/\(anime)/\(episode)", query: q)
        }
        q["season"] = String(season); q["episode"] = String(episode)
        return .init(path: "streams/media", query: q)
    }
}

/// Which of the languages inside a link is heard. Left alone, the system takes the iPad's own language, and a Hindi film starts in English.
enum Sound {
    /// "Hindi" or "hi" -> "hi"
    static func code(_ language: String?) -> String? {
        guard let l = language?.trimmingCharacters(in: .whitespaces).lowercased(), !l.isEmpty else { return nil }
        if l == "cn" { return "yue" } // TMDB's own name for Cantonese
        // "Filipino (Tagalog)", "Portuguese - Brazil"
        if let known = names[l] ?? names[String(l.prefix { $0.isLetter })] { return known }
        guard l.count <= 3, l != "und" else { return nil }
        return Locale.Language(identifier: l).languageCode?.identifier
    }
    private static let names: [String: String] = {
        let english = Locale(identifier: "en")
        var out: [String: String] = ["mandarin": "zh"]
        for c in Locale.LanguageCode.isoLanguageCodes.map(\.identifier).sorted(by: { ($0.count, $0) > ($1.count, $1) }) {
            if let n = english.localizedString(forLanguageCode: c)?.lowercased() { out[n] = c } // the short codes come last and win
        }
        return out
    }()

    /// What this viewer chose by hand for a title, newest last
    static func chosen(_ href: String, _ store: UserDefaults = .standard) -> String? {
        (store.stringArray(forKey: "sound") ?? []).last { $0.hasSuffix("|" + href) }.map { String($0.prefix { $0 != "|" }) }
    }
    static func choose(_ code: String, for href: String, _ store: UserDefaults = .standard) {
        let others = (store.stringArray(forKey: "sound") ?? []).filter { !$0.hasSuffix("|" + href) }
        store.set(Array((others + ["\(code)|\(href)"]).suffix(200)), forKey: "sound")
    }
}
