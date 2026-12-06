import Foundation
import SQLite3

enum AnimeStoreError: LocalizedError {
    case invalidBackup
    case revisionConflict
    case missingRestorePoint
    case unsupportedDatabaseVersion
    case invalidDatabaseContents
    case unavailable(String)

    var errorDescription: String? {
        switch self {
        case .invalidBackup: return "資料格式無效，原有收藏仍保留。"
        case .revisionConflict: return "收藏已更新，請重新讀取後再試。"
        case .missingRestorePoint: return "找不到指定的還原點。"
        case .unsupportedDatabaseVersion: return "此資料庫需要更新版的 App。"
        case .invalidDatabaseContents: return "本機資料無法安全讀取。"
        case .unavailable(let detail): return detail
        }
    }

    var code: String {
        switch self {
        case .invalidBackup: return "INVALID_BACKUP"
        case .revisionConflict: return "REVISION_CONFLICT"
        case .missingRestorePoint: return "RESTORE_POINT_NOT_FOUND"
        case .unsupportedDatabaseVersion: return "UNSUPPORTED_DATABASE_VERSION"
        case .invalidDatabaseContents: return "INVALID_DATABASE_CONTENTS"
        case .unavailable: return "STORAGE_UNAVAILABLE"
        }
    }
}

final class AnimeCollectionDatabase {
    struct Snapshot {
        let revision: Int
        let data: String?
    }

    struct RestorePoint {
        let id: Int
        let createdAt: String
        let reason: String
    }

    private let database: OpaquePointer
    private var ready = false
    private let timestamp = ISO8601DateFormatter()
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
            switch version {
            case 0:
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
                try execute("PRAGMA user_version = 1")
            case 1:
                break
            default:
                throw AnimeStoreError.unsupportedDatabaseVersion
            }
        }
    }

    private func validateBackup(_ data: String) throws {
        guard let backup = try? JSONSerialization.jsonObject(with: Data(data.utf8)) as? [String: Any],
              backup["schemaVersion"] as? Int == 11,
              backup["anime_list_v8_8"] is [[String: Any]] else {
            throw AnimeStoreError.invalidBackup
        }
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

    private func insertRestorePoint(data: String, reason: String) throws {
        try statement("INSERT INTO restore_point(created_at, reason, data) VALUES (?, ?, ?)") { query in
            try bind(timestamp.string(from: Date()), to: query, at: 1)
            try bind(reason, to: query, at: 2)
            try bind(data, to: query, at: 3)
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
