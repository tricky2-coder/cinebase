import SwiftUI

struct MyListView: View {
    @State private var saved = Loader<SavedList>("watchlist")
    @Environment(Session.self) private var session
    var body: some View {
        ScrollView {
            if let all = saved.value?.items {
                // Titles taken off the list anywhere in the app go away here too
                let items = all.filter { session.saved.contains($0.href) }
                if items.isEmpty { EmptyState(icon: "plus.rectangle.on.rectangle", title: "My List is empty", text: "Tap the plus on anything you want to watch later.") }
                else { PosterGrid(items: items, place: "saved").padding(.top, 8).padding(.bottom, 40).animation(.snappy, value: items) }
            } else if case .failed(let why) = saved.state { EmptyState(icon: "wifi.exclamationmark", title: "My List didn’t load", text: why, button: "Try again") { Task { await saved.load(again: true) } } }
            else { ProgressView().frame(maxWidth: .infinity, minHeight: 300) }
        }
        .navigationTitle("My List")
        .refreshable { await session.refresh(); await saved.load(again: true, fresh: true) }
        .task(id: session.changes) { await saved.load(again: true, fresh: true) }
        .accessibilityIdentifier("mylist")
    }
}

struct HistoryView: View {
    @State private var history = Loader<HistoryList>("history")
    @State private var asking = false
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav

    var body: some View {
        List {
            if let items = history.value?.items {
                if items.isEmpty { EmptyState(icon: "clock.arrow.circlepath", title: "Nothing here yet", text: "What you start watching waits here for you.").listRowBackground(Color.clear).listRowSeparator(.hidden) }
                ForEach(items) { w in
                    Button { nav.play(w) } label: {
                        HStack(spacing: 14) {
                            Picture(url: w.card.poster, width: 58, height: 87).clipShape(.rect(cornerRadius: 8))
                            VStack(alignment: .leading, spacing: 6) {
                                Text(w.card.title).font(.headline).lineLimit(2)
                                Text(w.place).font(.subheadline).foregroundStyle(Color.muted)
                                ProgressLine(value: w.fraction).frame(maxWidth: 260)
                            }
                            Spacer(minLength: 0)
                            Image(systemName: "play.circle.fill").font(.title).foregroundStyle(.white.opacity(0.9))
                        }.contentShape(.rect)
                    }
                    .buttonStyle(.plain).listRowBackground(Color.clear)
                    .swipeActions { Button("Remove", systemImage: "trash", role: .destructive) { Task { await session.forgetWatching(w.card.href) } } }
                    .contextMenu {
                        Button("Details", systemImage: "info.circle") { nav.open(.title(w.card)) }
                        Button("Remove", systemImage: "trash", role: .destructive) { Task { await session.forgetWatching(w.card.href) } }
                    }
                }
            } else if case .failed(let why) = history.state { EmptyState(icon: "wifi.exclamationmark", title: "This didn’t load", text: why, button: "Try again") { Task { await history.load(again: true) } }.listRowBackground(Color.clear) }
            else { ProgressView().frame(maxWidth: .infinity, minHeight: 260).listRowBackground(Color.clear).listRowSeparator(.hidden) }
        }
        .listStyle(.plain).scrollContentBackground(.hidden)
        .navigationTitle("Continue Watching").toolbarTitleDisplayMode(.inline)
        .toolbar { if history.value?.items.isEmpty == false { ToolbarItem(placement: .topBarTrailing) { Button("Clear", role: .destructive) { asking = true } } } }
        .confirmationDialog("Clear all of Continue Watching?", isPresented: $asking, titleVisibility: .visible) { Button("Clear everything", role: .destructive) { Task { await session.forgetWatching(nil) } } }
        .task(id: session.changes) { await history.load(again: true, fresh: true) }
    }
}

