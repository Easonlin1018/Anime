import CryptoKit
import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        let viewController = UIViewController()
        viewController.view.backgroundColor = .systemBackground
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = viewController
        self.window = window
        window.makeKeyAndVisible()
        if Bundle.main.object(forInfoDictionaryKey: "AnimeSeedBundledFixtures") as? Bool == true {
            DispatchQueue.global(qos: .utility).async { FixtureSeed.publish() }
        }
        return true
    }
}

private enum FixtureSeed {
    private struct Fixture: Encodable {
        let name: String
        let bytes: Int
        let sha256: String
    }

    private struct Readiness: Encodable {
        let files: [Fixture]
    }

    static func publish() {
        let files = FileManager.default
        guard let support = files.urls(for: .applicationSupportDirectory, in: .userDomainMask).first else {
            NSLog("Unable to locate application support for the Files fixtures.")
            return
        }
        let status = support.appendingPathComponent("AnimeFixtureProvider", isDirectory: true)
        let ready = status.appendingPathComponent("fixtures-ready.json")
        let failure = status.appendingPathComponent("fixtures-error.txt")
        do {
            try files.createDirectory(at: status, withIntermediateDirectories: true)
            for marker in [ready, failure] where files.fileExists(atPath: marker.path) {
                try files.removeItem(at: marker)
            }

            let documents = try files.url(for: .documentDirectory, in: .userDomainMask,
                                          appropriateFor: nil, create: true)
            let fixtures = try ["Anime QA Collection", "Anime QA Restore Archive"].map { name in
                guard let source = Bundle.main.url(forResource: name, withExtension: "json",
                                                   subdirectory: "files-fixtures") else {
                    throw CocoaError(.fileReadNoSuchFile, userInfo: [NSFilePathErrorKey: name + ".json"])
                }
                let data = try Data(contentsOf: source)
                let destination = documents.appendingPathComponent(source.lastPathComponent)
                try write(data, to: destination)
                let hash = SHA256.hash(data: data).map { String(format: "%02x", Int($0)) }.joined()
                return Fixture(name: destination.lastPathComponent, bytes: data.count, sha256: hash)
            }

            let encoder = JSONEncoder()
            encoder.outputFormatting = [.sortedKeys]
            try encoder.encode(Readiness(files: fixtures)).write(to: ready, options: .atomic)
            NSLog("Prepared both Files fixtures from the App bundle.")
        } catch {
            let message = "Unable to publish the Files fixtures: \(error as NSError)"
            NSLog("%@", message)
            try? message.write(to: failure, atomically: true, encoding: .utf8)
        }
    }

    private static func write(_ data: Data, to destination: URL) throws {
        var coordinationError: NSError?
        var writeError: Error?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: destination, options: [],
                                                         error: &coordinationError) { url in
            do {
                if (try? Data(contentsOf: url)) != data {
                    try data.write(to: url)
                }
                guard try Data(contentsOf: url) == data else {
                    throw CocoaError(.fileWriteUnknown, userInfo: [NSURLErrorKey: url])
                }
            } catch {
                writeError = error
            }
        }
        if let coordinationError { throw coordinationError }
        if let writeError { throw writeError }
    }
}
