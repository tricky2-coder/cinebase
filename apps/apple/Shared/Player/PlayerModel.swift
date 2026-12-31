import AVKit
import SwiftUI

/// What to play, handed to the player screen
struct PlayRequest: Identifiable, Equatable {
    let id = UUID()
    let href: String
    var title: TitlePage?
    var season: Int?
    var episode: Int?
    /// nil: where the viewer left off
    var position: Double?
    /// The code of a watch party to join, or "new" to start one
    var party: String?
    static func == (a: PlayRequest, b: PlayRequest) -> Bool { a.id == b.id }
}

/// Finds something that plays and keeps track of where the viewer is.
///
/// First the system's own player with a direct stream: picture in picture, AirPlay, the lock screen and hardware decoding
/// all come with it. If no direct stream works, iPhone and iPad fall back to the website's players.
@MainActor @Observable
final class PlayerModel {
    enum Phase: Equatable { case finding, app, web(URL), failed(String) }
    struct Link: Equatable {
        let url: URL, quality: String?, headers: [String: String], label: String
        var audioCode: String? = nil, audioLabel: String? = nil, preferredAudio: String? = nil, audioDisplay: String? = nil
    }
    /// One of the languages inside a link
    struct Track { let option: AVMediaSelectionOption, name: String, code: String? }
    /// One of the audio languages offered by backend-tagged stream sources
    struct AudioChoice: Equatable, Identifiable {
        let code: String
        let label: String
        var id: String { code }
    }
    private static let qualityKey = "preferredQuality"
    /// The size somebody chose by hand, for every film. Nil for "Auto"
    static var savedQuality: String? {
        let q = UserDefaults.standard.string(forKey: qualityKey)?.trimmingCharacters(in: .whitespacesAndNewlines)
        return q?.isEmpty == false && q?.lowercased() != "auto" ? q : nil
    }
    /// What was playing before all sources were asked, to go on with when they have nothing
    private struct Before { let links: [Link], link: Link, foundAt: Date, subtitles: [Streams.Subtitle], subtitle: Streams.Subtitle? }

    private(set) var phase = Phase.finding
    private(set) var page: TitlePage?
    private(set) var season = 1
    private(set) var episode = 1
    private(set) var episodeName: String?
    private(set) var subtitles: [Streams.Subtitle] = []
    private(set) var subtitle: Streams.Subtitle?
    private(set) var subtitleStatus: String?
    private(set) var isFindingSubtitles = false
    private(set) var line: String?
    private(set) var preferredQuality: String?
    private(set) var skip: Marker?
    /// Seconds until the next episode starts by itself
    private(set) var countdown: Int?
    private(set) var webOption: PlayerOption?
    /// The link stopped and another one takes over at the same moment
    var isMending: Bool { mending != nil }
    private(set) var link: Link?
    private(set) var activeSourceLabel: String?
    /// All sources are asked, and somebody is waiting for that
    private(set) var asksAll = false
    /// The web player runs, and by now the app's own could take over
    private(set) var isReadyInApp = false
    /// Somebody tapped that. The jump to the same moment takes 3 to 12 seconds
    var isSwitching: Bool { switching != nil }
    private var switching: UUID?
    let player = AVPlayer()
    @ObservationIgnored private(set) lazy var party = Party(self)

    @ObservationIgnored private let request: PlayRequest
    @ObservationIgnored private let preferences: Preferences
    @ObservationIgnored private weak var session: Session?
    @ObservationIgnored private var cues: Subtitles?
    @ObservationIgnored private var markers: [Marker] = []
    @ObservationIgnored private var skipped = Set<Marker>()
    @ObservationIgnored private var observer: Any?
    @ObservationIgnored private var ended: NSObjectProtocol?
    @ObservationIgnored private var broken: NSObjectProtocol?
    @ObservationIgnored private var work: Task<Void, Never>?
    @ObservationIgnored private var counting: Task<Void, Never>?
    @ObservationIgnored private var lastSaved = -100.0
    @ObservationIgnored private(set) var position = 0.0
    @ObservationIgnored private(set) var duration = 0.0
    private var links: [Link] = []
    private var mending: UUID?
    /// When the server gave us these links
    @ObservationIgnored private var foundAt = Date.distantPast
    /// The quick source had none of them (or all sources were requested on demand)
    private(set) var fromAll = false
    /// Asking all sources while the web player runs
    @ObservationIgnored private var further: Task<Void, Never>?
    /// Links last one to three hours. New ones are fetched every 50 minutes, so that nobody has to wait for them
    @ObservationIgnored private var spare: Ahead.Answer?
    @ObservationIgnored private var renewedAt = Date.distantPast
    @ObservationIgnored private var looking: Task<Void, Never>?
    @ObservationIgnored private var runs = true
    @ObservationIgnored private var stuck: (since: Date, loaded: Double)?
    /// Where the film stopped the last time, and how often it did there
    @ObservationIgnored private var breaks = (at: -100.0, times: 0)
    @ObservationIgnored private var sound: NSObjectProtocol?
    @ObservationIgnored private var group: AVMediaSelectionGroup?
    private(set) var tracks: [Track] = []
    private var soundRev = 0
    @ObservationIgnored private var heard: String?
    @ObservationIgnored private var askedForNext = false
    @ObservationIgnored private var didSave = false
    @ObservationIgnored private var subtitleSearchTask: Task<Void, Never>?
    @ObservationIgnored private var subtitleSearchID: UUID?

    init(_ request: PlayRequest, preferences: Preferences, session: Session) {
        self.request = request; self.preferences = preferences; self.session = session
        page = request.title
        preferredQuality = Self.savedQuality
        #if DEBUG
        if Frames.isOn { player.isMuted = true } // a real iPad may lie next to somebody who sleeps
        #endif
    }

