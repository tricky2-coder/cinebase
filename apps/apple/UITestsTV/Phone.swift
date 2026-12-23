import XCTest

/// Does what somebody with a phone does: signs in on the website, opens the link behind the QR code and taps Approve
enum Phone {
    static func approve(code: String, server: String, user: String, password: String) async throws {
        let c = URLSessionConfiguration.ephemeral
        let web = URLSession(configuration: c)
        func form(_ path: String, _ fields: [String: String]) async throws -> String {
            var r = URLRequest(url: URL(string: server + path)!)
            r.httpMethod = "POST"; r.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
            r.httpBody = Data(fields.map { "\($0)=\($1.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")" }.joined(separator: "&").utf8)
            return String(decoding: try await web.data(for: r).0, as: UTF8.self)
        }
        _ = try await form("/login", ["username": user, "password": password])
        let page = String(decoding: try await web.data(from: URL(string: "\(server)/pair?code=\(code.replacingOccurrences(of: "-", with: ""))")!).0, as: UTF8.self)
        func field(_ name: String) throws -> String {
            let m = try XCTUnwrap(page.firstMatch(of: try Regex("name=\"\(name)\" value=\"([^\"]+)\"")), "no \(name) on the approval page")
            return String(try XCTUnwrap(m.output[1].substring))
        }
        let answer = try await form("/pair", ["code": code, "device_id": field("device_id"), "csrf": field("csrf"), "action": "approve"])
        XCTAssertTrue(answer.contains("Device signed in"), "the website did not approve the code")
    }
}