struct ListsView: View {
    @State private var index: ListIndex?
    @State private var built: [String: ListCard] = [:]
    @State private var problem: String?
    @State private var tab = "new"
    @State private var sort = "newest"
    @State private var text = ""
    @State private var making = false
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 18) {
                if let i = index {
                    if text.isEmpty { tabs(i) }
                    if i.cards.isEmpty { EmptyState(icon: "square.stack", title: text.isEmpty ? "No lists here yet" : "No list matches that", text: tab == "yours" ? "Make one, and add titles from anywhere in the app." : "", button: tab == "yours" ? "Make a list" : nil) { making = true } }
                    let w = sizes.isWide ? 270.0 : (sizes.width - sizes.margin * 2 - 12) / 2
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: w, maximum: w * 1.5), spacing: 12, alignment: .top)], spacing: 18) {
                        ForEach(i.cards) { c in
                            NavigationLink(value: Route.list(c.id, name: c.name)) { ListTile(list: built[c.id] ?? c) }.buttonStyle(PressStyle()).hoverEffect(.highlight)
                                .task { await build(c) }
                        }
                    }.padding(.horizontal, sizes.margin)
                } else if let problem { EmptyState(icon: "wifi.exclamationmark", title: "Lists didn’t load", text: problem, button: "Try again") { Task { await load() } } }
                else { ProgressView().frame(maxWidth: .infinity, minHeight: 300) }
            }.padding(.top, 6).padding(.bottom, 40)
        }
        .navigationTitle("Lists")
        .searchable(text: $text, prompt: "A list, or a title in it")
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if let s = index?.sorts, !s.isEmpty { Menu("Sort", systemImage: "arrow.up.arrow.down") { Picker("Sort", selection: $sort) { ForEach(s) { Text($0.name).tag($0.id) } } } }
                Button("New list", systemImage: "plus") { making = true }
            }
        }
        .task(id: "\(tab)|\(sort)|\(text)|\(session.changes)") {
            if !text.isEmpty { try? await Task.sleep(for: .milliseconds(280)) }
            if !Task.isCancelled { await load() }
        }
        .sheet(isPresented: $making) { NewListView { id, name in tab = "yours"; nav.open(.list(id, name: name)) } }
        .accessibilityIdentifier("lists")
    }

    private func tabs(_ i: ListIndex) -> some View {
        ScrollView(.horizontal) {
            HStack(spacing: 8) {
                ForEach(i.tabs) { t in
                    let on = t.id == tab
                    Button(t.name) { tab = t.id }.font(.subheadline.weight(.semibold)).foregroundStyle(on ? Color(hex: 0x050506) : .white).padding(.horizontal, 15).frame(height: 36)
                        .background(on ? Color(hex: 0xf4f4f5) : .white.opacity(0.1), in: .capsule).buttonStyle(PressStyle())
                }
            }
        }.contentMargins(.horizontal, sizes.margin, for: .scrollContent).scrollIndicators(.hidden).sensoryFeedback(.selection, trigger: tab)
    }

    private func load() async {
        do {
            var q = ["tab": tab, "sort": sort]
            if !text.isEmpty { q["q"] = text }
            let i: ListIndex = try await API.shared.get("lists/index", q, fresh: true)
            withAnimation(.easeOut(duration: 0.15)) { index = i; problem = nil }
        } catch is CancellationError {} catch { problem = error.localizedDescription }
    }
    /// Ready-made lists nobody opened lately have no pictures yet: the server puts them together when asked
    private func build(_ c: ListCard) async {
        guard c.needsBuilding, built[c.id] == nil, let a: ListIndex = try? await API.shared.get("lists/cards", ["ids": c.id]), let done = a.cards.first else { return }
        withAnimation(.easeOut(duration: 0.2)) { built[c.id] = done }
    }
}

struct ListTile: View {
    let list: ListCard
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            GeometryReader { g in
                // Four posters behind each other, the first in front
                let h = g.size.height, w = (h / 1.5).rounded(), n = max(1, min(4, list.posters.count)), step = n > 1 ? (g.size.width - w) / CGFloat(n - 1) : 0
                ZStack(alignment: .leading) {
                    theme.surface
                    ForEach(Array(list.posters.prefix(4).enumerated().reversed()), id: \.offset) { i, u in
                        Picture(url: u, width: w, height: h).overlay(alignment: .trailing) { Color.black.opacity(0.35).frame(width: 1) }.offset(x: CGFloat(i) * step)
                    }
                    if list.posters.isEmpty { Image(systemName: "square.stack").font(.title).foregroundStyle(Color.dim).frame(maxWidth: .infinity, maxHeight: .infinity) }
                }
            }
            .aspectRatio(16 / 10, contentMode: .fit).clipShape(.rect(cornerRadius: 12))
            Text(list.name).font(.subheadline.weight(.semibold)).foregroundStyle(.white).lineLimit(2, reservesSpace: false).multilineTextAlignment(.leading)
            HStack(spacing: 5) {
                if list.isPrivate { Image(systemName: "lock.fill").imageScale(.small) }
                Text([list.by, list.count.map { $0 == 1 ? "1 title" : "\($0) titles" }].compactMap { $0 }.joined(separator: " · ")).lineLimit(1)
            }.font(.caption).foregroundStyle(Color.dim)
        }.contentShape(.rect)
    }
}

