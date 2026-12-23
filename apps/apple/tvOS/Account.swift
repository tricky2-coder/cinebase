import SwiftUI

/// Signing in without typing: scan the code with a phone, approve, done
struct SignInView: View {
    @State private var code: DeviceCode?
    @State private var picture: UIImage?
    @State private var problem: String?
    @State private var typing = false
    @State private var round = 0
    @Environment(Session.self) private var session
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(spacing: 110) {
            VStack(alignment: .leading, spacing: 30) {
                Logo(size: 96)
                Text("Sign in to CineBase").font(.title2.weight(.bold))
                VStack(alignment: .leading, spacing: 18) {
                    step(1, "Scan the code with your phone, or open\n\(address)")
                    step(2, "Sign in and check that this code is shown")
                    step(3, "Tap Approve. This screen goes on by itself.")
                }
                Button("Use a username and password") { typing = true }.pills().padding(.top, 16)
            }.frame(maxWidth: 760, alignment: .leading)
            VStack(spacing: 34) {
                ZStack {
                    RoundedRectangle(cornerRadius: 28).fill(.white)
                    if let picture { Image(uiImage: picture).interpolation(.none).resizable().padding(26) } else if problem == nil { ProgressView().tint(.black) }
                }.frame(width: 420, height: 420)
                if let code { Text(code.user).font(.system(size: 76, weight: .bold, design: .monospaced)).foregroundStyle(theme.accent).accessibilityLabel(code.user.map(String.init).joined(separator: " ")).accessibilityIdentifier("code") }
                if let problem { Text(problem).font(.callout).foregroundStyle(Color.muted).multilineTextAlignment(.center).frame(width: 520); Button("Try again") { round += 1 }.pills() }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task(id: round) { await pair() }
        .sheet(isPresented: $typing) { PasswordView() }
    }
    private var address: String { (code?.address ?? API.shared.url("/pair").absoluteString).replacingOccurrences(of: "https://", with: "") }
    private func step(_ n: Int, _ s: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 20) { Text("\(n)").font(.headline).frame(width: 52, height: 52).background(.white.opacity(0.12), in: .circle); Text(s).font(.callout).foregroundStyle(.white.opacity(0.85)) }
    }

    private func pair() async {
        problem = nil; code = nil; picture = nil
        do {
            while !Task.isCancelled {
                let c: DeviceCode = try await API.shared.call("POST", "auth/device-code", body: ["device_name": .text(Session.device), "platform": .text(Session.platform)], signed: false)
                code = c; picture = QR.image(c.complete)
                let end = Date.now.addingTimeInterval(c.lifetime - 5)
                var pause = c.interval
                while Date.now < end {
                    try await Task.sleep(for: .seconds(pause))
                    do {
                        let s: SignIn = try await API.shared.call("POST", "auth/device-poll", body: ["device_code": .text(c.device)], signed: false)
                        await session.enter(s)
                        return
                    } catch let e as APIError {
                        // Not approved yet is the normal answer
                        if e.message == "authorization_pending" { continue }
                        if e.message == "slow_down" { pause += 2; continue }
                        if e.kind == .offline { continue }
                        if e.message == "access_denied" { problem = "Signing in was refused on the phone."; return }
                        break // expired: a new code
                    }
                }
            }
        } catch is CancellationError {} catch { problem = error.localizedDescription }
    }
}

struct PasswordView: View {
    @State private var username = ""
    @State private var password = ""
    @State private var server = API.shared.server.absoluteString
    @State private var problem: String?
    @State private var busy = false
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        VStack(spacing: 28) {
            Text("Sign in").font(.title2.weight(.bold))
            TextField("Username", text: $username).textContentType(.username).accessibilityIdentifier("username")
            SecureField("Password", text: $password).textContentType(.password).accessibilityIdentifier("password")
            TextField("Server address", text: $server).keyboardType(.URL)
            if let problem { Text(problem).font(.callout).foregroundStyle(Color(hex: 0xff8a80)) }
            Button(busy ? "Signing in…" : "Sign in", action: go).disabled(busy || username.isEmpty || password.isEmpty).pills().accessibilityIdentifier("signin")
        }.frame(width: 860).padding(60)
    }
    private func go() {
        guard let a = API.address(server) else { problem = "That server address is not right."; return }
        API.shared.server = a
        busy = true; problem = nil
        Task { do { try await session.signIn(username: username, password: password); dismiss() } catch { problem = error.localizedDescription }; busy = false }
    }
}

