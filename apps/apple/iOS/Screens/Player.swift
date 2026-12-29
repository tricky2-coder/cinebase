import AVKit
import SwiftUI
import WebKit

struct PlayerScreen: View {
    let request: PlayRequest
    @Environment(Preferences.self) private var preferences
    @Environment(Session.self) private var session
    @Environment(Navigator.self) private var nav
    @State private var model: PlayerModel?

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let model { PlayerBody(model: model) }
        }
        .preferredColorScheme(.dark).persistentSystemOverlays(.hidden)
        .onAppear {
            AppDelegate.isPlaying = true
            UIApplication.shared.isIdleTimerDisabled = true
            if model == nil { let m = PlayerModel(request, preferences: preferences, session: session); model = m; m.start() }
        }
        .onDisappear {
            AppDelegate.isPlaying = false
            UIApplication.shared.isIdleTimerDisabled = false
            model?.stop()
            // The system's close button closes the player without telling anybody
            if nav.playing?.id == request.id { nav.playing = nil }
        }
    }
}

struct PlayerBody: View {
    let model: PlayerModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @Environment(\.verticalSizeClass) private var height
    @State private var buttons = PlayerButtons()
    @State private var hasNotch = false

    var body: some View {
        ZStack {
            switch model.phase {
            case .finding: FindingView(model: model)
            case .app: AppPlayer(model: model, buttons: buttons).ignoresSafeArea()
            case .web(let url): WebPlayer(url: url) { model.webReported(event: $0.event, time: $0.time, length: $0.length, season: $0.season, episode: $0.episode, isPStream: $0.isPStream) }.id(url).ignoresSafeArea()
            case .failed(let why): failed(why)
            }
            if model.phase == .app, let line = model.line { SubtitleLine(text: line) }
            if model.isMending { Label { Text("One moment…") } icon: { ProgressView().tint(.white) }.font(.subheadline.weight(.semibold)).padding(.horizontal, 18).padding(.vertical, 12).glass(Capsule()).allowsHitTesting(false).transition(.opacity) }
            if isApp { options }
            PartyNotice(party: model.party)
            if model.party.showsInvite, let link = model.party.link { InviteCard(party: model.party, link: link) }
            VStack { bar; Spacer(); bottom }.padding(.horizontal, 18).padding(.vertical, 12)
        }
        .animation(.easeOut(duration: 0.2), value: model.isMending)
        // The page's own messages are behind the player
        .overlay(alignment: .bottom) { ToastView() }
        .statusBarHidden()
        .accessibilityElement(children: .contain).accessibilityIdentifier("player")
    }

    private var isApp: Bool { model.phase == .app }

    /// Below the volume, where the system has nothing
    private var options: some View {
        OptionsButton(model: model, buttons: buttons)
            .frame(width: 44, height: 44)
            .opacity(buttons.shown ? 1 : 0).animation(.easeOut(duration: 0.2), value: buttons.shown)
            .allowsHitTesting(buttons.shown).accessibilityHidden(!buttons.shown)
            // An iPhone on its side has no room above the buttons, and the camera's side keeps them away from the edge already
            .padding(.trailing, height == .compact && hasNotch ? 1 : 21).padding(.top, UIDevice.current.userInterfaceIdiom == .pad ? 86 : height == .compact ? 80 : 59)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
            .onGeometryChange(for: Bool.self) { $0.safeAreaInsets.trailing > 20 } action: { hasNotch = $0 }
            .onAppear { buttons.isPlaying = { [weak model = model] in model?.player.timeControlStatus == .playing }; buttons.menu(open: false); buttons.follow() }
            .onDisappear { buttons.stop() }
    }

    /// The system's player brings its own close button; the others need one
    private var bar: some View {
        HStack(spacing: 10) {
            if !isApp { RoundButton(icon: "xmark", label: "Close", size: 42) { dismiss() }.accessibilityIdentifier("close") }
            if case .web = model.phase {
                VStack(alignment: .leading, spacing: 1) { Text(model.title).font(.subheadline.weight(.semibold)).lineLimit(1); if let s = model.subtitleLine { Text(s).font(.caption).foregroundStyle(Color.muted).lineLimit(1) } }.shadow(color: .black, radius: 3)
            }
            Spacer()
            if case .web = model.phase {
                if model.isReadyInApp || model.isSwitching { Button(model.isSwitching ? "One moment…" : "App player is ready") { model.useApp() }.buttonStyle(MainButton()).fixedSize().disabled(model.isSwitching).transition(.opacity) }
                if let n = model.next { RoundButton(icon: "forward.end.fill", label: "Next episode", size: 42) { model.play(n.s, n.e) } }
                servers
            }
        }
        .animation(.easeOut(duration: 0.2), value: model.isReadyInApp)
    }

