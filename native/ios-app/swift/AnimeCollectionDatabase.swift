import CryptoKit
import Foundation
import SQLite3

enum AnimeStoreError: LocalizedError {
    case invalidBackup
    case invalidArchive
    case archiveIdentifierConflict
    case revisionConflict
    case missingRestorePoint
    case archiveTooLarge
    case unsupportedDatabaseVersion
    case invalidDatabaseContents
    case unavailable(String)

    var errorDescription: String? {
        switch self {
        case .invalidBackup: return "資料格式無效，原有收藏仍保留。"
        case .invalidArchive: return "還原點的識別碼、時間或名稱無效。"
        case .archiveIdentifierConflict: return "還原點識別碼重複，但原始內容不同。"
        case .revisionConflict: return "收藏已更新，請重新讀取後再試。"
        case .missingRestorePoint: return "找不到指定的還原點。"
        case .archiveTooLarge: return "這份還原點超過 10 MiB 的可匯入檔案大小。"
        case .unsupportedDatabaseVersion: return "此資料庫需要更新版的 App。"
        case .invalidDatabaseContents: return "本機資料無法安全讀取。"
        case .unavailable(let detail): return detail
        }
    }

    var code: String {
        switch self {
        case .invalidBackup: return "INVALID_BACKUP"
        case .invalidArchive: return "INVALID_RESTORE_ARCHIVE"
        case .archiveIdentifierConflict: return "RESTORE_ARCHIVE_CONFLICT"
        case .revisionConflict: return "REVISION_CONFLICT"
        case .missingRestorePoint: return "RESTORE_POINT_NOT_FOUND"
        case .archiveTooLarge: return "FILE_TOO_LARGE"
        case .unsupportedDatabaseVersion: return "UNSUPPORTED_DATABASE_VERSION"
        case .invalidDatabaseContents: return "INVALID_DATABASE_CONTENTS"
        case .unavailable: return "STORAGE_UNAVAILABLE"
        }
    }
}

final class AnimeCollectionDatabase {
    static let maximumBackupFileBytes = 10 * 1024 * 1024

    struct Snapshot {
        let revision: Int
        let data: String?
    }

    struct RestorePoint {
        let id: Int
        let createdAt: String
        let reason: String
    }

    struct ArchivedRestorePoint: Decodable {
        let archiveId: String
        let createdAt: String
        let reason: String
        let data: String
    }

    private let database: OpaquePointer
    private var ready = false
    private let timestamp = ISO8601DateFormatter()
    private let fractionalTimestamp: ISO8601DateFormatter = {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return formatter
    }()
    private let sqliteTransient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    init(url: URL) throws {
        var handle: OpaquePointer?
        let status = sqlite3_open_v2(url.path, &handle, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_FULLMUTEX, nil)
        guard status == SQLITE_OK, let handle else {
            if let handle { sqlite3_close(handle) }
            throw AnimeStoreError.unavailable("無法開啟本機收藏資料庫。")
        }
        database = handle
        do {
            try check(sqlite3_busy_timeout(database, 5000))
            try execute("PRAGMA synchronous = FULL")
            try migrate()
            ready = true
        } catch {
            sqlite3_close(database)
            throw error
        }
    }

    deinit {
        if ready { sqlite3_close(database) }
    }

    func read() throws -> Snapshot {
        try statement("SELECT revision, data FROM collection WHERE id = 1") { query in
            guard try advance(query) else { return Snapshot(revision: 0, data: nil) }
            return Snapshot(revision: Int(sqlite3_column_int64(query, 0)), data: try storedString(query, 1))
        }
    }

    func commit(expectedRevision: Int, data: String, reason: String?) throws -> Int {
        try validateBackup(data)
        return try transaction {
            let previous = try read()
            guard previous.revision == expectedRevision else { throw AnimeStoreError.revisionConflict }
            if let reason, let original = previous.data {
                try insertRestorePoint(data: original, reason: reason)
            }
            return try write(data, previousRevision: previous.revision)
        }
    }

