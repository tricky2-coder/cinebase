import SwiftUI

@main
struct CineBaseApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var delegate
    @State private var session = Session()
    @State private var preferences = Preferences()
    @State private var nav = Navigator()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(session).environment(preferences).environment(nav)
                .environment(\.theme, preferences.theme)
                .tint(preferences.theme.accent)
                .preferredColorScheme(.dark)
                .onOpenURL { nav.open(link: $0) }
        }
        .onChange(of: phase) { old, new in
            if new == .active, old == .background, session.stage == .ready { Task { await session.refresh() } }
        }
        // An iPad with a keyboard: hold Command to see them
        .commands {
            CommandGroup(replacing: .appSettings) { Button("Settings…") { nav.sheet = .settings }.keyboardShortcut(",").disabled(session.stage != .ready || nav.playing != nil) }
            CommandMenu("Go") {
                Group {
                    Button("Home") { nav.section = .home }.keyboardShortcut("1")
                    Button("Movies") { nav.section = .movies }.keyboardShortcut("2")
                    Button("Shows") { nav.section = .shows }.keyboardShortcut("3")
                    Button("Anime") { nav.section = .anime }.keyboardShortcut("4")
                    Button("Search") { nav.section = .search }.keyboardShortcut("f")
                    Button("Back") { _ = nav.paths[nav.section]?.popLast() }.keyboardShortcut("[")
                }.disabled(session.stage != .ready || nav.playing != nil || nav.sheet != nil)
            }
        }
    }
}

/// iPhones browse upright; the player may turn. iPads turn as they like.
final class AppDelegate: NSObject, UIApplicationDelegate {
    @MainActor static var isPlaying = false {
        didSet { if oldValue != isPlaying, UIDevice.current.userInterfaceIdiom == .phone { turn() } }
    }
    @MainActor private static var turning: Task<Void, Never>?
    /// While the player still slides in, the system asks the page behind it and refuses. So we ask until the player is in front
    @MainActor private static func turn() {
        turning?.cancel()
        turning = Task {
            for _ in 0..<10 {
                guard let scene = UIApplication.shared.connectedScenes.lazy.compactMap({ $0 as? UIWindowScene }).first, scene.effectiveGeometry.interfaceOrientation.isLandscape != isPlaying else { return }
                var top = scene.keyWindow?.rootViewController
                top?.setNeedsUpdateOfSupportedInterfaceOrientations()
                while let next = top?.presentedViewController { next.setNeedsUpdateOfSupportedInterfaceOrientations(); top = next }
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: isPlaying ? .landscape : .portrait)) { _ in }
                try? await Task.sleep(for: .milliseconds(250))
                if Task.isCancelled { return }
            }
        }
    }
    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        if UIDevice.current.userInterfaceIdiom == .pad { return .all }
        return Self.isPlaying ? .allButUpsideDown : .portrait
    }
}

/// Where the app is: the open section, the pages on top of it, the player
@MainActor @Observable
final class Navigator {
    enum Section: String, Hashable, CaseIterable { case home, movies, shows, anime, search, myList, lists, calendar }
    enum Sheet: Identifiable, Hashable {
        case settings, profiles, joinParty, addToList(Card)
        var id: Self { self }
    }
    var section: Section = .home {
        didSet { if section == oldValue { again += 1 } }
    }
    var paths: [Section: [Route]] = [:]
    var playing: PlayRequest?
    var sheet: Sheet?
    /// Tapping the section you are in goes back to its start
    private(set) var again = 0

    func open(_ r: Route) { sheet = nil; paths[section, default: []].append(r) }
    /// An invite waits here until somebody is signed in
    var invite: String?
    func open(link: URL) { if let c = Party.code(in: link.absoluteString) { invite = c } else if let r = Route(link: link) { open(r) } }
    func acceptInvite(_ session: Session) {
        guard session.stage == .ready, let c = invite else { return }
        invite = nil; sheet = nil
        Task {
            // The sheet the code was typed in has to be gone before the player can open
            async let gone: Void? = try? await Task.sleep(for: .milliseconds(600))
            do { let r = try await Party.request(c); _ = await gone; playing = r } catch { session.toast = .init(text: error.localizedDescription) }
        }
    }
    func open(href: String?) { if let href, let r = Route(href: href) { open(r) } }
    func play(_ card: Card) { playing = PlayRequest(href: card.href) }
    func play(_ w: Watching) { playing = PlayRequest(href: w.card.href, season: w.season, episode: w.episode, position: w.fraction >= 0.9 ? nil : w.position) }
    func reset() { paths = [:]; section = .home; sheet = nil; playing = nil }
}

struct RootView: View {
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    @Environment(Preferences.self) private var preferences
    @Environment(\.theme) private var theme

