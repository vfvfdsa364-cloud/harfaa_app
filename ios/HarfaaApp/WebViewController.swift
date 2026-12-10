import UIKit
import UserNotifications
import WebKit

final class WebViewController: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private var webView: WKWebView!
    private var nativePushToken: String = ""
    private var pendingUrl: URL?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(red: 16 / 255, green: 35 / 255, blue: 61 / 255, alpha: 1)

        let controller = WKUserContentController()
        controller.add(self, name: "HarfaaBridge")

        let config = WKWebViewConfiguration()
        config.userContentController = controller
        config.allowsInlineMediaPlayback = true
        config.websiteDataStore = .default()

        let wv = WKWebView(frame: .zero, configuration: config)
        wv.navigationDelegate = self
        wv.translatesAutoresizingMaskIntoConstraints = false
        wv.scrollView.bounces = true
        wv.isOpaque = false
        wv.backgroundColor = view.backgroundColor
        view.addSubview(wv)

        NSLayoutConstraint.activate([
            wv.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            wv.bottomAnchor.constraint(equalTo: view.bottomAnchor),
            wv.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            wv.trailingAnchor.constraint(equalTo: view.trailingAnchor),
        ])

        webView = wv

        NotificationCenter.default.addObserver(
            self,
            selector: #selector(handleEnterForeground),
            name: UIApplication.willEnterForegroundNotification,
            object: nil
        )

        let initial = pendingUrl ?? URL(string: "https://www.harfaa.com/")!
        pendingUrl = nil
        loadFresh(initial)
    }

    deinit {
        NotificationCenter.default.removeObserver(self)
        webView?.configuration.userContentController.removeScriptMessageHandler(forName: "HarfaaBridge")
    }

    static func isTrustedAppUrl(_ url: URL) -> Bool {
        guard url.scheme?.lowercased() == "https" else { return false }
        guard url.user == nil && url.password == nil else { return false }
        let host = url.host?.lowercased() ?? ""
        return host == "www.harfaa.com" || host == "harfaa.com"
    }

    func loadTrustedUrl(_ url: URL) {
        guard Self.isTrustedAppUrl(url) else { return }
        if !isViewLoaded || webView == nil {
            pendingUrl = url
            return
        }
        loadFresh(url)
    }

    func openRelativePath(_ relativePath: String) {
        let safe = relativePath.hasPrefix("/") && !relativePath.hasPrefix("//") ? relativePath : "/captain/jobs"
        guard let url = URL(string: "https://www.harfaa.com\(safe)") else { return }
        loadTrustedUrl(url)
    }

    func updateNativePushToken(_ token: String) {
        nativePushToken = token
        DispatchQueue.main.async { [weak self] in
            self?.injectNativeTokenIfTrusted()
        }
    }

    private func loadFresh(_ url: URL) {
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 25)
        request.setValue("no-cache", forHTTPHeaderField: "Cache-Control")
        webView.load(request)
    }

    @objc private func handleEnterForeground() {
        guard let current = webView?.url, Self.isTrustedAppUrl(current) else { return }
        let cacheTypes: Set<String> = [WKWebsiteDataTypeDiskCache, WKWebsiteDataTypeMemoryCache]
        WKWebsiteDataStore.default().removeData(ofTypes: cacheTypes, modifiedSince: .distantPast) { [weak self] in
            self?.webView?.evaluateJavaScript(
                "window.dispatchEvent(new Event('harfaa:app-resume'));window.dispatchEvent(new Event('harfaa:native-token'));",
                completionHandler: nil
            )
        }
    }

    private func injectNativeTokenIfTrusted() {
        guard !nativePushToken.isEmpty,
              let current = webView?.url,
              Self.isTrustedAppUrl(current) else {
            return
        }
        guard let encodedData = try? JSONSerialization.data(withJSONObject: [nativePushToken]),
              let encodedArray = String(data: encodedData, encoding: .utf8) else {
            return
        }
        let script = "window.__harfaaIosToken=(\(encodedArray))[0];window.dispatchEvent(new Event('harfaa:native-token'));"
        webView.evaluateJavaScript(script, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        injectNativeTokenIfTrusted()
    }

    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        if Self.isTrustedAppUrl(url) {
            decisionHandler(.allow)
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "https" || scheme == "tel" || scheme == "mailto" || scheme == "maps" || scheme == "waze" {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        decisionHandler(.cancel)
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.name == "HarfaaBridge",
              let current = webView?.url,
              Self.isTrustedAppUrl(current),
              let body = message.body as? [String: Any],
              let action = body["action"] as? String else {
            return
        }

        switch action {
        case "requestNotifications":
            if let delegate = UIApplication.shared.delegate as? AppDelegate {
                delegate.requestPushAuthorizationAndRegister()
            }
        case "openSettings":
            if let url = URL(string: UIApplication.openSettingsURLString) {
                UIApplication.shared.open(url, options: [:], completionHandler: nil)
            }
        case "testJump":
            let title = (body["title"] as? String)?.prefix(80) ?? "⚡ اختبار قفزة طلب حرفة"
            let alertBody = (body["body"] as? String)?.prefix(180) ?? "هكذا يظهر الطلب الجديد على شاشة الآيفون للموافقة فوراً"
            scheduleLocalTimeSensitiveTest(title: String(title), body: String(alertBody))
        default:
            break
        }
    }

    private func scheduleLocalTimeSensitiveTest(title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.categoryIdentifier = AppDelegate.jumpCategoryId
        content.userInfo = ["url": "/captain/jobs", "kind": "jump_order"]
        if #available(iOS 15.0, *) {
            content.interruptionLevel = .timeSensitive
            content.relevanceScore = 1.0
        }
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: 1.0, repeats: false)
        let request = UNNotificationRequest(
            identifier: "harfaa-jump-test-\(Int(Date().timeIntervalSince1970))",
            content: content,
            trigger: trigger
        )
        UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
    }
}
