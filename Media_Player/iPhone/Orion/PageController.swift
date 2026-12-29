import AVKit
import UIKit
import WebKit

/// Orion for iPhone and iPad: the player's own pages, with what a phone adds around them.
final class PageController: UIViewController {
    private static let serverKey = "server"
    private var page: WKWebView!
    private let setup = Bundle.main.url(forResource: "setup", withExtension: "html")!
    private let offline = Bundle.main.url(forResource: "offline", withExtension: "html")!

    private var server: URL? {
        get { UserDefaults.standard.url(forKey: Self.serverKey) }
        set { UserDefaults.standard.set(newValue, forKey: Self.serverKey) }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        let settings = WKWebViewConfiguration()
        settings.allowsInlineMediaPlayback = true
        settings.allowsPictureInPictureMediaPlayback = true
        settings.allowsAirPlayForMediaPlayback = true
        settings.mediaTypesRequiringUserActionForPlayback = []
        settings.preferences.isElementFullscreenEnabled = true
        settings.userContentController.add(Messages(owner: self), name: "orion")
        settings.userContentController.addUserScript(WKUserScript(source: Self.bridge, injectionTime: .atDocumentStart, forMainFrameOnly: true))

        page = WKWebView(frame: view.bounds, configuration: settings)
        page.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        page.isOpaque = false
        page.backgroundColor = UIColor(named: "Night")
        page.scrollView.contentInsetAdjustmentBehavior = .never       // the pages keep clear of the notch themselves
        page.scrollView.bounces = false
        page.navigationDelegate = self
        page.uiDelegate = self
        view.backgroundColor = UIColor(named: "Night")
        view.addSubview(page)
        Downloads.shared.changed = { [weak self] in self?.tellDownloads() }
        openOrion()
    }

    /// What the pages may ask of the phone. The setup page also gets the last address, from `openSetup`.
    private static let bridge = """
        window.OrionApp = {
          changeServer: () => webkit.messageHandlers.orion.postMessage({ ask: 'changeServer' }),
          connect: typed => webkit.messageHandlers.orion.postMessage({ ask: 'connect', typed }),
          server: () => new URLSearchParams(location.search).get('server') || '',
          downloads: () => window.orionKept || '',
          download: title => webkit.messageHandlers.orion.postMessage({ ask: 'download', about: title }),
          keepDownloads: wanted => webkit.messageHandlers.orion.postMessage({ ask: 'keepDownloads', about: wanted }),
          removeDownload: id => webkit.messageHandlers.orion.postMessage({ ask: 'removeDownload', about: id }),
          playDownload: id => { webkit.messageHandlers.orion.postMessage({ ask: 'playDownload', about: id }); return ''; },
          openDownloads: () => webkit.messageHandlers.orion.postMessage({ ask: 'openDownloads' }),
          openOrion: () => webkit.messageHandlers.orion.postMessage({ ask: 'openOrion' })
        };
        """

    private func openOrion() {
        if let server { page.load(URLRequest(url: server)) } else { openSetup() }
    }

    private func openSetup(problem: String = "") {
        var address = URLComponents(url: setup, resolvingAgainstBaseURL: false)!
        address.queryItems = [URLQueryItem(name: "server", value: server?.absoluteString ?? "")]
        address.fragment = problem
        page.loadFileURL(address.url!, allowingReadAccessTo: setup.deletingLastPathComponent())
    }

    private var isSettingUp: Bool { page.url?.isFileURL ?? true }

    /// A page can't ask the phone and wait, so it is told what is kept, when it opens and after every change.
    private func tellDownloads() {
        page.callAsyncJavaScript("window.orionKept = kept; window.downloadsChanged?.()", arguments: ["kept": Downloads.shared.list()], in: nil, in: .page)
    }

    private func watch(_ id: String) {
        guard let file = Downloads.shared.file(kept: id) else { return }
        let screen = AVPlayerViewController(), player = AVPlayer(url: file), at = "at:\(id)"
        screen.player = player
        player.seek(to: CMTime(seconds: UserDefaults.standard.double(forKey: at), preferredTimescale: 600))
        player.addPeriodicTimeObserver(forInterval: CMTime(seconds: 5, preferredTimescale: 1), queue: .main) { [weak player] now in
            guard let whole = player?.currentItem?.duration.seconds, whole.isFinite else { return }
            UserDefaults.standard.set(whole - now.seconds < 60 ? 0 : now.seconds, forKey: at)
        }
        present(screen, animated: true) { player.play() }
    }

    fileprivate func heard(_ message: [String: Any]) {
        let about = message["about"] as? String ?? ""
        switch message["ask"] as? String {
        case "download": if let server { Downloads.shared.start(about, from: server) }
        case "keepDownloads": Downloads.shared.keep(about)
        case "removeDownload": Downloads.shared.remove(about)
        case "playDownload": watch(about)
        case "openDownloads": page.loadFileURL(offline, allowingReadAccessTo: offline.deletingLastPathComponent())
        case "openOrion": openOrion()
        case "changeServer": openSetup()
        case "connect":
            guard isSettingUp, let typed = message["typed"] as? String else { return }
            Task { @MainActor in
                let found = await ServerFinder.find(typed)
                guard isSettingUp else { return }
                guard let found else { _ = try? await page.evaluateJavaScript("notFound()"); return }
                server = found
                openOrion()
            }
        default: break
        }
    }
}

/// Held by the web view for as long as it lives, so it must not hold the controller.
private final class Messages: NSObject, WKScriptMessageHandler {
    private weak var owner: PageController?
    init(owner: PageController) { self.owner = owner }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let body = message.body as? [String: Any] else { return }
        owner?.heard(body)
    }
}

extension PageController: WKNavigationDelegate {
    /// Orion stays here; every other address opens in the phone's browser.
    func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let to = action.request.url, action.targetFrame?.isMainFrame ?? true, !to.isFileURL, to.scheme != "about" else { return decisionHandler(.allow) }
        if let server, to.host == server.host, to.port == server.port { return decisionHandler(.allow) }
        if to.scheme == "https" || to.scheme == "http" { UIApplication.shared.open(to) }
        decisionHandler(.cancel)
    }

    func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) { tellDownloads() }

    func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled, !isFrameChange(error) else { return }
        openSetup(problem: "Orion does not answer. Is the server on, and this phone on the right network?")
    }

    /// iOS ended the page to get memory back: open it again instead of showing nothing.
    func webViewWebContentProcessDidTerminate(_ view: WKWebView) { openOrion() }

    private func isFrameChange(_ error: Error) -> Bool { (error as NSError).domain == "WebKitErrorDomain" && (error as NSError).code == 102 }
}

extension PageController: WKUIDelegate {
    /// Watch together: the camera, once its owner allows it. Never the microphone.
    func webView(_ view: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin, initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(type == .camera && origin.host == server?.host ? .grant : .deny)
    }

    func webView(_ view: WKWebView, createWebViewWith settings: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let to = action.request.url, to.scheme == "https" || to.scheme == "http" { UIApplication.shared.open(to) }
        return nil
    }

    func webView(_ view: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        ask(message, buttons: [("OK", { completionHandler() })])
    }

    func webView(_ view: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        ask(message, buttons: [("Cancel", { completionHandler(false) }), ("OK", { completionHandler(true) })])
    }

    private func ask(_ message: String, buttons: [(String, () -> Void)]) {
        let question = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        for (name, chosen) in buttons { question.addAction(UIAlertAction(title: name, style: .default) { _ in chosen() }) }
        present(question, animated: true)
    }
}
