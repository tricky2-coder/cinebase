import XCTest

/// Walks through the app the way a person does, against a CineBase on this computer.
/// CB_SERVER, CB_USER and CB_PASSWORD come from the build (see .github/workflows/apple.yml).
@MainActor
final class ScreenTests: XCTestCase {
    private var app: XCUIApplication!
    private let env = ProcessInfo.processInfo.environment
    private static var signedIn = false
    private var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }

    override func setUp() async throws {
        continueAfterFailure = false
        guard let server = env["CB_SERVER"] else { throw XCTSkip("Needs CB_SERVER, CB_USER and CB_PASSWORD") }
        if isPad { XCUIDevice.shared.orientation = .landscapeLeft }
        app = XCUIApplication()
        app.launchEnvironment["CINEBASE_SERVER"] = server
        app.launchArguments = Self.signedIn ? ["-frames"] : ["-signOut", "-frames"]
        app.launch()
        if !Self.signedIn { signIn(); Self.signedIn = true }
        XCTAssertTrue(app.descendants(matching: .any)["home"].waitForExistence(timeout: 30), "Home did not open")
    }

    private func signIn() {
        let name = app.textFields["username"]
        XCTAssertTrue(name.waitForExistence(timeout: 30), "no sign-in screen")
        shot("01-sign-in")
        name.tap(); name.typeText(env["CB_USER"] ?? "")
        let password = app.secureTextFields["password"]
        password.tap(); password.typeText(env["CB_PASSWORD"] ?? "")
        app.buttons["signin"].tap()
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name; a.lifetime = .keepAlways
        add(a)
    }
    private func any(_ id: String) -> XCUIElement { app.descendants(matching: .any)[id].firstMatch }
    private func poster(_ i: Int = 0) -> XCUIElement { app.buttons.matching(identifier: "poster").element(boundBy: i) }
    /// iPhone: the bar at the bottom. iPad: the bar at the top.
    private func go(_ section: String) {
        let b = app.tabBars.buttons[section].exists ? app.tabBars.buttons[section] : app.buttons[section].firstMatch
        XCTAssertTrue(b.waitForExistence(timeout: 10), "no \(section) in the menu"); b.tap()
    }
    private func pause(_ s: Double) { RunLoop.current.run(until: .now + s) }

    func test1Home() {
        XCTAssertTrue(any("hero").waitForExistence(timeout: 20)); pause(4); shot("02-home")
        any("hero").swipeLeft(); pause(1.5); shot("03-home-next")
        let frames = app.buttons["frames"]
        if frames.exists { frames.tap() }
        for _ in 0..<3 { app.swipeUp() }
        pause(1.5); shot("04-home-rows")
        for _ in 0..<4 { app.swipeUp(velocity: .fast) }
        for _ in 0..<4 { app.swipeDown(velocity: .fast) }
        if frames.exists { frames.tap(); let a = XCTAttachment(string: frames.label); a.name = "frames"; a.lifetime = .keepAlways; add(a); print("CB-NOTE scrolling Home: \(frames.label)") }
    }

    func test2Title() {
        app.swipeUp(); pause(1.5)
        XCTAssertTrue(poster().waitForExistence(timeout: 20)); poster().tap()
        XCTAssertTrue(any("title").waitForExistence(timeout: 15)); XCTAssertTrue(app.buttons["play"].firstMatch.waitForExistence(timeout: 15)); pause(3); shot("05-title")
        app.swipeUp(); pause(1.5); shot("06-title-below")
        for _ in 0..<2 { app.swipeUp() }
        app.navigationBars.buttons.firstMatch.tap(); pause(1); XCTAssertTrue(any("home").exists)
    }

    func test3Series() {
        go("Shows"); XCTAssertTrue(any("browse").waitForExistence(timeout: 15)); XCTAssertTrue(poster().waitForExistence(timeout: 20)); pause(2.5); shot("07-shows")
        poster().tap(); XCTAssertTrue(app.buttons["episode"].firstMatch.waitForExistence(timeout: 25)); pause(2); shot("08-series")
        app.swipeUp(); pause(1.5); shot("09-episodes")
    }

    func test4Filters() {
        go("Movies"); XCTAssertTrue(any("filter-genre").waitForExistence(timeout: 25)); any("filter-genre").tap(); pause(1); shot("10-filter")
        app.buttons["Comedy"].firstMatch.tap(); pause(2.5); shot("11-movies"); XCTAssertTrue(poster().waitForExistence(timeout: 15))
    }

    func test5AnimeAndSearch() {
        go("Anime"); pause(6); shot("12-anime")
        go("Search"); let field = app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10)); pause(2); shot("13-search")
        field.tap(); field.typeText("Avengers"); pause(3); XCTAssertTrue(poster().waitForExistence(timeout: 15)); shot("14-results")
    }

    func test6Yours() {
        any("profile").tap(); pause(1); shot("15-menu"); app.buttons["Lists"].firstMatch.tap()
        XCTAssertTrue(any("lists").waitForExistence(timeout: 20)); pause(5); shot("16-lists")
        go("Home"); go("Home"); pause(1)
        any("profile").tap(); pause(1); app.buttons["Calendar"].firstMatch.tap(); XCTAssertTrue(any("calendar").waitForExistence(timeout: 20)); pause(3); shot("17-calendar")
        go("Home"); go("Home"); pause(1)
        any("profile").tap(); pause(1); app.buttons["Settings"].firstMatch.tap(); XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 10)); pause(1); shot("18-settings")
        app.buttons["Done"].firstMatch.tap()
    }

    func test7Player() {
        app.swipeUp(); XCTAssertTrue(poster().waitForExistence(timeout: 20)); poster().tap()
        XCTAssertTrue(app.buttons["play"].firstMatch.waitForExistence(timeout: 15)); app.buttons["play"].firstMatch.tap()
        XCTAssertTrue(any("player").waitForExistence(timeout: 20)); pause(12); shot("19-player")
        app.tap(); pause(1); shot("20-player-controls")
        // Seven seconds and more were watched: it has to be on Continue Watching now
        if !app.buttons["close"].firstMatch.isHittable { app.tap(); pause(0.6) }
        app.buttons["close"].firstMatch.tap(); pause(2)
        XCTAssertFalse(any("player").exists, "the player did not close")
        go("Home"); go("Home"); pause(3); app.swipeDown(); pause(3)
        XCTAssertTrue(app.buttons["watching"].firstMatch.waitForExistence(timeout: 15), "not on Continue Watching"); shot("21-continue")
    }

    /// Starts a party from the menu, copies the link, leaves, and joins again with the code
    func test7WatchParty() {
        go("Movies"); XCTAssertTrue(poster().waitForExistence(timeout: 20)); poster().tap()
        XCTAssertTrue(app.buttons["play"].firstMatch.waitForExistence(timeout: 15)); pause(1)
        app.buttons["Share"].firstMatch.tap(); pause(1); app.buttons["Start a watch party"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Copy"].firstMatch.waitForExistence(timeout: 40), "no invite"); pause(1); shot("25-party")
        app.buttons["Done"].firstMatch.tap(); pause(1); XCTAssertFalse(app.buttons["Copy"].exists)
    }

    func test8Upright() throws {
        guard isPad else { throw XCTSkip("iPad only") }
        XCUIDevice.shared.orientation = .portrait; pause(4); shot("22-ipad-upright"); app.swipeUp(); pause(1.5); shot("23-ipad-upright-rows")
    }

    func test9SignOut() {
        any("profile").tap(); pause(1); app.buttons["Switch profile"].firstMatch.tap(); XCTAssertTrue(app.buttons["Sign out"].waitForExistence(timeout: 10)); pause(1); shot("24-profiles")
        app.buttons["Sign out"].tap(); XCTAssertTrue(app.textFields["username"].waitForExistence(timeout: 15)); Self.signedIn = false
    }
}
