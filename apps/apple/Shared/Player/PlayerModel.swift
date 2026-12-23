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

    private(set) var phase = Phase.finding
    private(set) var page: TitlePage?
    private(set) var season = 1
    private(set) var episode = 1
    private(set) var episodeName: String?
    private(set) var subtitles: [Streams.Subtitle] = []
    private(set) var subtitle: Streams.Subtitle?
    private(set) var line: String?
    private(set) var skip: Marker?
    /// Seconds until the next episode starts by itself
    private(set) var countdown: Int?
    private(set) var webOption: PlayerOption?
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
    @ObservationIgnored private var sources: [URL] = []
    @ObservationIgnored private var didSave = false

    init(_ request: PlayRequest, preferences: Preferences, session: Session) {
        self.request = request; self.preferences = preferences; self.session = session
        page = request.title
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
                let first = page.seasons.first { $0.n > 0 } ?? page.seasons.first
                season = request.season ?? p?.s ?? first?.n ?? 1
                episode = request.episode ?? p?.e ?? first?.start ?? 1
                if page.card.isAnime { season = page.season(ofEpisode: episode, given: season) }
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
        work?.cancel(); counting?.cancel()
        party.leave()
        save(force: true)
        player.pause()
        player.replaceCurrentItem(with: nil)
        if let observer { player.removeTimeObserver(observer) }
        observer = nil
        for o in [ended, broken] { if let o { NotificationCenter.default.removeObserver(o) } }
        ended = nil; broken = nil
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
    func retry() { work?.cancel(); work = Task { await find(from: position) } }

    // MARK: Finding a stream

    private func find(from start: Double, inApp: Bool = false) async {
        phase = .finding
        position = start; duration = 0; lastSaved = -100; line = nil; skip = nil; markers = []; skipped = []; cues = nil; subtitle = nil; subtitles = []; sources = []; episodeName = nil
        if page?.isSeries == true { Task { await nameEpisode() } }
        #if !os(tvOS)
        if preferences.player == .web, !inApp, useWeb() { return }
        #endif
        guard let streams = await streams() else {
            if !Task.isCancelled { fallBack() }
            return
        }
        subtitles = streams.subtitles
        // Without the detour over our server when the stream allows it, with it otherwise
        for s in streams.sources {
            if !s.needsProxy, let direct = s.direct, let u = URL(string: direct) { add(u) }
            add(API.shared.url(s.url))
        }
        // Nobody waits longer than this, however many streams there are
        let end = Date.now.addingTimeInterval(25)
        for url in sources.prefix(6) where Date.now < end {
            if Task.isCancelled { return }
            if await open(url, until: end) { return }
        }
        if !Task.isCancelled { fallBack() }
    }

    private func add(_ u: URL) {
        // Containers AVPlayer can't open would only cost time
        guard ["http", "https"].contains(u.scheme ?? ""), !["mkv", "avi", "webm"].contains(u.pathExtension.lowercased()), !sources.contains(u) else { return }
        sources.append(u)
    }

    private func streams() async -> Streams? {
        guard let page else { return nil }
        let c = page.card
        var q = ["title": c.title, "type": c.isSeries || page.isSeries ? "Series" : "Movie"]
        q["year"] = c.year; q["tmdbId"] = page.tmdbID
        let answer: Streams?
        if let anime = page.anilistID {
            q["audio"] = preferences.dub ? "dub" : "sub"
            answer = try? await API.shared.get("streams/anime/\(anime)/\(episode)", q)
        } else {
            q["season"] = String(season); q["episode"] = String(episode)
            answer = try? await API.shared.get("streams/media", q)
        }
        return answer.flatMap { $0.sources.isEmpty ? nil : $0 }
    }

    /// True once it really plays
    private func open(_ url: URL, until end: Date = .distantFuture) async -> Bool {
        let item = AVPlayerItem(url: url)
        item.preferredForwardBufferDuration = 30
        item.externalMetadata = metadata()
        player.replaceCurrentItem(with: item)
        let deadline = min(Date.now.addingTimeInterval(12), end)
        while item.status == .unknown, Date.now < deadline, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(100)) }
        guard item.status == .readyToPlay, !Task.isCancelled else { return false }
        let d = item.duration.seconds
        duration = d.isFinite ? d : 0
        if party.isOn { position = party.target }
        if position > 5, duration == 0 || position < duration - 20 { await player.seek(to: CMTime(seconds: position, preferredTimescale: 600)) }
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        try? AVAudioSession.sharedInstance().setActive(true)
        phase = .app
        if party.isOn { party.loaded() } else { player.play() }
        if let s = subtitles.first(where: \.isDefault) { choose(s) }
        Task { await findMarkers() }
        return true
    }

    private func fallBack() {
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
        guard let o = option ?? webOption ?? webOptions.first, let url = o.url(season: season, episode: episode, at: position) else { return false }
        work?.cancel()
        player.pause(); player.replaceCurrentItem(with: nil)
        webOption = o
        party.cannotFollow()
        phase = .web(url)
        return true
    }
    /// Asked for on purpose, whatever the setting says
    func useApp() { webOption = nil; save(force: true); let at = position; work?.cancel(); work = Task { await find(from: at, inApp: true) } }

    /// The web player tells where it is. `season` and `episode` change when the viewer moves on inside it.
    func webReported(event: String, time: Double?, length: Double?, season s: Int?, episode e: Int?) {
        guard case .web = phase, let page else { return }
        if page.isSeries, let e, e > 0 {
            let to = page.season(ofEpisode: e, given: s.flatMap { $0 > 0 ? $0 : nil } ?? season)
            if e != episode || to != season { save(force: true); season = to; episode = e; position = 0; lastSaved = -100; Task { await nameEpisode() }; return }
        }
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
            MainActor.assumeIsolated { if let self, item === self.player.currentItem { self.tryNextSource() } }
        }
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
    }

    func jump(over m: Marker) {
        skip = nil
        if m.type == "outro", duration - m.end < 20, next != nil { playNext(); return }
        player.seek(to: CMTime(seconds: m.end, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: CMTime(seconds: 1, preferredTimescale: 600))
    }

    /// It stopped halfway: go on at the same moment with the next stream
    private func tryNextSource() {
        guard phase == .app, let url = (player.currentItem?.asset as? AVURLAsset)?.url, let i = sources.firstIndex(of: url) else { return }
        let rest = sources[(i + 1)...]
        phase = .finding
        work = Task {
            for u in rest.prefix(4) { if await open(u) { return } }
            if !Task.isCancelled { fallBack() }
        }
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
