import SwiftUI

struct PersonView: View {
    let source: String
    let id: String
    let name: String
    @State private var page: Loader<PersonPage>
    @State private var follow: FollowState?
    @State private var busy = false
    @State private var more = false
    @Environment(\.sizes) private var sizes
    @Environment(Session.self) private var session

    init(source: String, id: String, name: String) {
        self.source = source; self.id = id; self.name = name
        _page = State(initialValue: Loader("person/\(source)/\(id)"))
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 26) {
                if let p = page.value {
                    head(p.person)
                    PosterRow(key: "known", title: "Known for", items: p.knownFor)
                    if !p.films.isEmpty { VStack(alignment: .leading, spacing: 10) { RowHeader(title: "Films"); PosterGrid(items: p.films, place: "films", captions: true) } }
                    if !p.shows.isEmpty { VStack(alignment: .leading, spacing: 10) { RowHeader(title: "Shows"); PosterGrid(items: p.shows, place: "shows", captions: true) } }
                } else if case .failed(let why) = page.state {
                    EmptyState(icon: "person.slash", title: "This page didn’t load", text: why, button: "Try again") { Task { await page.load(again: true) } }
                } else { ProgressView().controlSize(.large).frame(maxWidth: .infinity, minHeight: 320) }
            }.padding(.bottom, 40)
        }
        .scrollIndicators(.hidden).toolbarTitleDisplayMode(.inline)
        .task {
            async let a: Void = page.load()
            async let b: FollowState? = try? await API.shared.get("people/follow/\(source)/\(id)", fresh: true)
            follow = await b
            await a
        }
        .accessibilityIdentifier("person")
    }

    private func head(_ p: PersonPage.Info) -> some View {
        let w: CGFloat = sizes.isWide ? 200 : 120
        let layout = AnyLayout(HStackLayout(alignment: .top, spacing: sizes.isWide ? 28 : 16))
        return VStack(alignment: .leading, spacing: 16) {
            layout {
                Picture(url: p.photo, width: w, height: w * 1.35, alignment: .top).clipShape(.rect(cornerRadius: 16))
                VStack(alignment: .leading, spacing: 8) {
                    Text(p.name).font(sizes.isWide ? .largeTitle.weight(.bold) : .title2.weight(.bold))
                    if let d = p.department { Text(d).font(.subheadline).foregroundStyle(Color.muted) }
                    if let b = p.birthday { Text("Born \(Words.day(b) ?? b)\(p.age.map { p.deathday == nil ? " (\($0))" : "" } ?? "")").font(.footnote).foregroundStyle(Color.dim) }
                    if let d = p.deathday { Text("Died \(Words.day(d) ?? d)").font(.footnote).foregroundStyle(Color.dim) }
                    if let b = p.birthplace { Text(b).font(.footnote).foregroundStyle(Color.dim) }
                    if sizes.isWide { buttons.padding(.top, 6) }
                }
                Spacer(minLength: 0)
            }
            if !sizes.isWide { buttons }
            if let b = p.biography, !b.isEmpty {
                Text(b).font(.callout).foregroundStyle(.white.opacity(0.8)).lineLimit(more ? nil : 5).onTapGesture { withAnimation(.snappy) { more.toggle() } }.frame(maxWidth: 760, alignment: .leading)
            }
        }
        .padding(.horizontal, sizes.margin).padding(.top, 8)
    }

    @ViewBuilder private var buttons: some View {
        if let f = follow {
            HStack(spacing: 10) {
                Button { change("PUT", off: f.following) } label: { Label(f.following ? "Following" : "Follow", systemImage: f.following ? "checkmark" : "plus") }.buttonStyle(MainButton(filled: !f.following))
                if f.following { RoundButton(icon: f.alerts ? "bell.fill" : "bell.slash", label: f.alerts ? "Turn alerts off" : "Turn alerts on") { alerts(!f.alerts) } }
            }.disabled(busy).sensoryFeedback(.success, trigger: f.following)
        }
    }
    private func change(_ method: String, off: Bool) { run { try await API.shared.ask(off ? "DELETE" : method, "people/follow/\(source)/\(id)") } }
    private func alerts(_ on: Bool) { run { try await API.shared.ask("PATCH", "people/follow/\(source)/\(id)/notify", ["notify_enabled": .bool(on)]) } }
    private func run(_ ask: @escaping () async throws -> FollowState) {
        busy = true
        Task {
            do { let f = try await ask(); withAnimation(.snappy) { follow = f } } catch { session.toast = .init(text: error.localizedDescription) }
            busy = false
        }
    }
}

