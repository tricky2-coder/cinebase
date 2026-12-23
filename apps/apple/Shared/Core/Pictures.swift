import SwiftUI
import ImageIO

/// Loads, shrinks and keeps pictures.
///
/// Scrolling stays smooth because nothing here happens on the main thread: a picture is fetched in the size it is shown in,
/// decoded to exactly that many pixels in the background, and only handed over once it can be put on screen as it is.
final class Pictures: @unchecked Sendable {
    static let shared = Pictures()

    private let memory = NSCache<NSString, UIImage>()
    private let session: URLSession
    private let decoder: OperationQueue = {
        let q = OperationQueue()
        q.maxConcurrentOperationCount = max(2, ProcessInfo.processInfo.activeProcessorCount / 2)
        q.qualityOfService = .userInitiated
        return q
    }()
    private let lock = NSLock()
    private var jobs: [String: Job] = [:]

    private final class Job {
        let task: Task<UIImage?, Never>
        var waiting = 0
        init(_ task: Task<UIImage?, Never>) { self.task = task }
    }

    private init() {
        let c = URLSessionConfiguration.default
        c.urlCache = URLCache(memoryCapacity: 0, diskCapacity: 300 << 20, directory: FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first?.appending(path: "pictures"))
        c.requestCachePolicy = .returnCacheDataElseLoad // a poster's address never changes its picture
        c.httpMaximumConnectionsPerHost = 8
        c.timeoutIntervalForRequest = 20
        session = URLSession(configuration: c)
        let ram = ProcessInfo.processInfo.physicalMemory
        memory.totalCostLimit = Int(min(ram / 10, 350 << 20))
    }

    private func key(_ url: URL, _ pixels: CGFloat) -> String { "\(Int(pixels))|\(url.absoluteString)" }

    /// Right now, if it has been shown before
    func ready(_ url: URL, pixels: CGFloat) -> UIImage? { memory.object(forKey: key(url, pixels) as NSString) }

    func load(_ url: URL, pixels: CGFloat) async -> UIImage? {
        let k = key(url, pixels)
        if let hit = memory.object(forKey: k as NSString) { return hit }
        let job = join(k, url, pixels)
        return await withTaskCancellationHandler { await job.task.value } onCancel: { self.leave(k, job) }
    }

    /// The pictures of a whole row. Stops with the row, like the ones its cards ask for
    func loadAll(_ urls: [URL], pixels: CGFloat) async {
        await withTaskGroup(of: Void.self) { g in for u in urls where ready(u, pixels: pixels) == nil { g.addTask { _ = await self.load(u, pixels: pixels) } } }
    }

    /// Two cards with the same poster share one download
    private func join(_ k: String, _ url: URL, _ pixels: CGFloat) -> Job {
        lock.withLock {
            if let j = jobs[k], !j.task.isCancelled { j.waiting += 1; return j }
            let j = Job(Task.detached(priority: .userInitiated) { [self] in
                let image = await fetch(url, pixels)
                if let image { memory.setObject(image, forKey: k as NSString, cost: Int(image.size.width * image.scale * image.size.height * image.scale * 4)) }
                lock.withLock { if jobs[k]?.task.isCancelled != true { jobs[k] = nil } }
                return image
            })
            j.waiting = 1
            jobs[k] = j
            return j
        }
    }

    /// A download nobody waits for any more (the row was flung past) stops, so that what is on screen comes first
    private func leave(_ k: String, _ job: Job) {
        lock.withLock {
            job.waiting -= 1
            if job.waiting <= 0 { job.task.cancel(); if jobs[k] === job { jobs[k] = nil } }
        }
    }

    private func fetch(_ url: URL, _ pixels: CGFloat) async -> UIImage? {
        guard let (data, response) = try? await session.data(from: Remote.sized(url, pixels: pixels)),
              (response as? HTTPURLResponse)?.statusCode ?? 200 == 200, !Task.isCancelled else { return nil }
        return await withCheckedContinuation { done in
            decoder.addOperation { done.resume(returning: Pictures.decode(data, pixels: pixels)) }
        }
    }