struct ListView: View {
    let id: String
    let name: String
    @State private var page: Loader<ListPage>
    @State private var editing = false
    @State private var asking = false
    @State private var copying = false
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav

    init(id: String, name: String) { self.id = id; self.name = name; _page = State(initialValue: Loader("lists/\(id)")) }

    var body: some View {
        ScrollView {
            if let l = page.value {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 5) {
                        Text(l.name).font(.title.weight(.bold))
                        Text("By \(l.by) · \(l.items.count == 1 ? "1 title" : "\(l.items.count) titles")\(l.own ? (l.isPublic ? " · Public" : " · Only you") : "")").font(.subheadline).foregroundStyle(Color.dim)
                        if let a = l.about { Text(a).font(.callout).foregroundStyle(Color.muted) }
                    }.padding(.horizontal, sizes.margin)
                    if l.canSave { Button { copy(l) } label: { Label("Save as my list", systemImage: "square.on.square") }.buttonStyle(MainButton(filled: false)).disabled(copying).padding(.horizontal, sizes.margin) }
                    if l.items.isEmpty { EmptyState(icon: "square.stack", title: "This list is empty", text: "Open any title and choose “Add to list”.") } else { PosterGrid(items: l.items, place: "list-\(id)") }
                }.padding(.bottom, 40)
            } else if case .failed(let why) = page.state { EmptyState(icon: "square.stack", title: "This list didn’t load", text: why, button: "Try again") { Task { await page.load(again: true) } } }
            else { ProgressView().frame(maxWidth: .infinity, minHeight: 300) }
        }
        .toolbarTitleDisplayMode(.inline)
        .toolbar {
            if let l = page.value, l.own || l.canDelete || l.isPublic {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu("List options", systemImage: "ellipsis") {
                        if l.own { Button("Edit", systemImage: "pencil") { editing = true } }
                        if l.isPublic || Int(l.id) == nil { ShareLink(item: API.shared.url("/lists/\(l.id)")) { Label("Share", systemImage: "square.and.arrow.up") } }
                        if l.canDelete { Button("Delete list", systemImage: "trash", role: .destructive) { asking = true } }
                    }
                }
            }
        }
        .confirmationDialog("Delete “\(page.value?.name ?? "")”?", isPresented: $asking, titleVisibility: .visible) { Button("Delete list", role: .destructive) { delete() } } message: { Text("This can’t be undone.") }
        .sheet(isPresented: $editing) { if let l = page.value { EditListView(list: l) { Task { await page.load(again: true, fresh: true) } } } }
        .task { await page.load() }
    }
    private func delete() { Task { do { try await API.shared.send("DELETE", "lists/\(id)"); session.watched(); session.toast = .init(text: "List deleted"); dismiss() } catch { session.toast = .init(text: error.localizedDescription) } } }
    private func copy(_ l: ListPage) {
        copying = true
        Task {
            do { let m: Made = try await API.shared.ask("POST", "lists", ["name": .text(l.name), "from": .text(l.id)]); session.toast = .init(text: "Saved to your lists"); nav.open(.list(m.id, name: l.name)) }
            catch { session.toast = .init(text: error.localizedDescription) }
            copying = false
        }
    }
}

struct NewListView: View {
    var item: Card?
    let done: (String, String) -> Void
    @State private var name = ""
    @State private var about = ""
    @State private var shared = false
    @State private var problem: String?
    @State private var busy = false
    @FocusState private var typing: Bool
    @Environment(\.dismiss) private var dismiss
    @Environment(Session.self) private var session

    var body: some View {
        NavigationStack {
            Form {
                Section { TextField("Name", text: $name).focused($typing); TextField("What it is about (optional)", text: $about, axis: .vertical).lineLimit(1...4) }
                if session.active?.isKids != true { Section { Toggle("Everybody here can see it", isOn: $shared) } footer: { Text("Otherwise only this profile can.") } }
                if let problem { Text(problem).foregroundStyle(.red) }
            }
            .navigationTitle("New list").toolbarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Create", action: make).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
        }
        .presentationDetents([.medium, .large]).onAppear { typing = true }
    }
    private func make() {
        busy = true
        Task {
            do {
                var b: [String: JSON] = ["name": .text(name), "description": .text(about), "is_public": .bool(shared)]
                if let item { b["item"] = .object(item.saveBody) }
                let m: Made = try await API.shared.ask("POST", "lists", b)
                session.watched(); dismiss(); done(m.id, name)
            } catch { problem = error.localizedDescription }
            busy = false
        }
    }
}