    var title: String { page?.card.title ?? "" }
    var subtitleLine: String? {
        guard let page, page.isSeries else { return page?.card.year }
        let place = page.card.isAnime ? "Episode \(episode)" : "S\(season) E\(episode)"
        return episodeName.map { $0 == place ? place : "\(place) · \($0)" } ?? place
    }
    var webOptions: [PlayerOption] { page?.players.filter { !$0.isDirect } ?? [] }
    /// The place as the watch party names it: films have none, anime has no seasons
    var place: (season: Int, episode: Int) { page?.isSeries == true ? (page?.card.isAnime == true ? 1 : season, episode) : (0, 0) }
    var next: (s: Int, e: Int)? { page?.step(from: season, episode, by: 1) }
    var previous: (s: Int, e: Int)? { page?.step(from: season, episode, by: -1) }

    // MARK: Starting and stopping

    func start() {
        watch()
        work = Task {
            do {
                guard let path = Catalogue.titlePath(request.href) else { throw APIError(kind: .server, message: "This title can’t be played.") }
                async let state: TitleState? = try? await API.shared.get(path + "/state", fresh: true)
                if page == nil { page = try await API.shared.get(path) }
                guard let page else { return }
                let p = await state?.progress
                let place = page.place(p)
                episode = request.episode ?? place.episode
                season = page.season(ofEpisode: episode, given: request.season ?? place.season)
                let same = !page.isSeries || (p?.e == episode && (page.card.isAnime || p?.s == season))
                var from = request.position ?? (same ? p?.t ?? 0 : 0)
                if let code = request.party, code != "new" {
                    try await party.join(code)
                    if page.isSeries, let at = party.place { episode = at.episode; season = page.card.isAnime ? page.season(ofEpisode: at.episode, given: 1) : at.season }
                    from = party.target
                }
                await find(from: from)
                if request.party == "new", phase == .app { await startParty() }
            } catch is CancellationError {
            } catch { phase = .failed(error.localizedDescription) }
        }
    }

    func stop() {
        work?.cancel(); counting?.cancel(); looking?.cancel(); further?.cancel(); subtitleSearchTask?.cancel(); subtitleSearchTask = nil; subtitleSearchID = nil; isFindingSubtitles = false; mending = nil
        party.leave()
        save(force: true)
        player.pause()
        player.replaceCurrentItem(with: nil)
        if let observer { player.removeTimeObserver(observer) }
        observer = nil
        for o in [ended, broken, sound] { if let o { NotificationCenter.default.removeObserver(o) } }
        ended = nil; broken = nil; sound = nil
        if didSave { session?.watched() }
    }

    func play(_ s: Int, _ e: Int) {
        save(force: true)
        counting?.cancel(); countdown = nil
        work?.cancel()
        player.pause()
        season = s; episode = e
        party.episodeChanged()
        work = Task { await find(from: 0) }
    }
    /// The party went to another episode
    func follow(_ s: Int, _ e: Int) { play(page?.card.isAnime == true ? page?.season(ofEpisode: e, given: 1) ?? 1 : s, e) }
    func startParty() async {
        do { try await party.start() } catch { session?.toast = .init(text: error.localizedDescription) }
    }
    func playNext() { if let next { play(next.s, next.e) } }
    func retry() { work?.cancel(); work = Task { await find(from: position, again: true) } }
    /// Ask all stream sources (`?all=1`) on demand for movies and series
    func tryAllSources() {
        guard !fromAll, page?.allStreams(season, episode, dub: preferences.dub) != nil else { return }
        save(force: true)
        counting?.cancel(); countdown = nil
        work?.cancel()
        player.pause()
        let at = position
        let before = phase == .app ? link.map { Before(links: links, link: $0, foundAt: foundAt, subtitles: subtitles, subtitle: subtitle) } : nil
        webOption = nil
        work = Task { await find(from: at, inApp: true, again: true, all: true, before: before) }
    }
    var isDub: Bool { preferences.dub }
    /// Switch anime between Sub and Dub in place
    func switchAudio(dub: Bool) {
        guard let page, page.card.isAnime, preferences.dub != dub else { return }
        preferences.dub = dub
        if let existing = Sound.chosen(page.card.href), (dub && existing == "ja") || (!dub && existing == "en") {
            Sound.choose(dub ? "en" : "ja", for: page.card.href)
        }
        save(force: true)
        let at = position
        #if !os(tvOS)
        if case .web = phase, useWeb() { return }
        #endif
        counting?.cancel(); countdown = nil
        work?.cancel()
        player.pause()
        work = Task { await find(from: at, inApp: webOption == nil) }
    }

    // MARK: Finding a stream

