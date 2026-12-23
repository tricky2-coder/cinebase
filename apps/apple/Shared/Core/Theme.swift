import SwiftUI

/// The website's five themes, with the same names and colours
enum Theme: String, CaseIterable, Identifiable {
    case midnight = "default", gold, ocean, emerald, purple
    var id: String { rawValue }
    var name: String {
        switch self { case .midnight: "Midnight"; case .gold: "Cinema Gold"; case .ocean: "Deep Ocean"; case .emerald: "Forest Night"; case .purple: "Amethyst" }
    }
    var background: Color {
        switch self { case .midnight: Color(hex: 0x050505); case .gold: Color(hex: 0x0b0701); case .ocean: Color(hex: 0x01070f); case .emerald: Color(hex: 0x010a06); case .purple: Color(hex: 0x070311) }
    }
    var accent: Color {
        switch self { case .midnight: Color(hex: 0x95ff50); case .gold: Color(hex: 0xf5b301); case .ocean: Color(hex: 0x38bdf8); case .emerald: Color(hex: 0x34d399); case .purple: Color(hex: 0xb69cff) }
    }
    /// Text on top of the accent
    var ink: Color {
        switch self { case .midnight: Color(hex: 0x071400); case .gold: Color(hex: 0x1a1000); case .ocean: Color(hex: 0x00121f); case .emerald: Color(hex: 0x00150c); case .purple: Color(hex: 0x10062b) }
    }
    /// Panels, sheets and empty pictures
    var surface: Color {
        switch self { case .midnight: Color(hex: 0x15151a); case .gold: Color(hex: 0x1d1509); case .ocean: Color(hex: 0x0a1724); case .emerald: Color(hex: 0x0a1c14); case .purple: Color(hex: 0x170f29) }
    }
}

extension Color {
    init(hex: UInt32) { self.init(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255) }
    init?(css: String?) {
        guard let css, css.hasPrefix("#"), css.count == 7, let v = UInt32(css.dropFirst(), radix: 16) else { return nil }
        self.init(hex: v)
    }
    static let muted = Color.white.opacity(0.66)
    static let dim = Color.white.opacity(0.48)
    static let line = Color.white.opacity(0.12)
    static let star = Color(hex: 0xfacc15)
}

extension EnvironmentValues {
    @Entry var theme: Theme = .midnight
    /// Changes when the window does: sizes of cards and margins
    @Entry var sizes = Sizes(width: 390)
}

/// Sizes follow the width of the window, so Split View and Stage Manager on iPad get what fits, not what the device is called
struct Sizes: Equatable {
    let width: CGFloat
    let isWide: Bool
    let margin: CGFloat
    let gap: CGFloat
    let poster: CGSize
    let wide: CGSize
    let radius: CGFloat

    init(width: CGFloat) {
        self.width = width
        #if os(tvOS)
        isWide = true; margin = 80; gap = 36; radius = 14
        poster = CGSize(width: 236, height: 354); wide = CGSize(width: 440, height: 248)
        #else
        isWide = width >= 700
        margin = isWide ? (width >= 1000 ? 40 : 28) : 16
        gap = isWide ? 14 : 9
        radius = isWide ? 12 : 9
        // How many posters are in view: the cut-off one at the edge says "there is more"
        let shown: CGFloat = switch width { case ..<360: 2.7; case ..<500: 3.2; case ..<700: 4.2; case ..<900: 5.3; case ..<1150: 6.3; default: 7.3 }
        let w = ((width - margin - gap * shown.rounded(.down)) / shown).rounded(.down)
        poster = CGSize(width: w, height: (w * 1.5).rounded())
        let wideShown: CGFloat = switch width { case ..<500: 1.45; case ..<700: 2.2; case ..<900: 2.6; case ..<1150: 3.3; default: 3.7 }
        let ww = ((width - margin - gap * wideShown.rounded(.down)) / wideShown).rounded(.down)
        wide = CGSize(width: ww, height: (ww * 9 / 16).rounded())
        #endif
    }

    func columns(_ width: CGFloat) -> [GridItem] { [GridItem(.adaptive(minimum: width, maximum: width * 1.6), spacing: gap, alignment: .top)] }
}