/// Name, order and titles of your own list
struct EditListView: View {
    let list: ListPage
    let done: () -> Void
    @State private var name: String
    @State private var about: String
    @State private var shared: Bool
    @State private var items: [Card]
    @State private var problem: String?
    @State private var busy = false
    @Environment(\.dismiss) private var dismiss

    init(list: ListPage, done: @escaping () -> Void) {
        self.list = list; self.done = done
        _name = State(initialValue: list.name); _about = State(initialValue: list.about ?? ""); _shared = State(initialValue: list.isPublic); _items = State(initialValue: list.items)
    }

    var body: some View {
        NavigationStack {
            List {
                Section { TextField("Name", text: $name); TextField("What it is about (optional)", text: $about, axis: .vertical); Toggle("Everybody here can see it", isOn: $shared) }
                Section("Titles") {
                    ForEach(items) { c in HStack(spacing: 12) { Picture(url: c.poster, width: 34, height: 51).clipShape(.rect(cornerRadius: 5)); Text(c.title).lineLimit(2) } }
                        .onMove { items.move(fromOffsets: $0, toOffset: $1) }.onDelete { items.remove(atOffsets: $0) }
                }
                if let problem { Text(problem).foregroundStyle(.red) }
            }
            .environment(\.editMode, .constant(.active))
            .navigationTitle("Edit list").toolbarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty) }
            }
        }
    }
    private func save() {
        busy = true
        Task {
            do {
                let api = API.shared
                if name != list.name || about != (list.about ?? "") || shared != list.isPublic { try await api.send("PATCH", "lists/\(list.id)", ["name": .text(name), "description": .text(about), "is_public": .bool(shared)]) }
                let left = Set(items.map(\.href))
                for c in list.items where !left.contains(c.href) { try await api.send("DELETE", "lists/\(list.id)/items/\(c.mediaType.rawValue)/\(c.mediaID)") }
                if items.map(\.href) != list.items.filter({ left.contains($0.href) }).map(\.href) { try await api.send("PUT", "lists/\(list.id)/order", ["order": .list(items.compactMap(\.entry).map { .number(Double($0)) })]) }
                done(); dismiss()
            } catch { problem = error.localizedDescription }
            busy = false
        }
    }
}

struct AddToListView: View {
    let card: Card
    @State private var lists: MyLists?
    @State private var problem: String?
    @State private var making = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @Environment(Session.self) private var session

    var body: some View {
        NavigationStack {
            List {
                Button { session.toggleSaved(card) } label: { line("My List", on: session.isSaved(card)) }
                ForEach(lists?.lists ?? []) { l in Button { toggle(l) } label: { line(l.name, on: l.has, locked: !l.isPublic) } }
                Button { making = true } label: { Label("New list…", systemImage: "plus") }
                if let problem { Text(problem).foregroundStyle(.red) }
            }
            .foregroundStyle(.white)
            .navigationTitle("Add “\(card.title)”").toolbarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .overlay { if lists == nil, problem == nil { ProgressView() } }
        }
        .presentationDetents([.medium, .large])
        .sensoryFeedback(.success, trigger: lists?.lists.filter(\.has).count)
        .task { await load() }
        .sheet(isPresented: $making) { NewListView(item: card) { _, name in session.toast = .init(text: "Added to \(name)"); dismiss() } }
    }
    private func line(_ s: String, on: Bool, locked: Bool = false) -> some View {
        HStack { Text(s); if locked { Image(systemName: "lock.fill").font(.caption).foregroundStyle(Color.dim) }; Spacer(); Image(systemName: on ? "checkmark.circle.fill" : "circle").foregroundStyle(on ? theme.accent : Color.dim).contentTransition(.symbolEffect(.replace)) }
            .contentShape(.rect)
    }
    private func load() async {
        do { lists = try await API.shared.get("lists", ["type": card.mediaType.rawValue, "id": card.mediaID], fresh: true) } catch is CancellationError {} catch { problem = error.localizedDescription }
    }
    private func toggle(_ l: MyLists.Entry) {
        guard let i = lists?.lists.firstIndex(of: l) else { return }
        lists?.lists[i].has.toggle()
        Task {
            do {
                if l.has { try await API.shared.send("DELETE", "lists/\(l.id)/items/\(card.mediaType.rawValue)/\(card.mediaID)") } else { try await API.shared.send("POST", "lists/\(l.id)/items", card.saveBody) }
                problem = nil
            } catch { problem = error.localizedDescription; await load() }
        }
    }
}
