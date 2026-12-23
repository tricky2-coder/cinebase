import XCTest

@MainActor
final class TVScreenTests: XCTestCase {
    private var app: XCUIApplication!
    private let env = ProcessInfo.processInfo.environment
    private let remote = XCUIRemote.shared

    override func setUp() async throws {
        continueAfterFailure = false
        guard let server = env["CB_SERVER"] else { throw XCTSkip("Needs CB_SERVER") }
        app = XCUIApplication(); app.launchEnvironment["CINEBASE_SERVER"] = server; app.launchArguments = ["-signOut"]
        app.launch()
    }
    private func pause(_ s: Double) { RunLoop.current.run(until: .now + s) }
    private func shot(_ n: String) { let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = n; a.lifetime = .keepAlways; add(a) }
    private func press(_ b: XCUIRemote.Button, _ n: Int = 1) { for _ in 0..<n { remote.press(b); pause(0.55) } }

    /// Signs in with the code on the screen, approved on the website as a phone would
    private func signIn(_ picture: Bool) async throws {
        let code = app.staticTexts["code"]
        XCTAssertTrue(code.waitForExistence(timeout: 40), "no code to sign in with"); pause(1); if picture { shot("tv-01-sign-in") }
        try await Phone.approve(code: code.label.replacingOccurrences(of: " ", with: ""), server: env["CB_SERVER"] ?? "", user: env["CB_USER"] ?? "", password: env["CB_PASSWORD"] ?? "")
    }

    func testEverything() async throws {
        try await signIn(true)
        XCTAssertTrue(app.descendants(matching: .any)["home"].waitForExistence(timeout: 90), "the code was not approved, or Home did not open")
        pause(6); shot("tv-02-home")
        press(.down, 3); pause(2); shot("tv-03-rows")
        press(.select); pause(5); shot("tv-04-title")
        XCTAssertTrue(app.descendants(matching: .any)["title"].exists)
        press(.down); pause(2); shot("tv-05-below")
        press(.menu); pause(2); press(.menu); pause(2); shot("tv-06-menu")
        press(.right); pause(5); press(.down); pause(1); shot("tv-07-movies")
        press(.menu); pause(1); press(.right); pause(5); press(.down, 2); pause(1); press(.select); pause(5); shot("tv-13-series")
        press(.down, 2); pause(2); shot("tv-14-episodes")
        press(.menu); pause(2); press(.menu); pause(1.5); press(.right); pause(6); shot("tv-08-anime")
        press(.right); pause(4); shot("tv-09-search")
        press(.right); pause(3); shot("tv-10-you")
    }
    func testPlayer() async throws {
        try await signIn(false)
        XCTAssertTrue(app.descendants(matching: .any)["home"].waitForExistence(timeout: 90))
        pause(4); press(.down); pause(1)
        shot("tv-15-home-play")
        guard app.buttons["hero-play"].hasFocus else { return XCTFail("down from the menu has to land on Play") }
        // The other buttons have to be within reach from there, and Play again after a visit to the rows
        press(.right, 2); XCTAssertFalse(app.buttons["hero-play"].hasFocus, "stuck on Play"); press(.left, 2); XCTAssertTrue(app.buttons["hero-play"].hasFocus, "no way back to Play")
        press(.down); pause(1); press(.up); pause(1); XCTAssertTrue(app.buttons["hero-play"].hasFocus, "up from the rows has to land on Play")
        press(.select)
        guard app.descendants(matching: .any)["player"].waitForExistence(timeout: 20) else { return XCTFail("the player did not open") }
        pause(14); shot("tv-11-player"); press(.select); pause(1.5); shot("tv-12-player-controls")
        press(.menu); pause(1.5); if app.descendants(matching: .any)["player"].exists { press(.menu); pause(2) }
        XCTAssertFalse(app.descendants(matching: .any)["player"].exists, "Back did not close the player")
    }
}
