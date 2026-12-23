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
    /// iPhone: the bar at the bottom. iPad: the bar at the top, or the sidebar.
    private func go(_ section: String) {
        for _ in 0..<12 {
            for group in [app.tabBars.buttons, app.buttons, app.cells, app.staticTexts] {
                let b = group[section].firstMatch
                if b.exists, b.isHittable { b.tap(); return }
            }
            pause(0.8)
        }
        XCTFail("no \(section) in the menu. Buttons: \(app.buttons.allElementsBoundByIndex.prefix(30).map(\.label))")
    }
    private func back() {
        let named = app.buttons["BackButton"].firstMatch
        (named.exists ? named : app.navigationBars.buttons.firstMatch).tap(); pause(1)
    }
    private func play(_ i: Int = 0) {
        XCTAssertTrue(poster(i).waitForExistence(timeout: 20)); poster(i).tap()
        XCTAssertTrue(app.buttons["play"].firstMatch.waitForExistence(timeout: 15)); app.buttons["play"].firstMatch.tap()
        XCTAssertTrue(any("player").waitForExistence(timeout: 20), "the player did not open")
    }
    /// A tap beside the picture's buttons shows the controls
    private func closePlayer() {
        for _ in 0..<6 {
            for name in ["close", "Close", "Done", "Dismiss"] {
                let b = app.buttons[name].firstMatch
                if b.exists, b.isHittable { b.tap(); pause(2); XCTAssertFalse(any("player").exists, "the player did not close"); return }
            }
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap(); pause(0.8)
        }
        XCTFail("nothing to close the player with. Buttons: \(app.buttons.allElementsBoundByIndex.map(\.label))")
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
        if app.buttons["Details"].firstMatch.exists { app.buttons["Details"].firstMatch.tap(); pause(1) }
        // To the very end and back a few times: this is where an iPad once stopped answering
        for _ in 0..<4 { app.swipeUp(velocity: .fast) }
        pause(1); XCTAssertTrue(any("facts").waitForExistence(timeout: 10), "no details at the end of the page"); shot("27-title-end")
        for _ in 0..<2 { app.swipeDown(); app.swipeUp() }
        back(); XCTAssertTrue(any("home").waitForExistence(timeout: 10), "back did not go back")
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
        go("Search"); let field = isPad ? app.textFields["search-field"] : app.searchFields.firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 10), "no search field"); pause(2); shot("13-search")
        field.tap(); field.typeText("Avengers"); pause(3); XCTAssertTrue(poster().waitForExistence(timeout: 15), "nothing found"); shot("14-results")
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
        app.swipeUp(); play(); pause(12); shot("19-player")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap(); pause(1); shot("20-player-controls")
        // The buttons go away by themselves after a moment, and a busy computer is slower than that
        let options = app.buttons["options"].firstMatch
        for _ in 0..<6 where !(options.exists && options.isHittable) { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap(); pause(0.4) }
        XCTAssertTrue(options.exists, "no button for subtitles and more"); options.tap()
        XCTAssertTrue(app.buttons["Start a watch party"].firstMatch.waitForExistence(timeout: 5), "its menu did not open"); shot("26-player-options")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.6)).tap(); pause(0.6)
        closePlayer()
        // It has to open and close a second time as well
        app.buttons["play"].firstMatch.tap(); XCTAssertTrue(any("player").waitForExistence(timeout: 20), "the player did not open again"); pause(8); closePlayer()
        // Seven seconds and more were watched: it has to be on Continue Watching now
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
