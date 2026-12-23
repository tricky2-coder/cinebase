import SwiftUI

@main
struct CineBaseTVApp: App {
    @State private var session = Session()
    @State private var preferences = Preferences()
    @State private var nav = Navigator()
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(session).environment(preferences).environment(nav)
                .environment(\.theme, preferences.theme).environment(\.sizes, Sizes(width: 1920))
                .tint(preferences.theme.accent).preferredColorScheme(.dark)
                .onOpenURL { nav.open(link: $0) }
        }
        .onChange(of: phase) { old, new in if new == .active, old == .background, session.stage == .ready { Task { await session.refresh() } } }
    }
}

@MainActor @Observable
final class Navigator {
    enum Section: Hashable { case home, movies, shows, anime, search, you }
    var section: Section = .home
    var paths: [Section: [Route]] = [:]
    var playing: PlayRequest?
    /// An invite waits here until somebody is signed in
    var invite: String?
    func open(link: URL) { if let c = Party.code(in: link.absoluteString) { invite = c } else if let r = Route(link: link) { open(r) } }
    func acceptInvite(_ session: Session) {
        guard session.stage == .ready, let c = invite else { return }
        invite = nil
        Task { do { playing = try await Party.request(c) } catch { session.toast = .init(text: error.localizedDescription) } }
    }
    func open(_ r: Route) { paths[section, default: []].append(r) }
    func play(_ card: Card) { playing = PlayRequest(href: card.href) }
    func play(_ w: Watching) { playing = PlayRequest(href: w.card.href, season: w.season, episode: w.episode, position: w.fraction >= 0.9 ? nil : w.position) }
    func reset() { paths = [:]; section = .home; playing = nil }
}

struct RootView: View {
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    @Environment(\.theme) private var theme

    var body: some View {
        @Bindable var nav = nav
        ZStack {
            theme.background.ignoresSafeArea()
            switch session.stage {
            case .starting: Logo(size: 110)
            case .signedOut: SignInView()
            case .choosing: ProfilesView()
            case .ready: MainTabs().id(session.active?.id ?? 0)
            }
        }
        .animation(.easeInOut(duration: 0.25), value: session.stage)
        .overlay(alignment: .bottom) { ToastView() }
        .fullScreenCover(item: $nav.playing) { PlayerScreen(request: $0) }
        .task { await session.start() }
        .onChange(of: "\(nav.invite ?? "")|\(session.stage == .ready)", initial: true) { nav.acceptInvite(session) }
        .onChange(of: session.stage) { _, new in if new != .ready { nav.reset() } }
    }
}

struct MainTabs: View {
    @Environment(Navigator.self) private var nav
    @Environment(Session.self) private var session

    var body: some View {
        @Bindable var nav = nav
        TabView(selection: $nav.section) {
            Tab("Home", systemImage: "house", value: Navigator.Section.home) { Pages(.home) { HomeView() } }
            Tab("Movies", systemImage: "film", value: Navigator.Section.movies) { Pages(.movies) { BrowseView(kind: .movie) } }
            Tab("Shows", systemImage: "tv", value: Navigator.Section.shows) { Pages(.shows) { BrowseView(kind: .tv) } }
            Tab("Anime", systemImage: "sparkles.tv", value: Navigator.Section.anime) { Pages(.anime) { AnimeView() } }
            Tab(value: Navigator.Section.search, role: .search) { Pages(.search) { SearchView() } }
            Tab(session.active?.name ?? "You", systemImage: "person.crop.circle", value: Navigator.Section.you) { Pages(.you) { YouView() } }
        }
    }
}

struct Pages<Root: View>: View {
    let section: Navigator.Section
    let root: Root
    @Environment(Navigator.self) private var nav
    init(_ section: Navigator.Section, @ViewBuilder root: () -> Root) { self.section = section; self.root = root() }

    var body: some View {
        NavigationStack(path: Binding(get: { nav.paths[section] ?? [] }, set: { nav.paths[section] = $0 })) {
            root.navigationDestination(for: Route.self) { route in
                switch route {
                case .title(let card, _): TitleView(card: card)
                case .person(let source, let id, _): PersonView(source: source, id: id)
                case .browse(let kind, let query, let title): BrowseView(kind: kind, query: query, name: title)
                case .lists: ListsView()
                case .list(let id, _): ListView(id: id)
                case .myList: MyListView()
                case .history, .notifications, .following: HistoryView()
                case .calendar, .schedule: CalendarView()
                }
            }
        }
    }
}

struct ToastView: View {
    @Environment(Session.self) private var session
    var body: some View {
        ZStack {
            if let t = session.toast {
                Text(t.text).font(.headline).padding(.horizontal, 36).padding(.vertical, 20).glass(Capsule()).padding(.bottom, 50).transition(.opacity)
                    .task(id: t.id) { try? await Task.sleep(for: .seconds(2.5)); if !Task.isCancelled, session.toast == t { session.toast = nil } }
            }
        }.animation(.easeOut(duration: 0.25), value: session.toast)
    }
}
