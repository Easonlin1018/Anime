import UIKit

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
        let stack = UIStackView(arrangedSubviews: buttons + [status])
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

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let name = exporting, urls.count == 1, let url = urls.first,
              url.lastPathComponent == name + ".json",
              url.deletingLastPathComponent().standardizedFileURL != stagingDirectory?.standardizedFileURL else {
            finish("Files returned unexpected export destinations: \(urls.map(\.path).joined(separator: ", "))")
            return
        }
        finish(name + " saved to Files")
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        finish("Files export cancelled")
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