    /// inApp: somebody asked for the app's own player
    private func find(from start: Double, inApp: Bool = false, again: Bool = false, all: Bool = false, before: Before? = nil) async {
        phase = .finding
        further?.cancel(); subtitleSearchTask?.cancel(); subtitleSearchTask = nil; subtitleSearchID = nil; isFindingSubtitles = false; subtitleStatus = nil
        isReadyInApp = false; switching = nil; asksAll = all; foundAt = .distantPast; fromAll = all; spare = nil; renewedAt = .distantPast
        mending = nil; stuck = nil; breaks = (-100, 0); runs = true; askedForNext = false; link = nil; activeSourceLabel = nil; links = []; group = nil; tracks = []; heard = nil
        position = start; duration = 0; lastSaved = -100; line = nil; skip = nil; markers = []; skipped = []; cues = nil; subtitle = nil; subtitles = []; episodeName = nil
        if page?.isSeries == true { Task { await nameEpisode() } }
        #if !os(tvOS)
        if preferences.player == .web, !inApp, !all, useWeb() { return }
        #endif
        preferSound()
        var why: Error?
        do {
            subtitles = try await streams(again: again).subtitles
            asksAll = false
            // Nobody waits longer than this for a link to start, however many there are
            if await openOne(of: links.prefix(all ? 12 : 9), until: .now + (all ? 30 : 25)) { return }
            // Asked for a while before Play was pressed: there may be better ones by now
            if !all, !Task.isCancelled, Date.now.timeIntervalSince(foundAt) > 60 {
                subtitles = try await streams(again: true).subtitles
                if await openOne(of: links.prefix(6), until: .now + 15) { return }
            }
        } catch { why = error }
        if Task.isCancelled { return }
        let wantedAudio = page.flatMap { Sound.chosen($0.card.href) }
        guard !fromAll, let everybody = page?.allStreams(season, episode, dub: preferences.dub, quality: preferredQuality, audioLang: wantedAudio), (why as? APIError)?.noNetwork != true else {
            asksAll = false
            if let before, await goBack(to: before) { return }
            if !Task.isCancelled { fallBack(why) }
            return
        }
        #if os(tvOS)
        _ = everybody
        #else
        // All sources together need half a minute. Meanwhile the web player can start, but nobody can follow a party in there
        if !inApp, preferences.player != .app, !party.isOn, request.party == nil, !Ahead.shared.has(everybody), useWeb() {
            further = Task {
                guard let found = try? await Ahead.shared.ask(everybody), !Task.isCancelled else { return }
                fromAll = true; subtitles = found.streams.subtitles; use(found)
                // Some links start slowly or not at all. Better to find that out now than after the tap
                for l in links.prefix(12) { if await load(l, until: .now + 12) { isReadyInApp = true; return }; if Task.isCancelled { return } }
                player.replaceCurrentItem(with: nil)
                link = nil; activeSourceLabel = nil
            }
            return
        }
        #endif
        fromAll = true; asksAll = true
        do {
            subtitles = try await streams(again: again).subtitles
            asksAll = false
            if await openOne(of: links.prefix(12), until: .now + 30) { return }
        } catch { why = error }
        if !Task.isCancelled { asksAll = false; fallBack(why) }
    }

    /// What the server has for this episode. Asked for already, on the title's page or near the end of the episode before, it is here at once
    @discardableResult
    private func streams(again: Bool) async throws -> Streams {
        guard let page else { throw APIError(kind: .server, message: "This title can’t be played.") }
        let s = season, e = episode
        let wantedAudio = Sound.chosen(page.card.href)
        let quick = page.streams(s, e, dub: preferences.dub, quality: preferredQuality, audioLang: wantedAudio)
        let question = fromAll ? page.allStreams(s, e, dub: preferences.dub, quality: preferredQuality, audioLang: wantedAudio) ?? quick : quick
        let answer: Ahead.Answer
        do {
            answer = try await Ahead.shared.ask(question, again: again)
        } catch let err as APIError where err.kind == .server && !err.noNetwork && (preferredQuality != nil || wantedAudio != nil) {
            let fallbackQuick = page.streams(s, e, dub: preferences.dub)
            let fallbackQuestion = fromAll ? page.allStreams(s, e, dub: preferences.dub) ?? fallbackQuick : fallbackQuick
            answer = try await Ahead.shared.ask(fallbackQuestion, again: again)
        }
        guard !Task.isCancelled, s == season, e == episode else { throw CancellationError() }
        use(answer)
        return answer.streams
    }

    private func use(_ answer: Ahead.Answer) {
        links = []; foundAt = answer.at
        // From its own host when that is possible, and only otherwise with a detour
        for s in answer.streams.sources {
            if !s.needsProxy, let direct = s.direct, let u = URL(string: direct) { add(u, s.quality, label: s.label, source: s) }
            if let own = s.own, let u = URL(string: own) { add(u, s.quality, s.headers, label: s.label, source: s) }
            if s.own == nil || (!s.url.isEmpty && s.url != s.own) {
                add(API.shared.url(s.url), s.quality, label: s.label, source: s)
            }
        }
        let wantedAudio = page.flatMap { Sound.chosen($0.card.href) }
        if wantedAudio != nil || preferredQuality != nil {
            links = Self.prioritize(links, audioCode: wantedAudio, quality: preferredQuality)
        }
    }

    private func add(_ u: URL, _ quality: String?, _ headers: [String: String] = [:], label: String = "Auto", source: Streams.Source? = nil) {
        let meta = source.map(Self.audioMetadata(for:))
        let new = Link(
            url: u,
            quality: quality,
            headers: headers,
            label: label,
            audioCode: meta?.code,
            audioLabel: meta?.label,
            preferredAudio: meta?.preferred,
            audioDisplay: meta?.display
        )
        // Containers AVPlayer can't open would only cost time
        guard ["http", "https"].contains(u.scheme ?? ""), !["mkv", "avi", "webm"].contains(u.pathExtension.lowercased()), !links.contains(where: { $0.url == u && $0.headers == headers }) else { return }
        links.append(new)
    }

    private static func prioritize(_ list: [Link], audioCode: String?, quality: String?) -> [Link] {
        func score(_ l: Link) -> Int {
            var s = 0
            if let audioCode, l.audioCode == audioCode { s += 2 }
            if let quality, l.quality == quality { s += 1 }
            return s
        }
        return list.sorted { score($0) > score($1) }
    }

    private static func orderedForAuto(_ list: [Link]) -> [Link] {
        guard list.first?.quality != nil else { return list }
        return list.sorted {
            let a = $0.quality.map(qualityRank) ?? 0
            let b = $1.quality.map(qualityRank) ?? 0
            return a > b
        }
    }

