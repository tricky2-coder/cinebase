import SwiftUI
import CoreImage.CIFilterBuiltins

/// The CB of the website, drawn the same way as its icon
struct Logo: View {
    var size: CGFloat = 30
    var hat = false
    @Environment(\.theme) private var theme

    var body: some View {
        LogoShape()
            .stroke(theme.accent, style: StrokeStyle(lineWidth: size * 0.25, lineCap: .butt, lineJoin: .round))
            .frame(width: size * 1.33, height: size * 0.77)
            .padding(size * 0.125)
            .overlay(alignment: .topTrailing) {
                if hat { SantaHat().frame(width: size * 0.78, height: size * 0.66).rotationEffect(.degrees(16)).offset(x: size * 0.14, y: -size * 0.4) }
            }
            .accessibilityElement().accessibilityLabel("CineBase").accessibilityAddTraits(.isImage)
    }
}

/// From favicon.svg: a C and a B in a box of 42.5 by 24.6
struct LogoShape: Shape {
    func path(in r: CGRect) -> Path {
        let k = min(r.width / 42.5, r.height / 24.6)
        let at = { (x: CGFloat, y: CGFloat) in CGPoint(x: r.midX + (x - 31.8) * k, y: r.midY + (y - 32) * k) }
        var p = Path()
        // C: most of an ellipse, open to the right
        let turn = CGAffineTransform(translationX: at(21.04, 32).x, y: at(21.04, 32).y).scaledBy(x: 10.5 * k, y: 11.5 * k)
        p.addArc(center: .zero, radius: 1, startAngle: .degrees(-40.7), endAngle: .degrees(40.7), clockwise: true, transform: turn)
        // B: two bows on a stem
        p.move(to: at(38, 20)); p.addLine(to: at(46, 20))
        p.addArc(center: at(46, 26), radius: 6 * k, startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: false)
        p.addLine(to: at(38, 32)); p.closeSubpath()
        p.move(to: at(38, 32)); p.addLine(to: at(47, 32))
        p.addArc(center: at(47, 38), radius: 6 * k, startAngle: .degrees(-90), endAngle: .degrees(90), clockwise: false)
        p.addLine(to: at(38, 44)); p.closeSubpath()
        return p
    }
}

struct SantaHat: View {
    var body: some View {
        Canvas { c, s in
            let k = min(s.width / 13, s.height / 11)
            func box(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ color: UInt32) { c.fill(Path(CGRect(x: x * k, y: y * k, width: w * k, height: h * k)), with: .color(Color(hex: color))) }
            box(4, 1, 4, 1, 0xe02b3a); box(4, 2, 5, 1, 0xe02b3a); box(2, 2, 8, 2, 0xe02b3a); box(2, 4, 7, 2, 0xe02b3a); box(1, 6, 9, 2, 0xe02b3a)
            box(0, 8, 11, 3, 0xffffff); box(0, 10, 11, 1, 0xb9cbf2); box(10, 5, 3, 3, 0xffffff)
        }
        .accessibilityHidden(true)
    }
}

struct AvatarView: View {
    let path: String
    var size: CGFloat = 34
    var body: some View {
        Image(Profile.picture(path)).resizable().aspectRatio(contentMode: .fill)
            .frame(width: size, height: size)
            .clipShape(.rect(cornerRadius: size * 0.22))
            .accessibilityHidden(true)
    }
}

/// "8.2 · 2026 · Action"
struct FactsLine: View {
    let card: Card
    var extra: [String] = []
    var body: some View {
        HStack(spacing: 7) {
            if let s = card.score { HStack(spacing: 3) { Image(systemName: "star.fill").foregroundStyle(Color.star).imageScale(.small); Text(s) } }
            ForEach(Array((card.facts + extra).enumerated()), id: \.offset) { i, f in
                if i > 0 || card.score != nil { Text("•").foregroundStyle(Color.dim) }
                Text(f)
            }
        }
        .lineLimit(1)
        .accessibilityElement(children: .combine)
    }
}

/// The title's own lettering when there is one, its name otherwise
struct TitleArt: View {
    let card: Card
    let width: CGFloat
    let height: CGFloat
    var alignment: Alignment = .bottom
    var font: Font = .system(size: 34, weight: .heavy)
    @State private var logo: UIImage?
    @State private var missing = false
    @Environment(\.displayScale) private var scale

    var body: some View {
        let pixels = min(1280, (width * scale).rounded())
        let image = logo ?? card.logo.flatMap { Pictures.shared.ready($0, pixels: pixels) }
        ZStack(alignment: alignment) {
            Color.clear
            if let image {
                Image(uiImage: image).resizable().aspectRatio(contentMode: .fit)
                    .frame(maxWidth: min(width, image.size.width / image.size.height * height), maxHeight: height)
                    .transition(.opacity)
            } else if card.logo == nil || missing {
                Text(card.title).font(font).multilineTextAlignment(alignment.horizontal == .leading ? .leading : .center)
                    .lineLimit(3).minimumScaleFactor(0.55).foregroundStyle(.white)
            }
        }
        .frame(width: width, height: height, alignment: alignment)
        .task(id: card.logo) {
            guard let u = card.logo else { return }
            let i = await Pictures.shared.load(u, pixels: pixels)
            guard !Task.isCancelled else { return }
            withAnimation(.easeOut(duration: 0.25)) { logo = i; missing = i == nil }
        }
        .accessibilityElement().accessibilityLabel(card.title).accessibilityAddTraits(.isHeader)
    }
}

