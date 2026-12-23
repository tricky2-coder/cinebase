#if DEBUG
import SwiftUI

/// Counts late pictures while somebody scrolls. Only in test builds, started with `-frames`.
@MainActor
final class Frames: NSObject {
    static let shared = Frames()
    static var isOn: Bool { ProcessInfo.processInfo.arguments.contains("-frames") }
    private var link: CADisplayLink?
    private var last: CFTimeInterval = 0
    private(set) var count = 0, late = 0, worst = 0.0

    func start() {
        count = 0; late = 0; worst = 0; last = 0
        link?.invalidate()
        link = CADisplayLink(target: self, selector: #selector(tick)); link?.add(to: .main, forMode: .common)
    }
    @objc private func tick(_ l: CADisplayLink) {
        defer { last = l.timestamp }
        guard last > 0 else { return }
        let took = l.timestamp - last, due = max(l.duration, 1.0 / 120)
        count += 1
        if took > due * 1.6 { late += 1 }
        worst = max(worst, took)
    }
    var report: String { "\(count) frames, \(late) late, longest \(Int(worst * 1000)) ms" }
}

struct FramesBadge: View {
    @State private var text = "frames"
    var body: some View {
        if Frames.isOn {
            Button(text) { text = Frames.shared.report; Frames.shared.start() }.font(.caption2).padding(6).background(.black.opacity(0.6))
                .opacity(0.02).accessibilityIdentifier("frames").onAppear { Frames.shared.start() }
        }
    }
}
#endif