    private var servers: some View {
        let isApp = model.phase == .app
        return Menu {
            Button { model.useApp() } label: {
                Label("App player", systemImage: isApp ? "checkmark" : "play.rectangle")
            }
            if !model.fromAll && model.page?.card.isAnime == false {
                Button("Try all sources", systemImage: "arrow.triangle.2.circlepath") { model.tryAllSources() }
            }
            if model.page?.card.isAnime == true {
                Section("Audio") {
                    Button { model.switchAudio(dub: false) } label: {
                        if !model.isDub { Label("Sub", systemImage: "checkmark") } else { Text("Sub") }
                    }
                    Button { model.switchAudio(dub: true) } label: {
                        if model.isDub { Label("Dub", systemImage: "checkmark") } else { Text("Dub") }
                    }
                }
            }
            if !model.webOptions.isEmpty {
                Section("Web players") {
                    ForEach(model.webOptions) { o in
                        let label = o.label.isEmpty ? o.id : o.label
                        Button { model.useWeb(o) } label: {
                            if !isApp && o == model.webOption { Label(label, systemImage: "checkmark") } else { Text(label) }
                        }
                    }
                }
            }
        } label: { Image(systemName: "server.rack").font(.system(size: 16, weight: .semibold)).frame(width: 42, height: 42).foregroundStyle(.white).glass(Circle()) }
        .accessibilityLabel("Other players")
    }

    @ViewBuilder private var bottom: some View {
        HStack(alignment: .bottom, spacing: 12) {
            Spacer()
            if let c = model.countdown, let n = model.next {
                Button("Stay here") { model.stay() }.buttonStyle(MainButton(filled: false))
                Button("Next episode in \(c)") { model.play(n.s, n.e) }.buttonStyle(MainButton()).contentTransition(.numericText(countsDown: true)).animation(.snappy, value: c)
            } else if isApp, let m = model.skip {
                Button(m.type == "outro" && model.next != nil ? "Next episode" : m.label) { model.jump(over: m) }.buttonStyle(MainButton()).transition(.opacity)
            }
        }
        .padding(.bottom, isApp ? 120 : 16)
        .animation(.easeOut(duration: 0.2), value: model.skip)
    }

    private func failed(_ why: String) -> some View {
        VStack(spacing: 14) {
            Image(systemName: "play.slash").font(.system(size: 42, weight: .light)).foregroundStyle(Color.dim)
            Text("This isn’t playing").font(.title3.weight(.semibold))
            Text(why).font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center).frame(maxWidth: 440)
            HStack(spacing: 12) {
                Button("Try again") { model.retry() }.buttonStyle(MainButton())
                if !model.webOptions.isEmpty { Button("Web player") { model.useWeb() }.buttonStyle(MainButton(filled: false)) }
            }.padding(.top, 6)
        }.padding(30)
    }
}

/// Until the film starts: its own artwork, darker, instead of a black screen
struct FindingView: View {
    let model: PlayerModel
    @State private var takesLong = false
    @Environment(Preferences.self) private var preferences

    var body: some View {
        let card = model.page?.card
        ZStack {
            GeometryReader { g in
                Picture(url: g.size.width > g.size.height ? card?.backdrop ?? card?.poster : card?.poster ?? card?.backdrop, width: g.size.width, height: g.size.height)
                    .overlay { Color.black.opacity(0.68) }.opacity(card == nil ? 0 : 1)
            }
            .ignoresSafeArea().accessibilityHidden(true)
            VStack(spacing: 18) {
                ProgressView().controlSize(.large).tint(.white)
                VStack(spacing: 4) {
                    Text(model.title.isEmpty ? "Getting ready…" : model.title).font(.title3.weight(.semibold))
                    Text(model.subtitleLine ?? "Looking for the best stream").font(.subheadline).foregroundStyle(Color.muted)
                }.multilineTextAlignment(.center)
                Text(model.asksAll ? "Asking all sources. This can take up to a minute." : "After a quiet time the film server needs about 15 seconds to wake up.")
                    .font(.footnote).foregroundStyle(Color.muted).multilineTextAlignment(.center).opacity(takesLong || model.asksAll ? 1 : 0).accessibilityHidden(!takesLong && !model.asksAll)
                // Most films start within seconds: until then this would only flash by. Its place is kept, so that nothing moves
                Button("Use the web player") { model.useWeb() }.buttonStyle(MainButton(filled: false))
                    .opacity(offersWeb ? 1 : 0).allowsHitTesting(offersWeb).accessibilityHidden(!offersWeb)
            }.padding(30)
        }
        .animation(.easeOut(duration: 0.3), value: offersWeb)
        .task(id: "\(model.season) \(model.episode)") { takesLong = false; try? await Task.sleep(for: .seconds(6)); if !Task.isCancelled { takesLong = true } }
    }
    private var offersWeb: Bool { (takesLong || model.asksAll) && !model.webOptions.isEmpty && preferences.player != .app }
}

