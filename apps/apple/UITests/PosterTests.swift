import XCTest

/// What posters can do. Drawing them is made cheaper now and then, and this notices when something got lost on the way.
/// Needs the same CineBase as ScreenTests. It finds its rows by looking, so it does not matter what somebody has watched before.
@MainActor
final class PosterTests: XCTestCase {
    private struct Seen { let type: XCUIElement.ElementType, id: String, name: String, frame: CGRect }
    private var app: XCUIApplication!
    private var page = CGRect.zero
    private var refused = false
    private let env = ProcessInfo.processInfo.environment
    private static var signedIn = false
    private var isPad: Bool { UIDevice.current.userInterfaceIdiom == .pad }
    private let add = "Add to My List", remove = "Remove from My List", party = "Start a watch party"

    override func setUp() async throws {
        continueAfterFailure = false
        guard let server = env["CB_SERVER"] else { throw XCTSkip("Needs CB_SERVER, CB_USER and CB_PASSWORD") }
        if !isPad, name.contains("OnIPad") { throw XCTSkip("iPad only") }
        if isPad { XCUIDevice.shared.orientation = .landscapeLeft }
        app = XCUIApplication()
        app.launchEnvironment["CINEBASE_SERVER"] = server
        app.launchArguments = Self.signedIn ? [] : ["-signOut"]
        app.launch()
        if !Self.signedIn { signIn(); Self.signedIn = true }
        // The artwork comes together with the rows below it
        XCTAssertTrue(until(40) { app.descendants(matching: .any)["hero"].firstMatch.exists }, "Home did not open")
        fillScreen(); page = app.frame
    }
    private func signIn() {
        let name = app.textFields["username"], password = app.secureTextFields["password"]
        XCTAssertTrue(name.waitForExistence(timeout: 30), "no sign-in screen")
        name.tap(); name.typeText(env["CB_USER"] ?? "")
        password.tap(); password.typeText(env["CB_PASSWORD"] ?? "")
        app.buttons["signin"].tap()
        // The bar with the saved passwords comes up at that moment, and sometimes it takes the tap
        pause(2); let again = app.buttons["signin"]; if again.exists, again.isEnabled, again.isHittable { again.tap() }
        // iOS 26 offers to save the password, on top of everything else. On iOS 27 it never did so far; look() says no if it comes late
        let no = app.buttons["Not Now"].firstMatch
        let patience = if #available(iOS 27, *) { 2.0 } else { 12.0 }
        if no.waitForExistence(timeout: patience), no.isHittable { no.tap() }
    }
    /// iPadOS keeps an app as small as somebody left it
    private func fillScreen() {
        guard isPad else { return }
        let screen = XCUIApplication(bundleIdentifier: "com.apple.springboard").frame.size, now = app.frame.size
        guard min(now.width, now.height) < min(screen.width, screen.height) - 1 else { return }
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.22, dy: 0.03)).doubleTap(); pause(1.5)
    }

    // MARK: Looking

    /// Everything on the screen at once: quicker than a question for each poster, and all places are from the same moment.
    /// Without the big artwork of Home, which moves by itself and has buttons with the same names as the menu.
    private func look() -> [Seen] {
        var all: [Seen] = []
        func walk(_ s: any XCUIElementSnapshot) {
            guard s.identifier != "hero" else { return }
            all.append(Seen(type: s.elementType, id: s.identifier, name: s.label, frame: s.frame)); s.children.forEach(walk)
        }
        if let s = try? app.snapshot() { walk(s) }
        if !refused, let no = all.first(where: { $0.type == .button && $0.name == "Not Now" }) { refused = true; at(no).tap(); pause(1); return look() }
        return all
    }
    /// The same, once nothing moves any more
    private func still() -> [Seen] {
        var last = look()
        for _ in 0..<15 { pause(0.15); let now = look(); if !now.isEmpty, now.map(\.frame) == last.map(\.frame) { return now }; last = now }
        return last
    }
    private func pause(_ s: Double) { RunLoop.current.run(until: .now + s) }
    private func until(_ s: Double, _ done: () -> Bool) -> Bool {
        let end = Date.now + s
        repeat { if done() { return true }; pause(0.2) } while Date.now < end
        return false
    }
    private func posters(_ all: [Seen]) -> [Seen] { all.filter { $0.type == .button && $0.id == "poster" && $0.frame.width > 1 } }
    private func row(of p: Seen, in all: [Seen]) -> [Seen] { posters(all).filter { abs($0.frame.midY - p.frame.midY) < 3 }.sorted { $0.frame.minX < $1.frame.minX } }
    private func isRanked(_ p: Seen) -> Bool { p.name.hasPrefix("Number ") }
    private func isWhole(_ p: Seen) -> Bool { p.frame.minX >= page.minX && p.frame.maxX <= page.maxX }
    private func title(_ p: Seen) -> String { p.name.replacing(#/^Number \d+, /#, with: "") }
    /// The first poster of the row nearest to the middle, out of those that go on past the edge
    private func longRow(_ all: [Seen]) -> Seen? {
        posters(all).filter { !isRanked($0) && (row(of: $0, in: all).last?.frame.maxX ?? 0) >= page.maxX - 1 }
            .min { (abs($0.frame.midY - page.midY).rounded(), $0.frame.minX) < (abs($1.frame.midY - page.midY).rounded(), $1.frame.minX) }
    }

    // MARK: Doing

    private func at(_ x: CGFloat, _ y: CGFloat) -> XCUICoordinate { app.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: x - page.minX, dy: y - page.minY)) }
    private func at(_ s: Seen) -> XCUICoordinate { at(s.frame.midX, s.frame.midY) }
    /// The finger rests before it lifts, so that the page stops where the finger does. With `glide` it goes on, as after a flick
    private func drag(_ x: CGFloat = 0, _ y: CGFloat = 0, height: CGFloat? = nil, glide: Bool = false) {
        let h = height ?? page.midY
        at(page.midX - x / 2, h - y / 2).press(forDuration: 0.01, thenDragTo: at(page.midX + x / 2, h + y / 2), withVelocity: .default, thenHoldForDuration: glide ? 0 : 0.2)
    }
    /// Scrolls until it is well inside the page, away from the bars. First down, then up again, in case it was passed while the page still loaded
    private func bring(_ what: String, _ pick: ([Seen]) -> Seen?) throws -> Seen {
        let most = page.height * 0.4
        for turn in 0..<16 {
            let found = pick(still()), off = found.map { $0.frame.midY - page.midY } ?? (turn < 7 ? most : -most)
            if let found, abs(off) < page.height * 0.22 { return found }
            drag(0, -min(max(off, -most), most))
        }
        return try XCTUnwrap(nil, "\(what) did not turn up on the page")
    }
    private func go(_ section: String, until opened: ([Seen]) -> Bool) {
        XCTAssertTrue(until(12) {
            for group in [app.tabBars.buttons, app.buttons, app.cells, app.staticTexts] { let b = group[section].firstMatch; if b.exists, b.isHittable { b.tap(); return true } }
            return false
        }, "no \(section) in the menu")
        XCTAssertTrue(until(25) { opened(look()) }, "\(section) did not open")
    }
    /// The filters come later than the posters, and push them down
    private func goToMovies() { go("Movies") { all in all.contains { $0.id == "filter-genre" } && !posters(all).isEmpty } }
    private func open(_ p: Seen) {
        at(p).tap()
        XCTAssertTrue(until(15) { let all = look(); return all.contains { $0.id == "play" } && all.contains { $0.name == title(p) && $0.id != "poster" } }, "a tap on the poster “\(p.name)” did not open the page of \(title(p))")
    }
    private func goBack(to p: Seen) {
        // The page builds its lower half after it has grown out of the poster
        _ = still()
        if let b = ["BackButton", "Back"].map({ app.buttons[$0].firstMatch }).first(where: { $0.exists && $0.isHittable }) { b.tap() }
        else { at(page.minX + 2, page.midY).press(forDuration: 0.05, thenDragTo: at(page.minX + page.width * 0.75, page.midY)) }
        var same: [Seen] = []
        XCTAssertTrue(until(10) {
            let all = look(); same = posters(all).filter { $0.name == p.name }
            return !all.contains { $0.id == "play" } && same.contains { abs($0.frame.minX - p.frame.minX) <= 4 && abs($0.frame.minY - p.frame.minY) <= 4 }
        }, "after going back, the poster “\(p.name)” is not where it was: before \(p.frame), now \(same.map(\.frame))")
    }

    /// Press and hold. Gives back what is on the screen with the menu, after checking that the menu is complete
    private func menu(of p: Seen) -> [Seen] {
        at(p).press(forDuration: 1)
        var missing: [String] = []
        XCTAssertTrue(until(6) {
            let names = Set(look().map(\.name))
            missing = ["Play", "Add to a list…", party, "Share"].filter { !names.contains($0) } + (names.contains(add) || names.contains(remove) ? [] : [add])
            return missing.isEmpty
        }, "press and hold on “\(p.name)”: the menu did not open, or it lacks \(missing)")
        return still()
    }
    private func has(_ entry: String, _ menu: [Seen]) -> Bool { menu.contains { $0.name == entry } }
    private func choose(_ entry: String, _ menu: [Seen]) throws {
        at(try XCTUnwrap(menu.first { $0.name == entry }, "no “\(entry)” in the menu")).tap(); waitUntilClosed()
    }
    private func dismiss(_ menu: [Seen]) throws {
        let m = try XCTUnwrap(menu.first { $0.name == party }, "the menu closed by itself").frame
        // Beside the menu, on the side with more room
        at(m.midX < page.midX ? page.maxX - 24 : page.minX + 24, m.midY).tap(); waitUntilClosed()
    }
    private func waitUntilClosed() { XCTAssertTrue(until(6) { let all = look(); return !all.isEmpty && !has(party, all) }, "the menu did not close") }

    // MARK: Tests

    /// In a grid, because on Home a row "My List" would come and go and move everything below it
    func test1MenuAndMyList() throws {
        goToMovies()
        let p = try bring("a poster") { posters($0).min { hypot($0.frame.midX - page.midX, $0.frame.midY - page.midY) < hypot($1.frame.midX - page.midX, $1.frame.midY - page.midY) } }
        var m = menu(of: p)
        // Left behind by a run that was stopped halfway
        if has(remove, m) { try choose(remove, m); m = menu(of: p) }
        try choose(add, m); m = menu(of: p)
        XCTAssertTrue(has(remove, m) && !has(add, m), "“\(p.name)” was added to My List, but its menu does not offer to remove it")
        try choose(remove, m); m = menu(of: p)
        XCTAssertTrue(has(add, m) && !has(remove, m), "“\(p.name)” was removed from My List, but its menu does not offer to add it")
        try dismiss(m)
    }

    func test2TapAfterTheMenu() throws {
        let p = try bring("the Top 10") { posters($0).first(where: isRanked) }
        try dismiss(menu(of: p)); open(p)
    }

    func test3SwipedRow() throws {
        let first = try bring("a long row", longRow)
        drag(-page.width * 0.5, height: first.frame.midY, glide: true)
        let now = row(of: first, in: still()).filter(isWhole)
        XCTAssertNotEqual(now.first?.name, first.name, "the row did not move when it was swiped")
        let p = try XCTUnwrap(now.min { abs($0.frame.midX - page.midX) < abs($1.frame.midX - page.midX) }, "no posters in the row after swiping it")
        open(p); goBack(to: p)
    }

    /// Today's number one is also in one of the rows below. The page has to grow out of the poster that was tapped, so both have their own place
    func test4SameTitleInTwoRows() throws {
        let ranked = try bring("number one of the Top 10") { posters($0).first { $0.name.hasPrefix("Number 1, ") } }
        open(ranked); goBack(to: ranked)
        let plain = try bring("\(title(ranked)) in a second row") { posters($0).first { $0.name == title(ranked) && isWhole($0) } }
        open(plain); goBack(to: plain)
    }

    func test5RowStopsAtACard() throws {
        // A cover that is not quite 2:3 is cropped, but says it is as wide as before. So not the first row that comes along
        func untouched(_ all: [Seen], besides p: Seen) -> CGFloat? {
            posters(all).filter { !isRanked($0) && abs($0.frame.midY - p.frame.midY) > 50 }.compactMap { row(of: $0, in: all).first?.frame.minX }.max()
        }
        let first = try bring("a long row with another one next to it") { all in longRow(all).flatMap { untouched(all, besides: $0) == nil ? nil : $0 } }
        let all = still(), cards = row(of: first, in: all), margin = try XCTUnwrap(untouched(all, besides: first), "no second row to compare with")
        XCTAssertGreaterThan(cards.count, 2, "too few posters in the row")
        // Not a whole number of cards, so that the row has to do the rest by itself
        let way = (cards[1].frame.minX - cards[0].frame.minX) * 1.4 + 10
        var edge = first
        for glide in [false, true] {
            drag(-way, height: first.frame.midY, glide: glide)
            let now = try XCTUnwrap(row(of: first, in: still()).first(where: isWhole), "no posters in the row after swiping it")
            XCTAssertNotEqual(now.name, edge.name, "the row did not move when it was swiped")
            XCTAssertEqual(now.frame.minX, margin, accuracy: 2, "the row stopped in the middle of a card: “\(now.name)” does not start where untouched rows start")
            edge = now
        }
    }

    func test6NamesForVoiceOver() throws {
        func check(_ place: String) {
            var all: [Seen] = []
            XCTAssertTrue(until(10) { all = still(); return !posters(all).isEmpty }, "no posters \(place)")
            XCTAssertEqual(posters(all).filter { $0.name.trimmingCharacters(in: .whitespaces).isEmpty }.count, 0, "posters without a name for VoiceOver \(place)")
        }
        goToMovies(); check("on Movies")
        go("Home") { $0.contains { $0.id == "home" } }
        let head = try bring("the Top 10") { $0.first { $0.name == "Top 10 Today" } }, all = still()
        let top = try XCTUnwrap(posters(all).filter { $0.frame.minY > head.frame.minY }.min { $0.frame.minY < $1.frame.minY }, "no posters below “Top 10 Today”")
        for (i, p) in row(of: top, in: all).enumerated() {
            XCTAssertTrue(p.name.hasPrefix("Number \(i + 1), ") && !title(p).isEmpty, "VoiceOver reads number \(i + 1) of the Top 10 as “\(p.name)”")
        }
        check("at the Top 10")
        for _ in 0..<2 { drag(0, -page.height * 0.4); check("further down on Home") }
    }

    func test7PointerOnIPad() throws {
        guard XCUIDevice.shared.supportsPointerInteraction else { throw XCTSkip("no pointer here") }
        let p = try bring("a long row", longRow)
        at(p).hover(); open(p)
    }
}
