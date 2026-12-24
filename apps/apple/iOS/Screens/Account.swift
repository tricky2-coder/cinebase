import SwiftUI

struct SignInView: View {
    @State private var username = ""
    @State private var password = ""
    @State private var server = API.shared.server.absoluteString
    @State private var showServer = false
    @State private var problem: String?
    @State private var busy = false
    @FocusState private var field: Field?
    @Environment(Session.self) private var session
    @Environment(\.theme) private var theme
    private enum Field { case name, password, server }

    var body: some View {
        GeometryReader { g in
            ScrollView {
                VStack(spacing: 22) {
                    Logo(size: 60, hat: session.christmas)
                    VStack(spacing: 5) {
                        Text("Welcome to CineBase").font(.title.weight(.bold))
                        Text("Sign in with the account you use on the website.").font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center)
                    }
                    VStack(spacing: 12) {
                        TextField("Username", text: $username).textContentType(.username).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.next).focused($field, equals: .name).onSubmit { field = .password }.box().accessibilityIdentifier("username")
                        SecureField("Password", text: $password).textContentType(.password).submitLabel(.go).focused($field, equals: .password).onSubmit(go).box().accessibilityIdentifier("password")
                        if showServer { TextField("Server address", text: $server).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.go).focused($field, equals: .server).onSubmit(go).box().accessibilityIdentifier("server") }
                    }
                    if let problem { Text(problem).font(.subheadline).foregroundStyle(Color(hex: 0xff8a80)).multilineTextAlignment(.center).accessibilityIdentifier("problem") }
                    Button(action: go) { if busy { ProgressView().tint(.black) } else { Text("Sign in") } }.buttonStyle(MainButton(wide: true)).disabled(busy || username.isEmpty || password.isEmpty).opacity(username.isEmpty || password.isEmpty ? 0.5 : 1).accessibilityIdentifier("signin")
                    Button(showServer ? "Use the normal server" : "Use another server") {
                        withAnimation(.snappy) { showServer.toggle() }
                        if !showServer { server = API.builtInServer }
                    }.font(.footnote).foregroundStyle(Color.dim)
                }
                .frame(maxWidth: 400).padding(28).frame(maxWidth: .infinity, minHeight: g.size.height)
            }.scrollDismissesKeyboard(.interactively).scrollBounceBehavior(.basedOnSize)
        }
        .background { LinearGradient(colors: [theme.accent.opacity(0.13), .clear], startPoint: .top, endPoint: .center).ignoresSafeArea() }
    }

    private func go() {
        guard !busy, !username.isEmpty, !password.isEmpty else { return }
        guard let address = API.address(server) else { problem = "That server address is not right. It should start with https://"; return }
        API.shared.server = address
        busy = true; problem = nil; field = nil
        Task {
            do { try await session.signIn(username: username, password: password); password = "" } catch { problem = error.localizedDescription }
            busy = false
        }
    }
}
extension View {
    func box() -> some View { padding(.horizontal, 18).frame(height: 52).background(.white.opacity(0.08), in: .rect(cornerRadius: 14)).overlay { RoundedRectangle(cornerRadius: 14).stroke(Color.line, lineWidth: 1) } }
}

/// Who is watching?
struct ProfilesView: View {
    @State private var locked: Profile?
    @State private var busy: Int?
    @Environment(Session.self) private var session
    @Environment(\.horizontalSizeClass) private var width