/// Who paused, who joined, whom everybody waits for
struct PartyNotice: View {
    let party: Party
    var body: some View {
        VStack {
            if let t = party.notice ?? party.waitingFor {
                Label(t, systemImage: "person.2.fill").font(.subheadline.weight(.semibold)).padding(.horizontal, 16).padding(.vertical, 10).glass(Capsule()).transition(.opacity)
            }
            Spacer()
        }
        .padding(.top, 58).animation(.easeOut(duration: 0.2), value: party.notice).allowsHitTesting(false)
    }
}

struct InviteCard: View {
    let party: Party
    let link: URL
    @State private var copied = false
    var body: some View {
        VStack(spacing: 14) {
            Text("Watch together").font(.headline)
            Text("Send this link. Whoever opens it with an account here joins you, in the app or in a browser.").font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center)
            HStack(spacing: 10) {
                ShareLink(item: link) { Label("Send", systemImage: "square.and.arrow.up") }.buttonStyle(MainButton())
                Button(copied ? "Copied" : "Copy") { UIPasteboard.general.url = link; copied = true }.buttonStyle(MainButton(filled: false)).sensoryFeedback(.success, trigger: copied)
            }
            Button("Done") { withAnimation(.snappy) { party.showsInvite = false } }.font(.subheadline.weight(.semibold)).foregroundStyle(Color.muted).padding(4)
        }
        .foregroundStyle(.white).padding(22).frame(maxWidth: 360).glass(RoundedRectangle(cornerRadius: 28)).padding(20).accessibilityIdentifier("invite")
    }
}

/// For a code somebody read out, or a link from a message
struct JoinPartyView: View {
    @State private var text = ""
    @Environment(Navigator.self) private var nav
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            Form {
                Section { TextField("Invite link or code", text: $text).textInputAutocapitalization(.never).autocorrectionDisabled().submitLabel(.join).onSubmit(join) } footer: { Text("Somebody who is watching can send it to you from the player.") }
                Section { PasteButton(payloadType: String.self) { s in Task { @MainActor in text = s.first ?? "" } } }.listRowBackground(Color.clear)
            }
            .navigationTitle("Join a watch party").toolbarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Join", action: join).disabled(Party.code(in: text) == nil) }
            }
        }.presentationDetents([.medium])
    }
    private func join() { if let c = Party.code(in: text) { dismiss(); nav.invite = c } }
}

struct SubtitleLine: View {
    let text: String
    @Environment(\.horizontalSizeClass) private var width
    var body: some View {
        GeometryReader { g in
            // Held upright, the picture is a strip in the middle: the words go right below it
            let upright = g.size.height > g.size.width
            Text(text).font(.system(size: width == .regular ? 28 : 19, weight: .semibold)).multilineTextAlignment(.center).foregroundStyle(.white).shadow(color: .black, radius: 1).shadow(color: .black, radius: 3)
                .padding(.horizontal, 40).padding(.bottom, upright ? 0 : 34).padding(.top, upright ? g.size.height / 2 + g.size.width * 9 / 32 + 14 : 0)
                .frame(width: g.size.width, height: g.size.height, alignment: upright ? .top : .bottom)
        }
        .ignoresSafeArea().allowsHitTesting(false).accessibilityHidden(true)
    }
}

