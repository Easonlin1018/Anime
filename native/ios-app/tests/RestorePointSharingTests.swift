import CryptoKit
import Foundation
import XCTest
@testable import AnimeTracker

final class RestorePointSharingTests: XCTestCase {
    private let raw = "{\n  \"schemaVersion\": 11, \"anime_list_v8_8\": [{\"id\":\"saved\",\"notes\":\"e\u{301} 筆記\"}, {\"id\":\"deleted\",\"category\":\"_deleted\"}]\n}"

    func testShareKeepsImportedIdentityAndExactBytes() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("collection.sqlite")
        let store = try AnimeCollectionDatabase(url: url)
        _ = try store.commit(expectedRevision: 0, data: raw, reason: nil)
        let imported = AnimeCollectionDatabase.ArchivedRestorePoint(
            archiveId: "from-web", createdAt: "2026-07-01T00:00:00.123Z", reason: "來自 Web", data: raw
        )
        _ = try store.importRestorePoints(expectedRevision: 1, points: [imported])
        let id = try XCTUnwrap(store.listRestorePoints().first?.id)
        let json = try store.exportRestorePoint(id: id)
        let points = try XCTUnwrap(JSONSerialization.jsonObject(with: json) as? [[String: Any]])
        XCTAssertEqual(points.count, 1)
        let point = try XCTUnwrap(points.first)
        XCTAssertEqual(point["id"] as? String, imported.archiveId)
        XCTAssertEqual(point["createdAt"] as? String, imported.createdAt)
        XCTAssertEqual(point["reason"] as? String, imported.reason)
        XCTAssertEqual(point["animeCount"] as? Int, 2)
        XCTAssertEqual(json.suffix(raw.utf8.count + 2), Data((raw + "}]").utf8))
        XCTAssertEqual(try store.read().revision, 1)
        XCTAssertEqual(try store.read().data, raw)
        XCTAssertEqual(try store.listRestorePoints().count, 1)
    }

    func testReimportingNativeRestorePointWithJavaScriptTimestampKeepsOriginal() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("collection.sqlite")
        let store = try AnimeCollectionDatabase(url: url)
        let data = [
            #"{"schemaVersion":11,"exportedAt":"2026-07-01T00:00:00.000Z","anime_list_v8_8":[{"id":"saved","title":"保留"}],"#,
            #""works":[],"mediaEntries":[],"manga_read_history_v1":[],"mangaReminders":[],"manualMediaRelations":[],"#,
            #""eventOverrides":{},"eventAnimeOverrides":{},"settings":{},"watchHistory":[],"reminders":{},"preferences":{}}"#
        ].joined()
        _ = try store.commit(expectedRevision: 0, data: data, reason: nil)
        _ = try store.commit(expectedRevision: 1, data: raw, reason: "裝置還原點")
        let original = try XCTUnwrap(store.listRestorePoints().first)
        let json = try store.exportRestorePoint(id: original.id)
        let archive = try XCTUnwrap(JSONSerialization.jsonObject(with: json) as? [[String: Any]])
        let exported = try XCTUnwrap(archive.first)
        let archiveId = try XCTUnwrap(exported["id"] as? String)
        let exportedTime = try XCTUnwrap(exported["createdAt"] as? String)
        XCTAssertTrue(exportedTime.hasSuffix("Z"))
        XCTAssertFalse(exportedTime.contains("."))
        // JavaScript's new Date(exportedTime).toISOString() includes milliseconds.
        let importedTime = String(exportedTime.dropLast()) + ".000Z"
        let point = AnimeCollectionDatabase.ArchivedRestorePoint(
            archiveId: archiveId, createdAt: importedTime, reason: original.reason, data: data
        )

        let reopened = try AnimeCollectionDatabase(url: url)
        let result = try reopened.importRestorePoints(expectedRevision: 2, points: [point])
        XCTAssertEqual(result.importedCount, 0)
        XCTAssertEqual(result.revision, 2)
        XCTAssertEqual(try reopened.listRestorePoints().map(\.id), [original.id])
        XCTAssertEqual(try reopened.read().data, raw)
        XCTAssertEqual(try reopened.exportRestorePoint(id: original.id), json)

        let changed = AnimeCollectionDatabase.ArchivedRestorePoint(
            archiveId: archiveId, createdAt: point.createdAt, reason: original.reason, data: raw
        )
        XCTAssertThrowsError(try reopened.importRestorePoints(expectedRevision: 2, points: [changed])) { error in
            XCTAssertEqual((error as? AnimeStoreError)?.code, "RESTORE_ARCHIVE_CONFLICT")
        }
        XCTAssertEqual(try reopened.listRestorePoints().count, 1)
    }

    func testNativeIdentityIsDeterministicAndEnvelopeMustFitImportLimit() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("collection.sqlite")
        let store = try AnimeCollectionDatabase(url: url)
        _ = try store.commit(expectedRevision: 0, data: raw, reason: nil)
        _ = try store.commit(expectedRevision: 1, data: raw, reason: "device restore point")
        let id = try XCTUnwrap(store.listRestorePoints().first?.id)
        let json = try store.exportRestorePoint(id: id)
        let points = try XCTUnwrap(JSONSerialization.jsonObject(with: json) as? [[String: Any]])
        let point = try XCTUnwrap(points.first)
        let createdAt = try XCTUnwrap(point["createdAt"] as? String)
        let framed = [raw, createdAt, "device restore point"].map { "\($0.utf8.count):\($0)" }.joined()
        let digest = SHA256.hash(data: Data(framed.utf8)).map { String(format: "%02x", Int($0)) }.joined()
        XCTAssertEqual(point["id"] as? String, "native-" + digest)
        XCTAssertEqual(try AnimeCollectionDatabase(url: url).exportRestorePoint(id: id), json)

        let header = "{\"schemaVersion\":11,\"anime_list_v8_8\":[],\"padding\":\""
        let padding = AnimeCollectionDatabase.maximumBackupFileBytes - header.utf8.count - 2
        let large = header + String(repeating: "x", count: padding) + "\"}"
        _ = try store.commit(expectedRevision: 2, data: large, reason: nil)
        _ = try store.commit(expectedRevision: 3, data: raw, reason: "close to limit")
        let largeID = try XCTUnwrap(store.listRestorePoints().first?.id)
        XCTAssertThrowsError(try store.exportRestorePoint(id: largeID)) { error in
            XCTAssertEqual((error as? AnimeStoreError)?.code, "FILE_TOO_LARGE")
        }
        XCTAssertThrowsError(try store.exportRestorePoint(id: Int.max)) { error in
            XCTAssertEqual((error as? AnimeStoreError)?.code, "RESTORE_POINT_NOT_FOUND")
        }
    }
}
