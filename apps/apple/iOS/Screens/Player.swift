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
    @Environment(Preferences.self) private var preferences

    var body: some View {
        ZStack {
            switch model.phase {
            case .finding: finding
            case .app: AppPlayer(model: model).ignoresSafeArea()
            case .web(let url): WebPlayer(url: url) { model.webReported(event: $0.event, time: $0.time, length: $0.length, season: $0.season, episode: $0.episode) }.id(url).ignoresSafeArea()
            case .failed(let why): failed(why)
            }
            if model.phase == .app, let line = model.line { SubtitleLine(text: line) }
            PartyNotice(party: model.party)
            if model.party.showsInvite, let link = model.party.link { InviteCard(party: model.party, link: link) }
            VStack { bar; Spacer(); bottom }.padding(.horizontal, 18).padding(.vertical, 12)
        }
        .statusBarHidden()
        .accessibilityIdentifier("player")
    }

    private var isApp: Bool { model.phase == .app }

    /// The system's player brings its own close button; the others need one
    private var bar: some View {
        HStack(spacing: 10) {
            if !isApp { RoundButton(icon: "xmark", label: "Close", size: 42) { dismiss() }.accessibilityIdentifier("close") }
            if case .web = model.phase {
                VStack(alignment: .leading, spacing: 1) { Text(model.title).font(.subheadline.weight(.semibold)).lineLimit(1); if let s = model.subtitleLine { Text(s).font(.caption).foregroundStyle(Color.muted).lineLimit(1) } }.shadow(color: .black, radius: 3)
            }
            Spacer()
            if case .web = model.phase {
                if let n = model.next { RoundButton(icon: "forward.end.fill", label: "Next episode", size: 42) { model.play(n.s, n.e) } }
                servers
            }
        }
    }

    private var servers: some View {
        Menu {
            Button("App player", systemImage: "play.rectangle") { model.useApp() }
            Section("Web players") { ForEach(model.webOptions) { o in Button { model.useWeb(o) } label: { if o == model.webOption { Label(o.label, systemImage: "checkmark") } else { Text(o.label) } } } }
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

    private var finding: some View {
        VStack(spacing: 18) {
            ProgressView().controlSize(.large)
            VStack(spacing: 4) { Text(model.title.isEmpty ? "Getting ready…" : model.title).font(.headline); Text(model.subtitleLine ?? "Looking for the best stream").font(.subheadline).foregroundStyle(Color.muted) }.multilineTextAlignment(.center)
            if !model.webOptions.isEmpty, preferences.player != .app { Button("Use the web player") { model.useWeb() }.buttonStyle(MainButton(filled: false)) }
        }.padding(30)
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

/// The player of iOS itself: gestures, picture in picture, AirPlay, speed, all as people know them
struct AppPlayer: UIViewControllerRepresentable {
    let model: PlayerModel

    func makeCoordinator() -> Coordinator { Coordinator(model) }
    func makeUIViewController(context: Context) -> AVPlayerViewController {
        let c = AVPlayerViewController()
        c.player = model.player
        c.allowsPictureInPicturePlayback = true
        c.canStartPictureInPictureAutomaticallyFromInline = true
        c.updatesNowPlayingInfoCenter = true
        c.delegate = context.coordinator
        var look: UIButton.Configuration
        if #available(iOS 26, *) { look = .glass() } else { look = .filled(); look.baseBackgroundColor = UIColor(white: 0.15, alpha: 0.75) }
        look.image = UIImage(systemName: "slider.horizontal.3"); look.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: 15, weight: .medium)
        look.baseForegroundColor = .white; look.cornerStyle = .capsule; look.contentInsets = .zero
        let options = UIButton(configuration: look)
        options.showsMenuAsPrimaryAction = true; options.accessibilityLabel = "Subtitles, episodes and watch party"; options.accessibilityIdentifier = "options"
        options.menu = UIMenu(children: [UIDeferredMenuElement.uncached { [weak model] done in MainActor.assumeIsolated { done(model.map(Coordinator.menu) ?? []) } }])
        options.translatesAutoresizingMaskIntoConstraints = false
        context.coordinator.bar = options
        context.coordinator.attach(to: c)
        return c
    }
    func updateUIViewController(_ c: AVPlayerViewController, context: Context) {}

    @MainActor final class Coordinator: NSObject, AVPlayerViewControllerDelegate, UIGestureRecognizerDelegate {
        let model: PlayerModel
        var bar: UIView?
        private var hiding: Task<Void, Never>?
        private var shownAt = Date.now
        init(_ model: PlayerModel) { self.model = model }

        /// Picture in picture goes on from this screen; closing it would end the film
        nonisolated func playerViewControllerShouldAutomaticallyDismissAtPictureInPictureStart(_ c: AVPlayerViewController) -> Bool { false }

        /// Our button comes and goes with a tap, like the system's. It sits below the volume, where the system has nothing.
        func attach(to c: AVPlayerViewController) {
            guard let bar else { return }
            c.view.addSubview(bar)
            let down: CGFloat = UIDevice.current.userInterfaceIdiom == .pad ? 108 : 81
            NSLayoutConstraint.activate([bar.trailingAnchor.constraint(equalTo: c.view.safeAreaLayoutGuide.trailingAnchor, constant: -21), bar.centerYAnchor.constraint(equalTo: c.view.safeAreaLayoutGuide.topAnchor, constant: down), bar.widthAnchor.constraint(equalToConstant: 44), bar.heightAnchor.constraint(equalToConstant: 44)])
            let tap = UITapGestureRecognizer(target: self, action: #selector(tapped))
            tap.cancelsTouchesInView = false; tap.delegate = self
            c.view.addGestureRecognizer(tap)
            hideSoon()
        }
        /// The system hides its buttons a little earlier than we do: a late tap brings them back, so it must not hide ours
        @objc private func tapped() { set(bar?.alpha == 0 || Date.now.timeIntervalSince(shownAt) > 2) }
        private func set(_ on: Bool) {
            UIView.animate(withDuration: 0.2) { self.bar?.alpha = on ? 1 : 0 }
            if on { shownAt = .now; hideSoon() } else { hiding?.cancel() }
        }
        private func hideSoon() {
            hiding?.cancel()
            // Whoever moves from button to button with VoiceOver or a switch needs it to stay
            if UIAccessibility.isVoiceOverRunning || UIAccessibility.isSwitchControlRunning { return }
            #if DEBUG
            let seconds = Frames.isOn ? 12 : 3 // the test computers are slow
            #else
            let seconds = 3
            #endif
            hiding = Task { [weak self] in try? await Task.sleep(for: .seconds(seconds)); if !Task.isCancelled, self?.model.player.timeControlStatus == .playing { self?.set(false) } }
        }
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
        func gestureRecognizer(_ g: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool { !(touch.view is UIControl) }

        static func menu(_ m: PlayerModel) -> [UIMenuElement] {
            var out: [UIMenuElement] = []
            if !m.subtitles.isEmpty {
                let off = UIAction(title: "Off", state: m.subtitle == nil ? .on : .off) { _ in m.choose(nil) }
                out.append(UIMenu(title: "Subtitles", image: UIImage(systemName: "captions.bubble"), children: [off] + m.subtitles.map { s in UIAction(title: s.name, state: s == m.subtitle ? .on : .off) { _ in m.choose(s) } }))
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
            if !m.webOptions.isEmpty { out.append(UIMenu(title: "Web players", image: UIImage(systemName: "server.rack"), children: m.webOptions.map { o in UIAction(title: o.label) { _ in m.useWeb(o) } })) }
            return out
        }
    }
}

struct WebEvent { let event: String, time: Double?, length: Double?, season: Int?, episode: Int? }

/// The website's players, inside the same frame the website puts around them. Pop-ups and redirects are blocked.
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
        v.loadHTMLString(Self.page(url), baseURL: API.shared.server)
        return v
    }
    func updateUIView(_ v: WKWebView, context: Context) {}
    static func dismantleUIView(_ v: WKWebView, coordinator: Coordinator) {
        v.configuration.userContentController.removeScriptMessageHandler(forName: "player")
        v.stopLoading(); v.loadHTMLString("", baseURL: nil)
    }

    static func page(_ url: URL) -> String {
        let src = url.absoluteString.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "\"", with: "&quot;")
        return """
        <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
        <style>html,body,iframe{margin:0;width:100%;height:100%;border:0;background:#000;overflow:hidden}</style>
        <iframe id="p" src="\(src)" allow="autoplay; fullscreen; encrypted-media; picture-in-picture" allowfullscreen referrerpolicy="origin"></iframe>
        <script>
        addEventListener('message', e => {
          if (e.source !== document.getElementById('p').contentWindow) return;
          let m = e.data; if (typeof m === 'string') { try { m = JSON.parse(m) } catch { return } }
          if (!m || typeof m !== 'object' || m.type === 'MEDIA_DATA') return;
          const d = m.data && typeof m.data === 'object' ? m.data : m, pick = (...v) => { const n = Number(v.find(x => x != null)); return Number.isFinite(n) ? n : null };
          const event = d.event || m.event; if (typeof event !== 'string') return;
          webkit.messageHandlers.player.postMessage({ event, time: pick(d.currentTime, m.currentTime, m.time), length: pick(d.duration, m.duration),
            season: pick(d.season, m.season, m.media && m.media.season), episode: pick(d.episode, m.episode, m.media && m.media.episode), anime: /\\/anime\\//.test(document.getElementById('p').src), vidy: /vidy/.test(e.origin) });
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
            onEvent?(WebEvent(event: event, time: d["time"] as? Double, length: d["length"] as? Double, season: s, episode: e))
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
