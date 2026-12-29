import Foundation

/// Turns what somebody typed ("192.168.1.20", "orion.example.com") into the address of Orion's player.
struct ServerFinder {
    /// Orion answers `health` with this header: "player", or "server 3010" where 3010 is the player's port.
    private static let site = "X-Orion-Site", health = "api/health", playerPort = 3010

    /// The player's address, or nil if no Orion answers there.
    static func find(_ typed: String) async -> URL? {
        for address in candidates(typed) {
            if let player = await playerAt(address) { return player }
        }
        return nil
    }

    static func candidates(_ typed: String) -> [URL] {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        let complete = text.range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) != nil
        guard let typedParts = URLComponents(string: complete ? text : "http://" + text), let host = typedParts.host, !host.isEmpty else { return [] }
        let scheme = (typedParts.scheme ?? "http").lowercased()
        var found: [URL?] = []
        if complete || typedParts.port != nil { found.append(origin(scheme, host, typedParts.port)) }
        if typedParts.port == nil { found += [origin("http", host, playerPort), origin("https", host, nil), origin("http", host, nil)] }
        return found.compactMap { $0 }
    }

    private static func origin(_ scheme: String?, _ host: String?, _ port: Int?) -> URL? {
        var parts = URLComponents()
        parts.scheme = scheme
        parts.host = host
        parts.port = port
        return parts.url
    }

    private static func playerAt(_ address: URL) async -> URL? {
        let request = URLRequest(url: address.appendingPathComponent(health), cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 5)
        guard let (_, response) = try? await URLSession.shared.data(for: request),
              let answer = response as? HTTPURLResponse, let answered = answer.url,
              let words = answer.value(forHTTPHeaderField: site)?.split(separator: " "), let kind = words.first else { return nil }
        // The server's own page is for admins; everybody watches on the player's port.
        if kind == "server", words.count > 1 { return origin(answered.scheme, answered.host, Int(words[1])) }
        return origin(answered.scheme, answered.host, answered.port)
    }
}
