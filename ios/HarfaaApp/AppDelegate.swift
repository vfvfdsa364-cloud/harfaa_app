import UIKit
import UserNotifications

@main
final class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {
    var window: UIWindow?
    private let rootController = WebViewController()
    private static let tokenDefaultsKey = "harfaa_apns_device_token"
    static let jumpCategoryId = "HARFAA_ORDER_JUMP"
    static let openActionId = "OPEN_ORDER"

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        let center = UNUserNotificationCenter.current()
        center.delegate = self
        registerJumpCategories(center)

        let win = UIWindow(frame: UIScreen.main.bounds)
        win.backgroundColor = UIColor(red: 16 / 255, green: 35 / 255, blue: 61 / 255, alpha: 1)
        win.rootViewController = rootController
        win.makeKeyAndVisible()
        window = win

        if let cached = UserDefaults.standard.string(forKey: Self.tokenDefaultsKey), !cached.isEmpty {
            rootController.updateNativePushToken(cached)
        }

        requestPushAuthorizationAndRegister(application)

        if let userInfo = launchOptions?[.remoteNotification] as? [AnyHashable: Any],
           let target = Self.extractSafePath(from: userInfo) {
            rootController.openRelativePath(target)
        }

        return true
    }

    func requestPushAuthorizationAndRegister(_ application: UIApplication = UIApplication.shared) {
        let center = UNUserNotificationCenter.current()
        center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            guard granted else { return }
            DispatchQueue.main.async {
                application.registerForRemoteNotifications()
            }
        }
    }

    private func registerJumpCategories(_ center: UNUserNotificationCenter) {
        let openAction = UNNotificationAction(
            identifier: Self.openActionId,
            title: "⚡ فتح الطلب والموافقة فوراً",
            options: [.foreground]
        )
        let category = UNNotificationCategory(
            identifier: Self.jumpCategoryId,
            actions: [openAction],
            intentIdentifiers: [],
            options: [.customDismissAction]
        )
        center.setNotificationCategories([category])
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let hex = deviceToken.map { String(format: "%02x", $0) }.joined()
        guard hex.count >= 32 else { return }
        UserDefaults.standard.set(hex, forKey: Self.tokenDefaultsKey)
        rootController.updateNativePushToken(hex)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        // Simulator or denied push permission: Web Push / local alerts continue cleanly.
    }

    func application(
        _ application: UIApplication,
        continue userActivity: NSUserActivity,
        restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void
    ) -> Bool {
        guard userActivity.activityType == NSUserActivityTypeBrowsingWeb,
              let url = userActivity.webpageURL,
              WebViewController.isTrustedAppUrl(url) else {
            return false
        }
        rootController.loadTrustedUrl(url)
        return true
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        if #available(iOS 14.0, *) {
            completionHandler([.banner, .list, .sound, .badge])
        } else {
            completionHandler([.alert, .sound, .badge])
        }
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let path = Self.extractSafePath(from: response.notification.request.content.userInfo) ?? "/captain/jobs"
        rootController.openRelativePath(path)
        completionHandler()
    }

    static func extractSafePath(from userInfo: [AnyHashable: Any]) -> String? {
        guard let raw = userInfo["url"] as? String else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix("/"), !trimmed.hasPrefix("//"), !trimmed.contains("://") else {
            return "/captain/jobs"
        }
        return String(trimmed.prefix(180))
    }
}