    /// `pixels` is the width it will be drawn at
    static func decode(_ data: Data, pixels: CGFloat) -> UIImage? {
        guard let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary) else { return nil }
        let about = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let w = about?[kCGImagePropertyPixelWidth] as? CGFloat ?? pixels, h = about?[kCGImagePropertyPixelHeight] as? CGFloat ?? pixels
        guard w > 0, h > 0 else { return nil }
        let longest = max(w, h) * min(1, pixels / w)
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true, kCGImageSourceThumbnailMaxPixelSize: max(1, longest.rounded())
        ]
        guard let small = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        let image = UIImage(cgImage: small)
        return image.preparingForDisplay() ?? image
    }

    /// Fetches what is about to scroll into view
    func prepare(_ urls: [URL?], pixels: CGFloat) {
        for url in urls.compactMap({ $0 }) where ready(url, pixels: pixels) == nil {
            Task.detached(priority: .utility) { _ = await self.load(url, pixels: pixels) }
        }
    }

    func clear() { memory.removeAllObjects(); session.configuration.urlCache?.removeAllCachedResponses() }
}

/// A picture of a known size. The size never depends on the download, so nothing jumps when it arrives.
struct Picture: View {
    let url: URL?
    let width: CGFloat
    var height: CGFloat?
    var mode: ContentMode = .fill
    var alignment: Alignment = .center
    var fade = true
    var background: Color?

    @State private var loaded: (url: URL, image: UIImage, pixels: CGFloat)?
    @State private var drawn = Drawn()
    @Environment(\.displayScale) private var scale
    @Environment(\.theme) private var theme

    private var pixels: CGFloat { (width * scale).rounded() }
    /// What is on screen now, and for which width it was made. Not observed: writing it down must not draw anything again.
    private final class Drawn { var url: URL?, image: UIImage?, pixels: CGFloat = 0 }
    private struct Wanted: Equatable { let url: URL?, pixels: CGFloat }

    /// Turning an iPad or changing its window changes the size of every picture. The one that was there stays until a sharper one is.
    private func current() -> UIImage? {
        guard let url else { drawn.url = nil; drawn.image = nil; return nil }
        if let image = Pictures.shared.ready(url, pixels: pixels) { drawn.image = image; drawn.pixels = pixels }
        else if let loaded, loaded.url == url { drawn.image = loaded.image; drawn.pixels = loaded.pixels }
        else if drawn.url != url { drawn.image = nil }
        drawn.url = drawn.image == nil ? nil : url
        return drawn.image
    }

    var body: some View {
        let image = current()
        ZStack(alignment: alignment) {
            background ?? (mode == .fill ? theme.surface : .clear)
            if let image {
                Image(uiImage: image).resizable().aspectRatio(contentMode: mode)
                    .frame(width: width, height: height, alignment: alignment)
                    .transition(fade ? .opacity : .identity)
            }
        }
        .frame(width: width, height: height, alignment: alignment)
        .clipped()
        .task(id: Wanted(url: url, pixels: pixels)) {
            guard let url else { return }
            // Asks what was drawn, not what is ready: a picture can arrive just between drawing and here, and would stay grey
            if drawn.url == url {
                if drawn.pixels >= pixels * 0.95 { return }
                // While somebody drags a window's edge the size changes all the time: only the last one counts
                try? await Task.sleep(for: .milliseconds(300))
                if Task.isCancelled { return }
            }
            // A download can fail for a moment, on a train for example
            for wait in [0, 2, 6] {
                if wait > 0 { try? await Task.sleep(for: .seconds(wait)) }
                if Task.isCancelled { return }
                guard let image = await Pictures.shared.load(url, pixels: pixels) else { continue }
                if !Task.isCancelled { withAnimation(fade ? .easeOut(duration: 0.22) : nil) { loaded = (url, image, pixels) } }
                return
            }
        }
        .accessibilityHidden(true)
    }
}