    var body: some View {
        let size: CGFloat = width == .regular ? 132 : 104
        GeometryReader { g in
            ScrollView {
                VStack(spacing: 32) {
                    Logo(size: 40)
                    Text("Who’s watching?").font(.largeTitle.weight(.bold))
                    if session.profiles.isEmpty, let p = session.problem { EmptyState(icon: "wifi.exclamationmark", title: "Your profiles didn’t load", text: p, button: "Try again") { Task { await session.refresh() } } }
                    let perRow = width == .regular ? 4 : 2
                    VStack(spacing: 26) {
                      ForEach(Array(stride(from: 0, to: session.profiles.count, by: perRow)), id: \.self) { from in
                       HStack(alignment: .top, spacing: 28) {
                        ForEach(session.profiles[from..<min(from + perRow, session.profiles.count)]) { p in
                            Button { choose(p) } label: {
                                VStack(spacing: 10) {
                                    AvatarView(path: p.avatar, size: size).overlay { if busy == p.id { ZStack { Color.black.opacity(0.5); ProgressView() }.clipShape(.rect(cornerRadius: size * 0.22)) } }
                                    HStack(spacing: 5) { Text(p.name).font(.headline).lineLimit(1); if p.hasPin { Image(systemName: "lock.fill").font(.caption).foregroundStyle(Color.dim) } }
                                    if p.isKids { Text("Kids").font(.caption2.weight(.bold)).padding(.horizontal, 7).padding(.vertical, 2).background(.white.opacity(0.14), in: .capsule) }
                                }.foregroundStyle(.white).contentShape(.rect)
                            }.buttonStyle(PressStyle()).hoverEffect(.lift).accessibilityLabel(p.hasPin ? "\(p.name), locked" : p.name).accessibilityIdentifier("profile-\(p.name)")
                        }
                       }
                      }
                    }
                    HStack(spacing: 26) {
                        if session.active != nil { Button("Cancel") { session.backFromChoosing() } }
                        Button("Sign out", role: .destructive) { Task { await session.signOut() } }
                    }.font(.subheadline).foregroundStyle(Color.muted)
                }.padding(24).frame(maxWidth: .infinity, minHeight: g.size.height)
            }.scrollBounceBehavior(.basedOnSize)
        }
        .disabled(busy != nil)
        .sheet(item: $locked) { p in PinView(profile: p) }
    }
    private func choose(_ p: Profile) {
        if p.id == session.active?.id { session.backFromChoosing(); return }
        if p.hasPin { locked = p; return }
        busy = p.id
        Task {
            do { try await session.choose(p) }
            catch let e as APIError where e.pinRequired { locked = p }
            catch { session.toast = .init(text: error.localizedDescription) }
            busy = nil
        }
    }
}

/// Four digits on big keys
struct PinView: View {
    let profile: Profile
    @State private var pin = ""
    @State private var wrong = 0
    @State private var problem: String?
    @State private var busy = false
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 22) {
            AvatarView(path: profile.avatar, size: 72)
            Text("PIN for \(profile.name)").font(.title3.weight(.semibold))
            HStack(spacing: 16) { ForEach(0..<4, id: \.self) { i in Circle().fill(i < pin.count ? theme.accent : .white.opacity(0.18)).frame(width: 15, height: 15) } }
                .modifier(Shake(turns: CGFloat(wrong))).accessibilityLabel("\(pin.count) of 4 digits")
            Text(problem ?? " ").font(.subheadline).foregroundStyle(Color(hex: 0xff8a80)).multilineTextAlignment(.center)
            LazyVGrid(columns: Array(repeating: GridItem(.fixed(78), spacing: 18), count: 3), spacing: 14) {
                ForEach(["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "⌫"], id: \.self) { k in
                    if k.isEmpty { Color.clear.frame(height: 78) } else {
                        Button { tap(k) } label: { Text(k).font(.title.weight(.medium)).foregroundStyle(.white).frame(width: 78, height: 78).background(.white.opacity(k == "⌫" ? 0 : 0.09), in: .circle).contentShape(.circle) }.buttonStyle(PressStyle(scale: 0.9)).accessibilityLabel(k == "⌫" ? "Delete" : k)
                    }
                }
            }
        }
        .padding(24).disabled(busy).presentationDetents([.large])
        .sensoryFeedback(.impact(weight: .light), trigger: pin).sensoryFeedback(.error, trigger: wrong)
    }
    private func tap(_ k: String) {
        if k == "⌫" { if !pin.isEmpty { pin.removeLast() }; return }
        guard pin.count < 4 else { return }
        pin += k; problem = nil
        guard pin.count == 4 else { return }
        busy = true
        Task {
            do { try await session.choose(profile, pin: pin); dismiss() }
            catch { problem = error.localizedDescription; withAnimation(.linear(duration: 0.35)) { wrong += 1 }; pin = "" }
            busy = false
        }
    }
    private struct Shake: GeometryEffect {
        var turns: CGFloat
        var animatableData: CGFloat { get { turns } set { turns = newValue } }
        func effectValue(size: CGSize) -> ProjectionTransform { ProjectionTransform(CGAffineTransform(translationX: sin(turns * .pi * 6) * 9, y: 0)) }
    }
}