    func listRestorePoints() throws -> [RestorePoint] {
        try statement("SELECT id, created_at, reason FROM restore_point ORDER BY id DESC") { query in
            var points: [RestorePoint] = []
            while try advance(query) {
                points.append(try RestorePoint(
                    id: Int(sqlite3_column_int64(query, 0)),
                    createdAt: storedString(query, 1),
                    reason: storedString(query, 2)
                ))
            }
            return points
        }
    }

    func exportRestorePoint(id: Int) throws -> Data {
        try statement("""
            SELECT archive_id, created_at, reason,
                   CASE WHEN length(CAST(data AS BLOB)) <= ? THEN data END
            FROM restore_point WHERE id = ?
            """) { query in
            let maxBytes = Self.maximumBackupFileBytes
            try check(sqlite3_bind_int(query, 1, Int32(maxBytes)))
            try check(sqlite3_bind_int64(query, 2, Int64(id)))
            guard try advance(query) else { throw AnimeStoreError.missingRestorePoint }
            guard sqlite3_column_type(query, 3) != SQLITE_NULL else { throw AnimeStoreError.archiveTooLarge }
            let createdAt = try storedString(query, 1)
            let reason = try storedString(query, 2)
            let data = try storedString(query, 3)
            let raw = Data(data.utf8)
            // A document BOM cannot be embedded in the middle of an archive envelope.
            let whitespace: Set<UInt8> = [0x09, 0x0A, 0x0D, 0x20]
            guard raw.first(where: { !whitespace.contains($0) }) == 0x7B else {
                throw AnimeStoreError.invalidBackup
            }
            let archiveId: String
            if sqlite3_column_type(query, 0) == SQLITE_NULL {
                archiveId = Self.nativeArchiveId(raw: raw, createdAt: createdAt, reason: reason)
            } else {
                archiveId = try storedString(query, 0)
            }
            let metadata = try JSONSerialization.data(withJSONObject: [
                "id": archiveId, "createdAt": createdAt, "reason": reason,
                "animeCount": try validateBackup(raw)
            ], options: [.sortedKeys])
            let dataKey = Data(",\"data\":".utf8)
            let closing = Data("}]".utf8)
            let size = metadata.count + dataKey.count + raw.count + closing.count
            guard size <= maxBytes else { throw AnimeStoreError.archiveTooLarge }
            var archive = Data(capacity: size)
            archive.append(0x5B) // [
            archive.append(contentsOf: metadata.dropLast())
            archive.append(dataKey)
            archive.append(raw)
            archive.append(closing)
            return archive
        }
    }

    private static func nativeArchiveId(raw: Data, createdAt: String, reason: String) -> String {
        var hash = SHA256()
        // The byte length separates the three fields even when they contain delimiters.
        for field in [raw, Data(createdAt.utf8), Data(reason.utf8)] {
            hash.update(data: Data("\(field.count):".utf8))
            hash.update(data: field)
        }
        return "native-" + hash.finalize().map { String(format: "%02x", Int($0)) }.joined()
    }

    func importRestorePoints(expectedRevision: Int, points: [ArchivedRestorePoint]) throws -> (revision: Int, importedCount: Int) {
        for point in points {
            guard !point.archiveId.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  !point.reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                  timestamp.date(from: point.createdAt) != nil || fractionalTimestamp.date(from: point.createdAt) != nil else {
                throw AnimeStoreError.invalidArchive
            }
            try validateBackup(point.data)
        }
        return try transaction {
            let current = try read()
            guard current.revision == expectedRevision else { throw AnimeStoreError.revisionConflict }
            var count = 0
            for point in points {
                if try archivedPointExists(point) || nativePointExists(point) { continue }
                try insertRestorePoint(data: point.data, reason: point.reason, createdAt: point.createdAt, archiveId: point.archiveId)
                count += 1
            }
            // The revision belongs to the live collection. Archive-only imports never rewrite it.
            return (current.revision, count)
        }
    }