    private static func sortByPreferredQuality(_ list: [Link], preferred: String?) -> [Link] {
        if let preferred {
            return list.sorted { ($0.quality == preferred ? 1 : 0) > ($1.quality == preferred ? 1 : 0) }
        }
        return orderedForAuto(list)
    }

    private static func languageCode(_ raw: String?) -> String? {
        guard let raw = raw?.trimmingCharacters(in: .whitespacesAndNewlines), !raw.isEmpty else { return nil }
        if let c = Sound.code(raw) { return c }
        if let base = raw.split(separator: "-").first.map(String.init), base != raw {
            return Sound.code(base)
        }
        if let base = raw.split(separator: "_").first.map(String.init), base != raw {
            return Sound.code(base)
        }
        return nil
    }

    private static func languageName(code: String, fallback: String?) -> String {
        if let fallback = fallback?.trimmingCharacters(in: .whitespacesAndNewlines), !fallback.isEmpty, fallback.lowercased() != code.lowercased() {
            return fallback
        }
        if let localized = Locale(identifier: "en").localizedString(forLanguageCode: code), !localized.isEmpty {
            return localized
        }
        return code.uppercased()
    }

    private static func audioMetadata(for s: Streams.Source) -> (code: String?, label: String?, preferred: String?, display: String?) {
        let preferred = s.preferredAudio ?? s.marks?.preferredAudio
        let rawLang = s.language ?? s.marks?.language
        let rawLabel = s.audioLabel ?? s.marks?.audioLabel ?? s.audio
        let code = languageCode(preferred) ?? languageCode(rawLang) ?? languageCode(rawLabel)
        let display = rawLabel ?? rawLang ?? preferred
        return (code, rawLabel, preferred, display)
    }

    /// All sources had nothing that plays: the film goes on as it was
    private func goBack(to b: Before) async -> Bool {
        links = b.links; foundAt = b.foundAt; subtitles = b.subtitles; fromAll = false
        guard await open(b.link, until: .now + 15) else { return false }
        if subtitle != b.subtitle { choose(b.subtitle) }
        session?.toast = .init(text: "The other sources have nothing for this right now.")
        return true
    }

    private func openOne(of some: some Sequence<Link>, until end: Date, again: Bool = false) async -> Bool {
        for l in some where Date.now < end {
            if Task.isCancelled { return false }
            if await open(l, until: end, again: again) { return true }
        }
        return false
    }

    /// True once it really plays. `again`: the same film goes on with another link
    private func open(_ l: Link, until end: Date, again: Bool = false) async -> Bool {
        guard await load(l, until: end) else { return false }
        return await begin(again: again)
    }