/// Our own button in the system's player comes and goes with a tap, like the system's buttons do
@MainActor @Observable
final class PlayerButtons {
    private(set) var shown = true
    @ObservationIgnored var isPlaying: @MainActor () -> Bool = { true }
    /// Whether the system's own buttons can be seen right now. Nil when that is not known; then a clock has to do
    @ObservationIgnored var system: @MainActor () -> Bool? = { nil }
    @ObservationIgnored private let after: Duration
    @ObservationIgnored private let stays: (@MainActor () -> Bool)?
    @ObservationIgnored private var menuIsOpen = false
    @ObservationIgnored private var hiding: Task<Void, Never>?
    @ObservationIgnored private var following: Task<Void, Never>?
    @ObservationIgnored private var shownAt = Date.now

    init(after: Duration = .seconds(3), stays: (@MainActor () -> Bool)? = nil) { self.after = after; self.stays = stays }

    /// The system hides its buttons a little earlier than we do: a late tap brings them back, so it must not hide ours
    func tapped() { if system() != nil { return }; if !shown || Date.now.timeIntervalSince(shownAt) > 2 { show() } else { hiding?.cancel(); shown = false } }
    func show() { shownAt = .now; if !shown { shown = true }; hideSoon() }
    func menu(open: Bool) { menuIsOpen = open; if !open, system() == nil { show() } }
    func stop() { hiding?.cancel(); following?.cancel() }

    /// Comes and goes together with the system's buttons
    func follow(every: Duration = .milliseconds(120)) {
        following?.cancel()
        following = Task { [weak self] in
            while !Task.isCancelled {
                if let self, let theirs = self.system() {
                    self.hiding?.cancel()
                    let now = theirs || self.menuIsOpen || self.mustStay()
                    if now != self.shown { self.shown = now }
                } else if self == nil { return }
                try? await Task.sleep(for: every)
            }
        }
    }

    /// Whoever moves from button to button with VoiceOver or a switch needs it to stay
    private func mustStay() -> Bool {
        if let stays { return stays() }
        #if DEBUG
        if Frames.isOn { return true } // on the test computers finding the button can take longer than it stays
        #endif
        return UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning
    }
    /// Not while the film is paused or the menu is open; it looks again a little later
    private func hideSoon() {
        hiding?.cancel()
        let wait = self.after
        hiding = Task { [weak self] in
            while true {
                try? await Task.sleep(for: wait)
                guard let self, !Task.isCancelled else { return }
                if self.menuIsOpen || !self.isPlaying() || self.mustStay() { continue }
                self.shown = false
                return
            }
        }
    }
}

/// Subtitles, episodes, watch party and the other players. It lies above the system's player, not inside it: in there the
/// player's own gestures come first.
struct OptionsButton: UIViewRepresentable {
    let model: PlayerModel
    let buttons: PlayerButtons

