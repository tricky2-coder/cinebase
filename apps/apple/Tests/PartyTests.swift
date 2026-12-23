import AVFoundation
import XCTest
@testable import CineBase

/// The real player and the real server, with a second viewer who talks to the server directly
@MainActor
final class PartyTests: XCTestCase {
    private func until(_ what: String, _ seconds: Double = 25, _ check: () async throws -> Bool) async throws {
        let end = Date.now.addingTimeInterval(seconds)
        while Date.now < end { if try await check() { return }; try await Task.sleep(for: .milliseconds(200)) }
        XCTFail("Not in time: \(what)")
        throw CancellationError()
    }

    func testTwoViewersStayTogether() async throws {
        continueAfterFailure = false
        let env = ProcessInfo.processInfo.environment
        guard let server = env["CB_SERVER"].flatMap(URL.init(string:)), let user = env["CB_USER"], let password = env["CB_PASSWORD"] else { throw XCTSkip("Needs CB_SERVER, CB_USER and CB_PASSWORD") }
        API.shared.server = server
        let session = Session()
        try await session.signIn(username: user, password: password)
        XCTAssertEqual(session.stage, .ready, "the only profile should be chosen by itself")

        let films: Page = try await API.shared.get("browse/movie")
        let model = PlayerModel(PlayRequest(href: try XCTUnwrap(films.items.first).href, position: 0), preferences: Preferences(), session: session)
        model.start()
        defer { model.stop() }
        try await until("the stream plays", 45) { model.phase == .app && model.player.currentTime().seconds > 1 }

        await model.startParty()
        let code = try XCTUnwrap(model.party.code, "no party was started")
        var s = PartyState(season: 0, episode: 0, pos: 0)
        func friend(_ act: String? = nil, pos: Double = 0, playing: Bool = true) async throws {
            var body: [String: JSON] = ["id": "friend-0123456789", "follow": .bool(true), "ready": .number(Double(s.rev))]
            if let act { body["act"] = .object(["type": .text(act), "s": 0, "e": 0, "pos": .number(pos), "playing": .bool(playing)]) }
            s = try await API.shared.ask("POST", "party/\(code)/sync", body)
        }
        try await until("everybody is ready and the clock runs") { try await friend(); return !s.waiting && model.player.rate > 0 }
        XCTAssertEqual(model.player.currentTime().seconds, s.pos, accuracy: 3)
        try await until("the app sees the friend") { model.party.people.count == 2 }

        try await friend("pause", pos: 30, playing: false)
        try await until("the friend's pause stops the app at the same moment") { model.player.rate == 0 && abs(model.player.currentTime().seconds - 30) < 1.5 }
        try await friend("play", pos: 30)
        try await until("the friend's play starts the app") { model.player.rate > 0 }
        try await friend("seek", pos: 120)
        try await until("the app jumps along") { abs(model.player.currentTime().seconds - model.party.target) < 2 && model.player.currentTime().seconds > 119 }

        try await Task.sleep(for: .seconds(3))
        model.player.pause()
        try await until("the app's pause reaches the friend") { try await friend(); return !s.playing }
        model.player.play()
        try await until("the app's play reaches the friend") { try await friend(); return s.playing }
        try await Task.sleep(for: .seconds(2))
        await model.player.seek(to: CMTime(seconds: 240, preferredTimescale: 600))
        try await until("the app's jump reaches the friend") { try await friend(); return s.pos > 235 && s.pos < 260 }

        model.party.leave()
        XCTAssertNil(model.party.code)
        try await until("the friend sees that the app left") { try await friend(); return s.people.count == 1 }
    }
}
