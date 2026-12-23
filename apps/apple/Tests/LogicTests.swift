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
    /// A poster that was ready right after its card was drawn used to stay grey
    @MainActor func testPictureThatArrivesRightAfterDrawing() throws {
        let format = UIGraphicsImageRendererFormat(); format.scale = 1
        let red = UIGraphicsImageRenderer(size: CGSize(width: 40, height: 60), format: format).image { c in UIColor.red.setFill(); c.fill(CGRect(x: 0, y: 0, width: 40, height: 60)) }
        let url = FileManager.default.temporaryDirectory.appending(path: "\(UUID().uuidString).png")
        try XCTUnwrap(red.pngData()).write(to: url)
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene), page = UIHostingController(rootView: Picture(url: url, width: 100, height: 150, fade: false))
        window.rootViewController = page; window.isHidden = false; window.layoutIfNeeded()
        // The main thread waits here, so the download is done before the picture's own task has had its turn
        let pixels = (100 * scene.traitCollection.displayScale).rounded(), done = DispatchSemaphore(value: 0)
        Task.detached { _ = await Pictures.shared.load(url, pixels: pixels); done.signal() }
        XCTAssertEqual(done.wait(timeout: .now() + 15), .success)
        XCTAssertNotNil(Pictures.shared.ready(url, pixels: pixels))
        RunLoop.main.run(until: Date.now.addingTimeInterval(1))
        let bounds = page.view.bounds
        let seen = UIGraphicsImageRenderer(bounds: bounds, format: format).image { _ in _ = page.view.drawHierarchy(in: bounds, afterScreenUpdates: true) }
        let middle = try XCTUnwrap(seen.cgImage?.cropping(to: CGRect(x: bounds.midX.rounded(), y: bounds.midY.rounded(), width: 1, height: 1)))
        let dot = try XCTUnwrap(CGContext(data: nil, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        dot.draw(middle, in: CGRect(x: 0, y: 0, width: 1, height: 1))
        let color = try XCTUnwrap(dot.data).load(as: (UInt8, UInt8, UInt8, UInt8).self)
        XCTAssertGreaterThan(color.0, 200, "the picture was not drawn"); XCTAssertLessThan(color.1, 90)
        window.isHidden = true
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
    func testPlainText() { XCTAssertEqual(PersonPage.plain("<p>One &amp; two</p><ul><li>Three</li></ul>"), "One & two\n\n• Three") }
}
