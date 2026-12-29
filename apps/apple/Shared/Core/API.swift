import Foundation

struct APIError: LocalizedError, Equatable {
    enum Kind: Equatable { case offline, signedOut, profileNeeded, noAPI, server }
    var kind: Kind
    var message: String
    var pinRequired = false
    var wrongPin = false
    var status = 0
    /// This device has no connection at all
    var noNetwork = false
    var errorDescription: String? { message }

    static let signedOut = APIError(kind: .signedOut, message: "Please sign in again.")

    /// The API answers with short codes; people get sentences
    static func from(status: Int, code: String?, fields: [String: JSON]) -> APIError {
        var e = APIError(kind: .server, message: code ?? "Something went wrong. Please try again.", status: status)
        if fields["pinRequired"] == .bool(true) { e.pinRequired = true; e.message = "Enter the PIN for this profile." }
        if fields["incorrectPin"] == .bool(true) { e.pinRequired = true; e.wrongPin = true; e.message = "That PIN is not right." }
        switch code {
        case "profile_required": e.kind = .profileNeeded; e.message = "Choose a profile first."
        case "invalid_credentials": e.message = "That username or password is not right."
        case "unauthorized", "invalid_token", "invalid_grant": e = .signedOut
        case "not_found": e.message = "We couldn’t find that."
        case "upstream_unavailable", "catalog_unavailable": e.message = "The catalogue is not answering right now. Please try again in a moment."
        case "server_error", nil: e.message = "Something went wrong. Please try again."
        case "too_many_requests": e.message = "Too many tries. Please wait a few minutes."
        default: break
        }
        if status == 401, e.kind == .server, code != "invalid_credentials", !e.wrongPin { e = .signedOut }
        return e
    }
}

/// Talks to the website's /api/v1
final class API: @unchecked Sendable {
    static let shared = API()

    /// Set by the build (CINEBASE_SERVER), or under "Server" on the sign-in screen
    static let builtInServer = (Bundle.main.object(forInfoDictionaryKey: "CineBaseServer") as? String).flatMap { $0.isEmpty ? nil : $0 } ?? "https://cinebase-ui.vercel.app"

    private let session: URLSession
    private let cache = URLCache(memoryCapacity: 8 << 20, diskCapacity: 40 << 20, directory: FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appending(path: "answers"))
    private let lock = NSLock()
    private var _server: URL
    private let keeper = TokenKeeper()

    var server: URL {
        get { lock.withLock { _server } }
        set { lock.withLock { _server = newValue }; UserDefaults.standard.set(newValue.absoluteString, forKey: "server") }
    }

    init() {
        let c = URLSessionConfiguration.default
        c.urlCache = cache
        c.timeoutIntervalForRequest = 25
        c.httpMaximumConnectionsPerHost = 8
        c.httpShouldSetCookies = false // the website's session cookie has no business in the app
        c.httpCookieAcceptPolicy = .never
        session = URLSession(configuration: c)
        let launch = ProcessInfo.processInfo.environment["CINEBASE_SERVER"]
        _server = API.address(launch ?? UserDefaults.standard.string(forKey: "server") ?? API.builtInServer) ?? URL(string: "https://cinebase-ui.vercel.app")!
    }

