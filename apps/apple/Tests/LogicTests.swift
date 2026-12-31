import SwiftUI
import XCTest
@testable import CineBase

final class LogicTests: XCTestCase {
    func testRoutes() {
        guard case .title(let c, _)? = Route(href: "/m/603") else { return XCTFail("film") }
        XCTAssertEqual(c.href, "/m/603"); XCTAssertEqual(c.mediaType, .movie); XCTAssertEqual(c.mediaID, "603")
        guard case .browse(.tv, let q, _)? = Route(href: "/series?provider=8&sort=") else { return XCTFail("shows") }
        XCTAssertEqual(q, ["provider": "8"])
        guard case .person("anime", "95991", _)? = Route(href: "/person/anime/95991") else { return XCTFail("voice actor") }
        guard case .person("tmdb", "31", _)? = Route(href: "/person/31") else { return XCTFail("actor") }
        guard case .list("12", _)? = Route(href: "/lists/12") else { return XCTFail("list") }
        XCTAssertNil(Route(href: "/admin")); XCTAssertNil(Route(href: "/m/abc")); XCTAssertNil(Route(href: "https://example.com"))
        XCTAssertNotNil(Route(link: URL(string: "cinebase://tv/1399")!)); XCTAssertNotNil(Route(link: URL(string: "https://cinebase.example/a/21")!))
    }
    func testServerAddresses() {
        XCTAssertEqual(API.address("cinebase.example/")?.absoluteString, "https://cinebase.example")
        XCTAssertEqual(API.address("http://localhost:3000")?.absoluteString, "http://localhost:3000"); XCTAssertNotNil(API.address("http://192.168.1.20:3000"))
        XCTAssertNil(API.address("http://cinebase.example"), "passwords never travel without https"); XCTAssertNil(API.address("")); XCTAssertNil(API.address("ftp://x.example"))
    }
    func testPictureSizes() {
        let u = URL(string: "https://image.tmdb.org/t/p/w342/abc.jpg")!
        XCTAssertTrue(Remote.sized(u, pixels: 180).absoluteString.contains("/w185/")); XCTAssertTrue(Remote.sized(u, pixels: 351).absoluteString.contains("/w342/"))
        XCTAssertTrue(Remote.sized(u, pixels: 1290).absoluteString.contains("/w1280/")); XCTAssertTrue(Remote.sized(u, pixels: 2048).absoluteString.contains("/w1920_and_h1080"))
        let other = URL(string: "https://s4.anilist.co/x.jpg")!; XCTAssertEqual(Remote.sized(other, pixels: 100), other)
        XCTAssertEqual(Remote.url("https://image.tmdb.org/t/p/w500/logo.svg")?.absoluteString, "https://image.tmdb.org/t/p/w500/logo.png")
    }
    func testPicturesAreShrunk() throws {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1
        let big = UIGraphicsImageRenderer(size: CGSize(width: 1000, height: 1500), format: format).image { c in UIColor.red.setFill(); c.fill(CGRect(x: 0, y: 0, width: 1000, height: 1500)) }
        let small = try XCTUnwrap(Pictures.decode(try XCTUnwrap(big.jpegData(compressionQuality: 0.8)), pixels: 200))
        XCTAssertEqual(small.size.width * small.scale, 200, accuracy: 2); XCTAssertEqual(small.size.height * small.scale, 300, accuracy: 2)
        XCTAssertNil(Pictures.decode(Data("not a picture".utf8), pixels: 100))
    }
    /// A red picture on disk, and a window that shows it
    @MainActor private func redPicture() throws -> (url: URL, scene: UIWindowScene) {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1
        let red = UIGraphicsImageRenderer(size: CGSize(width: 40, height: 60), format: format).image { c in UIColor.red.setFill(); c.fill(CGRect(x: 0, y: 0, width: 40, height: 60)) }
        let url = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString).png")
        try XCTUnwrap(red.pngData()).write(to: url)
        return (url, try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first))
    }
    /// The main thread waits here, so nothing on screen can react in between
    @MainActor private func loadNow(_ url: URL, width: CGFloat, _ scene: UIWindowScene) {
        let pixels = (width * scene.traitCollection.displayScale).rounded(), done = DispatchSemaphore(value: 0)
        Task.detached { _ = await Pictures.shared.load(url, pixels: pixels); done.signal() }
        XCTAssertEqual(done.wait(timeout: .now() + 15), .success)
        XCTAssertNotNil(Pictures.shared.ready(url, pixels: pixels))
    }
    @MainActor private func assertRed(_ page: UIViewController, _ why: String) throws {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1
        let bounds = page.view.bounds
        let seen = UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in _ = page.view.drawHierarchy(in: bounds, afterScreenUpdates: true) }
        let middle = try XCTUnwrap(seen.cgImage?.cropping(to: CGRect(x: bounds.midX.rounded(), y: bounds.midY.rounded(), width: 1, height: 1)))
        let dot = try XCTUnwrap(CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        dot.draw(middle, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        let color = try XCTUnwrap(dot.data).load(as: (UInt8, UInt8, UInt8, UInt8).self)
        XCTAssertGreaterThan(color.0, 200, why); XCTAssertLessThan(color.1, 90, why)
    }
    /// A poster that was ready right after its card was drawn used to stay grey
    @MainActor func testPictureThatArrivesRightAfterDrawing() throws {
        let (url, scene) = try redPicture()
        let window = UIWindow(windowScene: scene), page = UIHostingController(rootView: Picture(url: url, width: 100, height: 150, fade: false))
        window.rootViewController = page; window.isHidden = false; window.layoutIfNeeded()
        loadNow(url, width: 100, scene) // done before the picture's own task has had its turn
        RunLoop.main.run(until: Date.now.addingTimeInterval(1))
        try assertRed(page, "the picture was not drawn"); window.isHidden = true
    }
    /// Pictures that came from memory used to go grey for good when an iPad was turned
    @MainActor func testPictureStaysWhenItsSizeChanges() throws {
        let (url, scene) = try redPicture()
        loadNow(url, width: 100, scene)
        let window = UIWindow(windowScene: scene), page = UIHostingController(rootView: Picture(url: url, width: 100, height: 150, fade: false))
        window.rootViewController = page; window.isHidden = false; window.layoutIfNeeded()
        RunLoop.main.run(until: Date.now.addingTimeInterval(0.3)); try assertRed(page, "the picture was not drawn")
        page.rootView = Picture(url: url, width: 170, height: 255, fade: false)
        RunLoop.main.run(until: Date.now.addingTimeInterval(0.1)); try assertRed(page, "grey right after the change")
        RunLoop.main.run(until: Date.now.addingTimeInterval(1.2)); try assertRed(page, "grey for good")
        XCTAssertNotNil(Pictures.shared.ready(url, pixels: (170 * scene.traitCollection.displayScale).rounded()), "no sharper one was loaded"); window.isHidden = true
    }
    @MainActor private final class Now { var playing = true, needed = false }
    /// The player's own button: it goes by itself, but not while somebody still needs it
    @MainActor func testPlayerButtonComesAndGoes() async throws {
        let now = Now()
        let b = PlayerButtons(after: .milliseconds(150)) { now.needed }
        b.isPlaying = { now.playing }
        func later() async throws { try await Task.sleep(for: .milliseconds(700)) }
        b.show(); XCTAssertTrue(b.shown); try await later(); XCTAssertFalse(b.shown, "stays while the film runs")
        b.tapped(); XCTAssertTrue(b.shown, "a tap does not bring it back"); b.tapped(); XCTAssertFalse(b.shown, "a second tap does not hide it")
        b.tapped(); b.menu(open: true); try await later(); XCTAssertTrue(b.shown, "hides while its menu is open")
        b.menu(open: false); XCTAssertTrue(b.shown); try await later(); XCTAssertFalse(b.shown, "stays after its menu")
        now.playing = false; b.tapped(); try await later(); XCTAssertTrue(b.shown, "hides while the film is paused")
        now.playing = true; try await later(); XCTAssertFalse(b.shown, "stays for good after a pause")
        now.needed = true; b.tapped(); try await later(); XCTAssertTrue(b.shown, "hides from somebody with VoiceOver"); b.stop()
    }
    /// The player's own button is there exactly when the system's buttons are
    @MainActor func testPlayerButtonFollowsTheSystem() async throws {
        @MainActor final class System { var theirs: Bool? = true }
        let now = System(), b = PlayerButtons(after: .milliseconds(50)) { false }
        b.system = { now.theirs }; b.follow(every: .milliseconds(20)); defer { b.stop() }
        func later() async throws { try await Task.sleep(for: .milliseconds(250)) }
        try await later(); XCTAssertTrue(b.shown, "hides although the system's buttons are there")
        now.theirs = false; try await later(); XCTAssertFalse(b.shown, "stays after the system's buttons")
        b.tapped(); XCTAssertFalse(b.shown, "a tap decides before the system does")
        now.theirs = true; try await later(); XCTAssertTrue(b.shown, "does not come with the system's buttons")
        b.menu(open: true); now.theirs = false; try await later(); XCTAssertTrue(b.shown, "goes away under its open menu")
        b.menu(open: false); try await later(); XCTAssertFalse(b.shown, "stays alone after its menu")
    }
    @MainActor func testSeesTheSystemsButtons() {
        let page = UIView(), bar = UIView(), button = UIButton()
        XCTAssertNil(AppPlayer.showsButtons(page)); page.addSubview(bar); bar.addSubview(button)
        XCTAssertEqual(AppPlayer.showsButtons(page), true)
        bar.alpha = 0; XCTAssertEqual(AppPlayer.showsButtons(page), false)
        bar.alpha = 1; button.isHidden = true; XCTAssertEqual(AppPlayer.showsButtons(page), false)
    }
    func testSubtitles() {
        let s = Subtitles("WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:03.500 line:90%\r\n<i>Hello</i> &amp; welcome\r\nback\r\n\r\n01:02.000 --> 01:04.000\nLater\n")
        XCTAssertEqual(s.cues.count, 2); XCTAssertNil(s.text(at: 0.5)); XCTAssertEqual(s.text(at: 2), "Hello & welcome\nback"); XCTAssertNil(s.text(at: 3.6)); XCTAssertEqual(s.text(at: 63), "Later")
        XCTAssertEqual(Subtitles("1\n00:00:01,000 --> 00:00:02,000\nComma").text(at: 1.5), "Comma"); XCTAssertEqual(Subtitles("").cues.count, 0)
    }
    func testErrorsAreSentences() {
        XCTAssertEqual(APIError.from(status: 401, code: "invalid_credentials", fields: [:]).kind, .server)
        XCTAssertEqual(APIError.from(status: 401, code: "invalid_token", fields: [:]).kind, .signedOut)
        let pin = APIError.from(status: 403, code: "x", fields: ["incorrectPin": true]); XCTAssertTrue(pin.pinRequired); XCTAssertTrue(pin.wrongPin)
        for code in ["not_found", "upstream_unavailable", "server_error"] { XCTAssertFalse(APIError.from(status: 500, code: code, fields: [:]).message.contains("_"), code) }
    }
    func testSizesFit() {
        for w in stride(from: CGFloat(320), through: 1400, by: 20) {
            let s = Sizes(width: w)
            XCTAssertGreaterThan(s.poster.width, 90, "\(w)"); XCTAssertLessThan(s.poster.width, 210, "\(w)"); XCTAssertLessThan(s.wide.width, w, "\(w)")
        }
    }
    func testInvites() {
        XCTAssertEqual(Party.code(in: " https://cinebase.example/party/ab2cd3ef4g "), "ab2cd3ef4g"); XCTAssertEqual(Party.code(in: "cinebase://party/ab2cd3ef4g"), "ab2cd3ef4g"); XCTAssertEqual(Party.code(in: "AB2CD3EF4G"), "ab2cd3ef4g")
        XCTAssertNil(Party.code(in: "ab2cd3")); XCTAssertNil(Party.code(in: "https://cinebase.example/tv/1399")); XCTAssertNil(Party.code(in: "ab2cd3ef4g../admin"))
    }
    func testPartyState() throws {
        let s = try JSONDecoder().decode(PartyState.self, from: Data(#"{"rev":3,"s":1,"e":4,"pos":81.5,"playing":true,"waiting":false,"act":"seek","by":"x","name":"Sam","host":"Sam","mine":false,"people":[{"id":"x","name":"Sam","avatar":"","follow":true,"ready":true}]}"#.utf8))
        XCTAssertEqual(s.rev, 3); XCTAssertEqual(s.episode, 4); XCTAssertEqual(s.pos, 81.5); XCTAssertFalse(s.waiting); XCTAssertEqual(s.people.first?.isReady, true)
    }
    // MARK: Streams asked for early

    private func streams(_ names: String...) throws -> Streams {
        try JSONDecoder().decode(Streams.self, from: Data(#"{"sources":[\#(names.map { #"{"url":"/x/\#($0)","quality":"\#($0)"}"# }.joined(separator: ","))]}"#.utf8))
    }
    /// Counts how often the server was asked
    private actor Server {
        var times = 0, answers: [Streams]
        init(_ a: [Streams]) { answers = a }
        func answer() async throws -> Streams { times += 1; let n = min(times, answers.count) - 1; try await Task.sleep(for: .milliseconds(60)); return answers[n] }
    }
    @MainActor func testStreamsAreAskedForOnce() async throws {
        let server = Server([try streams("1080p"), try streams("720p")]), ahead = Ahead { _ in try await server.answer() }, film = Ahead.Question(path: "streams/media", query: ["tmdbId": "1"])
        // The page asked, and Play is pressed while the answer is on its way
        Task { await ahead.getReady(film, nil) }; try await Task.sleep(for: .milliseconds(20))
        let first = try await ahead.ask(film); var asked = await server.times
        XCTAssertEqual(first.streams.sources.first?.quality, "1080p"); XCTAssertEqual(asked, 1)
        _ = try await ahead.ask(film); asked = await server.times; XCTAssertEqual(asked, 1, "the answer was not kept")
        // The links stopped working
        let later = try await ahead.ask(film, again: true); XCTAssertEqual(later.streams.sources.first?.quality, "720p")
        let kept = try await ahead.ask(film); asked = await server.times; XCTAssertEqual(kept.streams.sources.first?.quality, "720p"); XCTAssertEqual(asked, 2)
        ahead.forget(); _ = try await ahead.ask(film); asked = await server.times; XCTAssertEqual(asked, 3, "somebody else is watching now")
    }
    @MainActor func testNoStreamsIsAskedAgainOnlyOnPurpose() async throws {
        let server = Server([try streams(), try streams("720p")]), ahead = Ahead { _ in try await server.answer() }, film = Ahead.Question(path: "streams/media", query: [:])
        for _ in 0..<2 { do { _ = try await ahead.ask(film); XCTFail("nothing to play is an error") } catch {} }
        var asked = await server.times; XCTAssertEqual(asked, 1, "a moment later the answer is still the same"); XCTAssertFalse(ahead.has(film))
        let a = try await ahead.ask(film, again: true); asked = await server.times; XCTAssertEqual(a.streams.sources.count, 1); XCTAssertEqual(asked, 2); XCTAssertTrue(ahead.has(film))
    }
    /// The page of a rare film: the quick source has nothing, so all of them are asked while somebody still reads
    @MainActor func testAllSourcesAreAskedWhenTheQuickOneHasNothing() async throws {
        let none = try streams(), some = try streams("576p"), ahead = Ahead { $0.query["all"] == "1" ? some : none }
        let film = Ahead.Question(path: "streams/media", query: ["tmdbId": "1"]), all = Ahead.Question(path: "streams/media", query: ["tmdbId": "1", "all": "1"], patience: 65)
        await ahead.getReady(film, nil); XCTAssertFalse(ahead.has(all))
        await ahead.getReady(film, all); XCTAssertFalse(ahead.has(film)); XCTAssertTrue(ahead.has(all))
        // Without a connection that would be pointless
        let offline = Ahead { q in if q == all { XCTFail("asked without a connection") }; throw APIError(kind: .offline, message: "") }
        await offline.getReady(film, all)
    }
    func testStreamsWithHeaders() throws {
        let s = try JSONDecoder().decode(Streams.self, from: Data(#"{"sources":[{"url":"/proxy","hasReferer":true,"withHeaders":{"url":"https://a.example/x.m3u8","headers":{"Referer":"https://b.example/"}}},{"url":"/y","directUrl":"https://c.example/y.m3u8","hasReferer":false,"withHeaders":null}]}"#.utf8)).sources
        XCTAssertEqual(s.first?.own, "https://a.example/x.m3u8"); XCTAssertEqual(s.first?.headers, ["Referer": "https://b.example/"]); XCTAssertNil(s.last?.own); XCTAssertEqual(s.last?.direct, "https://c.example/y.m3u8")
    }
    func testQualities() throws {
        let s = try streams("1080p", "Auto", "720p"); XCTAssertEqual(s.sources.map(\.quality), ["1080p", nil, "720p"])
    }
    func testLanguages() {
        for (name, code) in [("Hindi", "hi"), ("hi", "hi"), ("English", "en"), ("Korean", "ko"), ("te", "te"), ("Spanish", "es"), ("Filipino (Tagalog)", "fil"), ("Portuguese (Brazil)", "pt"), ("eng", "en"), ("hin", "hi")] { XCTAssertEqual(Sound.code(name), code, name) }
        for name in ["", " ", "und", "Main", "Unknown", "Track 1"] { XCTAssertNil(Sound.code(name), name) }
        XCTAssertNil(Sound.code(nil))
        let store = UserDefaults(suiteName: "sound-test")!; store.removePersistentDomain(forName: "sound-test")
        Sound.choose("hi", for: "/tv/1399", store); Sound.choose("en", for: "/tv/139", store); Sound.choose("ta", for: "/tv/1399", store)
        XCTAssertEqual(Sound.chosen("/tv/1399", store), "ta"); XCTAssertEqual(Sound.chosen("/tv/139", store), "en"); XCTAssertNil(Sound.chosen("/tv/1", store))
        for i in 0..<300 { Sound.choose("en", for: "/m/\(i)", store) }
        XCTAssertEqual(store.stringArray(forKey: "sound")?.count, 200)
    }
    /// Also when the rotation is locked: a film would be a narrow strip otherwise
    @MainActor func testAnIPhoneTurnsForAFilm() async throws {
        guard UIDevice.current.userInterfaceIdiom == .phone else { throw XCTSkip("iPhone only") }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        XCTAssertTrue(scene.effectiveGeometry.interfaceOrientation.isPortrait)
        AppDelegate.isPlaying = true; try await Task.sleep(for: .seconds(1.5)); XCTAssertTrue(scene.effectiveGeometry.interfaceOrientation.isLandscape)
        AppDelegate.isPlaying = false; try await Task.sleep(for: .seconds(1.5)); XCTAssertTrue(scene.effectiveGeometry.interfaceOrientation.isPortrait)
    }
    func testWherePlayGoesOn() throws {
        func page(_ seasons: String, _ href: String) throws -> TitlePage { try JSONDecoder().decode(TitlePage.self, from: Data(#"{"href":"\#(href)","mediaType":"tv","item":{"title":"X","type":"Series","tmdb_id":"7","release_year":"2011"},"seasons":\#(seasons)}"#.utf8)) }
        func at(_ s: Int, _ e: Int) throws -> TitleState.Progress { try JSONDecoder().decode(TitleState.Progress.self, from: Data(#"{"s":\#(s),"e":\#(e),"t":60,"d":600}"#.utf8)) }
        let show = try page(#"[{"n":0,"name":"Specials","episodes":3},{"n":1,"name":"Season 1","episodes":8}]"#, "/tv/7")
        XCTAssertTrue(show.place(nil) == (1, 1)); XCTAssertTrue(show.place(try at(2, 5)) == (2, 5))
        XCTAssertEqual(show.allStreams(2, 5)?.query["all"], "1"); XCTAssertEqual(show.allStreams(2, 5)?.query["tmdbId"], "7")
        let q = show.streams(2, 5, dub: false); XCTAssertEqual(q.path, "streams/media"); XCTAssertEqual(q.query, ["title": "X", "type": "Series", "year": "2011", "tmdbId": "7", "season": "2", "episode": "5"])
    }
    /// Vidy stays black when it is not told where it is shown, and others refuse to play in a sandbox
    @MainActor func testWebPlayersAreAllowedToPlay() throws {
        for address in ["https://www.vidy.st/movie/603", "https://vidlink.pro/movie/603", "https://vidfast.pro/movie/603"] {
            let page = WebPlayer.page(try XCTUnwrap(URL(string: address)))
            XCTAssertTrue(page.contains(#"referrerpolicy="origin""#), address); XCTAssertFalse(page.contains("sandbox="), address)
        }
        XCTAssertTrue(WebPlayer.page(try XCTUnwrap(URL(string: "https://embed.pstream.cfd/movie/603"))).contains(#"referrerpolicy="strict-origin""#))
    }
    func testPlainText() { XCTAssertEqual(PersonPage.plain("<p>One &amp; two</p><ul><li>Three</li></ul>"), "One & two\n\n• Three") }
}
