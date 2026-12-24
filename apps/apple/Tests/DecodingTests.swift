import XCTest
@testable import CineBase

/// Real answers of the server (shortened), read the way the app reads them
final class DecodingTests: XCTestCase {
    private func read<T: Decodable>(_ name: String, as type: T.Type = T.self) throws -> T {
        let url = try XCTUnwrap(Bundle(for: DecodingTests.self).url(forResource: name, withExtension: "json"), "\(name).json is not in the test bundle")
        return try JSONDecoder().decode(T.self, from: Data(contentsOf: url))
    }

    func testFeed() throws {
        let f: Feed = try read("feed")
        XCTAssertEqual(f.hero.count, 3); XCTAssertEqual(f.top10.count, 3); XCTAssertFalse(f.providers.isEmpty)
        XCTAssertTrue(f.hero.allSatisfy { !$0.title.isEmpty && $0.href.hasPrefix("/") && $0.poster != nil })
        XCTAssertFalse(f.continueWatching.isEmpty); XCTAssertFalse(f.rows.isEmpty)
    }
    func testRows() throws {
        let a: RowsAnswer = try read("rows")
        let r = try XCTUnwrap(a.rows["prov:movie"] ?? nil)
        XCTAssertEqual(r.prefix, "Movies on"); XCTAssertEqual(r.options.filter(\.on).count, 1); XCTAssertEqual(r.items?.count, 3)
        XCTAssertTrue(a.rows.keys.contains("nope")); XCTAssertNil(a.rows["nope"] ?? nil)
        XCTAssertFalse(try XCTUnwrap(a.rows["themes:movie"] ?? nil).tiles.isEmpty)
    }
    func testSeries() throws {
        let t: TitlePage = try read("title_tv")
        XCTAssertEqual(t.card.title, "Game of Thrones"); XCTAssertEqual(t.card.href, "/tv/1399"); XCTAssertEqual(t.card.mediaType, .series); XCTAssertEqual(t.historyID, "1399")
        XCTAssertTrue(t.isSeries); XCTAssertEqual(t.episodesFrom, "1399"); XCTAssertEqual(t.facts?.certificate, "TV-MA"); XCTAssertFalse(t.cast.isEmpty); XCTAssertFalse(t.facts?.videos.isEmpty ?? true)
        let step = try XCTUnwrap(t.step(from: 1, 8, by: 1)); XCTAssertEqual(step.s, 2); XCTAssertEqual(step.e, 1)
        let back = try XCTUnwrap(t.step(from: 2, 1, by: -1)); XCTAssertEqual(back.s, 1); XCTAssertEqual(back.e, 8)
        XCTAssertNil(t.step(from: 1, 1, by: -1))
    }
    func testAnime() throws {
        let t: TitlePage = try read("title_anime")
        XCTAssertTrue(t.card.isAnime); XCTAssertEqual(t.card.mediaType, .anime); XCTAssertEqual(t.anilistID, "21"); XCTAssertEqual(t.episodesFrom, "anime/21")
        XCTAssertEqual(t.season(ofEpisode: 150, given: 1), 2)
        let step = try XCTUnwrap(t.step(from: 1, 100, by: 1)); XCTAssertEqual(step.s, 2); XCTAssertEqual(step.e, 101)
        XCTAssertFalse(t.firstEpisodes.isEmpty)
    }
    func testWebPlayerAddress() throws {
        let t: TitlePage = try read("title_tv")
        let u = try XCTUnwrap(t.players.first { !$0.isDirect }?.url(season: 2, episode: 3, at: 1200)).absoluteString
        XCTAssertTrue(u.contains("/tv/1399/2/3"), u); XCTAssertTrue(u.contains("progress=1200"), u); XCTAssertFalse(u.contains("{"), u)
        XCTAssertEqual(u.components(separatedBy: "progress=").count, 2, "said twice, the web player starts from the beginning: \(u)")
    }
    func testState() throws {
        let s: TitleState = try read("state")
        XCTAssertEqual(s.progress?.s, 2); XCTAssertEqual(s.progress?.e, 3); XCTAssertEqual(s.progress?.label, "Resume S2 E3")
    }
    func testEpisodes() throws {
        XCTAssertEqual((try read("episodes") as Entries<Episode>).items.first?.name, "Winter Is Coming")
        XCTAssertFalse((try read("episodes_anime") as Entries<Episode>).items.isEmpty)
    }
    func testTheRest() throws {
        XCTAssertFalse((try read("browse") as Page).items.isEmpty); XCTAssertFalse((try read("find") as Page).items.isEmpty)
        let f: Filters = try read("filters"); XCTAssertFalse(f.genres.isEmpty); XCTAssertEqual(Set(f.genres.map(\.id)).count, f.genres.count); XCTAssertGreaterThan(f.maxYear, 2020)
        let a: AnimeHome = try read("anime_home"); XCTAssertFalse(a.hero.isEmpty); XCTAssertFalse(a.rows.isEmpty); XCTAssertFalse(a.genres.isEmpty)
        let s: Schedule = try read("anime_schedule"); XCTAssertFalse(s.days.isEmpty); XCTAssertNotNil(s.days.first?.items.first?.airingAt); XCTAssertTrue(s.days.first?.items.first?.note?.hasPrefix("Episode") ?? false)
        XCTAssertFalse((try read("calendar") as CalendarDay).shows.isEmpty)
        let l: ListIndex = try read("lists"); XCTAssertFalse(l.cards.isEmpty); XCTAssertFalse(l.tabs.isEmpty)
        let b: Bootstrap = try read("bootstrap"); XCTAssertNotNil(b.user); XCTAssertNotNil(b.active); XCTAssertFalse(b.profiles.isEmpty)
        let h: HistoryList = try read("history"); XCTAssertEqual(h.items.first?.fraction ?? 0, 0.4, accuracy: 0.01)
        let p: PersonPage = try read("person_anime"); XCTAssertEqual(p.person.name, "Atsushi Abe"); XCTAssertFalse(p.person.biography?.contains("<") ?? true); XCTAssertFalse(p.knownFor.isEmpty)
        let q: Profiles = try read("profiles"); XCTAssertFalse(q.avatars.isEmpty)
        XCTAssertNotNil(UIImage(named: q.profiles[0].picture), "the avatar is not in the app")
    }
    /// One broken entry must not empty a row
    func testBrokenEntries() throws {
        let json = #"{"items":[{"href":"/m/1","title":"Good","release_year":2026,"rating":"7.5"},{"title":"No address"},null,5,{"href":"/m/1","title":"Twice"}],"page":"2","pages":3}"#
        let p = try JSONDecoder().decode(Page.self, from: Data(json.utf8))
        XCTAssertEqual(p.items.count, 1); XCTAssertEqual(p.items[0].year, "2026"); XCTAssertEqual(p.items[0].score, "7.5"); XCTAssertEqual(p.page, 2)
    }
}
