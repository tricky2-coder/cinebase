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
                case .app: SystemPlayer(model: model, skip: model.skip, countdown: model.countdown).ignoresSafeArea()
                case .finding, .web:
                    VStack(spacing: 30) { ProgressView(); Text(model.title).font(.title3.weight(.semibold)); Text(model.subtitleLine ?? "Looking for the best stream").foregroundStyle(Color.muted) }
                case .failed(let why):
                    VStack(spacing: 30) {
                        Image(systemName: "play.slash").font(.system(size: 80, weight: .light)).foregroundStyle(Color.dim)
                        Text("This isn’t playing").font(.title3.weight(.semibold)); Text(why).font(.callout).foregroundStyle(Color.muted).multilineTextAlignment(.center).frame(maxWidth: 1000)
                        HStack(spacing: 24) { Button("Try again") { model.retry() }; Button("Back") { dismiss() } }
                    }
                }
                if model.phase == .app, let line = model.line {
                    VStack { Spacer(); Text(line).font(.system(size: 46, weight: .semibold)).multilineTextAlignment(.center).shadow(color: .black, radius: 2).shadow(color: .black, radius: 5).padding(.bottom, 70) }.allowsHitTesting(false).accessibilityHidden(true)
                }
            }
        }
        .onAppear { UIApplication.shared.isIdleTimerDisabled = true; if model == nil { let m = PlayerModel(request, preferences: preferences, session: session); model = m; m.start() } }
        .onDisappear { UIApplication.shared.isIdleTimerDisabled = false; model?.stop() }
        .accessibilityIdentifier("player")
    }
}

/// tvOS has places of its own for "Skip Intro", subtitles and the next episode
struct SystemPlayer: UIViewControllerRepresentable {
    let model: PlayerModel
    let skip: Marker?
    let countdown: Int?

    func makeUIViewController(context: Context) -> AVPlayerViewController { let c = AVPlayerViewController(); c.player = model.player; return c }
    func updateUIViewController(_ c: AVPlayerViewController, context: Context) {
        let m = model
        if let n = countdown, let next = m.next {
            c.contextualActions = [UIAction(title: "Next episode in \(n)", image: UIImage(systemName: "forward.end")) { _ in m.play(next.s, next.e) }, UIAction(title: "Stay here") { _ in m.stay() }]
        } else if let s = skip { c.contextualActions = [UIAction(title: s.type == "outro" && m.next != nil ? "Next episode" : s.label, image: UIImage(systemName: "forward.end")) { _ in m.jump(over: s) }] }
        else { c.contextualActions = [] }
        var items: [UIMenuElement] = []
        if !m.subtitles.isEmpty {
            items.append(UIMenu(title: "Subtitles", image: UIImage(systemName: "captions.bubble"), options: .singleSelection, children:
                [UIAction(title: "Off", state: m.subtitle == nil ? .on : .off) { _ in m.choose(nil) }] + m.subtitles.map { s in UIAction(title: s.name, state: s == m.subtitle ? .on : .off) { _ in m.choose(s) } }))
        }
        if let p = m.previous { items.append(UIAction(title: "Previous episode", image: UIImage(systemName: "backward.end")) { _ in m.play(p.s, p.e) }) }
        if let n = m.next { items.append(UIAction(title: "Next episode", image: UIImage(systemName: "forward.end")) { _ in m.play(n.s, n.e) }) }
        c.transportBarCustomMenuItems = items
    }
}
