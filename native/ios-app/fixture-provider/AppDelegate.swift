import CryptoKit
import UIKit
import UniformTypeIdentifiers

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        let exportEnabled = Bundle.main.object(forInfoDictionaryKey: "AnimeExportBundledFixtures") as? Bool == true
        window.rootViewController = exportEnabled ? FixtureExportViewController() : UIViewController()
        self.window = window
        window.makeKeyAndVisible()
        return true
    }
}

private final class FixtureExportViewController: UIViewController, UIDocumentPickerDelegate {
    private let fixtureNames = ["Anime QA Collection", "Anime QA Restore Archive"]
    private let status = UILabel()
    private var stagingDirectory: URL?
    private var exporting: String?
    private var controlAsCopy: Bool?

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        let buttons: [UIView] = fixtureNames.enumerated().map { index, name in
            let button = UIButton(type: .system)
            button.tag = index
            button.setTitle("Save " + name, for: .normal)
            button.addTarget(self, action: #selector(exportFixture(_:)), for: .touchUpInside)
            return button
        }
        status.numberOfLines = 0
        status.textAlignment = .center
        let controlButtons: [UIView] = [true, false].map { asCopy in
            let button = UIButton(type: .system)
            button.tag = asCopy ? 1 : 0
            button.setTitle("Open picker control asCopy=\(asCopy)", for: .normal)
            button.addTarget(self, action: #selector(openPickerControl(_:)), for: .touchUpInside)
            return button
        }
        let stack = UIStackView(arrangedSubviews: buttons + controlButtons + [status])
        stack.axis = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerYAnchor.constraint(equalTo: view.safeAreaLayoutGuide.centerYAnchor),
            stack.leadingAnchor.constraint(equalTo: view.layoutMarginsGuide.leadingAnchor),
            stack.trailingAnchor.constraint(equalTo: view.layoutMarginsGuide.trailingAnchor)
        ])
    }

    @objc private func exportFixture(_ sender: UIButton) {
        let files = FileManager.default
        let directory = files.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let name = fixtureNames[sender.tag]
        exporting = name
        stagingDirectory = directory
        do {
            try files.createDirectory(at: directory, withIntermediateDirectories: false)
            guard let resource = Bundle.main.url(forResource: name, withExtension: "json", subdirectory: "files-fixtures") else {
                throw CocoaError(.fileReadNoSuchFile, userInfo: [NSFilePathErrorKey: name + ".json"])
            }
            let url = directory.appendingPathComponent(resource.lastPathComponent)
            try files.copyItem(at: resource, to: url)
            status.text = nil
            let picker = UIDocumentPickerViewController(forExporting: [url], asCopy: true)
            picker.delegate = self
            present(picker, animated: true)
        } catch {
            finish("Unable to prepare the synthetic files: \(error.localizedDescription)")
        }
    }

    @objc private func openPickerControl(_ sender: UIButton) {
        guard presentedViewController == nil else { return }
        let asCopy = sender.tag == 1
        controlAsCopy = asCopy
        status.text = nil
        NSLog("Picker control asCopy=%@ presenting", String(asCopy))
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.json], asCopy: asCopy)
        picker.delegate = self
        picker.allowsMultipleSelection = false
        present(picker, animated: true)
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if let asCopy = controlAsCopy {
            controlAsCopy = nil
            reportControlSelection(urls, asCopy: asCopy)
            return
        }
        guard let name = exporting, urls.count == 1, let url = urls.first,
              url.lastPathComponent == name + ".json",
              url.deletingLastPathComponent().standardizedFileURL != stagingDirectory?.standardizedFileURL else {
            finish("Files returned unexpected export destinations: \(urls.map(\.path).joined(separator: ", "))")
            return
        }
        finish(name + " saved to Files")
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        if let asCopy = controlAsCopy {
            controlAsCopy = nil
            publishControlResult("Picker control asCopy=\(asCopy) callback=cancelled")
            return
        }
        finish("Files export cancelled")
    }

    private func reportControlSelection(_ urls: [URL], asCopy: Bool) {
        let prefix = "Picker control asCopy=\(asCopy) callback=didPickDocumentsAt count=\(urls.count)"
        guard urls.count == 1, let url = urls.first else {
            publishControlResult(prefix)
            return
        }
        let name = url.lastPathComponent
        let selection = prefix + "\nname=\(name)\nurl=\(url.absoluteString)"
        NSLog("%@", selection)
        let scopeGranted = url.startAccessingSecurityScopedResource()
        defer { if scopeGranted { url.stopAccessingSecurityScopedResource() } }
        do {
            let data: Data
            if asCopy {
                data = try Data(contentsOf: url)
            } else {
                // Opening in place keeps the provider's URL and follows its file coordination rules.
                var coordinationError: NSError?
                var result: Result<Data, Error>?
                NSFileCoordinator(filePresenter: nil).coordinate(readingItemAt: url, options: .withoutChanges,
                                                                  error: &coordinationError) { coordinatedURL in
                    result = Result { try Data(contentsOf: coordinatedURL) }
                }
                if let coordinationError { throw coordinationError }
                guard let result else { throw CocoaError(.fileReadUnknown) }
                data = try result.get()
            }
            let stem = url.deletingPathExtension().lastPathComponent
            let expectedURL = Bundle.main.url(forResource: stem, withExtension: "json", subdirectory: "files-fixtures")
            let expectedData = try expectedURL.map { try Data(contentsOf: $0) }
            let matched = fixtureNames.contains(stem) && expectedData == data
            let hash = SHA256.hash(data: data).map { String(format: "%02x", Int($0)) }.joined()
            publishControlResult(selection + "\nbytes=\(data.count) sha256=\(hash) match=\(matched) scoped=\(scopeGranted)")
        } catch {
            let error = error as NSError
            publishControlResult(selection + "\nreadError=\(error.domain):\(error.code) scoped=\(scopeGranted)")
        }
    }

    private func publishControlResult(_ result: String) {
        status.text = result
        NSLog("%@", result)
    }

    private func finish(_ message: String) {
        exporting = nil
        if let stagingDirectory {
            try? FileManager.default.removeItem(at: stagingDirectory)
            self.stagingDirectory = nil
        }
        status.text = message
    }
}
