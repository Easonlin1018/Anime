import Foundation
import SQLite3
import XCTest
@testable import AnimeTracker

final class AnimeCollectionDatabaseTests: XCTestCase {
    func testCapacityRollbackAndReopenWithRealSQLite() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("collection.sqlite")
        let initial = try fixture(note: "before editing")
        let edited = try fixture(note: "after editing")

        do {
            let store = try AnimeCollectionDatabase(url: url)
            XCTAssertEqual(try store.read().revision, 0)
            XCTAssertNil(try store.read().data)
            XCTAssertEqual(try store.commit(expectedRevision: 0, data: initial, reason: nil), 1)
            let other = try AnimeCollectionDatabase(url: url)
            XCTAssertEqual(try store.commit(expectedRevision: 1, data: edited, reason: "before edit"), 2)
            XCTAssertThrowsError(try other.commit(expectedRevision: 1, data: initial, reason: "stale")) { error in
                XCTAssertEqual((error as? AnimeStoreError)?.code, "REVISION_CONFLICT")
            }
            XCTAssertEqual(try other.read().data, edited)
            let points = try store.listRestorePoints()
            XCTAssertEqual(points.map(\.reason), ["before edit"])

            try execute("""
                CREATE TRIGGER reject_test_update AFTER UPDATE ON collection
                BEGIN SELECT RAISE(ABORT, 'synthetic write failure'); END;
                """, at: url)
            XCTAssertThrowsError(try store.commit(expectedRevision: 2, data: initial, reason: "failed edit"))
            XCTAssertEqual(try store.read().revision, 2)
            XCTAssertEqual(try store.read().data, edited)
            XCTAssertEqual(try store.listRestorePoints().map(\.id), points.map(\.id))
            try execute("DROP TRIGGER reject_test_update", at: url)

            let point = try XCTUnwrap(points.first)
            let restored = try store.restore(expectedRevision: 2, id: point.id)
            XCTAssertEqual(restored.revision, 3)
            XCTAssertEqual(restored.data, initial)
            XCTAssertEqual(try store.listRestorePoints().count, 2)
        }

        let reopened = try AnimeCollectionDatabase(url: url)
        XCTAssertEqual(try reopened.read().revision, 3)
        XCTAssertEqual(try reopened.read().data, initial)
        XCTAssertEqual(try reopened.listRestorePoints().count, 2)
    }

    func testMigratedArchiveLeavesLiveCollectionAndOriginalRestorePointIntact() throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: false)
        defer { try? FileManager.default.removeItem(at: directory) }
        let url = directory.appendingPathComponent("v1.sqlite")
        let live = try fixture(note: "live before migration")
        let archived = try fixture(note: "web archive")
        let escapedLive = live.replacingOccurrences(of: "'", with: "''")
        try execute("""
            CREATE TABLE collection (id INTEGER PRIMARY KEY CHECK (id = 1),
                revision INTEGER NOT NULL CHECK (revision > 0), data TEXT NOT NULL);
            CREATE TABLE restore_point (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL,
                reason TEXT NOT NULL, data TEXT NOT NULL);
            INSERT INTO collection VALUES (1, 1, '\(escapedLive)');
            INSERT INTO restore_point VALUES (1, '2026-07-01T00:00:00Z', 'existing restore point', '\(escapedLive)');
            PRAGMA user_version = 1;
            """, at: url)

        let store = try AnimeCollectionDatabase(url: url)
        let point = AnimeCollectionDatabase.ArchivedRestorePoint(archiveId: "web-point", createdAt: "2026-07-02T00:00:00.000Z",
                                                               reason: "imported from Web", data: archived)
        let result = try store.importRestorePoints(expectedRevision: 1, points: [point, point])
        XCTAssertEqual(result.revision, 1)
        XCTAssertEqual(result.importedCount, 1)
        XCTAssertEqual(try store.importRestorePoints(expectedRevision: 1, points: [point]).importedCount, 0)
        XCTAssertEqual(try store.read().data, live)
        XCTAssertEqual(try store.listRestorePoints().map(\.reason), ["imported from Web", "existing restore point"])

        let newPoint = AnimeCollectionDatabase.ArchivedRestorePoint(archiveId: "new-point", createdAt: point.createdAt,
                                                                  reason: point.reason, data: archived)
        let conflict = AnimeCollectionDatabase.ArchivedRestorePoint(archiveId: point.archiveId, createdAt: point.createdAt,
                                                                  reason: point.reason, data: live)
        XCTAssertThrowsError(try store.importRestorePoints(expectedRevision: 1, points: [newPoint, conflict])) { error in
            XCTAssertEqual((error as? AnimeStoreError)?.code, "RESTORE_ARCHIVE_CONFLICT")
        }
        XCTAssertEqual(try store.listRestorePoints().count, 2)
        let restore = try XCTUnwrap(store.listRestorePoints().first)
        XCTAssertEqual(try store.restore(expectedRevision: 1, id: restore.id).data, archived)
    }

    private func fixture(note: String) throws -> String {
        var titles: [[String: Any]] = (0..<400).map { index in
            ["id": "title-\(index)", "title": "Synthetic title \(index)", "category": "watching",
             "currentEpisode": 4, "rating": 8, "notes": note]
        }
        titles.append(["id": "deleted", "title": "Deleted synthetic work", "category": "_deleted",
                       "deletedAt": "2026-07-01T00:00:00Z"])
        let history: [[String: Any]] = (0..<4_000).map { index in
            ["id": "history-\(index)", "animeId": "title-\(index % 400)", "episode": (index % 10) + 1,
             "at": "2026-07-01T00:00:00Z"]
        }
        let json: [String: Any] = ["schemaVersion": 11, "anime_list_v8_8": titles, "watchHistory": history]
        return String(decoding: try JSONSerialization.data(withJSONObject: json, options: [.sortedKeys]), as: UTF8.self)
    }

    private func execute(_ sql: String, at url: URL) throws {
        var connection: OpaquePointer?
        XCTAssertEqual(sqlite3_open_v2(url.path, &connection, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nil), SQLITE_OK)
        let opened = try XCTUnwrap(connection)
        defer { sqlite3_close(opened) }
        XCTAssertEqual(sqlite3_exec(opened, sql, nil, nil, nil), SQLITE_OK)
    }
}
