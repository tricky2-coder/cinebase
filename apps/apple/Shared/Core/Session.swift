import SwiftUI

/// Who is watching, and what they saved. One object for the whole app.
@MainActor @Observable
final class Session {
    enum Stage: Equatable { case starting, signedOut, choosing, ready }

    private(set) var stage = Stage.starting
    private(set) var user: User?
    private(set) var profiles: [Profile] = []
    private(set) var active: Profile?
    private(set) var saved: Set<String> = []
    var unread = 0
    private(set) var christmas = false
    /// Changes whenever Continue Watching or My List did, so that Home knows it has to ask again
    private(set) var changes = 0
    /// A short message at the bottom of the screen
    var toast: Toast?

    struct Toast: Equatable, Identifiable {
        let id = UUID()
        let text: String
        var undo: (@MainActor () -> Void)?
        static func == (a: Toast, b: Toast) -> Bool { a.id == b.id }
    }

    private let api = API.shared
    private let store = UserDefaults.standard

    // MARK: Starting

    func start() async {
        if ProcessInfo.processInfo.arguments.contains("-signOut") { await api.forget(); store.removeObject(forKey: "profile"); Shelf.clear() }
        guard await api.isSignedIn else { stage = .signedOut; return }
        // Somebody was here before: open right away, and check with the server meanwhile
        if store.integer(forKey: "profile") != 0 { stage = .ready }
        await refresh()
    }

    func refresh() async {
        do {
            let b: Bootstrap = try await api.get("me/bootstrap", fresh: true)
            user = b.user; profiles = b.profiles; active = b.active; saved = Set(b.saved); unread = b.unread; christmas = b.christmas
            store.set(b.active?.id ?? 0, forKey: "profile")
            stage = b.active == nil ? .choosing : .ready
        } catch let e as APIError where e.kind == .signedOut {
            leave()
        } catch {
            if stage == .starting { stage = store.integer(forKey: "profile") != 0 ? .ready : .choosing }
            if stage == .choosing, profiles.isEmpty { problem = error.localizedDescription }
        }
    }
    /// Why the profiles are not there
    var problem: String?

    // MARK: Signing in and out

    func signIn(username: String, password: String) async throws {
        let s: SignIn = try await api.call("POST", "auth/login", body: [
            "username": .text(username), "password": .text(password), "device_name": .text(Session.device), "platform": .text(Session.platform)
        ], signed: false)
        await enter(s)
    }

    func enter(_ s: SignIn) async {
        await api.take(s)
        api.dropCache(); Shelf.clear(); Ahead.shared.forget()
        store.removeObject(forKey: "profile")
        problem = nil
        await refresh()
        if profiles.count == 1, let only = profiles.first, active == nil, !only.hasPin { try? await choose(only) }
    }

    func signOut() async {
        await api.signOut()
        leave()
    }

    private func leave() {
        store.removeObject(forKey: "profile")
        Shelf.clear(); Ahead.shared.forget()
        Task { await api.forget() }
        user = nil; profiles = []; active = nil; saved = []; unread = 0
        stage = .signedOut
    }

    // MARK: Profiles

    /// Going from Kids to a grown-up profile needs that profile's PIN; the server decides
    func choose(_ p: Profile, pin: String? = nil) async throws {
        let s: SignIn = try await api.ask("POST", "profiles/\(p.id)/switch", ["pin": JSON(pin)])
        await api.take(s)
        api.dropCache(); Shelf.clear(); Ahead.shared.forget()
        active = p
        saved = []
        await refresh()
        changes += 1
    }
    func askWhoIsWatching() { stage = .choosing }
    func backFromChoosing() { if active != nil { stage = .ready } }

    // MARK: My List

    func isSaved(_ c: Card) -> Bool { saved.contains(c.href) }

    func toggleSaved(_ c: Card) {
        let had = saved.contains(c.href)
        // Shown at once, taken back if the server says no
        if had { saved.remove(c.href) } else { saved.insert(c.href) }
        Task {
            do {
                if had { try await api.send("DELETE", "watchlist/\(c.mediaType.rawValue)/\(c.mediaID)") } else { try await api.send("POST", "watchlist", c.saveBody) }
                changes += 1
                toast = Toast(text: had ? "Removed from My List" : "Added to My List")
            } catch {
                if had { saved.insert(c.href) } else { saved.remove(c.href) }
                toast = Toast(text: error.localizedDescription)
            }
        }
    }

    // MARK: Continue Watching

    func forgetWatching(_ href: String?) async -> Bool {
        do {
            let r: Removed = try await api.ask("DELETE", "history", query: href.map { ["href": $0] } ?? ["all": "1"])
            changes += 1
            let back = r.removed
            var message = Toast(text: href == nil ? "Continue Watching is empty now" : "Removed from Continue Watching")
            if !back.isEmpty { message.undo = { [weak self] in self?.putBack(back) } }
            toast = message
            return true
        } catch {
            toast = Toast(text: error.localizedDescription)
            return false
        }
    }
    private func putBack(_ items: [JSON]) {
        Task {
            do { try await api.send("POST", "history/restore", ["items": .list(items)]); changes += 1; toast = Toast(text: "It’s back") }
            catch { toast = Toast(text: error.localizedDescription) }
        }
    }
    func watched() { changes += 1 }

