import SwiftUI

/// Which episodes were watched. Kept on this device, as the website keeps it in the browser.
@MainActor @Observable
final class Seen {
    private var all: Set<String> = []
    @ObservationIgnored private var key = ""
    func open(_ href: String) { key = "seen:\(UserDefaults.standard.integer(forKey: "profile")):\(href)"; all = Set(UserDefaults.standard.stringArray(forKey: key) ?? []) }
    func has(_ s: Int, _ e: Int) -> Bool { all.contains("\(s)-\(e)") }
    func set(_ s: Int, _ e: Int) { all.insert("\(s)-\(e)"); store() }
    func toggle(_ s: Int, _ e: Int) { if all.remove("\(s)-\(e)") == nil { all.insert("\(s)-\(e)") }; store() }
    private func store() { UserDefaults.standard.set(Array(all), forKey: key) }
}