    func makeUIView(context: Context) -> MenuButton {
        // No glass here: over a film it keeps changing between dark and white with every scene
        var look = UIButton.Configuration.filled()
        look.baseBackgroundColor = UIColor(white: 0.1, alpha: 0.72); look.background.strokeColor = UIColor(white: 1, alpha: 0.16); look.background.strokeWidth = 0.7
        look.image = UIImage(systemName: "slider.horizontal.3"); look.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 15, weight: .medium)
        look.baseForegroundColor = .white; look.cornerStyle = .capsule; look.contentInsets = .zero
        let b = MenuButton(frame: .zero)
        b.configuration = look
        b.showsMenuAsPrimaryAction = true; b.accessibilityLabel = "Subtitles, episodes and watch party"; b.accessibilityIdentifier = "options"
        b.menu = UIMenu(children: [UIDeferredMenuElement.uncached { [weak model] done in MainActor.assumeIsolated { done(model.map(OptionsButton.menu) ?? []) } }])
        b.opened = { [weak buttons] open in buttons?.menu(open: open) }
        #if DEBUG
        if Frames.isOn { b.countForTests(); Frames.shared.pauseFilm = { [weak model] in model?.player.pause() } }
        #endif
        return b
    }
    func updateUIView(_ b: MenuButton, context: Context) {}
    func sizeThatFits(_ proposal: ProposedViewSize, uiView: MenuButton, context: Context) -> CGSize? { CGSize(width: 44, height: 44) }

    static func menu(_ m: PlayerModel) -> [UIMenuElement] {
        var out: [UIMenuElement] = []
        var subtitleItems: [UIMenuElement] = [
            UIAction(title: "Off", state: m.subtitle == nil ? .on : .off) { _ in m.choose(nil) }
        ]
        subtitleItems += m.subtitles.map { s in
            UIAction(title: s.name, subtitle: s.providerName, state: s == m.subtitle ? .on : .off) { _ in m.choose(s) }
        }
        var findItems: [UIMenuElement] = [
            UIAction(
                title: m.isFindingSubtitles ? "Finding subtitles…" : "Find online subtitles",
                image: UIImage(systemName: "magnifyingglass"),
                attributes: m.isFindingSubtitles ? .disabled : []
            ) { _ in m.findOnlineSubtitles() }
        ]
        if let status = m.subtitleStatus {
            findItems.append(UIAction(title: status, attributes: .disabled) { _ in })
        }
        subtitleItems.append(UIMenu(options: .displayInline, children: findItems))
        out.append(UIMenu(title: "Subtitles", image: UIImage(systemName: "captions.bubble"), children: subtitleItems))

        let hasEmbeddedTracks = m.tracks.count > 1
        let embeddedCodes = Set(hasEmbeddedTracks ? m.tracks.compactMap(\.code) : [])
        let extraServerAudio = hasEmbeddedTracks
            ? m.serverAudioChoices.filter { !embeddedCodes.contains($0.code) }
            : m.serverAudioChoices
        if hasEmbeddedTracks || m.serverAudioChoices.count > 1 {
            var soundItems: [UIMenuElement] = []
            let now = m.track?.option
            let embeddedActions = hasEmbeddedTracks ? m.tracks.map { t in
                UIAction(title: t.name, state: t.option == now ? .on : .off) { _ in m.choose(t) }
            } : []
            let serverActive = m.activeServerAudioCode
            let serverActions = extraServerAudio.map { choice in
                let isSelected = (!hasEmbeddedTracks || now == nil) && choice.code == serverActive
                return UIAction(title: choice.label, state: isSelected ? .on : .off) { _ in m.switchServerAudio(choice.code) }
            }
            if !embeddedActions.isEmpty && !serverActions.isEmpty {
                soundItems.append(UIMenu(title: "In this stream", options: .displayInline, children: embeddedActions))
                soundItems.append(UIMenu(title: "Other sources", options: .displayInline, children: serverActions))
            } else {
                soundItems = embeddedActions + serverActions
            }
            if !soundItems.isEmpty {
                out.append(UIMenu(title: "Sound", image: UIImage(systemName: "waveform"), children: soundItems))
            }
        }
        if m.page?.card.isAnime == true {
            let sub = UIAction(title: "Sub", state: m.isDub ? .off : .on) { _ in m.switchAudio(dub: false) }
            let dub = UIAction(title: "Dub", state: m.isDub ? .on : .off) { _ in m.switchAudio(dub: true) }
            out.append(UIMenu(title: "Audio", image: UIImage(systemName: "speaker.wave.2"), children: [sub, dub]))
        }
        if m.qualities.count > 1 {
            let activeQ = m.activeQuality
            out.append(UIMenu(title: "Quality", image: UIImage(systemName: "sparkles.tv"), children: m.qualities.map { q in UIAction(title: q, state: q == activeQ ? .on : .off) { _ in m.change(to: q) } }))
        }
        if m.party.isOn {
            let who = UIAction(title: m.party.people.map(\.name).formatted(), attributes: .disabled) { _ in }
            let invite = UIAction(title: "Invite", image: UIImage(systemName: "square.and.arrow.up")) { _ in m.party.showsInvite = true }
            let leave = UIAction(title: "Leave", image: UIImage(systemName: "rectangle.portrait.and.arrow.right")) { _ in m.party.leave() }
            let end = UIAction(title: "End for everyone", image: UIImage(systemName: "xmark"), attributes: .destructive) { _ in m.party.endForAll() }
            out.append(UIMenu(title: "Watch party", image: UIImage(systemName: "person.2.wave.2"), children: [who, invite, leave] + (m.party.isMine ? [end] : [])))
        } else { out.append(UIAction(title: "Start a watch party", image: UIImage(systemName: "person.2.wave.2")) { _ in Task { await m.startParty() } }) }
        if let n = m.next { out.append(UIAction(title: "Next episode", image: UIImage(systemName: "forward.end")) { _ in m.play(n.s, n.e) }) }
        if let p = m.previous { out.append(UIAction(title: "Previous episode", image: UIImage(systemName: "backward.end")) { _ in m.play(p.s, p.e) }) }
        if !m.fromAll && m.page?.card.isAnime == false {
            out.append(UIAction(title: "Try all sources", image: UIImage(systemName: "arrow.triangle.2.circlepath")) { _ in m.tryAllSources() })
        }
        if !m.webOptions.isEmpty || m.activeSourceLabel != nil {
            let isApp = m.phase == .app
            var players: [UIMenuElement] = [
                UIAction(title: "App player", subtitle: isApp ? m.activeSourceLabel : nil, image: UIImage(systemName: "play.rectangle"), state: isApp ? .on : .off) { _ in m.useApp() }
            ]
            players += m.webOptions.map { o in
                let title = o.label.isEmpty ? o.id : o.label
                return UIAction(title: title, state: !isApp && o == m.webOption ? .on : .off) { _ in m.useWeb(o) }
            }
            out.append(UIMenu(title: "Players", image: UIImage(systemName: "server.rack"), children: players))
        }
        return out
    }

    final class MenuButton: UIButton {
        var opened: ((Bool) -> Void)?
        override func contextMenuInteraction(_ i: UIContextMenuInteraction, willDisplayMenuFor c: UIContextMenuConfiguration, animator: (any UIContextMenuInteractionAnimating)?) {
            super.contextMenuInteraction(i, willDisplayMenuFor: c, animator: animator); opened?(true); timesOpened += 1; tell()
        }
        override func contextMenuInteraction(_ i: UIContextMenuInteraction, willEndFor c: UIContextMenuConfiguration, animator: (any UIContextMenuInteractionAnimating)?) {
            super.contextMenuInteraction(i, willEndFor: c, animator: animator); opened?(false)
        }
        /// For the tests: whether a finger arrived here at all, and whether the menu came
        private var counts = false, touches = 0, timesOpened = 0
        func countForTests() {
            counts = true
            addAction(UIAction { [weak self] _ in self?.touches += 1; self?.tell() }, for: .touchDown)
            Task { [weak self] in while let button = self { button.tell(); try? await Task.sleep(for: .seconds(2)) } }
        }
        private func tell() {
            #if DEBUG
            if counts { accessibilityValue = "touched \(touches), opened \(timesOpened), moving: \(Frames.moving())" }
            #endif
        }
    }
}