    /// "example.com" -> https://example.com. Plain http only for a computer on the same network.
    static func address(_ text: String) -> URL? {
        var s = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty else { return nil }
        while s.hasSuffix("/") { s.removeLast() }
        if !s.contains("://") { s = "https://" + s }
        guard let u = URL(string: s), let host = u.host(), !host.isEmpty, let scheme = u.scheme?.lowercased(), ["http", "https"].contains(scheme) else { return nil }
        let local = host == "localhost" || host.hasSuffix(".local") || host.range(of: #"^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\."#, options: .regularExpression) != nil
        return scheme == "https" || local ? u : nil
    }

    func url(_ path: String) -> URL { URL(string: path, relativeTo: server)?.absoluteURL ?? server }

    // MARK: Signing in

    var isSignedIn: Bool { get async { await keeper.hasSession } }
    func take(_ s: SignIn) async { await keeper.take(s) }
    func forget() async { await keeper.forget(); cache.removeAllCachedResponses() }
    /// Answers depend on the profile
    func dropCache() { cache.removeAllCachedResponses() }

    func signOut() async {
        if let refresh = await keeper.refreshToken { _ = try? await data("POST", "auth/logout", body: ["refresh_token": .text(refresh)], signed: false) }
        await forget()
    }

    // MARK: Asking

    func get<T: Decodable>(_ path: String, _ query: [String: String] = [:], fresh: Bool = false, patience: Double? = nil) async throws -> T {
        try await call("GET", path, query: query, fresh: fresh, patience: patience)
    }

    func findSubtitles(mode: String, title: String, tmdbId: String? = nil, season: Int? = nil, episode: Int? = nil, lang: String = "en") async throws -> SubtitlesResponse {
        var q: [String: String] = ["mode": mode, "title": title, "lang": lang]
        q["tmdbId"] = tmdbId
        if let season { q["season"] = String(season) }
        if let episode { q["episode"] = String(episode) }
        return try await get("subtitles", q, fresh: true)
    }

    /// Changes something and reads the answer
    func ask<T: Decodable>(_ method: String, _ path: String, _ body: [String: JSON]? = nil, query: [String: String] = [:]) async throws -> T {
        try await call(method, path, query: query, body: body)
    }
    /// Changes something; that it worked is all we need to know
    func send(_ method: String, _ path: String, _ body: [String: JSON]? = nil, query: [String: String] = [:]) async throws {
        _ = try await data(method, path, query: query, body: body)
    }

    func call<T: Decodable>(_ method: String, _ path: String, query: [String: String] = [:], body: [String: JSON]? = nil, signed: Bool = true, fresh: Bool = false, patience: Double? = nil) async throws -> T {
        let data = try await data(method, path, query: query, body: body, signed: signed, fresh: fresh, patience: patience)
        do { return try JSONDecoder().decode(T.self, from: data) }
        catch { throw APIError(kind: .server, message: "Something went wrong. Please try again.") }
    }

    func data(_ method: String, _ path: String, query: [String: String] = [:], body: [String: JSON]? = nil, signed: Bool = true, fresh: Bool = false, patience: Double? = nil) async throws -> Data {
        var parts = URLComponents(url: server.appending(path: "api/v1/" + path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { parts.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) } }
        // A plus sign in an address means a space to the server
        parts.percentEncodedQuery = parts.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        var request = URLRequest(url: parts.url!)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if fresh { request.cachePolicy = .reloadIgnoringLocalCacheData }
        if let patience { request.timeoutInterval = patience }
        if let body {
            request.httpBody = try JSONEncoder().encode(body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        for attempt in 0..<2 {
            if signed { request.setValue("Bearer \(try await keeper.token(self))", forHTTPHeaderField: "Authorization") }
            let (data, response) = try await load(request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if (200..<300).contains(status) {
                // A page instead of an answer: this server does not have the app API (yet)
                guard response.mimeType?.contains("json") == true else { throw APIError(kind: .noAPI, message: "This CineBase server can’t talk to the app yet. It needs the newest version of the website.") }
                return data
            }
            let fields = (try? JSONDecoder().decode([String: JSON].self, from: data)) ?? [:]
            var code: String?
            if case .text(let t)? = fields["error"] { code = t }
            let error = APIError.from(status: status, code: code, fields: fields)
            if signed, attempt == 0, status == 401, error.kind == .signedOut { await keeper.expire(); continue }
            throw error
        }
        throw APIError.signedOut
    }

    private func load(_ request: URLRequest) async throws -> (Data, URLResponse) {
        do { return try await session.data(for: request) }
        catch let e as URLError {
            if e.code == .cancelled { throw CancellationError() }
            let offline = [.notConnectedToInternet, .networkConnectionLost, .dataNotAllowed, .internationalRoamingOff].contains(e.code)
            throw APIError(kind: .offline, message: offline ? "You’re offline. Check your connection and try again." : "CineBase can’t be reached right now. Please try again.", noNetwork: offline)
        }
    }

    /// Subtitle files and the like, through the same connection
    func file(_ url: URL) async throws -> Data { try await load(URLRequest(url: url)).0 }
}

/// Holds the sign-in. Access tokens last 15 minutes; when several requests find an old one, only one of them renews it.
actor TokenKeeper {
    private var access: String?
    private var expires = Date.distantPast
    private var renewing: Task<String, Error>?
    private(set) var refreshToken = Keychain.read("refresh")

    var hasSession: Bool { refreshToken != nil }

    func take(_ s: SignIn) {
        access = s.access
        expires = .now.addingTimeInterval(s.lifetime - 30)
        if let r = s.refresh { refreshToken = r; Keychain.write("refresh", r) }
    }
    func expire() { expires = .distantPast }
    func forget() { access = nil; expires = .distantPast; refreshToken = nil; renewing?.cancel(); renewing = nil; Keychain.write("refresh", nil) }

    func token(_ api: API) async throws -> String {
        if let access, expires > .now { return access }
        if let renewing { return try await renewing.value }
        guard let refreshToken else { throw APIError.signedOut }
        let task = Task<String, Error> {
            let s: SignIn = try await api.call("POST", "auth/refresh", body: ["refresh_token": .text(refreshToken)], signed: false)
            self.take(s)
            return s.access
        }
        renewing = task
        defer { renewing = nil }
        do { return try await task.value }
        catch let e as APIError where e.kind == .signedOut {
            // Really refused (not just offline): this device was signed out
            forget()
            throw e
        }
    }
}

enum Keychain {
    private static func query(_ name: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "CineBase", kSecAttrAccount as String: name]
    }
    static func read(_ name: String) -> String? {
        var q = query(name)
        q[kSecReturnData as String] = true
        var out: CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    static func write(_ name: String, _ value: String?) {
        SecItemDelete(query(name) as CFDictionary)
        guard let value else { return }
        var q = query(name)
        q[kSecValueData as String] = Data(value.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock // playback goes on while the phone is locked
        SecItemAdd(q as CFDictionary, nil)
    }
}

/// The last good answer of a screen, so that the app opens with something to look at
enum Shelf {
    private static let folder: URL = {
        let u = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appending(path: "shelf")
        try? FileManager.default.createDirectory(at: u, withIntermediateDirectories: true)
        return u
    }()
    static func read(_ name: String) async -> Data? { try? Data(contentsOf: folder.appending(path: name)) }
    static func write(_ name: String, _ data: Data) async { try? data.write(to: folder.appending(path: name), options: .atomic) }
    static func clear() {
        for f in (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? [] { try? FileManager.default.removeItem(at: f) }
    }
}
