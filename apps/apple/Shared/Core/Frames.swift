#if DEBUG
import SwiftUI

/// Counts late pictures while somebody scrolls. Only in test builds, started with `-frames`.
/// The test says when to start and stop with a system-wide notification, so that nothing has to be tapped on the page.
@MainActor
final class Frames: NSObject {
    static let shared = Frames()
    static var isOn: Bool { ProcessInfo.processInfo.arguments.contains("-frames") }
    private var link: CADisplayLink?
    private var last: CFTimeInterval = 0
    private(set) var count = 0, late = 0, worst = 0.0
    private var tell: ((String) -> Void)?
    /// So that a test can go through the player's buttons at leisure
    var pauseFilm: (() -> Void)?

    func listen(_ tell: @escaping (String) -> Void) {
        let first = self.tell == nil
        self.tell = tell
        guard first else { return }
        for name in ["cinebase.frames.start", "cinebase.frames.stop", "cinebase.film.pause"] {
            CFNotificationCenterAddObserver(CFNotificationCenterGetDarwinNotifyCenter(), nil, { _, _, name, _, _ in
                let what = (name?.rawValue as String?) ?? ""
                DispatchQueue.main.async {
                    if what.hasSuffix("start") { Frames.shared.start() } else if what.hasSuffix("stop") { Frames.shared.stop() } else { Frames.shared.pauseFilm?() }
                }
            }, name as CFString, nil, .deliverImmediately)
        }
    }
    private func start() {
        count = 0; late = 0; worst = 0; last = 0
        link?.invalidate()
        link = CADisplayLink(target: self, selector: #selector(tick)); link?.add(to: .main, forMode: .common)
        tell?("counting")
    }
    private func stop() {
        link?.invalidate(); link = nil
        tell?("\(count) frames, \(late) late, longest \(Int(worst * 1000)) ms")
    }
    /// What is being animated right now. The test robot waits until nothing is.
    static func moving() -> String {
        var found: [String] = []
        func look(_ layer: CALayer) {
            if let keys = layer.animationKeys(), !keys.isEmpty {
                let owner: AnyObject = (layer.delegate as AnyObject?) ?? layer
                found.append("\(type(of: owner)) \(keys.prefix(2).joined(separator: "+"))")
            }
            for l in layer.sublayers ?? [] { look(l) }
        }
        for scene in UIApplication.shared.connectedScenes { for w in (scene as? UIWindowScene)?.windows ?? [] { look(w.layer) } }
        return found.isEmpty ? "nothing" : "\(found.count): " + found.prefix(4).joined(separator: ", ")
    }
    @objc private func tick(_ l: CADisplayLink) {
        defer { last = l.timestamp }
        guard last > 0 else { return }
        let took = l.timestamp - last, due = max(l.duration, 1.0 / 120)
        count += 1
        if took > due * 1.6 { late += 1 }
        worst = max(worst, took)
    }
}

struct FramesBadge: View {
    @State private var text = "not started"
    var body: some View {
        if Frames.isOn { Text(text).font(.caption2).opacity(0.02).allowsHitTesting(false).accessibilityIdentifier("frames").onAppear { Frames.shared.listen { text = $0 } } }
    }
}
#endif
