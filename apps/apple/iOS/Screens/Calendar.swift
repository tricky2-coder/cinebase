import SwiftUI

/// What comes out on a day: films, episodes and anime
struct CalendarView: View {
    @State private var day = Calendar.current.startOfDay(for: .now)
    @State private var data: CalendarDay?
    @State private var loaded: Date?
    @State private var problem: String?
    @State private var picking = false
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme

    private var days: [Date] { (-3...10).compactMap { Calendar.current.date(byAdding: .day, value: $0, to: anchor) } }
    @State private var anchor = Calendar.current.startOfDay(for: .now)

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 24) {
                strip
                if let d = data {
                    PosterRowWithNotes(title: "Movies", items: d.movies)
                    PosterRowWithNotes(title: "Shows", items: d.shows)
                    PosterRowWithNotes(title: "Anime", items: d.anime)
                    if d.movies.isEmpty, d.shows.isEmpty, d.anime.isEmpty { EmptyState(icon: "calendar", title: "Nothing comes out on this day", text: "Try the days around it.") }
                } else if let problem { EmptyState(icon: "wifi.exclamationmark", title: "The calendar didn’t load", text: problem, button: "Try again") { Task { await load() } } }
                else { GhostRow(); GhostRow() }
            }.padding(.top, 6).padding(.bottom, 40)
        }
        .scrollIndicators(.hidden)
        .navigationTitle(day.formatted(.dateTime.month(.wide).year())).toolbarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                if !Calendar.current.isDateInToday(day) { Button("Today") { go(Calendar.current.startOfDay(for: .now)) } }
                Button("Choose a day", systemImage: "calendar") { picking = true }
                    .popover(isPresented: $picking) {
                        DatePicker("Day", selection: Binding(get: { day }, set: { go($0); picking = false }), displayedComponents: .date).datePickerStyle(.graphical).labelsHidden()
                            .padding().frame(minWidth: 320, minHeight: 340).presentationCompactAdaptation(.sheet).presentationDetents([.medium])
                    }
            }
        }
        .task(id: day) { await load() }
        .sensoryFeedback(.selection, trigger: day)
        .accessibilityIdentifier("calendar")
    }

    private var strip: some View {
        ScrollViewReader { reader in
            ScrollView(.horizontal) {
                HStack(spacing: 8) {
                    ForEach(days, id: \.self) { d in
                        let on = d == day, today = Calendar.current.isDateInToday(d)
                        Button { go(d) } label: {
                            VStack(spacing: 3) {
                                Text(today ? "Today" : d.formatted(.dateTime.weekday(.abbreviated))).font(.caption.weight(.medium)).foregroundStyle(on ? Color(hex: 0x050506).opacity(0.7) : Color.dim)
                                Text(d.formatted(.dateTime.day())).font(.title3.weight(.bold)).foregroundStyle(on ? Color(hex: 0x050506) : .white)
                            }.frame(width: 58, height: 62).background(on ? Color(hex: 0xf4f4f5) : .white.opacity(today ? 0.16 : 0.07), in: .rect(cornerRadius: 16)).contentShape(.rect)
                        }.buttonStyle(PressStyle()).id(d).accessibilityLabel(d.formatted(date: .complete, time: .omitted)).accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
            }
            .contentMargins(.horizontal, sizes.margin, for: .scrollContent).scrollIndicators(.hidden)
            .onAppear { reader.scrollTo(day, anchor: .center) }
            .onChange(of: day) { _, d in withAnimation(.snappy) { reader.scrollTo(d, anchor: .center) } }
        }
    }

    private func go(_ d: Date) {
        let d = Calendar.current.startOfDay(for: d)
        if !days.contains(d) { anchor = d }
        day = d
    }
    private func load() async {
        // Back from a title: the day is still here, and so is the place somebody had scrolled to
        if data != nil, loaded == day { return }
        data = nil; problem = nil; loaded = day
        let c = Calendar.current.dateComponents([.year, .month, .day], from: day)
        let name = String(format: "%04d-%02d-%02d", c.year ?? 2026, c.month ?? 1, c.day ?? 1)
        do { let d: CalendarDay = try await API.shared.get("calendar/\(name)", ["tz": String(TimeZone.current.secondsFromGMT(for: day) / 60)]); withAnimation(.easeOut(duration: 0.2)) { data = d } }
        catch is CancellationError {} catch { problem = error.localizedDescription }
    }
}

/// Posters with a line under them: the episode, and when it airs
struct PosterRowWithNotes: View {
    let title: String
    let items: [Card]
    @Environment(\.sizes) private var sizes
    var body: some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                RowHeader(title: title)
                Track(items: items) { c in PosterCard(card: c, place: "day-\(title)", caption: note(c)) }.frame(height: sizes.poster.height + 24, alignment: .top)
            }
        }
    }
    private func note(_ c: Card) -> String {
        let time = c.airingAt.map { Date(timeIntervalSince1970: $0).formatted(date: .omitted, time: .shortened) }
        return [time, c.note].compactMap { $0 }.joined(separator: " · ").ifEmpty(c.title)
    }
}
extension String { func ifEmpty(_ other: String) -> String { isEmpty ? other : self } }

/// The week in anime
struct ScheduleView: View {
    @State private var week = Loader<Schedule>("anime/schedule")
    @State private var day = 0
    @Environment(\.sizes) private var sizes
    @Environment(\.theme) private var theme

    var body: some View {
        ScrollView {
            if let w = week.value, w.days.indices.contains(day) {
                LazyVStack(alignment: .leading, spacing: 10) {
                    Picker("Day", selection: $day) { ForEach(Array(w.days.enumerated()), id: \.offset) { i, d in Text(sizes.isWide ? "\(d.dow) \(d.number)" : d.dow.prefix(3).capitalized).tag(i) } }.pickerStyle(.segmented).padding(.bottom, 8)
                    if w.days[day].items.isEmpty { EmptyState(icon: "calendar", title: "Nothing airs on this day") }
                    ForEach(w.days[day].items) { c in
                        NavigationLink(value: Route.title(c)) {
                            HStack(spacing: 14) {
                                Text(c.airingAt.map { Date(timeIntervalSince1970: $0).formatted(date: .omitted, time: .shortened) } ?? "").font(.subheadline.monospacedDigit().weight(.semibold)).foregroundStyle((c.airingAt ?? 0) < Date.now.timeIntervalSince1970 ? Color.dim : theme.accent).frame(width: 74, alignment: .leading)
                                Picture(url: c.poster, width: 50, height: 75).clipShape(.rect(cornerRadius: 8))
                                VStack(alignment: .leading, spacing: 4) { Text(c.title).font(.headline).lineLimit(2); Text(c.note ?? "").font(.subheadline).foregroundStyle(Color.muted) }
                                Spacer(minLength: 0)
                            }.foregroundStyle(.white).contentShape(.rect)
                        }.buttonStyle(PressStyle(scale: 0.98))
                    }
                }.padding(.horizontal, sizes.margin).padding(.bottom, 40).sensoryFeedback(.selection, trigger: day)
            } else if case .failed(let why) = week.state { EmptyState(icon: "wifi.exclamationmark", title: "The schedule didn’t load", text: why, button: "Try again") { Task { await week.load(again: true) } } }
            else { ProgressView().frame(maxWidth: .infinity, minHeight: 300) }
        }
        .navigationTitle("Anime schedule").toolbarTitleDisplayMode(.inline)
        .task { await week.load(); day = week.value?.today ?? 0 }
    }
}