/// The player of iOS itself: gestures, picture in picture, AirPlay, speed, all as people know them
struct AppPlayer: UIViewControllerRepresentable {
    let model: PlayerModel
    let buttons: PlayerButtons

    func makeCoordinator() -> Coordinator { Coordinator(buttons) }
    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let c = AVPlayerViewController()
        c.player = model.player
        c.allowsPictureInPicturePlayback = true
        c.canStartPictureInPictureAutomaticallyFromInline = true
        c.updatesNowPlayingInfoCenter = true
        c.delegate = context.coordinator
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tapped))
        tap.cancelsTouchesInView = false; tap.delegate = context.coordinator
        c.view.addGestureRecognizer(tap)
        buttons.system = { [weak c] in c.flatMap { AppPlayer.showsButtons($0.view) } }
        return c
    }

    /// The system does not say when its buttons come and go, but it can be seen: they are controls, and they fade out.
    /// Nil when it has none (yet).
    static func showsButtons(_ view: UIView) -> Bool? {
        var hasAny = false
        func look(_ v: UIView, _ visible: Bool) -> Bool {
            let visible = visible && !v.isHidden && v.alpha > 0.01
            if v is UIControl { hasAny = true; if visible { return true } }
            return v.subviews.contains { look($0, visible) }
        }
        let shown = look(view, true)
        return hasAny ? shown : nil
    }
    func updateUIViewController(_ c: AVPlayerViewController, context: Context) {}

    @MainActor final class Coordinator: NSObject, AVPlayerViewControllerDelegate, UIGestureRecognizerDelegate {
        private let buttons: PlayerButtons
        init(_ buttons: PlayerButtons) { self.buttons = buttons }

        /// Picture in picture goes on from this screen; closing it would end the film
        nonisolated func playerViewControllerShouldAutomaticallyDismissAtPictureInPictureStart(_ c: AVPlayerViewController) -> Bool { false }

        @objc func tapped() { buttons.tapped() }
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool { !(touch.view is UIControl) }
    }
}

struct WebEvent { let event: String, time: Double?, length: Double?, season: Int?, episode: Int?; var isPStream = false }

