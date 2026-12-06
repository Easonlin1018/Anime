import Capacitor
import Foundation
import UIKit
import UniformTypeIdentifiers

@objc(AnimeStorePlugin)
public final class AnimeStorePlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    public let identifier = "AnimeStorePlugin"
    public let jsName = "AnimeStore"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "commit", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listRestorePoints", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "importRestorePoints", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "restore", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareRestorePoint", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickJSON", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shareJSON", returnType: CAPPluginReturnPromise)
    ]

    private struct RestoreArchiveInput: Decodable {
        let expectedRevision: Int
        let points: [AnimeCollectionDatabase.ArchivedRestorePoint]
    }

    private let storageQueue = DispatchQueue(label: "org.animetracker.storage", qos: .userInitiated)
    private let externalImportQueue = DispatchQueue(label: "org.animetracker.external-import", qos: .userInitiated)
    private var pendingPick: CAPPluginCall?

    @objc func read(_ call: CAPPluginCall) {
        onDatabase(call) { database in
            let snapshot = try database.read()
            var payload: [String: Any] = ["revision": snapshot.revision]
            if let data = snapshot.data { payload["data"] = data }
            call.resolve(payload)
        }
    }

    @objc func commit(_ call: CAPPluginCall) {
        guard let revision = call.getInt("expectedRevision"), revision >= 0,
              let data = call.getString("data") else {
            call.reject("寫入需要目前的資料版本與完整備份。", "INVALID_ARGUMENT")
            return
        }
        let reason = call.getString("reason")?.trimmingCharacters(in: .whitespacesAndNewlines)
        onDatabase(call) { database in
            let next = try database.commit(expectedRevision: revision, data: data, reason: reason?.isEmpty == false ? reason : nil)
            call.resolve(["revision": next])
        }
    }

    @objc func listRestorePoints(_ call: CAPPluginCall) {
        onDatabase(call) { database in
            let points = try database.listRestorePoints().map { point -> [String: Any] in
                ["id": point.id, "createdAt": point.createdAt, "reason": point.reason]
            }
            call.resolve(["points": points])
        }
    }

    @objc func importRestorePoints(_ call: CAPPluginCall) {
        guard let input = try? call.decode(RestoreArchiveInput.self), input.expectedRevision >= 0 else {
            call.reject("還原點匯入需要目前的資料版本與完整封存。", "INVALID_ARGUMENT")
            return
        }
        onDatabase(call) { database in
            let result = try database.importRestorePoints(expectedRevision: input.expectedRevision, points: input.points)
            call.resolve(["revision": result.revision, "importedCount": result.importedCount])
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        guard let revision = call.getInt("expectedRevision"), revision >= 0,
              let id = call.getInt("id"), id > 0 else {
            call.reject("還原需要目前的資料版本與還原點。", "INVALID_ARGUMENT")
            return
        }
        onDatabase(call) { database in
            let snapshot = try database.restore(expectedRevision: revision, id: id)
            guard let data = snapshot.data else { throw AnimeStoreError.invalidDatabaseContents }
            call.resolve(["revision": snapshot.revision, "data": data])
        }
    }

    @objc func shareRestorePoint(_ call: CAPPluginCall) {
        guard let id = call.getInt("id"), id > 0 else {
            call.reject("分享需要有效的還原點。", "INVALID_ARGUMENT")
            return
        }
        onDatabase(call) { database in
            let data = try database.exportRestorePoint(id: id)
            self.writeSharedFile(data, filename: "anime-restore-point-\(id).json", call: call)
        }
    }

    @objc func pickJSON(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pendingPick == nil,
                  let controller = self.bridge?.viewController,
                  controller.presentedViewController == nil,
                  controller.viewIfLoaded?.window != nil else {
                call.reject("目前無法開啟檔案選擇器。", "PRESENTATION_UNAVAILABLE")
                return
            }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.json], asCopy: false)
            picker.delegate = self
            picker.allowsMultipleSelection = false
            self.pendingPick = call
            controller.present(picker, animated: true)
        }
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        guard let call = pendingPick else { return }
        pendingPick = nil
        call.resolve(["cancelled": true])
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pendingPick else { return }
        pendingPick = nil
        guard let url = urls.first else {
            call.resolve(["cancelled": true])
            return
        }
        externalImportQueue.async {
            let securityScoped = url.startAccessingSecurityScopedResource()
            defer { if securityScoped { url.stopAccessingSecurityScopedResource() } }
            do {
                let maximumImportBytes = AnimeCollectionDatabase.maximumBackupFileBytes
                let contents = try Self.readCoordinated(at: url, limit: maximumImportBytes + 1)
                guard contents.count <= maximumImportBytes else {
                    call.reject("匯入檔案不可超過 10 MiB。", "FILE_TOO_LARGE")
                    return
                }
                guard let data = String(data: contents, encoding: .utf8) else {
                    call.reject("請選擇 UTF-8 編碼的 JSON 備份。", "INVALID_UTF8")
                    return
                }
                call.resolve(["data": data])
            } catch {
                call.reject("無法讀取選取的備份。", "FILE_READ_FAILED")
            }
        }
    }

    private static func readCoordinated(at url: URL, limit: Int) throws -> Data {
        var coordinationError: NSError?
        var result: Result<Data, Error>?
        let coordinator = NSFileCoordinator(filePresenter: nil)
        coordinator.coordinate(readingItemAt: url, options: .withoutChanges, error: &coordinationError) { coordinatedURL in
            result = Result {
                let file = try FileHandle(forReadingFrom: coordinatedURL)
                defer { try? file.close() }
                var contents = Data()
                while contents.count < limit,
                      let chunk = try file.read(upToCount: min(256 * 1024, limit - contents.count)),
                      !chunk.isEmpty {
                    contents.append(chunk)
                }
                return contents
            }
        }
        if let coordinationError { throw coordinationError }
        guard let result else { throw CocoaError(.fileReadUnknown) }
        return try result.get()
    }

    @objc func shareJSON(_ call: CAPPluginCall) {
        guard let data = call.getString("data"), !data.isEmpty else {
            call.reject("沒有可匯出的備份。", "INVALID_ARGUMENT")
            return
        }
        let filename = Self.backupFilename(call.getString("filename"))
        storageQueue.async {
            self.writeSharedFile(Data(data.utf8), filename: filename, call: call)
        }
    }

    private func writeSharedFile(_ data: Data, filename: String, call: CAPPluginCall) {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        let file = directory.appendingPathComponent(filename)
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
            try data.write(to: file, options: [.atomic, .completeFileProtection])
        } catch {
            try? FileManager.default.removeItem(at: directory)
            call.reject("無法建立要分享的備份。", "FILE_WRITE_FAILED")
            return
        }
        DispatchQueue.main.async {
            self.presentShare(file, directory: directory, call: call)
        }
    }

    private func presentShare(_ file: URL, directory: URL, call: CAPPluginCall) {
        guard let controller = bridge?.viewController,
              controller.presentedViewController == nil,
              controller.viewIfLoaded?.window != nil else {
            storageQueue.async { try? FileManager.default.removeItem(at: directory) }
            call.reject("目前無法開啟分享面板。", "PRESENTATION_UNAVAILABLE")
            return
        }
        let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
        if let popover = sheet.popoverPresentationController, let view = controller.view {
            popover.sourceView = view
            popover.sourceRect = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 0, height: 0)
            popover.permittedArrowDirections = []
        }
        sheet.completionWithItemsHandler = { _, _, _, error in
            self.storageQueue.async { try? FileManager.default.removeItem(at: directory) }
            if error != nil {
                call.reject("系統無法分享備份。", "SHARE_FAILED")
            } else {
                call.resolve()
            }
        }
        controller.present(sheet, animated: true)
    }

    private static func backupFilename(_ suggested: String?) -> String {
        let name = ((suggested ?? "") as NSString).lastPathComponent as NSString
        let stem = name.deletingPathExtension.filter { $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }
        return (stem.isEmpty ? "anime-tracker-backup" : String(stem.prefix(72))) + ".json"
    }

    private func onDatabase(_ call: CAPPluginCall, _ operation: @escaping (AnimeCollectionDatabase) throws -> Void) {
        storageQueue.async {
            do {
                let files = FileManager.default
                let support = try files.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
                let directory = support.appendingPathComponent("AnimeTracker", isDirectory: true)
                try files.createDirectory(at: directory, withIntermediateDirectories: true, attributes: [
                    .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication
                ])
                let database = try AnimeCollectionDatabase(url: directory.appendingPathComponent("collection.sqlite"))
                try operation(database)
            } catch let error as AnimeStoreError {
                call.reject(error.localizedDescription, error.code)
            } catch {
                call.reject("本機儲存空間暫時無法使用。", "STORAGE_UNAVAILABLE")
            }
        }
    }
}
