import AVFoundation
import UIKit

@main
final class OrionApp: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Sound also with the ring switch off, and music goes on when the phone is locked.
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .moviePlayback)
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = PageController()
        window?.makeKeyAndVisible()
        return true
    }

    /// The phone finished downloads while Orion was closed.
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        Downloads.shared.whenHandled = completionHandler
    }
}