/// Same 53 ad / tracker / pop-under domains blocked by Android's AdBlocklist (`SniffRules.kt`).
@MainActor private enum AdBlocker {
    private static let id = "cinebase.adblock.v1"
    private static var compiled: WKContentRuleList?
    private static var loading = false
    private static var waiters: [(WKContentRuleList?) -> Void] = []

    static let domains: [String] = [
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "adservice.google.com",
        "google-analytics.com", "googletagmanager.com", "googletagservices.com", "imasdk.googleapis.com",
        "amazon-adsystem.com", "adnxs.com", "adsrvr.org", "criteo.com", "criteo.net", "pubmatic.com",
        "rubiconproject.com", "openx.net", "taboola.com", "outbrain.com", "revcontent.com", "mgid.com",
        "popads.net", "popcash.net", "propellerads.com", "propellerclick.com", "adsterra.com",
        "adsterratools.com", "exoclick.com", "exosrv.com", "juicyads.com", "trafficjunky.net",
        "trafficstars.com", "hilltopads.net", "a-ads.com", "onclickads.net", "onclkds.com",
        "adcash.com", "clickadu.com", "admaven.com", "ad-maven.com", "richpush.co", "pushame.com",
        "monetag.com", "galaksion.com", "yandex.ru", "mc.yandex.ru", "hotjar.com", "scorecardresearch.com",
        "quantserve.com", "zedo.com", "adform.net", "bidswitch.net", "casalemedia.com", "smartadserver.com",
    ]

    static func rulesJSON() -> String {
        let entries = domains.map { domain in
            let escaped = domain.replacingOccurrences(of: ".", with: "\\\\.")
            return "{\"trigger\":{\"url-filter\":\"^https?://([a-z0-9-]+\\\\.)*\(escaped)[:/?]\",\"url-filter-is-case-sensitive\":false},\"action\":{\"type\":\"block\"}}"
        }
        return "[\(entries.joined(separator: ","))]"
    }

    static func load(_ done: @escaping (WKContentRuleList?) -> Void) {
        if let compiled { done(compiled); return }
        waiters.append(done)
        guard !loading else { return }
        loading = true
        let finish: (WKContentRuleList?) -> Void = { list in
            compiled = list
            loading = false
            let pending = waiters; waiters = []
            pending.forEach { $0(list) }
        }
        WKContentRuleListStore.default().lookUpContentRuleList(forIdentifier: id) { existing, _ in
            Task { @MainActor in
                if let existing { finish(existing); return }
                WKContentRuleListStore.default().compileContentRuleList(forIdentifier: id, encodedContentRuleList: rulesJSON()) { list, _ in
                    Task { @MainActor in finish(list) }
                }
            }
        }
    }
}

/// The website's players, inside the same frame the website puts around them. Pop-ups, redirects and known ad hosts are blocked.
struct WebPlayer: UIViewRepresentable {
    let url: URL
    var onEvent: ((WebEvent) -> Void)?

    func makeCoordinator() -> Coordinator { Coordinator(onEvent) }

    func makeUIView(context: Context) -> WKWebView {
        let c = WKWebViewConfiguration()
        c.allowsInlineMediaPlayback = true
        c.allowsPictureInPictureMediaPlayback = true
        c.mediaTypesRequiringUserActionForPlayback = []
        c.preferences.javaScriptCanOpenWindowsAutomatically = false
        c.preferences.isElementFullscreenEnabled = true
        c.userContentController.add(Weak(context.coordinator), name: "player")
        let v = WKWebView(frame: .zero, configuration: c)
        v.navigationDelegate = context.coordinator; v.uiDelegate = context.coordinator
        v.isOpaque = false; v.backgroundColor = .black; v.scrollView.isScrollEnabled = false; v.scrollView.contentInsetAdjustmentBehavior = .never
        let html = Self.page(url)
        let base = API.shared.server
        AdBlocker.load { [weak v] list in
            guard let v else { return }
            if let list { v.configuration.userContentController.add(list) }
            v.loadHTMLString(html, baseURL: base)
        }
        return v
    }
    func updateUIView(_ v: WKWebView, context: Context) {}
    static func dismantleUIView(_ v: WKWebView, coordinator: Coordinator) {
        v.configuration.userContentController.removeScriptMessageHandler(forName: "player")
        v.stopLoading(); v.loadHTMLString("", baseURL: nil)
    }

