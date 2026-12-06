import XCTest

final class LibraryLifecycleTests: XCTestCase {
    @MainActor
    func testEditFilterResumeDeleteAndRestoreLibraryEntry() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        let suffix = String(UUID().uuidString.prefix(6))
        let title = "QA Cedar \(suffix)"
        let comparison = "QA Juniper \(suffix)"
        let note = "Edited on iPhone"
        let pendingId = "1900003471"
        launchInEnglish(app)

        try add(comparison, in: app)
        try add(title, pendingId: pendingId, in: app)
        let card = app.buttons["編輯 " + title].firstMatch
        let otherCard = app.buttons["編輯 " + comparison].firstMatch
        XCTAssertTrue(otherCard.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(textContaining("待確認 AniList " + pendingId, in: app).waitForExistence(timeout: 10), app.debugDescription)

        openEditor(title, in: app)
        let rating = app.textFields["評分"].firstMatch
        try KeyboardForm.reveal(rating, in: app)
        rating.tap()
        rating.typeText("9")
        let textView = app.textViews["筆記"].firstMatch
        let notes = textView.exists ? textView : app.textFields["筆記"].firstMatch
        try KeyboardForm.reveal(notes, in: app)
        notes.tap()
        notes.typeText(note)
        let save = app.buttons["儲存作品"].firstMatch
        try KeyboardForm.reveal(save, in: app)
        save.tap()
        XCTAssertTrue(save.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["作品已儲存。"].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts[note].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(textContaining("評分 9 / 10", in: app).exists, app.debugDescription)
        attach("03-edited-rating-and-note")

        let search = searchField(in: app)
        reveal(search, in: app, upward: true)
        search.tap()
        search.typeText(title)
        XCTAssertTrue(otherCard.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(card.waitForExistence(timeout: 10), app.debugDescription)
        KeyboardForm.dismissInputAccessory(in: app)
        let heading = app.staticTexts["我的動漫"].firstMatch
        if heading.isHittable { heading.tap() }
        try selectCategory("等待開播", replacing: "全部", in: app)
        XCTAssertTrue(card.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["目前沒有符合搜尋或分類的作品。"].firstMatch.exists, app.debugDescription)
        attach("04-category-filter-excludes-backlog")

        try selectCategory("補番中", replacing: "等待開播", in: app)
        XCTAssertTrue(card.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertFalse(otherCard.exists, app.debugDescription)

        XCUIDevice.shared.press(.home)
        let background = app.wait(for: .runningBackground, timeout: 5)
            || app.wait(for: .runningBackgroundSuspended, timeout: 5)
        XCTAssertTrue(background, "The test app must remain running behind the Home Screen.")
        app.activate()
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 10))
        XCTAssertTrue(card.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertEqual(search.value as? String, title, app.debugDescription)
        XCTAssertFalse(otherCard.exists, app.debugDescription)
        attach("05-resumed-search-and-category")

        try delete(title, in: app)
        app.terminate()
        app.launch()
        XCTAssertTrue(otherCard.waitForExistence(timeout: 20), app.debugDescription)
        XCTAssertFalse(card.exists, app.debugDescription)
        attach("06-deletion-after-process-restart")

        app.switches["資料管理"].firstMatch.tap()
        let restore = app.buttons["還原 刪除前還原點"].firstMatch
        reveal(restore, in: app)
        restore.tap()
        let confirm = app.buttons["確認還原"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 10), app.debugDescription)
        confirm.tap()
        XCTAssertTrue(app.staticTexts["已還原收藏。"].firstMatch.waitForExistence(timeout: 15), app.debugDescription)
        let library = app.switches["收藏"].firstMatch
        reveal(library, in: app, upward: true)
        library.tap()
        XCTAssertTrue(card.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts[note].firstMatch.exists, app.debugDescription)
        XCTAssertTrue(textContaining("評分 9 / 10", in: app).exists, app.debugDescription)
        attach("07-restored-collection-and-user-fields")

        // Leave the active collection clear of this test’s fixtures for the smoke case.
        try delete(title, in: app)
        try delete(comparison, in: app)
    }

    @MainActor
    func testImportOpensSystemDocumentPickerAndHandlesCancel() {
        continueAfterFailure = false
        let app = XCUIApplication()
        launchInEnglish(app)
        app.switches["資料管理"].firstMatch.tap()
        let importButton = app.buttons["匯入 JSON"].firstMatch
        reveal(importButton, in: app)
        importButton.tap()
        let cancel = app.buttons["Cancel"].firstMatch
        let pickerReady = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == YES AND hittable == YES"),
            object: cancel)
        XCTAssertEqual(XCTWaiter.wait(for: [pickerReady], timeout: 45), .completed, app.debugDescription)
        XCTAssertFalse(app.webViews.firstMatch.buttons["Cancel"].exists)
        attach("08-native-document-picker")
        cancel.tap()
        XCTAssertTrue(cancel.waitForNonExistence(timeout: 10), app.debugDescription)
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == YES AND enabled == YES"),
            object: importButton)
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 10), .completed, app.debugDescription)
        XCTAssertTrue(importButton.isHittable, app.debugDescription)
        attach("09-returned-from-document-picker")
    }

    @MainActor
    private func launchInEnglish(_ app: XCUIApplication) {
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        app.launch()
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == YES AND enabled == YES"),
            object: app.buttons["新增作品"].firstMatch)
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 30), .completed, app.debugDescription)
    }

    @MainActor
    private func add(_ title: String, pendingId: String? = nil, in app: XCUIApplication) throws {
        let add = app.buttons["新增作品"].firstMatch
        reveal(add, in: app, upward: true)
        add.tap()
        let titleField = app.textFields["作品名稱"].firstMatch
        try KeyboardForm.reveal(titleField, in: app)
        titleField.tap()
        titleField.typeText(title)
        if let pendingId {
            let idField = app.textFields["AniList ID"].firstMatch
            try KeyboardForm.reveal(idField, in: app)
            idField.tap()
            idField.typeText(pendingId)
        }
        let save = app.buttons["儲存作品"].firstMatch
        try KeyboardForm.reveal(save, in: app)
        save.tap()
        XCTAssertTrue(save.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts[title].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
    }

    @MainActor
    private func searchField(in app: XCUIApplication) -> XCUIElement {
        let search = app.searchFields["搜尋作品"].firstMatch
        return search.exists ? search : app.textFields["搜尋作品"].firstMatch
    }

    @MainActor
    private func selectCategory(_ value: String, replacing selected: String, in app: XCUIApplication) throws {
        let web = app.webViews.firstMatch
        let selector = try XCTUnwrap([
            web.descendants(matching: .any)["category-filter"].firstMatch,
            web.buttons["分類"].firstMatch,
            web.popUpButtons["分類"].firstMatch,
            web.descendants(matching: .any).matching(NSPredicate(format: "value == %@", selected)).firstMatch
        ].first { $0.exists }, app.debugDescription)
        reveal(selector, in: app, upward: true)
        selector.tap()

        // Current iPhone WebKit exposes a menu. Older implementations may use a picker wheel.
        let option = app.descendants(matching: .any).matching(NSPredicate(format: "label == %@", value)).firstMatch
        if option.waitForExistence(timeout: 3) && option.isHittable {
            option.tap()
        } else {
            let wheel = app.pickerWheels.firstMatch
            XCTAssertTrue(wheel.waitForExistence(timeout: 5), app.debugDescription)
            wheel.adjust(toPickerWheelValue: value)
            KeyboardForm.dismissInputAccessory(in: app)
        }
    }

    @MainActor
    private func openEditor(_ title: String, in app: XCUIApplication) {
        let edit = app.buttons["編輯 " + title].firstMatch
        reveal(edit, in: app)
        edit.tap()
        XCTAssertTrue(app.staticTexts["編輯作品"].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
    }

    @MainActor
    private func delete(_ title: String, in app: XCUIApplication) throws {
        openEditor(title, in: app)
        let remove = app.buttons["刪除作品"].firstMatch
        try KeyboardForm.reveal(remove, in: app)
        remove.tap()
        let confirm = app.buttons["確認刪除"].firstMatch
        XCTAssertTrue(confirm.waitForExistence(timeout: 10), app.debugDescription)
        confirm.tap()
        XCTAssertTrue(app.buttons["編輯 " + title].firstMatch.waitForNonExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["作品已刪除。"].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
    }

    @MainActor
    private func reveal(_ element: XCUIElement, in app: XCUIApplication, upward: Bool = false) {
        XCTAssertTrue(element.waitForExistence(timeout: 12), app.debugDescription)
        for _ in 0..<3 where !element.isHittable {
            if upward { app.swipeDown() }
            else { app.swipeUp() }
        }
        XCTAssertTrue(element.isHittable, app.debugDescription)
    }

    @MainActor
    private func textContaining(_ text: String, in app: XCUIApplication) -> XCUIElement {
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    @MainActor
    private func attach(_ name: String) {
        let image = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        image.name = name
        image.lifetime = .keepAlways
        add(image)
    }
}