struct ProfilesView: View {
    @State private var locked: Profile?
    @Environment(Session.self) private var session
    var body: some View {
        VStack(spacing: 70) {
            Text("Who’s watching?").font(.title.weight(.bold))
            if session.profiles.isEmpty, let p = session.problem { EmptyState(icon: "wifi.exclamationmark", title: "Your profiles didn’t load", text: p, button: "Try again") { Task { await session.refresh() } } }
            HStack(alignment: .top, spacing: 56) {
                ForEach(session.profiles) { p in
                    VStack(spacing: 20) {
                        Button { choose(p) } label: { AvatarView(path: p.avatar, size: 220) }.buttonStyle(.card).accessibilityLabel(p.name).accessibilityIdentifier("profile-\(p.name)")
                        HStack(spacing: 8) { Text(p.name).font(.headline).lineLimit(1); if p.hasPin { Image(systemName: "lock.fill").font(.caption).foregroundStyle(Color.dim) } }
                    }.frame(width: 240)
                }
            }
            Button("Sign out") { Task { await session.signOut() } }.pills()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .onExitCommand(perform: session.active == nil ? nil : { session.backFromChoosing() })
        .fullScreenCover(item: $locked) { PinView(profile: $0) }
    }
    private func choose(_ p: Profile) {
        if p.id == session.active?.id { session.backFromChoosing(); return }
        if p.hasPin { locked = p; return }
        Task { do { try await session.choose(p) } catch let e as APIError where e.pinRequired { locked = p } catch { session.toast = .init(text: error.localizedDescription) } }
    }
}

struct PinView: View {
    let profile: Profile
    @State private var pin = ""
    @State private var problem: String?
    @State private var busy = false
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    var body: some View {
        VStack(spacing: 44) {
            AvatarView(path: profile.avatar, size: 150)
            Text("PIN for \(profile.name)").font(.title3.weight(.semibold))
            HStack(spacing: 28) { ForEach(0..<4, id: \.self) { i in Circle().fill(i < pin.count ? theme.accent : .white.opacity(0.18)).frame(width: 28, height: 28) } }
            Text(problem ?? " ").foregroundStyle(Color(hex: 0xff8a80))
            HStack(spacing: 18) {
                ForEach(["1", "2", "3", "4", "5", "6", "7", "8", "9", "0"], id: \.self) { k in Button(k) { tap(k) } }
                Button { if !pin.isEmpty { pin.removeLast() } } label: { Image(systemName: "delete.left") }.accessibilityLabel("Delete")
            }.pills().focusSection()
        }.frame(maxWidth: .infinity, maxHeight: .infinity).background(theme.background).disabled(busy)
    }
    private func tap(_ k: String) {
        guard pin.count < 4 else { return }
        pin += k; problem = nil
        guard pin.count == 4 else { return }
        busy = true
        Task { do { try await session.choose(profile, pin: pin); dismiss() } catch { problem = error.localizedDescription; pin = "" }; busy = false }
    }
}

/// Everything about you: lists, calendar, settings
struct YouView: View {
    @Environment(Session.self) private var session
    @Environment(Preferences.self) private var preferences
    @Environment(Navigator.self) private var nav
    @State private var asking = false
    @State private var joining = false
    @State private var invite = ""
    var body: some View {
        @Bindable var p = preferences
        HStack(alignment: .top, spacing: 90) {
            VStack(spacing: 24) {
                AvatarView(path: session.active?.avatar ?? "", size: 260)
                Text(session.active?.name ?? "").font(.title2.weight(.bold))
                Text(session.user?.name ?? "").foregroundStyle(Color.dim)
                Button("Switch profile") { session.askWhoIsWatching() }
                Button("Sign out", role: .destructive) { asking = true }
            }.pills().frame(width: 440).focusSection()
            List {
                Section {
                    link("My List", "plus.rectangle.on.rectangle", .myList); link("Continue Watching", "clock.arrow.circlepath", .history)
                    link("Lists", "square.stack", .lists); link("Calendar", "calendar", .calendar)
                    Button { joining = true } label: { name("Join a watch party", "person.2.wave.2") }
                }
                Section {
                    Picker("Colours", selection: $p.theme) { ForEach(Theme.allCases) { Text($0.name).tag($0) } }
                    Toggle("Play the next episode by itself", isOn: $p.autoNext)
                    Toggle("Skip intros by itself", isOn: $p.skipIntros)
                    Toggle("Dubbed anime first", isOn: $p.dub)
                    Toggle("Less movement", isOn: $p.calm)
                    if session.christmas { Toggle("Christmas snow", isOn: $p.festive) }
                    if session.user?.isAdmin == true, session.active?.isKids != true { Toggle("Christmas look for everybody", isOn: Binding(get: { session.christmas }, set: { on in Task { await session.setChristmas(on) } })) }
                } header: { Text("Settings").padding(.top, 36) }
            }.focusSection()
        }
        .padding(.top, 40).padding(.horizontal, 80)
        .confirmationDialog("Sign out on this Apple TV?", isPresented: $asking, titleVisibility: .visible) { Button("Sign out", role: .destructive) { Task { await session.signOut() } } }
        .alert("Join a watch party", isPresented: $joining) {
            TextField("Code of the party", text: $invite)
            Button("Join") { if let c = Party.code(in: invite) { nav.invite = c } else { session.toast = .init(text: "A code has 10 letters and numbers.") }; invite = "" }
            Button("Cancel", role: .cancel) {}
        }
        .accessibilityIdentifier("you")
    }
    private func link(_ s: String, _ icon: String, _ r: Route) -> some View { NavigationLink(value: r) { name(s, icon) } }
    private func name(_ s: String, _ icon: String) -> some View { HStack(spacing: 24) { Image(systemName: icon).frame(width: 48); Text(s) } }
}