    static func page(_ url: URL) -> String {
        let src = url.absoluteString
            .replacingOccurrences(of: "&", with: "&amp;")
            .replacingOccurrences(of: "\"", with: "&quot;")
            .replacingOccurrences(of: "'", with: "&#39;")
            .replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;")
        let host = url.host()?.lowercased() ?? ""
        let isVidy = host == "vidy.st" || host.hasSuffix(".vidy.st")
        let isPStream = host == "embed.pstream.cfd"
        let isYouTube = host == "youtube-nocookie.com" || host.hasSuffix(".youtube-nocookie.com")
        let referrer = isPStream ? "strict-origin" : (isYouTube ? "strict-origin-when-cross-origin" : "no-referrer")
        let sandbox = isVidy ? "" : " sandbox=\"allow-scripts allow-same-origin allow-forms allow-presentation\""
        return """
        <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
        <style>html,body,iframe{margin:0;width:100%;height:100%;border:0;background:#000;overflow:hidden}</style>
        <iframe id="p" src="\(src)" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="\(referrer)"\(sandbox)></iframe>
        <script>
        addEventListener('message', e => {
          if (e.source !== document.getElementById('p').contentWindow) return;
          let m = e.data; if (typeof m === 'string') { try { m = JSON.parse(m) } catch { return } }
          if (!m || typeof m !== 'object' || m.type === 'MEDIA_DATA') return;
          const pstream = m.type === 'pstream';
          const d = m.data && typeof m.data === 'object' ? m.data : m, pick = (...v) => { const n = Number(v.find(x => x != null)); return Number.isFinite(n) ? n : null };
          const event = d.event || m.event; if (typeof event !== 'string') return;
          if (pstream && (event === 'error' || event === 'status' || event === 'media')) return;
          let vidy = false;
          try { const host = new URL(e.origin).hostname.toLowerCase(); vidy = host === 'vidy.st' || host.endsWith('.vidy.st'); } catch {}
          webkit.messageHandlers.player.postMessage({ event, pstream, time: pick(d.currentTime, m.currentTime, m.time), length: pick(d.duration, m.duration),
            season: pick(d.season, m.season, m.media && m.media.season), episode: pick(d.episode, m.episode, m.media && m.media.episode), anime: /\\/anime\\//.test(document.getElementById('p').src), vidy });
        });
        </script>
        """
    }

    /// WebKit keeps message handlers alive; this breaks the circle
    final class Weak: NSObject, WKScriptMessageHandler {
        weak var target: Coordinator?
        init(_ t: Coordinator) { target = t }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.got(m.body) }
    }

    @MainActor final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let onEvent: ((WebEvent) -> Void)?
        init(_ onEvent: ((WebEvent) -> Void)?) { self.onEvent = onEvent }

        func got(_ body: Any) {
            guard let d = body as? [String: Any], let event = d["event"] as? String else { return }
            func int(_ k: String) -> Int? { (d[k] as? Double).map { Int($0) } }
            var s = int("season"), e = int("episode")
            // For anime Vidy says the episode in "season" and always 1 in "episode"
            if d["anime"] as? Bool == true, d["vidy"] as? Bool == true { if let real = s, real > 0 { e = real }; s = nil }
            onEvent?(WebEvent(event: event, time: d["time"] as? Double, length: d["length"] as? Double, season: s, episode: e, isPStream: d["pstream"] as? Bool == true))
        }

        /// The frame around the player never goes anywhere else, whatever an advert tries
        func webView(_ v: WKWebView, decidePolicyFor a: WKNavigationAction) async -> WKNavigationActionPolicy {
            guard let to = a.request.url else { return .cancel }
            if a.targetFrame?.isMainFrame == true { return to == API.shared.server || to.scheme == "about" || to.host() == API.shared.server.host() ? .allow : .cancel }
            if a.targetFrame == nil { return .cancel } // a pop-up
            return ["https", "http", "about", "blob", "data"].contains(to.scheme ?? "") ? .allow : .cancel
        }
        func webView(_ v: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? { nil }
    }
}

struct TrailerView: View {
    let video: Video
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.black.ignoresSafeArea()
            if let u = URL(string: "https://www.youtube-nocookie.com/embed/\(video.id)?autoplay=1&playsinline=1&rel=0") { WebPlayer(url: u).ignoresSafeArea() }
            RoundButton(icon: "xmark", label: "Close", size: 42) { dismiss() }.padding(16)
        }
        .statusBarHidden()
        .onAppear { AppDelegate.isPlaying = true }.onDisappear { AppDelegate.isPlaying = false }
    }
}