    private func archivedPointExists(_ point: ArchivedRestorePoint) throws -> Bool {
        try statement("SELECT created_at, reason, data FROM restore_point WHERE archive_id = ?") { query in
            try bind(point.archiveId, to: query, at: 1)
            guard try advance(query) else { return false }
            let createdAt = try storedString(query, 0)
            let reason = try storedString(query, 1)
            let data = try storedString(query, 2)
            guard createdAt.utf8.elementsEqual(point.createdAt.utf8),
                  reason.utf8.elementsEqual(point.reason.utf8),
                  data.utf8.elementsEqual(point.data.utf8) else {
                throw AnimeStoreError.archiveIdentifierConflict
            }
            return true
        }
    }

    private func nativePointExists(_ point: ArchivedRestorePoint) throws -> Bool {
        guard point.archiveId.hasPrefix("native-"),
              let date = fractionalTimestamp.date(from: point.createdAt) ?? timestamp.date(from: point.createdAt) else {
            return false
        }
        let preciseTime = fractionalTimestamp.string(from: date)
        let secondsTime = timestamp.string(from: date)
        // JavaScript serializes an integral second with ".000Z". Older native rows omit it.
        let alternateTime = timestamp.date(from: secondsTime) == date ? secondsTime : preciseTime
        return try statement("""
            SELECT created_at, data FROM restore_point
            WHERE archive_id IS NULL AND reason = ? AND created_at IN (?, ?)
                  AND length(CAST(data AS BLOB)) <= ?
            """) { query in
            try bind(point.reason, to: query, at: 1)
            try bind(preciseTime, to: query, at: 2)
            try bind(alternateTime, to: query, at: 3)
            try check(sqlite3_bind_int(query, 4, Int32(Self.maximumBackupFileBytes)))
            while try advance(query) {
                let createdAt = try storedString(query, 0)
                let data = try storedString(query, 1)
                guard Self.nativeArchiveId(raw: Data(data.utf8), createdAt: createdAt, reason: point.reason) == point.archiveId else {
                    continue
                }
                guard data.utf8.elementsEqual(point.data.utf8) else { throw AnimeStoreError.archiveIdentifierConflict }
                return true
            }
            return false
        }
    }

    func restore(expectedRevision: Int, id: Int) throws -> Snapshot {
        try transaction {
            let previous = try read()
            guard previous.revision == expectedRevision else { throw AnimeStoreError.revisionConflict }
            let data = try statement("SELECT data FROM restore_point WHERE id = ?") { query in
                try check(sqlite3_bind_int64(query, 1, Int64(id)))
                guard try advance(query) else { throw AnimeStoreError.missingRestorePoint }
                return try storedString(query, 0)
            }
            try validateBackup(data)
            if let original = previous.data {
                try insertRestorePoint(data: original, reason: "還原前備份")
            }
            let revision = try write(data, previousRevision: previous.revision)
            return Snapshot(revision: revision, data: data)
        }
    }

    private func migrate() throws {
        try transaction {
            let version = try statement("PRAGMA user_version") { query -> Int32 in
                guard try advance(query) else { throw AnimeStoreError.invalidDatabaseContents }
                return sqlite3_column_int(query, 0)
            }
            guard (0...2).contains(version) else {
                throw AnimeStoreError.unsupportedDatabaseVersion
            }
            if version == 0 {
                try execute("""
                    CREATE TABLE collection (
                        id INTEGER PRIMARY KEY CHECK (id = 1),
                        revision INTEGER NOT NULL CHECK (revision > 0),
                        data TEXT NOT NULL
                    )
                    """)
                try execute("""
                    CREATE TABLE restore_point (
                        id INTEGER PRIMARY KEY,
                        created_at TEXT NOT NULL,
                        reason TEXT NOT NULL,
                        data TEXT NOT NULL
                    )
                    """)
            }
            if version < 2 {
                try execute("ALTER TABLE restore_point ADD COLUMN archive_id TEXT")
                try execute("CREATE UNIQUE INDEX restore_point_archive_id ON restore_point(archive_id) WHERE archive_id IS NOT NULL")
                try execute("PRAGMA user_version = 2")
            }
        }
    }

    @discardableResult
    private func validateBackup(_ data: String) throws -> Int {
        try validateBackup(Data(data.utf8))
    }

