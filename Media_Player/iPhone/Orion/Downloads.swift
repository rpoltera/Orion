import Foundation

/// Titles kept on this phone, in the app's own folder. iOS fetches them, also while Orion is closed.
/// Orion's pages decide what is kept and for how long: { person, titles: [{ id, person, title, sub, until, state, percent }] }.
final class Downloads: NSObject, URLSessionDownloadDelegate {
    static let shared = Downloads()

    private struct Title: Codable {
        var id, person, title, sub, state: String
        var until: Double                       // milliseconds since 1970, as the pages count
        var percent: Int
    }
    private struct Kept: Codable { var person = "", titles: [Title] = [] }
    private struct Asked: Decodable { var id, person, title, sub, url, token: String; var until: Double }
    private struct Wanted: Decodable {
        struct One: Decodable { var id: String; var until: Double }
        var person: String
        var titles: [One]
    }

    /// Called on the main thread, where all of this happens.
    var changed: () -> Void = {}
    var whenHandled: (() -> Void)?

    private let folder: URL
    private var kept = Kept()
    private lazy var session = URLSession(configuration: .background(withIdentifier: "com.orion.mobile.downloads"), delegate: self, delegateQueue: .main)

    private override init() {
        folder = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("titles", isDirectory: true)
        super.init()
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        var place = folder, notInBackup = URLResourceValues()
        notInBackup.isExcludedFromBackup = true
        try? place.setResourceValues(notInBackup)
        if let data = try? Data(contentsOf: memory), let known = try? JSONDecoder().decode(Kept.self, from: data) { kept = known }
        session.getAllTasks { tasks in
            let running = Set(tasks.compactMap(\.taskDescription))
            DispatchQueue.main.async { self.each { if $0.state == "loading" && !running.contains($0.id) { $0.state = "failed" } } }
        }
    }

    private var memory: URL { folder.appendingPathComponent("list.json") }
    private func file(_ id: String) -> URL { folder.appendingPathComponent(id.filter { $0.isLetter || $0.isNumber || $0 == "-" } + ".mp4") }

    /// The list as it is now, without what is out of date.
    func list() -> String {
        let now = Date().timeIntervalSince1970 * 1000
        kept.titles.filter { $0.until < now }.forEach { delete($0.id) }
        kept.titles.removeAll { $0.until < now }
        return (try? JSONEncoder().encode(kept)).flatMap { String(data: $0, encoding: .utf8) } ?? ""
    }

    func file(kept id: String) -> URL? { kept.titles.contains { $0.id == id && $0.state == "done" } ? file(id) : nil }

    func start(_ json: String, from server: URL) {
        guard let asked = try? JSONDecoder().decode(Asked.self, from: Data(json.utf8)), let address = URL(string: asked.url), address.host == server.host, address.port == server.port,
              !kept.titles.contains(where: { $0.id == asked.id && $0.state == "loading" }) else { return }
        var request = URLRequest(url: address)
        request.setValue("Bearer \(asked.token)", forHTTPHeaderField: "Authorization")
        let task = session.downloadTask(with: request)
        task.taskDescription = asked.id
        kept.titles.removeAll { $0.id == asked.id }
        kept.titles.append(Title(id: asked.id, person: asked.person, title: asked.title, sub: asked.sub, state: "loading", until: asked.until, percent: 0))
        save()
        task.resume()
    }

    /// This person's other titles go away.
    func keep(_ json: String) {
        guard let wanted = try? JSONDecoder().decode(Wanted.self, from: Data(json.utf8)) else { return }
        let until = Dictionary(wanted.titles.map { ($0.id, $0.until) }, uniquingKeysWith: { first, _ in first })
        let over = kept.titles.filter { $0.person == wanted.person && until[$0.id] == nil }.map(\.id)
        over.forEach(delete)
        kept.titles.removeAll { over.contains($0.id) }
        kept.person = wanted.person
        each { if let day = until[$0.id] { $0.until = day } }
    }

    func remove(_ id: String) {
        delete(id)
        kept.titles.removeAll { $0.id == id }
        save()
    }

    private func delete(_ id: String) {
        session.getAllTasks { tasks in tasks.filter { $0.taskDescription == id }.forEach { $0.cancel() } }
        try? FileManager.default.removeItem(at: file(id))
    }

    private func each(_ change: (inout Title) -> Void) {
        for index in kept.titles.indices { change(&kept.titles[index]) }
        save()
    }

    private func save() {
        try? JSONEncoder().encode(kept).write(to: memory, options: .atomic)
        changed()
    }

    private func set(_ task: URLSessionTask, _ change: (inout Title) -> Void) { each { if $0.id == task.taskDescription { change(&$0) } } }

    func urlSession(_ session: URLSession, downloadTask task: URLSessionDownloadTask, didWriteData new: Int64, totalBytesWritten here: Int64, totalBytesExpectedToWrite whole: Int64) {
        let percent = whole > 0 ? Int(100 * here / whole) : 0
        if kept.titles.contains(where: { $0.id == task.taskDescription && $0.percent != percent }) { set(task) { $0.percent = percent } }
    }

    func urlSession(_ session: URLSession, downloadTask task: URLSessionDownloadTask, didFinishDownloadingTo place: URL) {
        guard let id = task.taskDescription, (task.response as? HTTPURLResponse)?.statusCode == 200, kept.titles.contains(where: { $0.id == id }) else { return }
        try? FileManager.default.removeItem(at: file(id))
        let moved = (try? FileManager.default.moveItem(at: place, to: file(id))) != nil
        set(task) { $0.state = moved ? "done" : "failed" }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        set(task) { if $0.state != "done" { $0.state = "failed" } }
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        whenHandled?()
        whenHandled = nil
    }
}