struct FollowingView: View {
    @State private var people = Loader<FollowedPeople>("people/following")
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    var body: some View {
        ScrollView {
            if let list = people.value?.items {
                if list.isEmpty { EmptyState(icon: "person.2", title: "You don’t follow anybody yet", text: "Open an actor, director or voice actor and tap Follow. You will hear about their new work.") }
                else {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 300), spacing: 12)], spacing: 12) {
                        ForEach(list) { p in
                            NavigationLink(value: Route.person(source: p.source, id: p.id, name: p.name)) {
                                HStack(spacing: 14) {
                                    Picture(url: p.photo, width: 58, height: 58, alignment: .top).clipShape(.circle)
                                    VStack(alignment: .leading, spacing: 3) {
                                        Text(p.name).font(.headline)
                                        if let l = p.latest { Text("Latest: \(l)").font(.footnote).foregroundStyle(Color.dim).lineLimit(1) }
                                    }
                                    Spacer(minLength: 0)
                                    Image(systemName: p.alerts ? "bell.fill" : "bell.slash").foregroundStyle(Color.dim)
                                }.foregroundStyle(.white).padding(12).background(theme.surface.opacity(0.7), in: .rect(cornerRadius: 16))
                            }.buttonStyle(PressStyle(scale: 0.98))
                        }
                    }.padding(.horizontal, sizes.margin)
                }
            } else if case .failed(let why) = people.state { EmptyState(icon: "wifi.exclamationmark", title: "This didn’t load", text: why, button: "Try again") { Task { await people.load(again: true) } } }
            else { ProgressView().frame(maxWidth: .infinity, minHeight: 300) }
        }
        .navigationTitle("People you follow").toolbarTitleDisplayMode(.inline)
        .task { await people.load(again: true, fresh: true) }
    }
}

struct NotificationsView: View {
    @State private var notices: [Notice]?
    @State private var problem: String?
    @Environment(\.theme) private var theme
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav

    var body: some View {
        List {
            if let list = notices {
                if list.isEmpty { EmptyState(icon: "bell", title: "Nothing new", text: "New films and shows of the people you follow appear here.").listRowBackground(Color.clear).listRowSeparator(.hidden) }
                ForEach(list) { n in
                    Button { read(n); nav.open(href: n.href) } label: {
                        HStack(spacing: 14) {
                            Picture(url: n.poster, width: 46, height: 69).clipShape(.rect(cornerRadius: 7))
                            VStack(alignment: .leading, spacing: 3) {
                                Text(n.work).font(.headline)
                                Text("New from \(n.person)").font(.subheadline).foregroundStyle(Color.muted)
                                if let d = n.date { Text(Words.day(d) ?? d).font(.caption).foregroundStyle(Color.dim) }
                            }
                            Spacer(minLength: 0)
                            if !n.isRead { Circle().fill(theme.accent).frame(width: 9, height: 9).accessibilityLabel("New") }
                        }.contentShape(.rect)
                    }
                    .buttonStyle(.plain).listRowBackground(Color.clear)
                    .swipeActions { Button("Remove", systemImage: "trash", role: .destructive) { remove(n) } }
                }
            } else if let problem { EmptyState(icon: "wifi.exclamationmark", title: "This didn’t load", text: problem, button: "Try again") { Task { await load() } }.listRowBackground(Color.clear) }
            else { ProgressView().frame(maxWidth: .infinity, minHeight: 260).listRowBackground(Color.clear).listRowSeparator(.hidden) }
        }
        .listStyle(.plain).scrollContentBackground(.hidden)
        .navigationTitle("Notifications").toolbarTitleDisplayMode(.inline)
        .toolbar { if notices?.contains(where: { !$0.isRead }) == true { ToolbarItem(placement: .topBarTrailing) { Button("Mark all read") { readAll() } } } }
        .refreshable { await load() }
        .task { await load() }
    }
    private func load() async {
        do { let n: Notices = try await API.shared.get("notifications", ["sync": "1"], fresh: true); notices = n.items; session.unread = n.unread; problem = nil }
        catch is CancellationError {} catch { problem = error.localizedDescription }
    }
    private func read(_ n: Notice) {
        guard !n.isRead, let i = notices?.firstIndex(of: n) else { return }
        notices?[i].isRead = true; session.unread = max(0, session.unread - 1)
        Task { try? await API.shared.send("POST", "notifications/read", ["id": .number(Double(n.id))]) }
    }
    private func readAll() {
        notices = notices?.map { var n = $0; n.isRead = true; return n }; session.unread = 0
        Task { try? await API.shared.send("POST", "notifications/read", ["all": true]) }
    }
    private func remove(_ n: Notice) {
        withAnimation { notices?.removeAll { $0.id == n.id } }
        if !n.isRead { session.unread = max(0, session.unread - 1) }
        Task { try? await API.shared.send("DELETE", "notifications/\(n.id)") }
    }
}