/// Wide artwork that melts into the page. The fade is one gradient layer on top, which costs nothing while scrolling.
struct Fade: View {
    var from: UnitPoint = .top
    var to: UnitPoint = .bottom
    var start: CGFloat = 0
    @Environment(\.theme) private var theme
    var body: some View {
        // Eased by hand: a straight fade shows an edge where it starts
        LinearGradient(stops: [
            .init(color: theme.background.opacity(0), location: start), .init(color: theme.background.opacity(0.18), location: start + (1 - start) * 0.25),
            .init(color: theme.background.opacity(0.55), location: start + (1 - start) * 0.5), .init(color: theme.background.opacity(0.87), location: start + (1 - start) * 0.75),
            .init(color: theme.background, location: 1)
        ], startPoint: from, endPoint: to)
        .allowsHitTesting(false)
    }
}

struct ProgressLine: View {
    let value: Double
    var height: CGFloat = 4
    @Environment(\.theme) private var theme
    var body: some View {
        Capsule().fill(.white.opacity(0.28)).frame(height: height)
            .overlay(alignment: .leading) { GeometryReader { g in Capsule().fill(theme.accent).frame(width: g.size.width * min(1, max(0, value))) } }
            .accessibilityElement().accessibilityLabel("Watched").accessibilityValue("\(Int(value * 100)) percent")
    }
}

extension View {
    /// Glass on the systems that have it, a blurred panel before that
    @ViewBuilder func glass<S: Shape>(_ shape: S) -> some View {
        if #available(iOS 26, tvOS 26, *) { glassEffect(.regular, in: shape) }
        else { background(.ultraThinMaterial, in: shape).overlay(shape.stroke(Color.white.opacity(0.14), lineWidth: 0.7)) }
    }
}

/// When something could not be loaded, or there is nothing yet
struct EmptyState: View {
    let icon: String
    let title: String
    var text: String = ""
    var button: String?
    var action: (() -> Void)?
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 10) {
            Image(systemName: icon).font(.system(size: 40, weight: .light)).foregroundStyle(Color.dim).padding(.bottom, 4)
            Text(title).font(.title3.weight(.semibold)).multilineTextAlignment(.center)
            if !text.isEmpty { Text(text).font(.subheadline).foregroundStyle(Color.muted).multilineTextAlignment(.center).frame(maxWidth: 420) }
            if let button, let action {
                #if os(tvOS)
                Button(button, action: action).buttonStyle(Pill()).padding(.top, 8)
                #else
                Button(button, action: action).buttonStyle(.borderedProminent).tint(Color(hex: 0xf4f4f5)).foregroundStyle(.black).padding(.top, 8)
                #endif
            }
        }
        .padding(28)
        .frame(maxWidth: .infinity, minHeight: 260)
    }
}

/// Snow for Christmas. Core Animation draws the flakes on the graphics chip, so the app has nothing to do for it.
struct Snow: UIViewRepresentable {
    final class Sky: UIView {
        override class var layerClass: AnyClass { CAEmitterLayer.self }
        override func layoutSubviews() {
            super.layoutSubviews()
            guard let e = layer as? CAEmitterLayer else { return }
            e.emitterPosition = CGPoint(x: bounds.midX, y: -12)
            e.emitterSize = CGSize(width: bounds.width * 1.2, height: 1)
        }
    }
    func makeUIView(context: Context) -> Sky {
        let v = Sky()
        v.isUserInteractionEnabled = false
        guard let e = v.layer as? CAEmitterLayer else { return v }
        e.emitterShape = .line
        let dot = UIGraphicsImageRenderer(size: CGSize(width: 6, height: 6)).image { c in c.cgContext.setFillColor(UIColor.white.cgColor); c.cgContext.fillEllipse(in: CGRect(x: 0, y: 0, width: 6, height: 6)) }
        e.emitterCells = [(0.35, 26.0, 0.45), (0.6, 40.0, 0.7), (0.95, 60.0, 0.9)].map { size, speed, alpha in
            let c = CAEmitterCell()
            c.contents = dot.cgImage; c.birthRate = 3; c.lifetime = 26; c.velocity = speed; c.velocityRange = 12
            c.emissionLongitude = .pi; c.emissionRange = .pi / 7; c.scale = size / 2; c.scaleRange = 0.1; c.alphaRange = 0.2; c.xAcceleration = 1.5
            c.color = UIColor(white: 1, alpha: alpha).cgColor
            return c
        }
        e.beginTime = CACurrentMediaTime() - 20 // already snowing when the page opens
        return v
    }
    func updateUIView(_ v: Sky, context: Context) {}
}

enum QR {
    static func image(_ text: String) -> UIImage? {
        let f = CIFilter.qrCodeGenerator()
        f.message = Data(text.utf8)
        f.correctionLevel = "M"
        guard let o = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 12, y: 12)), let c = CIContext().createCGImage(o, from: o.extent) else { return nil }
        return UIImage(cgImage: c)
    }
}
