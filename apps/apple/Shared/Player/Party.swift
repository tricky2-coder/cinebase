import AVFoundation
import SwiftUI

/// Where a party is, as the server says it (services/party.js on the website)
struct PartyState: Decodable, Sendable {
    struct Member: Decodable, Identifiable, Equatable, Sendable {
        let id: String, name: String, avatar: String, follows: Bool, isReady: Bool
        init(from decoder: Decoder) throws {
            let f = try Fields(decoder)
            id = f.text("id") ?? ""; name = f.text("name") ?? "Somebody"; avatar = f.text("avatar") ?? ""; follows = f.flag("follow"); isReady = f.flag("ready")
        }
    }
    var rev = 1, season = 0, episode = 0, pos = 0.0
    var playing = true
    /// Everybody waits until the players have loaded
    var waiting = true
    var act: String?, by: String?, name: String?
    var mine = false
    var people: [Member] = []

    init(season: Int, episode: Int, pos: Double) { self.season = season; self.episode = episode; self.pos = pos; mine = true }
    init(from decoder: Decoder) throws {
        let f = try Fields(decoder)
        rev = f.int("rev") ?? 1; season = f.int("s") ?? 0; episode = f.int("e") ?? 0; pos = f.number("pos") ?? 0
        playing = f.flag("playing"); waiting = f.flag("waiting"); act = f.text("act"); by = f.text("by"); name = f.text("name"); mine = f.flag("mine")
        people = f.list("people", of: Member.self)
    }
}

/// Watching together: what this viewer does goes to the server, where the party is comes back, and the player follows.
/// The same parties as on the website, so phones, TVs and browsers can be in one.
@MainActor @Observable
final class Party {
    private(set) var code: String?
    private(set) var people: [PartyState.Member] = []
    private(set) var isMine = false
    private(set) var notice: String?
    var showsInvite = false

    private enum Kind: String { case play, pause, seek, episode }
    private struct Act: Equatable { let kind: Kind, season: Int, episode: Int, pos: Double, playing: Bool, at: Date }

    @ObservationIgnored private let id = (0..<12).map { _ in String(format: "%02x", Int.random(in: 0...255)) }.joined()
    @ObservationIgnored private weak var model: PlayerModel?
    @ObservationIgnored private var state: PartyState?
    @ObservationIgnored private var heardAt = Date.now
    /// Something this viewer did that the server does not know yet
    @ObservationIgnored private var act: Act?
    @ObservationIgnored private var talking: Task<Void, Never>?
    @ObservationIgnored private var looking: Task<Void, Never>?
    @ObservationIgnored private var clearing: Task<Void, Never>?
    @ObservationIgnored private var lost = 0
    // The player at the last look, to notice what the viewer does with it
    @ObservationIgnored private var seenAt: Date?
    @ObservationIgnored private var seenPos = 0.0
    @ObservationIgnored private var wasOn = false
    @ObservationIgnored private var movedAt = Date.distantPast
    @ObservationIgnored private var jumpedAt: Date?
    /// The player has caught up: from here on a change in it is the viewer's doing
    @ObservationIgnored private var settled = false

    init(_ model: PlayerModel) { self.model = model }

    var isOn: Bool { code != nil }
    var link: URL? { code.map { API.shared.url("/party/\($0)") } }
    var place: (season: Int, episode: Int)? { state.map { ($0.season, $0.episode) } }
    /// Where everybody is right now
    var target: Double { state.map { $0.pos + ($0.playing && !$0.waiting ? Date.now.timeIntervalSince(heardAt) : 0) } ?? 0 }
    var waitingFor: String? {
        guard let state, state.playing, state.waiting else { return nil }
        let names = people.filter { $0.follows && !$0.isReady && $0.id != id }.map(\.name)
        return names.isEmpty ? nil : "Waiting for \(names.formatted())…"
    }

    // MARK: Invites

