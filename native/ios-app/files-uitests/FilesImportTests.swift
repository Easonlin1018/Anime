import CoreGraphics
import XCTest

final class FilesImportTests: XCTestCase {
    private let anchorTitle = "QA Glacier Entry"
    private let sequelTitle = "QA Orchard Signals"
    private let unrelatedTitle = "QA Separate Harbor"
    private let archivedTitle = "QA Archived Meadow"
    private let seriesLabel = "QA Glacier Series"
    private let archiveReason = "QA Archive Snapshot"

    @MainActor
    func testImportCollectionAndRestoreArchiveThroughNativeFiles() throws {
        continueAfterFailure = false
        _ = try exportFixturesToLocalFiles()
        let app = XCUIApplication()
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        launchReadyApp(app)
        try openData(app)

        try selectFile("Anime QA Collection", confirming: "取代收藏",
                       in: app, screenshot: "01-collection-in-native-files")
        try tap(app.buttons["取代收藏"].firstMatch, in: app)
        expectText("已匯入 3 部作品與 1 筆觀看歷史。", in: app)

        app.terminate()
        launchReadyApp(app)
        expectText("3 / 3 部", in: app)
        expectText(seriesLabel, in: app)
        expectText(anchorTitle, in: app)
        expectText(sequelTitle, in: app)
        expectText(unrelatedTitle, in: app)
        expectText("QA preserved viewing note", in: app)
        expectText("AniList 1900001773 · 3 / 12 集 · 評分 8.5 / 10", in: app, containing: true)
        expectText("AniList 1900001774 · 12 / 12 集", in: app, containing: true)
        expectText("待確認 AniList 1900001773", in: app, containing: true)
        attach("02-imported-series-and-user-fields-after-restart")

        let search = app.searchFields["搜尋作品"].firstMatch
        let input = search.exists ? search : app.textFields["搜尋作品"].firstMatch
        try tap(input, in: app, towardTop: true)
        input.typeText(seriesLabel)
        expectText("2 / 3 部", in: app)
        expectText(anchorTitle, in: app)
        expectText(sequelTitle, in: app)
        XCTAssertFalse(app.staticTexts[unrelatedTitle].exists, app.debugDescription)
        attach("03-two-verified-members-without-pending-id-claimant")
        input.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: seriesLabel.count))
        let done = app.toolbars.buttons["Done"].firstMatch
        if done.exists && done.isHittable { done.tap() }

        try openTab("觀看歷史", showing: app.staticTexts["1 筆"].firstMatch, in: app)
        expectText("1 筆", in: app)
        expectText(anchorTitle, in: app)
        expectText("第 3 集", in: app, containing: true)
        attach("04-imported-viewing-history-after-restart")

        try openData(app)
        try selectFile("Anime QA Restore Archive", confirming: "匯入還原點",
                       in: app, screenshot: "05-restore-archive-in-native-files")
        try tap(app.buttons["匯入還原點"].firstMatch, in: app)
        expectText("已匯入 1 份本機還原點。", in: app)
        let restore = app.buttons["還原 " + archiveReason].firstMatch
        XCTAssertTrue(restore.waitForExistence(timeout: 12), app.debugDescription)
        for _ in 0..<4 where !restore.isHittable { app.swipeUp() }
        XCTAssertTrue(restore.isHittable, app.debugDescription)
        attach("06-imported-restore-point-listed")

        try openTab("收藏", showing: app.staticTexts["我的動漫"].firstMatch, in: app)
        expectText("3 / 3 部", in: app)
        expectText(anchorTitle, in: app)
        XCTAssertFalse(app.staticTexts[archivedTitle].firstMatch.exists, app.debugDescription)

        try openData(app)
        try tap(restore, in: app)
        try tap(app.buttons["確認還原"].firstMatch, in: app)
        expectText("已還原收藏。", in: app)
        app.terminate()
        launchReadyApp(app)
        expectText("1 / 1 部", in: app)
        expectText(archivedTitle, in: app)
        expectText("QA preserved archive note", in: app)
        expectText("2 / 6 集 · 評分 7.5 / 10", in: app, containing: true)
        XCTAssertFalse(app.staticTexts[anchorTitle].firstMatch.exists, app.debugDescription)
        attach("07-restored-archive-persists-after-restart")

        try openData(app)
        try verifyNativeShare(
            app.buttons["匯出 JSON"].firstMatch,
            filenamePrefix: "anime_tracker_v11_", in: app, screenshot: "08-native-collection-share"
        )
        try verifyNativeShare(
            app.buttons["匯出還原點 " + archiveReason].firstMatch,
            filenamePrefix: "anime-restore-point-", in: app, screenshot: "09-native-restore-point-share"
        )
    }

    @MainActor
    func testFixtureOnlyPickerCopyAndOpenInPlace() throws {
        continueAfterFailure = false
        let fixtureApp = try exportFixturesToLocalFiles()
        var reports: [String] = []
        for asCopy in [false, true] {
            let report = runPickerControl(asCopy: asCopy, in: fixtureApp)
            reports.append(report)
            let evidence = XCTAttachment(string: report)
            evidence.name = "fixture-picker-control-asCopy-\(asCopy)"
            evidence.lifetime = .keepAlways
            add(evidence)
            print(report)
        }
        XCTAssertTrue(reports.allSatisfy { report in
            report.contains("callback=didPickDocumentsAt count=1") &&
                report.contains("name=Anime QA Collection.json") &&
                report.contains("url=file:") &&
                report.range(of: #"bytes=[1-9][0-9]* sha256=[0-9a-f]{64} match=true"#,
                             options: .regularExpression) != nil
        }, reports.joined(separator: "\n\n"))
    }

    @MainActor
    private func runPickerControl(asCopy: Bool, in fixtureApp: XCUIApplication) -> String {
        let prefix = "Picker control asCopy=\(asCopy)"
        let button = fixtureApp.buttons["Open picker control asCopy=\(asCopy)"].firstMatch
        guard button.waitForExistence(timeout: 15), button.isHittable else {
            attach("control-asCopy-\(asCopy)-start-unavailable")
            return prefix + " start control unavailable\n\(fixtureApp.debugDescription)"
        }
        let cancel = fixtureApp.buttons["Cancel"].firstMatch
        button.tap()
        if !cancel.waitForExistence(timeout: 8), button.isHittable {
            button.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
        guard cancel.waitForExistence(timeout: 35) else {
            attach("control-asCopy-\(asCopy)-picker-not-presented")
            return prefix + " native Cancel not present\n\(fixtureApp.debugDescription)"
        }
        let documents = fixtureApp.cells.matching(nativeFileLabel("Anime QA Collection"))
        let reachedLocalFiles = openLocalFilesRoot(in: fixtureApp)
        if reachedLocalFiles && !documents.firstMatch.waitForExistence(timeout: 12) {
            let container = fixtureApp.cells["Anime QA Fixtures, Container"].firstMatch
            if container.exists && container.isHittable && container.isEnabled {
                attach("control-asCopy-\(asCopy)-open-fixture-container")
                container.tap()
                _ = documents.firstMatch.waitForExistence(timeout: 15)
            }
        }
        guard reachedLocalFiles,
              let collection = hittableFileItem(documents, below: cancel.frame.maxY), collection.isEnabled else {
            let diagnosis = prefix + " exact collection cell unavailable\n\(fixtureApp.debugDescription)"
            attach("control-asCopy-\(asCopy)-document-unavailable")
            if cancel.isHittable { cancel.tap(); _ = cancel.waitForNonExistence(timeout: 15) }
            return diagnosis
        }
        attach("control-asCopy-\(asCopy)-native-file-before-selection")
        print("\(prefix) tapping \(collection.label)")
        collection.tap()

        let result = fixtureApp.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", prefix)).firstMatch
        if !result.waitForExistence(timeout: 12), cancel.isHittable, collection.isHittable, collection.isEnabled {
            let thumbnail = collection.images.firstMatch
            if thumbnail.exists && !thumbnail.frame.isEmpty && collection.frame.contains(thumbnail.frame) {
                thumbnail.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
            } else {
                collection.tap()
            }
        }
        guard result.waitForExistence(timeout: 25) else {
            let diagnosis = prefix + " tapped exact cell but no completed delegate report; pickerCancelHittable=\(cancel.isHittable)\n\(fixtureApp.debugDescription)"
            attach("control-asCopy-\(asCopy)-delegate-report-missing")
            if cancel.isHittable { cancel.tap(); _ = cancel.waitForNonExistence(timeout: 15) }
            return diagnosis
        }
        attach("control-asCopy-\(asCopy)-delegate-report")
        _ = cancel.waitForNonExistence(timeout: 15)
        return result.label
    }

    @MainActor
    private func exportFixturesToLocalFiles() throws -> XCUIApplication {
        let fixtureApp = XCUIApplication(bundleIdentifier: "org.animetracker.ios.fixture-provider")
        fixtureApp.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        fixtureApp.launch()
        for name in ["Anime QA Collection", "Anime QA Restore Archive"] {
            try tap(fixtureApp.buttons["Save " + name].firstMatch, in: fixtureApp)
            try saveFixtureToLocalFiles(name, in: fixtureApp)
        }
        return fixtureApp
    }

    @MainActor
    private func saveFixtureToLocalFiles(_ name: String, in fixtureApp: XCUIApplication) throws {
        XCTAssertTrue(openLocalFilesRoot(in: fixtureApp),
                      "The native Files export did not reach On My iPhone.\n\(fixtureApp.debugDescription)")
        let navigation = fixtureApp.navigationBars.firstMatch
        let save = navigation.buttons.matching(NSPredicate(format: "label IN %@", ["Save", "Copy"]))
            .firstMatch
        attach("00-native-export-destination-\(name)")
        try tap(save, in: fixtureApp)
        let complete = fixtureApp.staticTexts[name + " saved to Files"].firstMatch
        XCTAssertTrue(complete.waitForExistence(timeout: 45), fixtureApp.debugDescription)
        attach("00-native-export-complete-\(name)")
    }

    @MainActor
    private func openLocalFilesRoot(in fixtureApp: XCUIApplication) -> Bool {
        let navigation = fixtureApp.navigationBars.firstMatch
        guard navigation.waitForExistence(timeout: 45) else { return false }
        let localFiles = fixtureApp.descendants(matching: .any).matching(NSPredicate(
            format: "label == %@ OR label BEGINSWITH %@", "On My iPhone", "On My iPhone,"
        ))
        let localRoot = fixtureApp.otherElements.matching(NSPredicate(
            format: "identifier BEGINSWITH %@ AND identifier ENDSWITH %@", "DOC.browsingRoot ", "Title: On My iPhone"
        )).firstMatch

        for _ in 0..<6 {
            if localRoot.exists { return true }
            let headerBottom = navigation.frame.maxY
            if let local = hittableFileItem(localFiles, below: headerBottom) {
                local.tap()
                _ = localRoot.waitForExistence(timeout: 12)
                continue
            }
            let browse = [navigation.buttons["Browse"].firstMatch, navigation.buttons["BackButton"].firstMatch,
                          fixtureApp.tabBars.buttons["Browse"].firstMatch]
            if let back = browse.first(where: { $0.exists && $0.isHittable }) {
                back.tap()
            }
            _ = localFiles.firstMatch.waitForExistence(timeout: 4)
        }
        return localRoot.exists
    }

    @MainActor
    private func launchReadyApp(_ app: XCUIApplication) {
        app.launch()
        let newWork = app.buttons["新增作品"].firstMatch
        let ready = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == YES AND enabled == YES"), object: newWork
        )
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 85), .completed, app.debugDescription)
    }

    @MainActor
    private func openData(_ app: XCUIApplication) throws {
        try openTab("資料管理", showing: app.buttons["匯入 JSON"].firstMatch, in: app)
    }

    @MainActor
    private func openTab(_ label: String, showing content: XCUIElement, in app: XCUIApplication) throws {
        if content.exists { return }
        let control = app.switches[label].firstMatch
        try tap(control, in: app, towardTop: true)
        if content.waitForExistence(timeout: 5) { return }

        // Some simulator accessibility taps do not activate the web toggle even
        // when XCTest reports the control as hittable.
        if control.isHittable && control.isEnabled && !content.exists {
            attach("tab-retry-" + label)
            control.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
        }
        XCTAssertTrue(content.waitForExistence(timeout: 20),
                      "The \(label) tab did not present its content.\n\(app.debugDescription)")
    }

    @MainActor
    private func verifyNativeShare(_ export: XCUIElement, filenamePrefix: String,
                                   in app: XCUIApplication, screenshot: String) throws {
        try tap(export, in: app)
        let previewOrFilesAction = NSPredicate(
            format: "label CONTAINS[c] %@ OR label BEGINSWITH[c] %@",
            filenamePrefix, "Save to Files"
        )
        let evidence = app.descendants(matching: .any).matching(previewOrFilesAction).firstMatch
        XCTAssertTrue(evidence.waitForExistence(timeout: 15), app.debugDescription)
        let webEvidence = app.webViews.firstMatch.descendants(matching: .any)
            .matching(previewOrFilesAction).firstMatch
        XCTAssertFalse(webEvidence.exists, app.debugDescription)
        attach(screenshot)

        let dismiss = app.buttons.matching(NSPredicate(format: "label IN %@", ["Close", "Cancel", "Dismiss"]))
        if let button = dismiss.allElementsBoundByIndex.first(where: { $0.isHittable }) {
            button.tap()
        } else {
            let start = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.53))
            let end = app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.93))
            start.press(forDuration: 0.05, thenDragTo: end)
        }
        XCTAssertTrue(evidence.waitForNonExistence(timeout: 10), app.debugDescription)
        let ready = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == YES AND enabled == YES"), object: export
        )
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 10), .completed, app.debugDescription)
    }

    @MainActor
    private func selectFile(_ name: String, confirming action: String,
                            in app: XCUIApplication, screenshot: String) throws {
        try tap(app.buttons["匯入 JSON"].firstMatch, in: app)
        let confirmation = app.webViews.firstMatch.buttons[action].firstMatch
        let cancel = app.buttons["Cancel"].firstMatch
        let pickerReady = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "exists == YES AND hittable == YES"), object: cancel
        )
        XCTAssertEqual(XCTWaiter.wait(for: [pickerReady], timeout: 45), .completed, app.debugDescription)
        XCTAssertFalse(app.webViews.firstMatch.buttons["Cancel"].exists)

        let filename = nativeFileLabel(name)
        let files = app.descendants(matching: .any).matching(filename)
        let folders = app.descendants(matching: .any).matching(NSPredicate(
            format: "label == %@ OR label BEGINSWITH %@",
            "Downloads", "Downloads,"
        ))
        let locations = app.descendants(matching: .any).matching(NSPredicate(
            format: "label == %@ OR label BEGINSWITH %@", "On My iPhone", "On My iPhone,"
        ))
        let browseBack = app.navigationBars.buttons["Browse"].firstMatch
        let browseTab = app.tabBars.buttons["Browse"].firstMatch
        let browseButton = app.buttons["Browse"].firstMatch
        let backButton = app.navigationBars.buttons["Back"].firstMatch
        let contentTop = cancel.frame.maxY

        // The second presentation can reopen directly in the last-used fixture folder.
        for attempt in 0..<7 {
            if let file = hittableFileItem(files, below: contentTop), file.isEnabled {
                attach(screenshot)
                // In icon mode the cell also spans multiline labels and empty padding.
                let thumbnail = file.images.firstMatch
                if thumbnail.exists && !thumbnail.frame.isEmpty && file.frame.contains(thumbnail.frame) {
                    thumbnail.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).tap()
                } else {
                    file.tap()
                }
                // Retry only if the picker still shows the same enabled document.
                if !cancel.waitForNonExistence(timeout: 7), cancel.isHittable {
                    if let remaining = hittableFileItem(files, below: contentTop), remaining.isEnabled {
                        attach(screenshot + "-selection-retry")
                        remaining.tap()
                        _ = cancel.waitForNonExistence(timeout: 8)
                    }
                    if cancel.isHittable {
                        try selectFileFromSearch(name, label: filename, in: app, screenshot: screenshot)
                    }
                }
                XCTAssertTrue(confirmation.waitForExistence(timeout: 25),
                              "Files never returned the selected document \(name).\n\(app.debugDescription)")
                XCTAssertTrue(cancel.waitForNonExistence(timeout: 12), app.debugDescription)
                return
            }
            if let folder = hittableFileItem(folders, below: contentTop) {
                folder.tap()
                _ = files.firstMatch.waitForExistence(timeout: 4)
                continue
            }
            if let location = hittableFileItem(locations, below: contentTop) {
                location.tap()
                _ = folders.firstMatch.waitForExistence(timeout: 4)
                continue
            }
            if attempt < 2, let browse = [browseBack, browseTab, browseButton, backButton]
                .first(where: { $0.exists && $0.isHittable }) {
                browse.tap()
                _ = locations.firstMatch.waitForExistence(timeout: 4)
            } else if attempt.isMultiple(of: 2) {
                app.swipeDown()
            } else {
                app.swipeUp()
            }
        }
        attach("files-picker-location-failure")
        XCTFail("Files in On My iPhone did not expose \(name).\n\(app.debugDescription)")
    }

    @MainActor
    private func selectFileFromSearch(_ name: String, label: NSPredicate,
                                      in app: XCUIApplication, screenshot: String) throws {
        let search = app.searchFields["Search"].firstMatch
        try tap(search, in: app, towardTop: true)
        search.typeText(name + ".json")
        let submit = app.keyboards.buttons["Search"].firstMatch
        if submit.exists && submit.isHittable { submit.tap() }

        let otherName = name == "Anime QA Collection" ? "Anime QA Restore Archive" : "Anime QA Collection"
        let otherFile = app.cells.matching(nativeFileLabel(otherName)).firstMatch
        let filtered = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "hittable == NO"), object: otherFile
        )
        XCTAssertEqual(XCTWaiter.wait(for: [filtered], timeout: 10), .completed, app.debugDescription)
        let result = app.cells.matching(label).firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 15), app.debugDescription)
        attach(screenshot + "-native-search-result")
        try tap(result, in: app)
    }

    private func nativeFileLabel(_ name: String) -> NSPredicate {
        NSPredicate(
            format: "label == %@ OR label == %@ OR label BEGINSWITH %@ OR label BEGINSWITH %@",
            name, name + ".json", name + ",", name + ".json,"
        )
    }

    @MainActor
    private func hittableFileItem(_ query: XCUIElementQuery, below contentTop: CGFloat) -> XCUIElement? {
        guard query.firstMatch.exists else { return nil }
        let matches = query.allElementsBoundByIndex.filter { $0.isHittable && $0.frame.midY > contentTop }
        return matches.first { $0.elementType == .cell || $0.elementType == .button }
            ?? matches.first
    }

    @MainActor
    private func tap(_ element: XCUIElement, in app: XCUIApplication, towardTop: Bool = false) throws {
        _ = try XCTUnwrap(element.waitForExistence(timeout: 15) ? element : nil, app.debugDescription)
        for _ in 0..<4 where !element.isHittable {
            if towardTop { app.swipeDown() }
            else { app.swipeUp() }
        }
        let ready = XCTNSPredicateExpectation(
            predicate: NSPredicate(format: "hittable == YES AND enabled == YES"), object: element
        )
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 10), .completed, app.debugDescription)
        element.tap()
    }

    @MainActor
    private func expectText(_ label: String, in app: XCUIApplication, containing: Bool = false) {
        let text = containing
            ? app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
            : app.staticTexts[label].firstMatch
        XCTAssertTrue(text.waitForExistence(timeout: 15), "Missing \(label).\n\(app.debugDescription)")
    }

    @MainActor
    private func attach(_ name: String) {
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = name
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
