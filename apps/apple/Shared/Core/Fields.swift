import Foundation

/// Any text can be a key: the API uses names like `poster_url`.
struct AnyKey: CodingKey {
    let stringValue: String
    var intValue: Int? { nil }
    init(_ name: String) { stringValue = name }
    init(stringValue: String) { self.stringValue = stringValue }
    init?(intValue: Int) { nil }
}

/// A JSON object read forgivingly. The catalogues behind the API mix numbers and text ("2026" and 2026) and leave
/// things out, and one odd title must never empty a whole screen.
struct Fields {
    private let box: KeyedDecodingContainer<AnyKey>

    init(_ decoder: Decoder) throws { box = try decoder.container(keyedBy: AnyKey.self) }

    private func has(_ name: String) -> AnyKey? {
        let key = AnyKey(name)
        guard box.contains(key), (try? box.decodeNil(forKey: key)) == false else { return nil }
        return key
    }

    func text(_ name: String) -> String? {
        guard let key = has(name) else { return nil }
        if let s = try? box.decode(String.self, forKey: key) {
            let t = s.trimmingCharacters(in: .whitespacesAndNewlines)
            return t.isEmpty ? nil : t
        }
        if let n = try? box.decode(Double.self, forKey: key) {
            return n.rounded() == n && abs(n) < 1e15 ? String(Int64(n)) : String(n)
        }
        return nil
    }

    func number(_ name: String) -> Double? {
        guard let key = has(name) else { return nil }
        if let n = try? box.decode(Double.self, forKey: key) { return n }
        if let s = try? box.decode(String.self, forKey: key) { return Double(s) }
        return nil
    }

    func int(_ name: String) -> Int? {
        guard let n = number(name), n.isFinite, abs(n) < 1e15 else { return nil }
        return Int(n)
    }

    /// true, 1 and "1" all mean yes
    func flag(_ name: String) -> Bool {
        guard let key = has(name) else { return false }
        if let b = try? box.decode(Bool.self, forKey: key) { return b }
        return (number(name) ?? 0) != 0
    }

    func link(_ name: String) -> URL? { text(name).flatMap(Remote.url) }

    func object<T: Decodable>(_ name: String, as type: T.Type = T.self) -> T? {
        guard let key = has(name) else { return nil }
        return try? box.decode(T.self, forKey: key)
    }

    /// Entries that cannot be read are left out
    func list<T: Decodable>(_ name: String, of type: T.Type = T.self) -> [T] {
        guard let key = has(name) else { return [] }
        return ((try? box.decode([Maybe<T>].self, forKey: key)) ?? []).compactMap(\.value)
    }

    func isMissing(_ name: String) -> Bool { has(name) == nil }
}

struct Maybe<T: Decodable>: Decodable {
    let value: T?
    init(from decoder: Decoder) throws { value = try? T(from: decoder) }
}

/// A list where unreadable entries are left out, for answers that are a bare array
struct Entries<T: Decodable>: Decodable {
    let items: [T]
    init(from decoder: Decoder) throws { items = try [Maybe<T>](from: decoder).compactMap(\.value) }
}

/// Any JSON at all, kept as it came so that it can be sent back
enum JSON: Codable, Hashable, Sendable {
    case null, bool(Bool), number(Double), text(String), list([JSON]), object([String: JSON])

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if c.decodeNil() { self = .null }
        else if let v = try? c.decode(Bool.self) { self = .bool(v) }
        else if let v = try? c.decode(Double.self) { self = .number(v) }
        else if let v = try? c.decode(String.self) { self = .text(v) }
        else if let v = try? c.decode([JSON].self) { self = .list(v) }
        else { self = .object(try c.decode([String: JSON].self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .null: try c.encodeNil()
        case .bool(let v): try c.encode(v)
        case .number(let v): if v.rounded() == v, abs(v) < 1e15 { try c.encode(Int64(v)) } else { try c.encode(v) }
        case .text(let v): try c.encode(v)
        case .list(let v): try c.encode(v)
        case .object(let v): try c.encode(v)
        }
    }
}

extension JSON: ExpressibleByStringLiteral, ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral, ExpressibleByNilLiteral {
    init(stringLiteral value: String) { self = .text(value) }
    init(booleanLiteral value: Bool) { self = .bool(value) }
    init(integerLiteral value: Int) { self = .number(Double(value)) }
    init(nilLiteral: ()) { self = .null }
    init(_ value: String?) { self = value.map(JSON.text) ?? .null }
    init(_ value: Int?) { self = value.map { .number(Double($0)) } ?? .null }
    init(_ value: Double?) { self = value.map(JSON.number) ?? .null }
}

/// Addresses of pictures
enum Remote {
    static func url(_ s: String) -> URL? {
        guard !s.isEmpty else { return nil }
        // Title logos on TMDB can be SVG, which iOS does not draw. The same address with .png is a picture.
        let t = s.contains("image.tmdb.org") && s.hasSuffix(".svg") ? String(s.dropLast(4)) + ".png" : s
        if t.hasPrefix("//") { return URL(string: "https:" + t) }
        return URL(string: t) ?? t.addingPercentEncoding(withAllowedCharacters: .urlFragmentAllowed).flatMap { URL(string: $0) }
    }

    private static let widths = [185, 342, 500, 780, 1280]

    /// TMDB keeps every picture in several sizes: take the smallest that is still sharp at `pixels` wide
    static func sized(_ url: URL, pixels: CGFloat) -> URL {
        let s = url.absoluteString
        guard let r = s.range(of: #"image\.tmdb\.org/t/p/[^/]+/"#, options: .regularExpression) else { return url }
        // 8% too small is not visible, and saves the next size up
        let size = widths.first { CGFloat($0) * 1.08 >= pixels }.map { "w\($0)" } ?? "w1920_and_h1080_multi_faces"
        return URL(string: s.replacingCharacters(in: r, with: "image.tmdb.org/t/p/\(size)/")) ?? url
    }
}