    var body: some View {
        @Bindable var nav = nav
        ZStack {
            theme.background.ignoresSafeArea()
            switch session.stage {
            case .starting: Logo(size: 54).transition(.opacity)
            case .signedOut: SignInView().transition(.opacity)
            case .choosing: ProfilesView().transition(.opacity)
            case .ready: MainTabs().id(session.active?.id ?? 0).transition(.opacity)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: session.stage)
        .overlay(alignment: .bottom) { ToastView() }
        #if DEBUG
        .overlay(alignment: .bottomTrailing) { FramesBadge().padding(.bottom, 110) }
        #endif
        .fullScreenCover(item: $nav.playing) { PlayerScreen(request: $0) }
        .sheet(item: $nav.sheet) { sheet in
            switch sheet {
            case .settings: SettingsView()
            case .profiles: ManageProfilesView()
            case .joinParty: JoinPartyView()
            case .addToList(let card): AddToListView(card: card)
            }
        }
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .task { await session.start() }
        .onChange(of: "\(nav.invite ?? "")|\(session.stage == .ready)", initial: true) { nav.acceptInvite(session) }
        .onChange(of: session.stage) { _, new in if new != .ready { nav.reset() } }
    }
}

/// iPhone: a bar at the bottom. iPad: a bar at the top that opens into a sidebar.
struct MainTabs: View {
    @Environment(Navigator.self) private var nav
    @Environment(\.horizontalSizeClass) private var width

    var body: some View {
        @Bindable var nav = nav
        TabView(selection: $nav.section) {
            Tab("Home", systemImage: "house.fill", value: Navigator.Section.home) { Pages(.home) { HomeView() } }
            Tab("Movies", systemImage: "film.fill", value: Navigator.Section.movies) { Pages(.movies) { BrowseView(kind: .movie) } }
            Tab("Shows", systemImage: "tv.fill", value: Navigator.Section.shows) { Pages(.shows) { BrowseView(kind: .tv) } }
            Tab("Anime", image: "StrawHat", value: Navigator.Section.anime) { Pages(.anime) { AnimeView() } }
            Tab(value: Navigator.Section.search, role: .search) { Pages(.search) { SearchView() } }
            if width == .regular {
                TabSection("Library") {
                    Tab("My List", systemImage: "plus.rectangle.on.rectangle", value: Navigator.Section.myList) { Pages(.myList) { MyListView() } }
                    Tab("Lists", systemImage: "square.stack.fill", value: Navigator.Section.lists) { Pages(.lists) { ListsView() } }
                    Tab("Calendar", systemImage: "calendar", value: Navigator.Section.calendar) { Pages(.calendar) { CalendarView() } }
                }
                .defaultVisibility(.hidden, for: .tabBar)
            }
        }
        .tabViewStyle(.sidebarAdaptable).defaultAdaptableTabBarPlacement(.tabBar)
        .minimizing()
        .onChange(of: nav.again) { nav.paths[nav.section] = [] }
        .onChange(of: width) { _, new in if new != .regular, [.myList, .lists, .calendar].contains(nav.section) { nav.section = .home } }
    }
}

extension View {
    /// The bar gets out of the way while scrolling, as in Apple's own apps
    @ViewBuilder func minimizing() -> some View {
        if #available(iOS 26, *) { tabBarMinimizeBehavior(.onScrollDown) } else { self }
    }
}

extension EnvironmentValues {
    @Entry var zoomSpace: Namespace.ID?
}

/// One section: its first page and everything opened from it
struct Pages<Root: View>: View {
    let section: Navigator.Section
    let root: Root
    @Environment(Navigator.self) private var nav
    @Environment(\.theme) private var theme
    @Namespace private var zoom
    @State private var width: CGFloat = 0

    init(_ section: Navigator.Section, @ViewBuilder root: () -> Root) { self.section = section; self.root = root() }

    var body: some View {
        NavigationStack(path: Binding(get: { nav.paths[section] ?? [] }, set: { nav.paths[section] = $0 })) {
            root.background(theme.background)
                .navigationDestination(for: Route.self) { PageView(route: $0).background(theme.background) }
        }
        .environment(\.zoomSpace, zoom)
        .environment(\.sizes, Sizes(width: width == 0 ? 390 : width))
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
    }
}

struct PageView: View {
    let route: Route
    @Environment(\.zoomSpace) private var space

    var body: some View {
        switch route {
        case .title(let card, let zoom):
            if let zoom, let space { TitleView(card: card).navigationTransition(.zoom(sourceID: zoom, in: space)) } else { TitleView(card: card) }
        case .person(let source, let id, let name): PersonView(source: source, id: id, name: name)
        case .browse(let kind, let query, let title): BrowseView(kind: kind, query: query, name: title)
        case .lists: ListsView()
        case .list(let id, let name): ListView(id: id, name: name)
        case .myList: MyListView()
        case .history: HistoryView()
        case .calendar: CalendarView()
        case .schedule: ScheduleView()
        case .notifications: NotificationsView()
        case .following: FollowingView()
        }
    }
}

struct ToastView: View {
    @Environment(Session.self) private var session
    var body: some View {
        ZStack {
            if let t = session.toast {
                HStack(spacing: 14) {
                    Text(t.text).font(.subheadline.weight(.medium))
                    if let undo = t.undo { Button("Undo") { undo(); if session.toast == t { session.toast = nil } }.font(.subheadline.weight(.bold)) }
                }
                .padding(.horizontal, 18).padding(.vertical, 12)
                .glass(Capsule())
                .padding(.bottom, 74).padding(.horizontal, 20)
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .task(id: t.id) {
                    AccessibilityNotification.Announcement(t.text).post()
                    try? await Task.sleep(for: .seconds(t.undo == nil ? 2.2 : 5))
                    if !Task.isCancelled, session.toast == t { session.toast = nil }
                }
            }
        }
        .animation(.snappy, value: session.toast)
    }
}