    // MARK: Christmas

    func setChristmas(_ on: Bool) async {
        let before = christmas
        christmas = on
        do { try await api.send("POST", "admin/christmas", ["enabled": .bool(on)]) }
        catch { christmas = before; toast = Toast(text: error.localizedDescription) }
    }

    #if os(tvOS)
    static let device = "Apple TV", platform = "tvos"
    #else
    static var device: String { UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone" }
    static let platform = "ios"
    #endif
}

/// What every page that loads something goes through
enum Loading<T> {
    case loading, ready(T), failed(String)
    var value: T? { if case .ready(let v) = self { v } else { nil } }
}

@MainActor @Observable
final class Loader<T: Decodable & Sendable> {
    private(set) var state = Loading<T>.loading
    @ObservationIgnored private var asked = false
    private let path: String, query: [String: String]
    init(_ path: String, _ query: [String: String] = [:]) { self.path = path; self.query = query }

    var value: T? { state.value }

    func load(again: Bool = false, fresh: Bool = false) async {
        guard again || !asked else { return }
        asked = true
        if state.value == nil { state = .loading }
        do { state = .ready(try await API.shared.get(path, query, fresh: fresh)) }
        catch is CancellationError { asked = false }
        catch { if state.value == nil { state = .failed(error.localizedDescription) } }
    }
    func change(_ edit: (inout T) -> Void) { if var v = state.value { edit(&v); state = .ready(v) } }
}

/// A grid that goes on as you scroll
@MainActor @Observable
final class Grid {
    private(set) var items: [Card] = []
    private(set) var title: String?
    private(set) var total: Int?
    private(set) var problem: String?
    private(set) var isLoading = false
    private(set) var isDone = false
    @ObservationIgnored private var page = 0
    @ObservationIgnored private var seen = Set<String>()
    @ObservationIgnored private var run = 0
    @ObservationIgnored private var path = ""
    @ObservationIgnored private var query: [String: String] = [:]
    /// Whether what is on screen belongs to the path and the filters above
    @ObservationIgnored private var isCurrent = false
    var extra: Page?

    /// A page also asks for this when somebody comes back to it from a title. It then keeps what it has: starting over would
    /// lose the place they had scrolled to, and leave the screen empty when the first page is shorter than that.
    func start(_ path: String, _ query: [String: String], again: Bool = false) async {
        if !again, isCurrent, path == self.path, query == self.query { return }
        run += 1; isCurrent = false
        self.path = path; self.query = query
        page = 0; seen = []; isDone = false; isLoading = false; problem = nil
        await more(replacing: true)
    }

    /// Called by the last cards: the next page is there before the end is
    func reached(_ card: Card) async {
        guard let i = items.lastIndex(where: { $0.href == card.href }), i >= items.count - 12 else { return }
        await more()
    }

    func more(replacing: Bool = false) async {
        guard !isLoading, !isDone else { return }
        isLoading = true
        let mine = run
        var isFirst = replacing
        do {
            // A page can have nothing but titles that are here already. No new card would then ask for the next one, so look further
            for turn in 1...5 {
                var q = query; q["page"] = String(page + 1)
                let p: Page = try await API.shared.get(path, q)
                guard mine == run else { return }
                let new = p.items.filter { seen.insert($0.href).inserted }
                items = isFirst ? new : items + new
                if isFirst { extra = p; isFirst = false }
                title = p.title; total = p.total; page = p.page
                isDone = p.page >= p.pages || p.items.isEmpty || (new.isEmpty && turn == 5)
                problem = nil; isCurrent = true
                if !new.isEmpty || isDone { break }
            }
        } catch is CancellationError {
            guard mine == run else { return }
        } catch {
            guard mine == run else { return }
            problem = error.localizedDescription
            if replacing { items = [] }
        }
        isLoading = false
    }
}

/// Settings of this device
@MainActor @Observable
final class Preferences {
    enum Player: String, CaseIterable, Identifiable {
        case automatic, app, web
        var id: String { rawValue }
        var name: String { switch self { case .automatic: "Automatic"; case .app: "App player only"; case .web: "Web player first" } }
    }
    private let store = UserDefaults.standard
    var theme: Theme { didSet { store.set(theme.rawValue, forKey: "theme") } }
    var calm: Bool { didSet { store.set(calm, forKey: "calm") } }
    var autoNext: Bool { didSet { store.set(autoNext, forKey: "autoNext") } }
    var skipIntros: Bool { didSet { store.set(skipIntros, forKey: "skipIntros") } }
    var festive: Bool { didSet { store.set(festive, forKey: "festive") } }
    var dub: Bool { didSet { store.set(dub, forKey: "dub") } }
    var player: Player { didSet { store.set(player.rawValue, forKey: "player") } }

    init() {
        store.register(defaults: ["autoNext": true, "festive": true])
        theme = Theme(rawValue: store.string(forKey: "theme") ?? "") ?? .midnight
        calm = store.bool(forKey: "calm"); autoNext = store.bool(forKey: "autoNext"); skipIntros = store.bool(forKey: "skipIntros")
        festive = store.bool(forKey: "festive"); dub = store.bool(forKey: "dub")
        player = Player(rawValue: store.string(forKey: "player") ?? "") ?? .automatic
    }
}
