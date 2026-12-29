import AVKit
import SwiftUI

struct PlayerScreen: View {
    let request: PlayRequest
    @State private var model: PlayerModel?
    @Environment(Preferences.self) private var preferences
    @Environment(Session.self) private var session
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            if let model {
                switch model.phase {
                case .app:
                    SystemPlayer(
                        model: model,
                        skip: model.skip,
                        countdown: model.countdown,
                        party: model.party.isOn,
                        people: model.party.people.count,
                        tracks: model.tracks.count,
                        activeTrack: model.track?.name,
                        serverAudio: model.serverAudioChoices,
                        activeServerAudio: model.activeServerAudioCode,
                        isDub: model.isDub,
                        subtitles: model.subtitles,
                        activeSubtitle: model.subtitle?.url,
                        findingSubtitles: model.isFindingSubtitles,
                        subtitleStatus: model.subtitleStatus,
                        qualities: model.qualities,
                        activeQuality: model.activeQuality
                    ).ignoresSafeArea()
                case .finding, .web:
                    VStack(spacing: 30) { ProgressView(); Text(model.title).font(.title3.weight(.semibold)); Text(model.asksAll ? "Asking all sources. This can take up to a minute." : (model.subtitleLine ?? "Looking for the best stream")).foregroundStyle(Color.muted) }
                case .failed(let why):
                    VStack(spacing: 30) {
                        Image(systemName: "play.slash").font(.system(size: 80, weight: .light)).foregroundStyle(Color.dim)
                        Text("This isn’t playing").font(.title3.weight(.semibold)); Text(why).font(.callout).foregroundStyle(Color.muted).multilineTextAlignment(.center).frame(maxWidth: 1000)
                        HStack(spacing: 24) {
                            Button("Try again") { model.retry() }
                            if !model.fromAll && model.page?.card.isAnime == false { Button("Try all sources") { model.tryAllSources() } }
                            Button("Back") { dismiss() }
                        }.pills()
                    }
                }
                if model.phase == .app, let t = model.party.notice ?? model.party.waitingFor {
                    VStack { Label(t, systemImage: "person.2.fill").font(.headline).padding(.horizontal, 32).padding(.vertical, 18).glass(Capsule()); Spacer() }.padding(.top, 50).allowsHitTesting(false)
                }
                if model.party.showsInvite, let link = model.party.link {
                    HStack { Spacer(); TVInvite(link: link, code: model.party.code ?? "") }.padding(70).allowsHitTesting(false)
                        .task { try? await Task.sleep(for: .seconds(40)); model.party.showsInvite = false }
                }
                if model.phase == .app, let line = model.line {
                    VStack { Spacer(); Text(line).font(.system(size: 46, weight: .semibold)).multilineTextAlignment(.center).shadow(color: .black, radius: 2).shadow(color: .black, radius: 5).padding(.bottom, 70) }.allowsHitTesting(false).accessibilityHidden(true)
                }
            }
        }
        .overlay(alignment: .bottom) { ToastView().allowsHitTesting(false) }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true; if model == nil { let m = PlayerModel(request, preferences: preferences, session: session); model = m; m.start() } }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false; model?.stop() }
        .accessibilityIdentifier("player")
    }
}

struct TVInvite: View {
    let link: URL
    let code: String
    @State private var picture: UIImage?
    var body: some View {
        VStack(spacing: 22) {
            Text("Watch together").font(.headline)
            if let picture { Image(uiImage: picture).interpolation(.none).resizable().frame(width: 260, height: 260).padding(16).background(.white, in: .rect(cornerRadius: 18)) }
            Text("Scan to join, or enter this code").font(.caption).foregroundStyle(Color.muted)
            Text(code).font(.system(size: 34, weight: .bold, design: .monospaced))
        }.padding(36).glass(RoundedRectangle(cornerRadius: 36)).onAppear { picture = QR.image(link.absoluteString) }
    }
}