    /// The code in an invite link, or a code typed by hand
    nonisolated static func code(in text: String) -> String? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let last = t.range(of: "party/").map { String(t[$0.upperBound...].prefix(10)) } ?? t
        return last.range(of: "^[a-z2-9]{10}$", options: .regularExpression) == nil ? nil : last
    }
    /// What to open to be in that party
    static func request(_ code: String) async throws -> PlayRequest {
        struct Where: Decodable { let path: String?, season: Int?, episode: Int?
            init(from decoder: Decoder) throws { let f = try Fields(decoder); path = f.text("path"); season = f.int("season"); episode = f.int("episode") } }
        let w: Where = try await API.shared.get("party/\(code)", fresh: true)
        guard let path = w.path else { throw APIError(kind: .server, message: "This watch party has ended.") }
        return PlayRequest(href: path, season: w.season, episode: w.episode, party: code)
    }

    // MARK: Starting, joining, leaving

    func start() async throws {
        guard let model, let href = model.page?.card.href else { return }
        let p = model.place, pos = model.position
        struct New: Decodable { let code: String }
        let n: New = try await API.shared.ask("POST", "party", ["path": .text(href), "s": .number(Double(p.season)), "e": .number(Double(p.episode)), "pos": .number(pos), "playing": .bool(true)])
        enter(n.code, PartyState(season: p.season, episode: p.episode, pos: pos), at: .now)
        showsInvite = true
    }

    func join(_ code: String) async throws {
        let from = Date.now
        let s: PartyState = try await API.shared.ask("POST", "party/\(code)/sync", ["id": .text(id), "follow": .bool(true)])
        enter(code, s, at: from.addingTimeInterval(Date.now.timeIntervalSince(from) / 2))
    }

    private func enter(_ c: String, _ s: PartyState, at: Date) {
        code = c; state = s; heardAt = at; people = s.people; isMine = s.mine
        act = nil; lost = 0; settled = false; seenAt = nil
        talking?.cancel(); looking?.cancel()
        talking = Task { [weak self] in
            while !Task.isCancelled {
                guard let wait = await self?.checkIn() else { return }
                let until = Date.now.addingTimeInterval(wait)
                while Date.now < until, self?.act == nil, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(150)) }
            }
        }
        looking = Task { [weak self] in
            while !Task.isCancelled { self?.look(); try? await Task.sleep(for: .milliseconds(250)) }
        }
    }

    func leave() {
        guard let c = code else { return }
        over()
        Task { [id] in try? await API.shared.send("POST", "party/\(c)/leave", ["id": .text(id)]) }
    }
    /// Other sites' players cannot be told what to do from here
    func cannotFollow() { if isOn { leave(); say("The web player can’t follow a watch party, so you left it.") } }
    func endForAll() {
        guard let c = code else { return }
        over()
        Task { try? await API.shared.send("DELETE", "party/\(c)") }
    }
    private func over(_ text: String? = nil) {
        talking?.cancel(); looking?.cancel(); talking = nil; looking = nil
        code = nil; state = nil; act = nil; people = []; isMine = false; showsInvite = false
        if let text { say(text) }
    }

    private func say(_ text: String) {
        notice = text
        clearing?.cancel()
        clearing = Task { try? await Task.sleep(for: .seconds(3)); if !Task.isCancelled { notice = nil } }
    }

    // MARK: Checking in

    /// Seconds until the next time, or nil when the party is over
    private func checkIn() async -> Double? {
        guard let into = code, let state, let model else { return nil }
        let sent = act, from = Date.now
        var follows = false, ready = false
        switch model.phase { case .finding: follows = true; case .app: follows = true; ready = !model.isMending; default: break }
        var body: [String: JSON] = ["id": .text(id), "follow": .bool(follows), "ready": ready ? .number(Double(state.rev)) : .null]
        if let a = sent {
            let moved = a.playing && a.kind != .episode ? from.timeIntervalSince(a.at) : 0
            body["act"] = .object(["type": .text(a.kind.rawValue), "s": .number(Double(a.season)), "e": .number(Double(a.episode)), "playing": .bool(a.playing), "pos": .number(a.pos + moved)])
        }
        do {
            let new: PartyState = try await API.shared.ask("POST", "party/\(into)/sync", body)
            guard code == into else { return nil }
            lost = 0
            // The viewer did something else meanwhile: that goes first
            if act == sent { act = nil; heard(new, at: from.addingTimeInterval(Date.now.timeIntervalSince(from) / 2)) }
            return new.waiting ? 1 : new.people.count > 1 ? 2 : 4
        } catch let e as APIError where [403, 404, 409].contains(e.status) {
            if code == into { over(e.message) }
            return nil
        } catch {
            guard code == into, !(error is CancellationError) else { return nil }
            lost += 1
            if lost == 3 { say("No connection to the watch party. Trying again…") }
            return 3
        }
    }

    private func heard(_ new: PartyState, at: Date) {
        guard let old = state, let model else { return }
        let byOther = new.rev != old.rev && new.by != id
        state = new; heardAt = at
        if new.waiting != old.waiting || byOther { settled = false }
        if byOther, let who = new.name {
            switch new.act {
            case "pause": say("\(who) paused")
            case "play": say("\(who) pressed play")
            case "seek": say("\(who) jumped to \(Duration.seconds(new.pos).formatted(.time(pattern: new.pos >= 3600 ? .hourMinuteSecond : .minuteSecond)))")
            case "episode": say("\(who) started \(model.page?.card.isAnime == true ? "" : "season \(new.season), ")episode \(new.episode)")
            default: break
            }
        }
        if !people.isEmpty {
            let came = new.people.filter { p in p.id != id && !people.contains { $0.id == p.id } }, gone = people.filter { p in p.id != id && !new.people.contains { $0.id == p.id } }
            if !came.isEmpty { say("\(came.map(\.name).formatted()) joined") } else if !gone.isEmpty { say("\(gone.map(\.name).formatted()) left") }
        }
        if people != new.people { people = new.people }
        isMine = new.mine
        if model.place != (new.season, new.episode) { settled = false; model.follow(new.season, new.episode) } else if !settled { follow() }
    }

    // MARK: The player

    private func follow() {
        guard let state, let model, model.phase == .app, !model.isMending, model.place == (state.season, state.episode) else { return }
        let want = state.playing && !state.waiting, t = target, at = model.player.currentTime().seconds
        if abs(at - t) > 1, model.duration == 0 || t < model.duration - 1 { move(to: t) }
        if want != (model.player.rate != 0) { if want { model.player.play() } else { model.player.pause() } }
        wasOn = want
        settled = !state.waiting
    }
    private func move(to t: Double) {
        movedAt = .now; jumpedAt = nil
        model?.player.seek(to: CMTime(seconds: t, preferredTimescale: 600), toleranceBefore: CMTime(seconds: 0.3, preferredTimescale: 600), toleranceAfter: CMTime(seconds: 0.3, preferredTimescale: 600))
    }

    /// Four times a second: did the viewer do something, or did the video fall behind?
    private func look() {
        guard let state, let model, model.phase == .app, !model.isMending, model.player.currentItem?.status == .readyToPlay else { seenAt = nil; return }
        let now = Date.now, at = model.player.currentTime().seconds, on = model.player.rate != 0
        defer { seenAt = now; seenPos = at }
        guard settled, !state.waiting, let before = seenAt else { follow(); return }
        guard now.timeIntervalSince(movedAt) > 1.5 else { return }
        // Dragging along the bar is many jumps: only where it ends counts
        let passed = now.timeIntervalSince(before) * Double(max(1, model.player.rate))
        if at > seenPos + passed + 1.5 || at < seenPos - 1.5 { jumpedAt = now; return }
        if let j = jumpedAt {
            guard now.timeIntervalSince(j) > 0.5 else { return }
            jumpedAt = nil; wasOn = on
            report(.seek, at, playing: on)
            return
        }
        let atEnd = model.duration > 60 && at > model.duration - 3
        if on != wasOn, !atEnd { wasOn = on; report(on ? .play : .pause, at, playing: on); return }
        if on, model.player.timeControlStatus == .playing, abs(at - target) > 2, now.timeIntervalSince(movedAt) > 6, model.duration == 0 || target < model.duration - 5 { move(to: target) }
    }

    private func report(_ kind: Kind, _ pos: Double, playing: Bool) {
        guard let model else { return }
        let p = model.place
        state?.season = p.season; state?.episode = p.episode; state?.pos = pos; state?.playing = playing; state?.waiting = kind == .episode
        heardAt = .now
        act = Act(kind: kind, season: p.season, episode: p.episode, pos: pos, playing: playing, at: .now)
    }

    /// The viewer went to another episode, or it started by itself
    func episodeChanged() {
        guard isOn, let state, let p = model?.place, p != (state.season, state.episode) else { return }
        settled = false
        report(.episode, 0, playing: true)
    }
    /// The player has a stream and stands still
    func loaded() { settled = false; seenAt = nil; follow() }
}