    /// Puts a link into the player. True when it could play now
    private func load(_ l: Link, until end: Date) async -> Bool {
        let item = AVPlayerItem(asset: AVURLAsset(url: l.url, options: l.headers.isEmpty ? nil : ["AVURLAssetHTTPHeaderFieldsKey": l.headers]))
        item.preferredForwardBufferDuration = 30
        if preferredQuality == nil {
            item.preferredMaximumResolution = .zero
            item.preferredPeakBitRate = 0
        }
        item.externalMetadata = metadata()
        // Left running, it would start from the beginning before we are at the right place
        player.pause()
        group = nil; tracks = []; heard = nil; link = l; activeSourceLabel = l.label
        player.replaceCurrentItem(with: item)
        let deadline = min(Date.now.addingTimeInterval(12), end)
        while item.status == .unknown, Date.now < deadline, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(50)) }
        guard item.status == .readyToPlay, !Task.isCancelled else { return false }
        let d = item.duration.seconds
        // A few hosts have a clip of one minute standing in for the film
        if d.isFinite, d > 0, d < 120, page?.minutes.map({ $0 > 5 }) ?? true { return false }
        duration = d.isFinite ? d : 0
        await chooseSound(item)
        return !Task.isCancelled
    }

    /// Shows what is in the player and starts it at `position`
    private func begin(again: Bool) async -> Bool {
        if party.isOn { position = party.target }
        if position > 5, duration == 0 || position < duration - 20 { await player.seek(to: CMTime(seconds: position, preferredTimescale: 600)) }
        if Task.isCancelled { return false }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        phase = .app; mending = nil; stuck = nil
        if party.isOn { party.loaded() } else if runs { player.play() }
        if again { return true }
        if let s = subtitles.first(where: \.isDefault) { choose(s) }
        Task { await findMarkers() }
        return true
    }

    private func fallBack(_ error: Error? = nil) {
        mending = nil; link = nil; activeSourceLabel = nil
        if let e = error as? APIError, e.noNetwork { phase = .failed(e.message); return }
        #if os(tvOS)
        phase = .failed("There is no stream of this for Apple TV right now. It may still play on the website, on an iPhone or on an iPad.")
        #else
        if preferences.player != .app, useWeb() { return }
        phase = .failed("No stream was found for this right now. You can try again, or allow the web player in Settings.")
        #endif
    }

    #if !os(tvOS)
    @discardableResult
    func useWeb(_ option: PlayerOption? = nil) -> Bool {
        let audio = page?.card.isAnime == true ? (preferences.dub ? "en" : "ja") : nil
        guard let o = option ?? webOption ?? webOptions.first, let url = o.url(season: season, episode: episode, at: position, audio: audio) else { return false }
        work?.cancel(); mending = nil
        player.pause()
        // Behind a web player the app's own may be loading, or be ready
        if case .web = phase {} else { player.replaceCurrentItem(with: nil) }
        switching = nil
        webOption = o
        party.cannotFollow()
        phase = .web(url)
        return true
    }
    /// Asked for on purpose, whatever the setting says
    func useApp() {
        if phase == .app || isSwitching { return }
        save(force: true); work?.cancel()
        // After a long time in the web player the link has probably run out
        let at = position, isLoaded = isReadyInApp && player.currentItem?.status == .readyToPlay && Date.now.timeIntervalSince(foundAt) < 3600
        isReadyInApp = false
        guard isLoaded else { webOption = nil; work = Task { await find(from: at, inApp: true) }; return }
        let me = UUID(); switching = me
        // The web player goes on until ours has the same moment loaded
        let run = Task {
            await player.seek(to: CMTime(seconds: at, preferredTimescale: 600))
            while player.currentItem?.isPlaybackLikelyToKeepUp == false, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(100)) }
            if !Task.isCancelled, await begin(again: false) { webOption = nil }
            if switching == me { switching = nil }
        }
        work = run
        // A link that has died never gets there: then the web player just goes on
        Task { try? await Task.sleep(for: .seconds(20)); if switching == me { run.cancel(); switching = nil } }
    }

    /// The web player tells where it is. `season` and `episode` change when the viewer moves on inside it.
    func webReported(event: String, time: Double?, length: Double?, season s: Int?, episode e: Int?, isPStream: Bool = false) {
        guard case .web = phase, let page else { return }
        if isPStream, event == "error" || event == "status" || event == "media" { return }
        if page.isSeries, let e, e > 0 {
            let to = page.season(ofEpisode: e, given: s.flatMap { $0 > 0 ? $0 : nil } ?? season)
            if e != episode || to != season {
                // Vidy's own "next" button takes "progress=3000" along to the next episode
                if let o = webOption, o.startParam == "progress", case .web(let now) = phase, now != o.url(season: season, episode: episode, at: 0), let u = o.url(season: to, episode: e, at: 0) { phase = .web(u) }
                further?.cancel(); work?.cancel(); isReadyInApp = false; switching = nil; player.replaceCurrentItem(with: nil); save(force: true); season = to; episode = e; position = 0; lastSaved = -100; Task { await nameEpisode() }; return }
        }
        if isPStream, event == "ready" || (event == "play" && (time ?? 0) <= 0) { return }
        if let length, length > 0 { duration = length }
        if let time, time.isFinite, time > 0 { position = time; save() }
        if event == "ended" { finished() }
    }
    #endif

    private func nameEpisode() async {
        guard let page, let from = page.episodesFrom else { return }
        let s = season, e = episode
        var list = page.firstEpisodes
        if !list.contains(where: { $0.n == e }) || !page.card.isAnime {
            list = (try? await API.shared.get("episodes/\(from)/\(s)") as Entries<Episode>)?.items ?? []
        }
        if s == season, e == episode { episodeName = list.first { $0.n == e }?.name }
    }

    private func metadata() -> [AVMetadataItem] {
        func item(_ id: AVMetadataIdentifier, _ value: String?) -> AVMetadataItem? {
            guard let value else { return nil }
            let m = AVMutableMetadataItem()
            m.identifier = id; m.value = value as NSString; m.extendedLanguageTag = "und"
            return m
        }
        return [item(.commonIdentifierTitle, title), item(.iTunesMetadataTrackSubTitle, subtitleLine), item(.commonIdentifierDescription, page?.card.synopsis)].compactMap { $0 }
    }

    // MARK: While it plays

    private func watch() {
        observer = player.addPeriodicTimeObserver(forInterval: CMTime(value: 1, timescale: 4), queue: .main) { [weak self] time in
            MainActor.assumeIsolated { self?.tick(time.seconds) }
        }
        ended = NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: nil, queue: .main) { [weak self] n in
            let item = n.object as? AVPlayerItem
            MainActor.assumeIsolated { if let self, item === self.player.currentItem { self.finished() } }
        }
        broken = NotificationCenter.default.addObserver(forName: .AVPlayerItemFailedToPlayToEndTime, object: nil, queue: .main) { [weak self] n in
            let item = n.object as? AVPlayerItem
            MainActor.assumeIsolated { if let self, item === self.player.currentItem { self.recover() } }
        }
        sound = NotificationCenter.default.addObserver(forName: AVPlayerItem.mediaSelectionDidChangeNotification, object: nil, queue: .main) { [weak self] n in
            let item = n.object as? AVPlayerItem
            MainActor.assumeIsolated { if let self, item === self.player.currentItem { self.soundChanged() } }
        }
        looking = Task { [weak self] in while !Task.isCancelled { self?.look(); try? await Task.sleep(for: .seconds(1)) } }
    }

    private func tick(_ t: Double) {
        guard phase == .app, t.isFinite, player.currentItem?.status == .readyToPlay else { return }
        if player.timeControlStatus == .playing { position = t }
        if let d = player.currentItem?.duration.seconds, d.isFinite, d > 0 { duration = d }
        let words = cues?.text(at: t)
        if words != line { line = words }
        let now = markers.first { t >= $0.start && t < $0.end - 1 }
        if now != skip { skip = now }
        if let now, preferences.skipIntros, !party.isOn, now.type != "outro", skipped.insert(now).inserted { jump(over: now) }
        if player.timeControlStatus == .playing { save() }
        // The next episode starts at once when its links are here already
        if !askedForNext, duration > 0, duration - t < 150, let next, let page {
            askedForNext = true
            let wantedAudio = Sound.chosen(page.card.href)
            Task { await Ahead.shared.getReady(page.streams(next.s, next.e, dub: preferences.dub, quality: preferredQuality, audioLang: wantedAudio), page.allStreams(next.s, next.e, dub: preferences.dub, quality: preferredQuality, audioLang: wantedAudio)) }
        }
    }

    func jump(over m: Marker) {
        skip = nil
        if m.type == "outro", duration - m.end < 20, next != nil { playNext(); return }
        player.seek(to: CMTime(seconds: m.end, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: CMTime(seconds: 1, preferredTimescale: 600))
    }

    // MARK: Links that stop

    /// Once a second. A link can die without a word: then the film stands still and nothing arrives any more
    private func look() {
        guard phase == .app, !isMending, let item = player.currentItem else { stuck = nil; return }
        if item.status == .failed { recover(); return }
        guard item.status == .readyToPlay else { return }
        runs = player.timeControlStatus != .paused
        if !runs, player.currentTime().seconds.isFinite { position = player.currentTime().seconds }
        if Date.now.timeIntervalSince(max(foundAt, renewedAt)) > 3000, duration - position > 300, let page { renewedAt = .now; renew(page) }
        guard player.timeControlStatus == .waitingToPlayAtSpecifiedRate else { stuck = nil; return }
        let loaded = item.loadedTimeRanges.reduce(0) { $0 + $1.timeRangeValue.duration.seconds }
        if let s = stuck, abs(s.loaded - loaded) < 0.1 {
            if Date.now.timeIntervalSince(s.since) > 25 { stuck = nil; recover(stuck: true) }
        } else { stuck = (.now, loaded) }
    }

    /// Goes on at the same moment with another link. Links last about two hours, so old ones are asked for again first
    private func recover(stuck: Bool = false) {
        guard phase == .app, !isMending else { return }
        // The viewer may have jumped a moment ago
        let t = player.currentTime().seconds
        if t.isFinite, t > 1 { position = t }
        breaks = abs(position - breaks.at) < 60 ? (breaks.at, breaks.times + 1) : (position, 1)
        // A film that stops at the same place with every link will not get past it. One that only waits may still go on
        guard breaks.times <= 3 else { if !stuck { fallBack() }; return }
        let dead = link, old = stuck || Date.now.timeIntervalSince(foundAt) > 600
        let others = links.firstIndex { $0 == dead }.map { Array(links[($0 + 1)...]) } ?? links
        let me = UUID()
        mending = me
        work?.cancel()
        work = Task {
            var why: Error?
            let kept = spare != nil, first = old ? await newLinks(dead, &why) : others
            if Task.isCancelled { return }
            // Without an answer we are probably offline ourselves, and it may have come back to life meanwhile
            if stuck, first.isEmpty || player.timeControlStatus == .playing { if mending == me { mending = nil }; return }
            if await openOne(of: first.prefix(4), until: .now + 25, again: true) { return }
            if Task.isCancelled { return }
            let second = old && !kept ? others : await newLinks(dead, &why)
            if await openOne(of: second.prefix(4), until: .now + 25, again: true) { return }
            if !Task.isCancelled { fallBack(why) }
        }
    }

    /// The one that stopped comes last
    private func newLinks(_ dead: Link?, _ why: inout Error?) async -> [Link] {
        if let s = spare, s.at.timeIntervalSinceNow > -3600 { spare = nil; use(s) }
        else { do { try await streams(again: true) } catch { why = error; return [] } }
        return links.filter { $0 != dead } + links.filter { $0 == dead }
    }
    private func renew(_ page: TitlePage) {
        let old = foundAt, wantedAudio = Sound.chosen(page.card.href)
        let quick = page.streams(season, episode, dub: preferences.dub, quality: preferredQuality, audioLang: wantedAudio)
        let q = fromAll ? page.allStreams(season, episode, dub: preferences.dub, quality: preferredQuality, audioLang: wantedAudio) ?? quick : quick
        Task { if let new = try? await Ahead.shared.ask(q, again: true), old == foundAt { spare = new } }
    }

    /// Another size must not change what is heard: links known to be in another language are left out, and those known to be
    /// in this one come first
    private func inSameLanguage(_ some: [Link], as now: Link? = nil) -> [Link] {
        let codes = Set([track?.code, (now ?? link)?.audioCode].compactMap(\.self))
        guard !codes.isEmpty else { return some }
        return some.filter { $0.audioCode.map(codes.contains) == true } + some.filter { $0.audioCode == nil }
    }
    private static func qualityRank(_ q: String) -> Int {
        switch q.lowercased() {
        case "4k", "uhd": return 2160
        default: return Int(q.dropLast()) ?? 0
        }
    }
    /// "Auto" followed by distinct resolution labels offered by the server, biggest first
    var qualities: [String] {
        let server = Set(links.compactMap(\.quality)).sorted {
            let a = Self.qualityRank($0), b = Self.qualityRank($1)
            return a == b ? $0 > $1 : a > b
        }
        guard !server.isEmpty else { return [] }
        return ["Auto"] + server
    }
    var activeQuality: String {
        if let q = preferredQuality, qualities.contains(q) { return q }
        return "Auto"
    }
    /// Chosen by hand. "Auto" clears bitrate/resolution limits and picks the default highest reliable link;
    /// otherwise switches to a matching quality link at the current position and persists the choice.
    func change(to quality: String) {
        guard phase == .app, !isMending else { return }
        let isAuto = quality.lowercased() == "auto"
        if isAuto {
            guard activeQuality != "Auto" || preferredQuality != nil else { return }
            let previousPreferred = preferredQuality
            preferredQuality = nil
            UserDefaults.standard.removeObject(forKey: Self.qualityKey)
            if let item = player.currentItem {
                item.preferredMaximumResolution = .zero
                item.preferredPeakBitRate = 0
            }
            let current = player.currentTime().seconds
            if current.isFinite, current > 1 { position = current }
            let before = link
            let best = Self.orderedForAuto(inSameLanguage(links))
            if previousPreferred == nil || (best.first != nil && best.first != link && Set(links.compactMap(\.quality)).count > 1) {
                guard let top = best.first, top != link else { return }
                runs = player.timeControlStatus != .paused
                mending = UUID()
                work?.cancel()
                work = Task {
                    if await openOne(of: best.prefix(4), until: .now + 20, again: true) { return }
                    if Task.isCancelled { return }
                    if let before, await open(before, until: .now + 15, again: true) { return }
                    if !Task.isCancelled { fallBack() }
                }
                return
            }
            runs = player.timeControlStatus != .paused
            let me = UUID()
            mending = me
            work?.cancel()
            work = Task {
                let refetched = (try? await streams(again: true)) != nil
                if Task.isCancelled { return }
                let candidates = Self.orderedForAuto(inSameLanguage(links, as: before))
                if refetched, let top = candidates.first, top != before {
                    if await openOne(of: candidates.prefix(4), until: .now + 20, again: true) { return }
                    if Task.isCancelled { return }
                    if let before, await open(before, until: .now + 15, again: true) { return }
                    if !Task.isCancelled { fallBack() }
                } else if mending == me {
                    mending = nil
                }
            }
            return
        }
        guard activeQuality != quality || link?.quality != quality else { return }
        let current = player.currentTime().seconds
        if current.isFinite, current > 1 { position = current }
        let before = link
        let previousPreferred = preferredQuality
        let wanted = inSameLanguage(links.filter { $0.quality == quality })
        guard !wanted.isEmpty else {
            session?.toast = .init(text: "There is no working link in \(quality) right now.")
            return
        }
        preferredQuality = quality
        UserDefaults.standard.set(quality, forKey: Self.qualityKey)
        if link?.quality == quality { return }
        runs = player.timeControlStatus != .paused
        mending = UUID()
        work?.cancel()
        work = Task {
            if await openOne(of: wanted.prefix(3), until: .now + 20, again: true) { return }
            if Task.isCancelled { return }
            preferredQuality = previousPreferred
            if let previousPreferred { UserDefaults.standard.set(previousPreferred, forKey: Self.qualityKey) }
            else { UserDefaults.standard.removeObject(forKey: Self.qualityKey) }
            session?.toast = .init(text: "There is no working link in \(quality) right now.")
            if let before, await open(before, until: .now + 15, again: true) { return }
            if !Task.isCancelled { fallBack() }
        }
    }

    // MARK: Sound

    /// Distinct language codes tagged by the backend across available links
    var serverAudioLanguages: [String] {
        var seen = Set<String>()
        var out: [String] = []
        for l in links {
            guard let code = l.audioCode, seen.insert(code).inserted else { continue }
            out.append(code)
        }
        return out
    }
    /// Human-friendly backend audio language choices derived from `links`
    var serverAudioChoices: [AudioChoice] {
        var seen = Set<String>()
        var out: [AudioChoice] = []
        for l in links {
            guard let code = l.audioCode, seen.insert(code).inserted else { continue }
            let label = Self.languageName(code: code, fallback: l.audioLabel ?? l.audioDisplay ?? l.preferredAudio)
            out.append(AudioChoice(code: code, label: label))
        }
        return out
    }
    var activeServerAudioCode: String? {
        if let code = link?.audioCode { return code }
        if let chosen = page.flatMap({ Sound.chosen($0.card.href) }), serverAudioLanguages.contains(chosen) {
            return chosen
        }
        return nil
    }
    /// Switch to the best matching backend-tagged audio source at the current playback time and save the choice
    func switchServerAudio(_ code: String) {
        let targetCode = Self.languageCode(code) ?? code.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !targetCode.isEmpty, phase == .app, !isMending else { return }
        let current = player.currentTime().seconds
        if current.isFinite, current > 1 { position = current }
        if link?.audioCode == targetCode {
            if let page { Sound.choose(targetCode, for: page.card.href) }
            preferSound()
            heard = targetCode
            return
        }
        let before = link
        let matching = Self.sortByPreferredQuality(links.filter { $0.audioCode == targetCode }, preferred: preferredQuality)
        runs = player.timeControlStatus != .paused
        let me = UUID()
        mending = me
        work?.cancel()
        work = Task {
            if !matching.isEmpty {
                if await openOne(of: matching.prefix(4), until: .now + 20, again: true) {
                    if let page { Sound.choose(targetCode, for: page.card.href) }
                    preferSound()
                    heard = targetCode
                    return
                }
            } else if let page {
                let s = season, e = episode
                let q = fromAll
                    ? (page.allStreams(s, e, dub: preferences.dub, quality: preferredQuality, audioLang: targetCode) ?? page.streams(s, e, dub: preferences.dub, quality: preferredQuality, audioLang: targetCode))
                    : page.streams(s, e, dub: preferences.dub, quality: preferredQuality, audioLang: targetCode)
                let prevLinks = links, prevFoundAt = foundAt
                if let answer = try? await Ahead.shared.ask(q, again: true), !Task.isCancelled, s == season, e == episode {
                    use(answer)
                    let freshMatching = Self.sortByPreferredQuality(links.filter { $0.audioCode == targetCode }, preferred: preferredQuality)
                    if !freshMatching.isEmpty, await openOne(of: freshMatching.prefix(4), until: .now + 25, again: true) {
                        Sound.choose(targetCode, for: page.card.href)
                        preferSound()
                        heard = targetCode
                        return
                    }
                    links = prevLinks
                    foundAt = prevFoundAt
                }
            }
            if Task.isCancelled { return }
            session?.toast = .init(text: "There is no working link in \(Self.languageName(code: targetCode, fallback: nil)) right now.")
            if let before, await open(before, until: .now + 15, again: true) { return }
            if !Task.isCancelled { fallBack() }
        }
    }

    /// The film's own language, or the one this viewer chose for it. The system would take the iPad's
    private var wantedSound: [String] {
        guard let page else { return [] }
        return [Sound.chosen(page.card.href), page.card.isAnime && preferences.dub ? "en" : Sound.code(page.language)].compactMap { $0 }
    }
    private func preferSound() {
        let l = wantedSound
        player.setMediaSelectionCriteria(l.isEmpty ? nil : AVPlayerMediaSelectionCriteria(preferredLanguages: l, preferredMediaCharacteristics: nil), forMediaCharacteristic: .audible)
    }
    /// Most links only say "NAME=Hindi", without the code the system looks for. It calls every one of those "Unknown"
    private func chooseSound(_ item: AVPlayerItem) async {
        guard let g = try? await item.asset.loadMediaSelectionGroup(for: .audible), g.options.count > 1 else { return }
        var all: [Track] = [], times: [String: Int] = [:]
        for o in g.options {
            var name = o.displayName, code = Sound.code(o.locale?.language.languageCode?.identifier)
            if code == nil || code == "und" {
                for m in o.commonMetadata { if let t = try? await m.load(.stringValue), !t.isEmpty { name = t; break } }
                code = Sound.code(name)
            }
            times[name, default: 0] += 1
            all.append(Track(option: o, name: times[name] == 1 ? name : "\(name) \(times[name]!)", code: code))
        }
        guard item === player.currentItem else { return }
        group = g; tracks = all
        var now = track
        for want in wantedSound {
            if now?.code == want { break }
            if let t = all.first(where: { $0.code == want }) { item.select(t.option, in: g); now = t; break }
        }
        heard = now?.code
    }
    /// The one that is heard now
    var track: Track? {
        _ = soundRev
        guard let group, let o = player.currentItem?.currentMediaSelection.selectedMediaOption(in: group) else { return nil }
        return tracks.first { $0.option == o }
    }
    func choose(_ t: Track) { if let group { player.currentItem?.select(t.option, in: group); soundRev &+= 1 } }
    /// The viewer took another language, in our menu or in the system's: the next episodes, and the next time, start in it too
    private func soundChanged() {
        soundRev &+= 1
        guard phase == .app, !isMending, let page, let new = track?.code, new != heard else { return }
        heard = new
        Sound.choose(new, for: page.card.href)
        preferSound()
    }

    private func finished() {
        position = duration
        save(force: true)
        guard next != nil, preferences.autoNext else { return }
        counting?.cancel()
        counting = Task {
            for s in stride(from: 5, to: 0, by: -1) {
                countdown = s
                try? await Task.sleep(for: .seconds(1))
                if Task.isCancelled { countdown = nil; return }
            }
            countdown = nil
            playNext()
        }
    }
    func stay() { counting?.cancel(); countdown = nil }

    /// Every 15 seconds, and whenever something changes
    func save(force: Bool = false) {
        guard let page, position > 5, force || abs(position - lastSaved) >= 15, !(force && position == lastSaved) else { return }
        lastSaved = position
        didSave = true
        let c = page.card
        var body: [String: JSON] = [
            "media_type": .text(c.mediaType.rawValue), "media_id": .text(page.historyID), "title": .text(c.title), "poster_url": JSON(c.poster?.absoluteString), "href": .text(c.href),
            "progress_seconds": .number(position.rounded(.down)), "duration_seconds": .number(duration.rounded(.down))
        ]
        if page.isSeries { body["season"] = .number(Double(season)); body["episode"] = .number(Double(episode)) }
        Task { try? await API.shared.send("POST", "history", body) }
    }

    private func findMarkers() async {
        guard let page else { return }
        var q = ["type": page.card.mediaType.rawValue, "title": page.card.title, "season": String(season), "episode": String(episode), "duration": String(Int(duration))]
        q["anilistId"] = page.anilistID; q["tmdbId"] = page.tmdbID; q["imdbId"] = page.imdbID
        let s = season, e = episode
        let m: Markers? = try? await API.shared.get("skip", q)
        if s == season, e == episode { markers = m?.markers ?? [] }
    }

    func findOnlineSubtitles(lang: String = "en") {
        guard let page, !isFindingSubtitles else { return }
        let s = season, e = episode
        let id = UUID()
        subtitleSearchID = id
        isFindingSubtitles = true
        subtitleStatus = nil
        subtitleSearchTask?.cancel()
        subtitleSearchTask = Task {
            defer { if subtitleSearchID == id { isFindingSubtitles = false; subtitleSearchTask = nil } }
            do {
                let answer = try await page.findSubtitles(s, e, lang: lang)
                guard !Task.isCancelled, subtitleSearchID == id, s == season, e == episode else { return }
                if !answer.configured {
                    let msg = "Online subtitle search isn't set up"
                    subtitleStatus = msg
                    session?.toast = .init(text: msg)
                    return
                }
                let existing = Set(subtitles.map(\.url))
                let added = answer.subtitles.filter { !$0.url.isEmpty && !existing.contains($0.url) }
                if added.isEmpty {
                    let msg = "No extra subtitles found"
                    subtitleStatus = msg
                    session?.toast = .init(text: msg)
                    return
                }
                subtitles.append(contentsOf: added)
                let first = added[0]
                choose(first)
                let msg = added.count == 1 ? "Added \(first.name)" : "Added \(added.count) subtitles"
                subtitleStatus = msg
                session?.toast = .init(text: msg)
            } catch is CancellationError {
                return
            } catch {
                guard subtitleSearchID == id, s == season, e == episode else { return }
                let msg = error.localizedDescription
                subtitleStatus = msg
                session?.toast = .init(text: msg)
            }
        }
    }

    func choose(_ s: Streams.Subtitle?) {
        subtitle = s; cues = nil; line = nil
        guard let s else { return }
        Task {
            guard let d = try? await API.shared.file(API.shared.url(s.url)) else { return }
            let parsed = Subtitles(String(decoding: d, as: UTF8.self))
            if subtitle == s { cues = parsed }
        }
    }
}
