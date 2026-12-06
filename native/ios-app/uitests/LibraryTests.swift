import XCTest

final class LibraryTests: XCTestCase {
    @MainActor
    func testNewWorkAndProgressSurviveProcessRestart() throws {
        continueAfterFailure = false
        let app = XCUIApplication()
        let title = "QA Native Star"
        app.launch()
        let add = app.buttons["新增作品"].firstMatch
        XCTAssertTrue(add.waitForExistence(timeout: 30), app.debugDescription)
        add.tap()

        let titleField = app.textFields["作品名稱"].firstMatch
        XCTAssertTrue(titleField.waitForExistence(timeout: 10), app.debugDescription)
        titleField.tap()
        titleField.typeText(title)
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 10) && !keyboard.frame.isEmpty,
                      "The software keyboard must be visible for the editor test.\n\(app.debugDescription)")
        let save = app.buttons["儲存作品"].firstMatch
        try KeyboardForm.reveal(save, in: app)
        attach("00-save-visible-in-editor")
        save.tap()
        XCTAssertTrue(save.waitForNonExistence(timeout: 10), app.debugDescription)

        XCTAssertTrue(app.staticTexts[title].firstMatch.waitForExistence(timeout: 10), app.debugDescription)
        let progress = app.buttons[title + " 增加一集"].firstMatch
        XCTAssertTrue(progress.exists, app.debugDescription)
        progress.tap()
        let history = app.buttons["觀看歷史"].firstMatch
        history.tap()
        let watched = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", title)).firstMatch
        let episode = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "第 1 集")).firstMatch
        XCTAssertTrue(watched.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(episode.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(app.staticTexts["1 筆"].firstMatch.exists, app.debugDescription)
        attach("01-history-before-restart")

        app.terminate()
        app.launch()
        XCTAssertTrue(app.staticTexts[title].firstMatch.waitForExistence(timeout: 25), app.debugDescription)
        app.buttons["觀看歷史"].firstMatch.tap()
        XCTAssertTrue(watched.waitForExistence(timeout: 10), app.debugDescription)
        XCTAssertTrue(episode.exists, app.debugDescription)
        XCTAssertTrue(app.staticTexts["1 筆"].firstMatch.exists, app.debugDescription)
        attach("02-history-after-restart")
    }

    @MainActor
    private func attach(_ title: String) {
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = title
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
