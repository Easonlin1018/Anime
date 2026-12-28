import XCTest

// Safari is opened only after the automation session has been deleted.
// These are real, single taps, with a separate native system cancellation.
final class SafariSyncTests: XCTestCase {
    @MainActor
    func testCancelFirstSync() throws {
        continueAfterFailure = false
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        safari.launch()
        safari.open(URL(string: "http://127.0.0.1:43279/Anime/")!)
        let web = safari.webViews.firstMatch
        func checkText(_ text: String, _ seconds: TimeInterval = 20) throws {
            let element = web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
            _ = try XCTUnwrap(element.waitForExistence(timeout: seconds) ? element : nil, safari.debugDescription)
        }
        func capture(_ name: String) {
            let shot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
            shot.name = name
            shot.lifetime = .keepAlways
            add(shot)
        }
        func press(_ title: String, _ label: String) throws {
            let action = web.buttons[title].firstMatch
            _ = try XCTUnwrap(action.waitForExistence(timeout: 20) ? action : nil, safari.debugDescription)
            XCTAssertTrue(action.isEnabled && action.isHittable, safari.debugDescription)
            capture(label)
            action.tap()
        }
        try checkText("正在運行 \(homeScreenExpectedRelease) · 快取及 JS 已驗證", 60)
        let close = safari.otherElements["TipView"].firstMatch.buttons["xmark.circle.fill"].firstMatch
        if close.exists && close.isHittable {
            close.tap()
            XCTAssertTrue(close.waitForNonExistence(timeout: 5) || !close.isHittable)
        }
        try checkText("QA Safari ready")
        try press("資料管理", "01-open-data")
        try press("前往雲端同步", "02-open-sync")
        try checkText("尚未設定雲端同步")
        try checkText("QA unconfigured")
        try press("資料管理", "03-unconfigured")
        try press("前往雲端同步", "04-configured")
        try press("立即同步", "05-sync")
        let message = NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@",
                                  "要開始同步嗎", "local@example.invalid")
        let text = safari.descendants(matching: .any).matching(message).firstMatch
        _ = try XCTUnwrap(text.waitForExistence(timeout: 20) ? text : nil, safari.debugDescription)
        // Only accept a native dialog containing both the specific first-sync
        // prompt and a unique Cancel action. Never use a browser toolbar button.
        let cancelLabel = NSPredicate(format: "label IN %@", ["Cancel", "取消"])
        let okLabel = NSPredicate(format: "label IN %@", ["OK", "好", "確定"])
        let dialogs = safari.alerts.allElementsBoundByIndex + safari.sheets.allElementsBoundByIndex
            + safari.otherElements.containing(message).allElementsBoundByIndex
        let matching = dialogs.filter { element in
            (message.evaluate(with: ["label": element.label]) || element.descendants(matching: .any).matching(message).firstMatch.exists)
                && element.buttons.matching(cancelLabel).count == 1 && element.buttons.matching(okLabel).count == 1
        }
        let dialog = try XCTUnwrap(matching.min { lhs, rhs in
            lhs.frame.width * lhs.frame.height < rhs.frame.width * rhs.frame.height
        }, safari.debugDescription)
        let cancel = dialog.buttons.matching(cancelLabel).element
        XCTAssertTrue(cancel.isEnabled && cancel.isHittable, safari.debugDescription)
        capture("06-first-sync-prompt")
        cancel.tap()
        XCTAssertTrue(text.waitForNonExistence(timeout: 10), safari.debugDescription)
        print("ANIME_QA_SAFARI_PROMPT_BOUND")
        try checkText("已取消首次同步")
        try checkText("QA native sync complete")
        XCTAssertTrue(web.buttons["立即同步"].firstMatch.isEnabled)
        capture("07-cancelled")
        print("ANIME_QA_SAFARI_NATIVE_CANCEL \(homeScreenExpectedRelease)")

        // Safari WebDriver can select a card's text when it attempts to
        // increment. Use one native tap and require the actual storage change.
        try press("正在看", "08-currently-watching")
        try checkText("QA progress ready")
        let actions = web.buttons.matching(NSPredicate(format: "label CONTAINS %@", "看了 1 集"))
        XCTAssertTrue(actions.firstMatch.waitForExistence(timeout: 20), safari.debugDescription)
        // The replay has one visible watching card. Never guess between
        // multiple same-label actions or change the page's accessibility tree.
        capture("09-episode-before")
        let visible = actions.allElementsBoundByIndex.filter { $0.isHittable }
        XCTAssertEqual(visible.count, 1, safari.debugDescription)
        let increment = try XCTUnwrap(visible.first, safari.debugDescription)
        XCTAssertTrue(increment.isEnabled && increment.isHittable, safari.debugDescription)
        increment.tap()
        try checkText("QA progress saved")
        capture("10-episode-after")
        print("ANIME_QA_SAFARI_NATIVE_PROGRESS \(homeScreenExpectedRelease)")
    }
}
