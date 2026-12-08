import CoreGraphics
import XCTest

final class InstalledUpgradeTests: XCTestCase {
    private let fixtureTitle = "QA Installed Upgrade"

    @MainActor
    func testSeedOldInstallation() throws {
        continueAfterFailure = false
        let app = launchInstalledApp()
        defer { app.terminate() }
        try waitForLibrary(in: app, phase: "baseline")
        expect("0 / 0 部", in: app)
        let add = app.buttons["新增作品"].firstMatch
        try tap(add, in: app)
        let title = app.textFields["作品名稱"].firstMatch
        try tap(title, in: app)
        title.typeText(fixtureTitle)
        try submitOldEditor(in: app)
        expect(fixtureTitle, in: app)
        try tap(app.buttons[fixtureTitle + " 增加一集"].firstMatch, in: app)
        expect("已記錄觀看進度。", in: app)
        try verifyHistory(in: app)
        attach("baseline-app-wrote-one-work-and-one-episode")
    }

    @MainActor
    func testUpgradedInstallationRetainsSeed() throws {
        continueAfterFailure = false
        let app = launchInstalledApp()
        defer { app.terminate() }
        try waitForLibrary(in: app, phase: "candidate")
        expect("1 / 1 部", in: app)
        expect(fixtureTitle, in: app)
        attach("candidate-collection-after-installed-update")
        try verifyHistory(in: app)
        attach("candidate-history-after-installed-update")
    }

    @MainActor
    private func launchInstalledApp() -> XCUIApplication {
        // The scheme hosts this test in AnimeFixtureProvider. It does not install the App under test.
        let app = XCUIApplication(bundleIdentifier: "org.animetracker.ios")
        app.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        executionTimeAllowance = 240
        if app.state == .notRunning {
            app.launch()
        } else {
            app.activate()
        }
        return app
    }

    @MainActor
    private func waitForLibrary(in app: XCUIApplication, phase: String) throws {
        let add = app.buttons["新增作品"].firstMatch
        let ready = NSPredicate(format: "exists == YES AND enabled == YES")
        let initialLoad = XCTNSPredicateExpectation(predicate: ready, object: add)
        if XCTWaiter.wait(for: [initialLoad], timeout: 50) == .completed { return }

        // Retry only before any user action so the baseline still starts with an empty database.
        attach("\(phase)-library-before-relaunch")
        print("The \(phase) library is still unavailable after 50 seconds. Relaunching once.\n\(app.debugDescription)")
        app.launch()
        let relaunched = XCTNSPredicateExpectation(predicate: ready, object: add)
        let result = XCTWaiter.wait(for: [relaunched], timeout: 35)
        if result != .completed { attach("\(phase)-library-unavailable") }
        _ = try XCTUnwrap(result == .completed ? add : nil,
                          "The \(phase) library did not initialize after the relaunch.\n\(app.debugDescription)")
    }

    @MainActor
    private func verifyHistory(in app: XCUIApplication) throws {
        let history = app.switches["觀看歷史"].firstMatch
        let tab = history.exists ? history : app.buttons["觀看歷史"].firstMatch
        try tap(tab, in: app)
        expect("1 筆", in: app)
        expect(fixtureTitle, in: app)
        let episode = app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "第 1 集")).firstMatch
        XCTAssertTrue(episode.waitForExistence(timeout: 12), app.debugDescription)
    }

    @MainActor
    private func submitOldEditor(in app: XCUIApplication) throws {
        let save = app.buttons["儲存作品"].firstMatch
        let keyboard = app.keyboards.firstMatch
        let done = app.toolbars.buttons["Done"].firstMatch
        if done.exists && done.isHittable { done.tap() }
        if keyboard.exists && !keyboard.frame.isEmpty {
            let heading = app.staticTexts["新增作品"].firstMatch
            if heading.exists && heading.isHittable { heading.tap() }
        }
        let dialog = app.webViews.firstMatch.descendants(matching: .other)
            .matching(NSPredicate(format: "label ENDSWITH %@", ", web dialog")).firstMatch
        let assistants = [app.toolbars["Toolbar"].firstMatch, app.otherElements["inputView"].firstMatch,
                          app.otherElements["SystemInputAssistantView"].firstMatch]
        for _ in 0..<4 {
            let keyboardTop = ([keyboard] + assistants).filter { $0.exists && !$0.frame.isEmpty }
                .map { $0.frame.minY }.min() ?? app.frame.maxY
            if save.exists && save.isHittable && save.frame.maxY <= keyboardTop {
                save.tap()
                return
            }
            let top = max(dialog.frame.minY, app.frame.minY) + 24
            let bottom = min(dialog.frame.maxY, keyboardTop) - 24
            guard bottom - top >= 36 else { break }
            let origin = app.coordinate(withNormalizedOffset: .zero)
            let x = dialog.frame.maxX - app.frame.minX - 9
            let start = origin.withOffset(CGVector(dx: x, dy: bottom - app.frame.minY))
            let end = origin.withOffset(CGVector(dx: x, dy: top - app.frame.minY))
            start.press(forDuration: 0.04, thenDragTo: end)
        }
        attach("baseline-save-outside-visible-editor")
        XCTFail("The prior App's save control is not visible above the keyboard.\n\(app.debugDescription)")
    }

    @MainActor
    private func tap(_ element: XCUIElement, in app: XCUIApplication) throws {
        let ready = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == YES AND enabled == YES"),
                                              object: element)
        XCTAssertEqual(XCTWaiter.wait(for: [ready], timeout: 20), .completed, app.debugDescription)
        for _ in 0..<3 where !element.isHittable { app.swipeUp() }
        _ = try XCTUnwrap(element.isHittable ? element : nil, app.debugDescription)
        element.tap()
    }

    @MainActor
    private func expect(_ text: String, in app: XCUIApplication) {
        XCTAssertTrue(app.staticTexts[text].firstMatch.waitForExistence(timeout: 25),
                      "Expected \(text).\n\(app.debugDescription)")
    }

    @MainActor
    private func attach(_ name: String) {
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = name
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