/// tvOS has places of its own for "Skip Intro", subtitles and the next episode
struct SystemPlayer: UIViewControllerRepresentable {
    let model: PlayerModel
    let skip: Marker?
    let countdown: Int?
    // Only here so that the menus are made again when they change
    let party: Bool
    let people: Int
    let tracks: Int
    let activeTrack: String?
    let serverAudio: [PlayerModel.AudioChoice]
    let activeServerAudio: String?
    let isDub: Bool
    let subtitles: [Streams.Subtitle]
    let activeSubtitle: String?
    let findingSubtitles: Bool
    let subtitleStatus: String?
    let qualities: [String]
    let activeQuality: String

    func makeUIViewController(context: Context) -> AVPlayerViewController { let c = AVPlayerViewController(); c.player = model.player; return c }
    func updateUIViewController(_ c: AVPlayerViewController, context: Context) {
        let m = model
        if let n = countdown, let next = m.next {
            c.contextualActions = [UIAction(title: "Next episode in \(n)", image: UIImage(systemName: "forward.end")) { _ in m.play(next.s, next.e) }, UIAction(title: "Stay here") { _ in m.stay() }]
        } else if let s = skip { c.contextualActions = [UIAction(title: s.type == "outro" && m.next != nil ? "Next episode" : s.label, image: UIImage(systemName: "forward.end")) { _ in m.jump(over: s) }] }
        else { c.contextualActions = [] }
        var items: [UIMenuElement] = []
        var subtitleItems: [UIMenuElement] = [
            UIAction(title: "Off", state: m.subtitle == nil ? .on : .off) { _ in m.choose(nil) }
        ]
        subtitleItems += m.subtitles.map { s in
            UIAction(title: s.name, state: s == m.subtitle ? .on : .off) { _ in m.choose(s) }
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
        items.append(UIMenu(title: "Subtitles", image: UIImage(systemName: "captions.bubble"), children: subtitleItems))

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
                items.append(UIMenu(title: "Sound", image: UIImage(systemName: "waveform"), children: soundItems))
            } else {
                soundItems = embeddedActions + serverActions
                if !soundItems.isEmpty {
                    items.append(UIMenu(title: "Sound", image: UIImage(systemName: "waveform"), options: .singleSelection, children: soundItems))
                }
            }
        }
        if m.page?.card.isAnime == true {
            let sub = UIAction(title: "Sub", state: m.isDub ? .off : .on) { _ in m.switchAudio(dub: false) }
            let dub = UIAction(title: "Dub", state: m.isDub ? .on : .off) { _ in m.switchAudio(dub: true) }
            items.append(UIMenu(title: "Audio", image: UIImage(systemName: "speaker.wave.2"), options: .singleSelection, children: [sub, dub]))
        }
        if m.qualities.count > 1 {
            let activeQ = m.activeQuality
            items.append(UIMenu(title: "Quality", image: UIImage(systemName: "sparkles.tv"), options: .singleSelection, children:
                m.qualities.map { q in UIAction(title: q, state: q == activeQ ? .on : .off) { _ in m.change(to: q) } }))
        }
        if m.party.isOn {
            let who = UIAction(title: m.party.people.map(\.name).formatted(), attributes: .disabled) { _ in }
            let invite = UIAction(title: m.party.showsInvite ? "Hide the invite" : "Show the invite") { _ in m.party.showsInvite.toggle() }
            let leave = UIAction(title: "Leave") { _ in m.party.leave() }, end = UIAction(title: "End for everyone", attributes: .destructive) { _ in m.party.endForAll() }
            items.append(UIMenu(title: "Watch party", image: UIImage(systemName: "person.2.wave.2"), children: [who, invite, leave] + (m.party.isMine ? [end] : [])))
        } else { items.append(UIAction(title: "Start a watch party", image: UIImage(systemName: "person.2.wave.2")) { _ in Task { await m.startParty() } }) }
        if let p = m.previous { items.append(UIAction(title: "Previous episode", image: UIImage(systemName: "backward.end")) { _ in m.play(p.s, p.e) }) }
        if let n = m.next { items.append(UIAction(title: "Next episode", image: UIImage(systemName: "forward.end")) { _ in m.play(n.s, n.e) }) }
        c.transportBarCustomMenuItems = items
    }
}
