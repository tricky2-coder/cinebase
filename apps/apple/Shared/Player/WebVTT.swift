import Foundation

/// Subtitle files (WebVTT, and SRT which only differs in its commas)
struct Subtitles: Equatable, Sendable {
    struct Cue: Equatable, Sendable { let start: Double, end: Double, text: String }
    let cues: [Cue]

    init(_ file: String) {
        var out: [Cue] = []
        let text = file.replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
        for block in text.components(separatedBy: "\n\n") {
            var lines = block.split(separator: "\n", omittingEmptySubsequences: true).map(String.init)
            guard let i = lines.firstIndex(where: { $0.contains("-->") }) else { continue }
            let times = lines[i].components(separatedBy: "-->")
            guard times.count == 2, let a = Subtitles.seconds(times[0]), let b = Subtitles.seconds(times[1]), b > a else { continue }
            lines.removeSubrange(0...i)
            let words = lines.map(Subtitles.clean).filter { !$0.isEmpty }.joined(separator: "\n")
            if !words.isEmpty { out.append(Cue(start: a, end: b, text: words)) }
        }
        cues = out.sorted { $0.start < $1.start }
    }

    /// "01:02:03.500 line:90%" or "02:03,500" -> seconds
    static func seconds(_ s: String) -> Double? {
        guard let time = s.trimmingCharacters(in: .whitespaces).split(separator: " ").first else { return nil }
        let parts = time.replacingOccurrences(of: ",", with: ".").split(separator: ":").map { Double($0) }
        guard (2...3).contains(parts.count), !parts.contains(nil) else { return nil }
        return parts.compactMap { $0 }.reduce(0) { $0 * 60 + $1 }
    }

    private static func clean(_ s: String) -> String {
        var t = s.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression).replacingOccurrences(of: #"\{\\[^}]*\}"#, with: "", options: .regularExpression)
        for (a, b) in [("&lt;", "<"), ("&gt;", ">"), ("&nbsp;", " "), ("&lrm;", ""), ("&rlm;", ""), ("&amp;", "&")] { t = t.replacingOccurrences(of: a, with: b) }
        return t.trimmingCharacters(in: .whitespaces)
    }

    /// What to show at a moment
    func text(at t: Double) -> String? {
        // The first cue that starts later: everything on screen now is right before it
        var low = 0, high = cues.count
        while low < high { let mid = (low + high) / 2; if cues[mid].start <= t { low = mid + 1 } else { high = mid } }
        let now = cues[max(0, low - 6)..<low].filter { $0.end > t }.map(\.text)
        return now.isEmpty ? nil : now.joined(separator: "\n")
    }
}
