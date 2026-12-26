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
        let cancel = safari.buttons.matching(NSPredicate(format: "label IN %@", ["Cancel","取消"])).firstMatch
        _ = try XCTUnwrap(cancel.waitForExistence(timeout: 20) ? cancel : nil, safari.debugDescription)
        capture("06-first-sync-prompt")
        cancel.tap()
        try checkText("已取消首次同步")
        try checkText("QA native sync complete")
        XCTAssertTrue(web.buttons["立即同步"].firstMatch.isEnabled)
        capture("07-cancelled")
        print("ANIME_QA_SAFARI_NATIVE_CANCEL \(homeScreenExpectedRelease)")
    }
}
