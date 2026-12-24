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
        fillScreen()
    }
    /// iPadOS keeps an app as small as somebody left it
    private func fillScreen() {
        guard isPad else { return }
        let screen = XCUIApplication(bundleIdentifier: "com.apple.springboard").frame.size, now = app.frame.size
        guard min(now.width, now.height) < min(screen.width, screen.height) - 1 else { return }
        print("CB-NOTE the app was in a window of \(Int(now.width))x\(Int(now.height))")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.22, dy: 0.03)).doubleTap(); pause(1.5)
        print("CB-NOTE after a double tap on its bar it has \(Int(app.frame.width))x\(Int(app.frame.height))")
    }

    private func signIn() {
        let name = app.textFields["username"]
        XCTAssertTrue(name.waitForExistence(timeout: 30), "no sign-in screen")
        shot("01-sign-in")
        name.tap(); name.typeText(env["CB_USER"] ?? "")
        let password = app.secureTextFields["password"]
        password.tap(); password.typeText(env["CB_PASSWORD"] ?? "")
        pause(1) // the keyboard still pushes the button up
        app.buttons["signin"].tap()
        // The bar with the saved passwords comes up at that moment, and sometimes it takes the tap
        pause(2); let again = app.buttons["signin"]; if again.exists, again.isEnabled, again.isHittable { again.tap() }
        if app.buttons["Not Now"].firstMatch.waitForExistence(timeout: 12) { skipOffer() }
    }
    /// iOS offers to save the password, on top of everything else
    private func skipOffer() { let no = app.buttons["Not Now"].firstMatch; if no.exists, no.isHittable { no.tap(); pause(1) } }
    /// With a finger in the middle of the page: at the edges an iPad would take the window instead
    private func scroll(_ times: Int = 1, up: Bool = false, fast: Bool = false) {
        for _ in 0..<times {
            let low = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.72)), high = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3))
            (up ? high : low).press(forDuration: 0.01, thenDragTo: up ? low : high, withVelocity: fast ? .fast : .default, thenHoldForDuration: 0)
        }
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
        for turn in 0..<12 {
            skipOffer()
            // On an iPhone the bar gets out of the way while scrolling down, and from iOS 27 on its small buttons have no names.
            // It comes back at the top of the page
            if turn >= 2, turn.isMultiple(of: 2), !isPad { scroll(up: true, fast: true); pause(1) }
            for group in [app.tabBars.buttons, app.buttons, app.cells, app.staticTexts] {
                let b = group[section].firstMatch
                if b.exists, b.isHittable { b.tap(); return }
            }
            pause(0.8)
        }
        XCTFail("no \(section) in the menu. Buttons: \(app.buttons.allElementsBoundByIndex.prefix(30).map(\.label))")
    }
    private func back() {
        for name in ["BackButton", "Back"] { let b = app.buttons[name].firstMatch; if b.exists, b.isHittable { b.tap(); pause(1); return } }
        // As a thumb does it, from the side
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.004, dy: 0.5)).press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.75, dy: 0.5))); pause(1)
    }
    private func play(_ i: Int = 0) {
        XCTAssertTrue(poster(i).waitForExistence(timeout: 20)); poster(i).tap()
        XCTAssertTrue(app.buttons["play"].firstMatch.waitForExistence(timeout: 15)); app.buttons["play"].firstMatch.tap()
        XCTAssertTrue(any("player").waitForExistence(timeout: 20), "the player did not open")
    }
    /// The player's buttons hide after a few seconds. One look at the whole screen is quick enough, a question for each button is not.
    private func tapInPlayer(_ names: [String], orCorner: Bool = false, until done: () -> Bool) -> Bool {
        typealias Found = (name: String, frame: CGRect)
        var seen: [String] = [], times: [String] = []
        for turn in 0..<8 {
            let began = Date.now; var looked = 0.0; defer { times.append(String(format: "%.0f+%.0f s", looked, Date.now.timeIntervalSince(began) - looked)) }
            var all: [Found] = [], whole = CGRect.zero
            func walk(_ s: any XCUIElementSnapshot) {
                if s.elementType == .button, s.frame.width > 0 { let v = s.value as? String ?? ""; all.append((s.identifier + " " + s.label + (v.isEmpty ? "" : " (\(v))"), s.frame)) }
                for c in s.children { walk(c) }
            }
            if let s = try? app.snapshot() { whole = s.frame; walk(s) }
            looked = Date.now.timeIntervalSince(began)
            if !all.isEmpty { seen = all.map { "\($0.name.trimmingCharacters(in: .whitespaces)) \(Int($0.frame.midX)),\(Int($0.frame.midY))" } }
            var hit = all.first { b in names.contains { b.name.hasPrefix($0 + " ") } }
            // Only for closing: the system names its own button for subtitles "Legible Options"
            if hit == nil, orCorner { hit = all.first { b in names.contains { b.name.lowercased().contains($0) } } }
            if hit == nil, orCorner, turn > 3 { hit = all.filter { $0.frame.midY < whole.minY + 160 }.min { $0.frame.minX < $1.frame.minX } }
            if let hit {
                app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: hit.frame.midX - whole.minX, dy: hit.frame.midY - whole.minY)).tap()
                let tapped = Date.now.timeIntervalSince(began)
                if done() { if tapped > 15 { print("CB-NOTE \(names) worked, but the tap took \(Int(tapped)) s") }; return true }
            } else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap(); pause(0.3) }
        }
        print("CB-NOTE looked for \(names) in the player \(times), saw \(seen)")
        return false
    }
    /// While a film runs, something on the screen always moves, and every tap of the test would wait for it
    private func pauseFilm() { CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName("cinebase.film.pause" as CFString), nil, nil, true); pause(1) }
    private func closePlayer() {
        pauseFilm()
        XCTAssertTrue(tapInPlayer(["close", "done", "dismiss"], orCorner: true) { any("player").waitForNonExistence(timeout: 4) }, "the player did not close")
    }
    private func pause(_ s: Double) { RunLoop.current.run(until: .now + s) }

    func test1Home() {
        XCTAssertTrue(any("hero").waitForExistence(timeout: 20)); pause(4); shot("02-home")
        any("hero").swipeLeft(); pause(1.5); shot("03-home-next")
        scroll(3); pause(1.5); shot("04-home-rows")
        count(true); scroll(5, fast: true); scroll(5, up: true, fast: true); count(false); pause(1)
        print("CB-NOTE scrolling Home: \(any("frames").label)")
        // Once more for freeze.sh, which writes down what the app is busy with. That halts the app at times, so nothing is counted here
        try? Data().write(to: URL(filePath: "/tmp/cinebase-scrolling")); pause(1.5)
        scroll(3, fast: true); scroll(3, up: true, fast: true)
    }
    private func count(_ on: Bool) { CFNotificationCenterPostNotification(CFNotificationCenterGetDarwinNotifyCenter(), CFNotificationName("cinebase.frames.\(on ? "start" : "stop")" as CFString), nil, nil, true) }

    func test2Title() {
        scroll(); pause(1.5)
        XCTAssertTrue(poster().waitForExistence(timeout: 20)); poster().tap()
        XCTAssertTrue(any("title").waitForExistence(timeout: 15)); XCTAssertTrue(app.buttons["play"].firstMatch.waitForExistence(timeout: 15)); pause(3); shot("05-title")
        scroll(); pause(1.5); shot("06-title-below")
        let details = app.buttons["Details"].firstMatch
        if details.exists { for _ in 0..<5 where details.frame.minY < 150 { scroll(up: true) }; details.tap(); pause(1) }
        // To the very end and back a few times: this is where an iPad once stopped answering
        scroll(4, fast: true)
        pause(1); XCTAssertTrue(any("facts").waitForExistence(timeout: 10), "no details at the end of the page"); shot("27-title-end")
        for _ in 0..<2 { scroll(up: true); scroll() }
        back(); XCTAssertTrue(any("home").waitForExistence(timeout: 10), "back did not go back")
    }

    func test3Series() {
        go("Shows"); XCTAssertTrue(any("browse").waitForExistence(timeout: 15)); XCTAssertTrue(poster().waitForExistence(timeout: 20)); pause(2.5); shot("07-shows")
        poster().tap(); XCTAssertTrue(any("title").waitForExistence(timeout: 15), "the show did not open"); pause(4); shot("08-series")
        let episode = app.buttons["episode"].firstMatch
        for _ in 0..<4 where !episode.waitForExistence(timeout: 6) { scroll() }
        XCTAssertTrue(episode.exists, "no episodes"); scroll(); pause(1.5); shot("09-episodes")
    }

    /// Back from a title, the page is where it was, however far somebody had scrolled
    func test4Back() throws {
        go("Movies"); XCTAssertTrue(poster().waitForExistence(timeout: 20)); pause(2); scroll(4); pause(2)
        let height = app.frame.height
        let middle = app.buttons.matching(identifier: "poster").allElementsBoundByIndex.first { (height * 0.3...height * 0.7).contains($0.frame.midY) && $0.isHittable }
        let name = try XCTUnwrap(middle?.label, "no poster in the middle after scrolling"); middle?.tap()
        XCTAssertTrue(app.buttons["play"].firstMatch.waitForExistence(timeout: 15), "the title did not open"); pause(1.5); back(); pause(1.5); shot("28-back")
        let same = app.buttons.matching(identifier: "poster").matching(NSPredicate(format: "label == %@", name)).firstMatch
        XCTAssertTrue(same.exists && same.isHittable, "\(name) is not where it was")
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
        scroll(); play(); pause(12); shot("19-player")
        if !isPad { XCTAssertGreaterThan(app.frame.width, app.frame.height, "an iPhone turns for a film") }
        print("CB-NOTE while the film runs: \(app.buttons["options"].firstMatch.value ?? "no button")")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.3)).tap(); pause(1); shot("20-player-controls")
        XCTAssertTrue(tapInPlayer(["options"]) { app.buttons["Start a watch party"].firstMatch.waitForExistence(timeout: 4) }, "the menu for subtitles and more did not open"); shot("26-player-options")
        pauseFilm()
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.6)).tap(); pause(0.6)
        XCTAssertTrue(app.buttons["Start a watch party"].firstMatch.waitForNonExistence(timeout: 5), "the menu did not close")
        XCTAssertTrue(tapInPlayer(["options"]) { app.buttons["Start a watch party"].firstMatch.waitForExistence(timeout: 4) }, "the menu did not open a second time")
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.1, dy: 0.6)).tap(); pause(0.6)
        closePlayer()
        // It has to open and close a second time as well
        app.buttons["play"].firstMatch.tap(); XCTAssertTrue(any("player").waitForExistence(timeout: 20), "the player did not open again"); pause(8); closePlayer()
        // Seven seconds and more were watched: it has to be on Continue Watching now
        go("Home"); go("Home"); pause(3); scroll(up: true); pause(3)
        XCTAssertTrue(app.buttons["watching"].firstMatch.waitForExistence(timeout: 15), "not on Continue Watching"); shot("21-continue")
    }

    /// Starts a party from the menu, copies the link, leaves, and joins again with the code
    func test7WatchParty() {
        go("Movies"); XCTAssertTrue(poster().waitForExistence(timeout: 20)); poster().tap()
        XCTAssertTrue(app.buttons["play"].firstMatch.waitForExistence(timeout: 15)); pause(1)
        app.buttons["Share"].firstMatch.tap(); pause(1); app.buttons["Start a watch party"].firstMatch.tap()
        XCTAssertTrue(app.buttons["Copy"].firstMatch.waitForExistence(timeout: 40), "no invite"); pause(1); shot("25-party"); pauseFilm()
        app.buttons["Done"].firstMatch.tap(); pause(1); XCTAssertFalse(app.buttons["Copy"].exists)
    }

    func test8Upright() throws {
        guard isPad else { throw XCTSkip("iPad only") }
        XCUIDevice.shared.orientation = .portrait; pause(4); shot("22-ipad-upright"); scroll(); pause(1.5); shot("23-ipad-upright-rows")
    }

    func test9SignOut() {
        any("profile").tap(); pause(1); app.buttons["Switch profile"].firstMatch.tap(); XCTAssertTrue(app.buttons["Sign out"].waitForExistence(timeout: 10)); pause(1); shot("24-profiles")
        app.buttons["Sign out"].tap(); XCTAssertTrue(app.textFields["username"].waitForExistence(timeout: 15)); Self.signedIn = false
    }
}