    private func validateBackup(_ data: Data) throws -> Int {
        guard let backup = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              backup["schemaVersion"] as? Int == 11,
              let anime = backup["anime_list_v8_8"] as? [[String: Any]] else {
            throw AnimeStoreError.invalidBackup
        }
        for key in ["works", "mediaEntries", "watchHistory", "manga_read_history_v1", "mangaReminders", "manualMediaRelations"] {
            if let value = backup[key], !(value is [[String: Any]]) {
                throw AnimeStoreError.invalidBackup
            }
        }
        for key in ["eventOverrides", "eventAnimeOverrides", "settings", "reminders", "preferences"] {
            if let value = backup[key], !(value is [String: Any]) {
                throw AnimeStoreError.invalidBackup
            }
        }
        return anime.count
    }

    private func write(_ data: String, previousRevision: Int) throws -> Int {
        // Revisions travel through JavaScript numbers and must remain exact.
        guard previousRevision < 9_007_199_254_740_991 else { throw AnimeStoreError.invalidDatabaseContents }
        let nextRevision = previousRevision + 1
        try statement("""
            INSERT INTO collection(id, revision, data) VALUES (1, ?, ?)
            ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, data = excluded.data
            """) { query in
            try check(sqlite3_bind_int64(query, 1, Int64(nextRevision)))
            try bind(data, to: query, at: 2)
            try check(sqlite3_step(query), expecting: SQLITE_DONE)
        }
        return nextRevision
    }

    private func insertRestorePoint(data: String, reason: String, createdAt: String? = nil, archiveId: String? = nil) throws {
        try statement("INSERT INTO restore_point(created_at, reason, data, archive_id) VALUES (?, ?, ?, ?)") { query in
            try bind(createdAt ?? timestamp.string(from: Date()), to: query, at: 1)
            try bind(reason, to: query, at: 2)
            try bind(data, to: query, at: 3)
            if let archiveId {
                try bind(archiveId, to: query, at: 4)
            } else {
                try check(sqlite3_bind_null(query, 4))
            }
            try check(sqlite3_step(query), expecting: SQLITE_DONE)
        }
    }

    private func transaction<T>(_ operation: () throws -> T) throws -> T {
        try execute("BEGIN IMMEDIATE")
        do {
            let result = try operation()
            try execute("COMMIT")
            return result
        } catch {
            if sqlite3_get_autocommit(database) == 0 {
                try execute("ROLLBACK")
            }
            throw error
        }
    }

    private func execute(_ sql: String) throws {
        try check(sqlite3_exec(database, sql, nil, nil, nil))
    }

    private func statement<T>(_ sql: String, using operation: (OpaquePointer) throws -> T) throws -> T {
        var query: OpaquePointer?
        try check(sqlite3_prepare_v2(database, sql, -1, &query, nil))
        guard let query else { throw AnimeStoreError.invalidDatabaseContents }
        defer { sqlite3_finalize(query) }
        return try operation(query)
    }

    private func advance(_ query: OpaquePointer) throws -> Bool {
        let result = sqlite3_step(query)
        if result == SQLITE_ROW { return true }
        try check(result, expecting: SQLITE_DONE)
        return false
    }

    private func bind(_ value: String, to query: OpaquePointer, at index: Int32) throws {
        guard let length = Int32(exactly: value.utf8.count) else {
            throw AnimeStoreError.unavailable("收藏資料超出資料庫支援的大小。")
        }
        try check(value.withCString { sqlite3_bind_text(query, index, $0, length, sqliteTransient) })
    }

    private func storedString(_ query: OpaquePointer, _ index: Int32) throws -> String {
        guard let bytes = sqlite3_column_text(query, index),
              let value = String(bytes: UnsafeBufferPointer(start: bytes, count: Int(sqlite3_column_bytes(query, index))), encoding: .utf8) else {
            throw AnimeStoreError.invalidDatabaseContents
        }
        return value
    }

    private func check(_ result: Int32, expecting expected: Int32 = SQLITE_OK) throws {
        guard result == expected else {
            throw AnimeStoreError.unavailable("本機資料庫作業失敗（SQLite \(result)）。")
        }
    }
}