struct ManageProfilesView: View {
    @State private var all: Profiles?
    @State private var problem: String?
    @State private var editing: Edit?
    @Environment(\.dismiss) private var dismiss
    @Environment(Session.self) private var session
    enum Edit: Identifiable { case new, change(Profile); var id: Int { if case .change(let p) = self { p.id } else { 0 } } }

    var body: some View {
        NavigationStack {
            List {
                ForEach(all?.profiles ?? session.profiles) { p in
                    Button { editing = .change(p) } label: {
                        HStack(spacing: 14) { AvatarView(path: p.avatar, size: 44); Text(p.name).font(.headline); if p.isKids { Text("Kids").font(.caption).foregroundStyle(Color.dim) }; if p.hasPin { Image(systemName: "lock.fill").font(.caption).foregroundStyle(Color.dim) }; Spacer(); Image(systemName: "pencil").foregroundStyle(Color.dim) }.contentShape(.rect)
                    }
                }
                if (all?.profiles.count ?? 6) < 6 { Button { editing = .new } label: { Label("Add a profile", systemImage: "plus") } }
                if let problem { Text(problem).foregroundStyle(.red) }
            }
            .foregroundStyle(.white)
            .navigationTitle("Profiles").toolbarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .task { await load() }
        .sheet(item: $editing) { e in EditProfileView(profile: { if case .change(let p) = e { p } else { nil } }(), avatars: all?.avatars ?? []) { Task { await load(); await session.refresh() } } }
    }
    private func load() async { do { all = try await API.shared.get("profiles", fresh: true); problem = nil } catch is CancellationError {} catch { problem = error.localizedDescription } }
}

struct EditProfileView: View {
    let profile: Profile?
    let avatars: [Avatar]
    let done: () -> Void
    @State private var name: String
    @State private var avatar: String
    @State private var kids: Bool
    @State private var lock: Bool
    @State private var pin = ""
    @State private var oldPin = ""
    @State private var problem: String?
    @State private var busy = false
    @State private var asking = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @Environment(Session.self) private var session

    init(profile: Profile?, avatars: [Avatar], done: @escaping () -> Void) {
        self.profile = profile; self.avatars = avatars; self.done = done
        _name = State(initialValue: profile?.name ?? ""); _avatar = State(initialValue: profile?.avatar ?? avatars.randomElement()?.path ?? "")
        _kids = State(initialValue: profile?.isKids ?? false); _lock = State(initialValue: profile?.hasPin ?? false)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack { Spacer(); AvatarView(path: avatar, size: 96); Spacer() }.listRowBackground(Color.clear)
                    ScrollView(.horizontal) {
                        HStack(spacing: 12) {
                            ForEach(avatars) { a in
                                Button { avatar = a.path } label: { AvatarView(path: a.path, size: 58).overlay { if a.path == avatar { RoundedRectangle(cornerRadius: 13).stroke(theme.accent, lineWidth: 3) } } }.buttonStyle(PressStyle()).accessibilityLabel(a.name).accessibilityAddTraits(a.path == avatar ? .isSelected : [])
                            }
                        }.padding(.vertical, 4)
                    }.scrollIndicators(.hidden)
                }
                Section { TextField("Name", text: $name) }
                Section {
                    Toggle("Kids profile", isOn: $kids)
                    Toggle("Lock with a PIN", isOn: $lock)
                    if lock { SecureField(profile?.hasPin == true ? "New PIN (4 digits, leave empty to keep)" : "PIN (4 digits)", text: $pin).keyboardType(.numberPad).onChange(of: pin) { _, v in pin = String(v.filter(\.isNumber).prefix(4)) } }
                    if profile?.hasPin == true, !lock || !pin.isEmpty { SecureField("Current PIN", text: $oldPin).keyboardType(.numberPad) }
                } footer: { Text("A Kids profile needs a grown-up profile with a PIN, so that only you can switch back.") }
                if let problem { Text(problem).foregroundStyle(.red) }
                if let p = profile, p.id != session.active?.id, !p.hasPin { Section { Button("Delete profile", role: .destructive) { asking = true } } }
            }
            .navigationTitle(profile == nil ? "New profile" : "Edit profile").toolbarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Save", action: save).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty || (lock && profile?.hasPin != true && pin.count != 4)) }
            }
            .confirmationDialog("Delete \(name)?", isPresented: $asking, titleVisibility: .visible) { Button("Delete profile", role: .destructive, action: remove) } message: { Text("Its lists and what it watched are deleted too. This can’t be undone.") }
        }
    }
    private func save() {
        var b: [String: JSON] = ["name": .text(name), "avatar": .text(avatar), "is_kids": .bool(kids)]
        if lock, pin.count == 4 { b["pin"] = .text(pin) }
        if profile?.hasPin == true { if !lock { b["remove_pin"] = true }; if !oldPin.isEmpty { b["old_pin"] = .text(oldPin) } }
        run { if let profile { try await API.shared.send("PUT", "profiles/\(profile.id)", b) } else { try await API.shared.send("POST", "profiles", b) } }
    }
    private func remove() { if let profile { run { try await API.shared.send("DELETE", "profiles/\(profile.id)") } } }
    private func run(_ ask: @escaping () async throws -> Void) {
        busy = true
        Task { do { try await ask(); done(); dismiss() } catch { problem = error.localizedDescription }; busy = false }
    }
}

