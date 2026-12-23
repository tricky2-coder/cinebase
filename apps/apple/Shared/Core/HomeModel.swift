import SwiftUI

/// Home: opens with what it showed last time, then brings itself up to date
@MainActor @Observable
final class HomeModel {
    private(set) var feed: Feed?
    private(set) var rows: [Row] = []
    private(set) var watching: [Watching] = []
    private(set) var myList: [Card] = []
    private(set) var problem: String?
    /// What was picked in "Movies on Netflix ▾"
    private(set) var picked: [String: String] = [:]
    @ObservationIgnored private var asked = Set<String>()
    @ObservationIgnored private var waiting: [String] = []
    @ObservationIgnored private var sending: Task<Void, Never>?
    @ObservationIgnored private var loadedAt = Date.distantPast

    func load(fresh: Bool = false) async {
        if feed == nil, let old = await Shelf.read("feed"), let f = await Self.read(old) { show(f) }
        if !fresh, feed != nil, Date.now.timeIntervalSince(loadedAt) < 60 { return }
        do {
            let data = try await API.shared.data("GET", "feed", fresh: true)
            guard let f = await Self.read(data) else { throw APIError(kind: .server, message: "Something went wrong. Please try again.") }
            show(f)
            loadedAt = .now
            problem = nil
            await Shelf.write("feed", data)
        } catch is CancellationError {
        } catch { if feed == nil { problem = error.localizedDescription } }
    }
    func retry() async { problem = nil; await load(fresh: true) }

    private nonisolated static func read(_ data: Data) async -> Feed? { try? JSONDecoder().decode(Feed.self, from: data) }

    private func show(_ f: Feed) {
        feed = f; watching = f.continueWatching; myList = f.myList
        // Rows that were already there stay while the new ones are on their way
        let old = Dictionary(rows.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        rows = f.rows.map { r in r.items == nil ? (old[r.key] ?? r) : r }
        asked = []
        picked = [:]
    }

    /// Only the personal rows, after playing something or saving a title
    func refreshPersonal() async {
        guard feed != nil else { return }
        guard let data = try? await API.shared.data("GET", "feed", fresh: true), let f = await Self.read(data) else { return }
        withAnimation(.snappy) { watching = f.continueWatching; myList = f.myList }
        await Shelf.write("feed", data)
    }

    func removeWatching(_ w: Watching) { withAnimation(.snappy) { watching.removeAll { $0.id == w.id } } }

    /// A row came on screen. The ones below it are asked for before anybody gets there, so that quick scrolling does not run
    /// into empty rows. Asked for together: one request for several rows, and none while the next few are there.
    func need(_ key: String) {
        guard let from = rows.firstIndex(where: { $0.key == key }) else { return }
        let missing = { (r: Row) in r.items == nil && !self.asked.contains(r.key) }
        guard rows[from...].prefix(5).contains(where: missing) else { return }
        let new = rows[from...].prefix(10).filter(missing).map(\.key)
        asked.formUnion(new)
        waiting += new
        guard sending == nil else { return }
        sending = Task {
            try? await Task.sleep(for: .milliseconds(40))
            while !waiting.isEmpty {
                let keys = Array(waiting.prefix(6))
                waiting.removeFirst(keys.count)
                await fill(keys)
            }
            sending = nil
        }
    }

    private func fill(_ keys: [String]) async {
        for attempt in 0..<2 {
            do {
                let a: RowsAnswer = try await API.shared.get("rows", ["keys": keys.joined(separator: ",")], fresh: attempt > 0)
                for key in keys {
                    guard let row = a.rows[key], let i = rows.firstIndex(where: { $0.key == key }) else { continue }
                    if let row { rows[i] = row } else { rows[i].items = [] }
                    // One after the other: drawing several new rows at once takes longer than a frame lasts
                    try? await Task.sleep(for: .milliseconds(16))
                }
                if a.rows.count == keys.count { return }
            } catch { if attempt == 0 { try? await Task.sleep(for: .seconds(1)) } }
        }
        // Gave up: an empty row is not drawn
        rows = rows.map { r in var r = r; if r.items == nil, keys.contains(r.key) { r.items = [] }; return r }
    }

    /// Another service, genre or theme in the same row
    func pick(_ option: Row.Option, in row: Row) async {
        picked[row.key] = option.key
        guard let a: RowsAnswer = try? await API.shared.get("rows", ["keys": option.key]), let cards = (a.rows[option.key] ?? nil)?.items,
              picked[row.key] == option.key, let i = rows.firstIndex(where: { $0.key == row.key }) else { return }
        withAnimation(.easeOut(duration: 0.2)) { rows[i].items = cards }
    }
    func current(_ row: Row) -> Row.Option? { picked[row.key].flatMap { k in row.options.first { $0.key == k } } ?? row.options.first(where: \.on) }
}
