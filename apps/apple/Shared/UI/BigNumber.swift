import SwiftUI

/// An outlined number, drawn once and reused
struct BigNumber: View {
    let n: Int
    let height: CGFloat
    @Environment(\.theme) private var theme
    @Environment(\.displayScale) private var scale

    var body: some View {
        Image(uiImage: Self.image(n, height, theme, scale)).accessibilityHidden(true)
    }

    @MainActor private static var drawn: [String: UIImage] = [:]
    @MainActor static func image(_ n: Int, _ height: CGFloat, _ theme: Theme, _ scale: CGFloat) -> UIImage {
        let key = "\(n)|\(Int(height))|\(theme.rawValue)|\(scale)"
        if let hit = drawn[key] { return hit }
        let base = UIFont.systemFont(ofSize: height * 1.32, weight: .black)
        let font = UIFont(descriptor: base.fontDescriptor.withDesign(.rounded) ?? base.fontDescriptor, size: height * 1.32)
        let line = max(2, height * 0.022)
        let text = "\(n)" as NSString
        let outline: [NSAttributedString.Key: Any] = [.font: font, .kern: -height * 0.09, .foregroundColor: UIColor(theme.background), .strokeColor: UIColor(white: 0.62, alpha: 1), .strokeWidth: -line / font.pointSize * 100]
        let size = text.size(withAttributes: outline)
        let box = CGSize(width: ceil(size.width + line * 2 + height * 0.04), height: ceil(font.capHeight + line * 2))
        let format = UIGraphicsImageRendererFormat(); format.scale = scale; format.opaque = false
        let image = UIGraphicsImageRenderer(size: box, format: format).image { _ in
            text.draw(at: CGPoint(x: line, y: line - (font.ascender - font.capHeight)), withAttributes: outline)
        }
        drawn[key] = image
        return image
    }
}