struct SettingsView: View {
    @Environment(Preferences.self) private var preferences
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    @State private var asking = false

    var body: some View {
        @Bindable var p = preferences
        NavigationStack {
            Form {
                Section("Colours") {
                    // Five in one row on an iPad, and none of them alone in a second one on a phone
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 90), spacing: 10)], spacing: 12) {
                        ForEach(Theme.allCases) { t in
                            Button { withAnimation(.easeInOut(duration: 0.25)) { p.theme = t } } label: {
                                VStack(spacing: 7) {
                                    RoundedRectangle(cornerRadius: 12).fill(t.background).frame(height: 54)
                                        .overlay { HStack(spacing: 6) { Circle().fill(t.accent).frame(width: 18, height: 18); Capsule().fill(t.surface).frame(width: 32, height: 12) } }
                                        .overlay { RoundedRectangle(cornerRadius: 12).stroke(p.theme == t ? t.accent : Color.line, lineWidth: p.theme == t ? 2.5 : 1) }
                                    Text(t.name).font(.caption).foregroundStyle(p.theme == t ? .white : Color.muted).lineLimit(1).minimumScaleFactor(0.8)
                                }
                            }.buttonStyle(PressStyle()).accessibilityAddTraits(p.theme == t ? .isSelected : [])
                        }
                    }.padding(.vertical, 6)
                }
                Section {
                    Picker("Player", selection: $p.player) { ForEach(Preferences.Player.allCases) { Text($0.name).tag($0) } }
                    Toggle("Play the next episode by itself", isOn: $p.autoNext)
                    Toggle("Skip intros by itself", isOn: $p.skipIntros)
                    Toggle("Dubbed anime first", isOn: $p.dub)
                } header: { Text("Playing") } footer: { Text("Automatic uses the app’s own player when there is a stream for it (picture in picture, AirPlay), and the web player when there is not.") }
                Section("Looks") {
                    Toggle("Less movement", isOn: $p.calm)
                    if session.christmas { Toggle("Christmas snow", isOn: $p.festive) }
                }
                if session.user?.isAdmin == true, session.active?.isKids != true {
                    Section { Toggle("Christmas look for everybody", isOn: Binding(get: { session.christmas }, set: { on in Task { await session.setChristmas(on) } })) } header: { Text("Admin") } footer: { Text("Also switches it on or off on the website.") }
                }
                Section {
                    if session.active?.isKids != true { Button("Manage profiles") { nav.sheet = .profiles } }
                    Button("Switch profile") { dismiss(); session.askWhoIsWatching() }
                    Button("Sign out", role: .destructive) { asking = true }
                } header: { Text(session.user.map { "Signed in as \($0.name)" } ?? "Account") } footer: { Text("\(API.shared.server.host() ?? "") · CineBase \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")") }
            }
            .navigationTitle("Settings").toolbarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .confirmationDialog("Sign out on this device?", isPresented: $asking, titleVisibility: .visible) { Button("Sign out", role: .destructive) { dismiss(); Task { await session.signOut() } } }
        }
        .accessibilityIdentifier("settings")
    }
}
