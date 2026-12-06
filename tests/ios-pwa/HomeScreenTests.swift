import Network
import XCTest

final class HomeScreenTests: XCTestCase {
    private let appDisplayName = "Anime Home QA"
    private let origin = URL(string: "http://127.0.0.1:43277/Anime/")!

    @MainActor
    func testInstallOpenAndReopenWithoutOrigin() async throws {
        continueAfterFailure = false
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let webApp = XCUIApplication(bundleIdentifier: "com.apple.webapp")
        let heading = "全自動動漫追番基地"
        let verified = "快取及 JS 已驗證"

        safari.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        safari.launch()
        safari.open(origin)
        XCTAssertTrue(label(containing: heading, in: safari).waitForExistence(timeout: 40))
        XCTAssertTrue(label(containing: "QA display mode: browser", in: safari).waitForExistence(timeout: 15))
        attach("01-Safari-isolated-preview")

        try openShareSheet(in: safari)

        let addToHome = label(containing: "Add to Home Screen", in: safari)
        for _ in 0..<4 where !addToHome.isHittable {
            let sheet = safari.sheets.firstMatch
            (sheet.exists ? sheet : safari).swipeUp()
        }
        try XCTUnwrap(addToHome.isHittable ? addToHome : nil, safari.debugDescription).tap()

        let openAsWebApp = safari.switches["Open as Web App"].firstMatch
        XCTAssertTrue(openAsWebApp.waitForExistence(timeout: 15))
        if openAsWebApp.value as? String == "0" { openAsWebApp.tap() }
        XCTAssertEqual(openAsWebApp.value as? String, "1")

        let title = try XCTUnwrap(safari.textFields.allElementsBoundByIndex.first { $0.isHittable })
        title.tap()
        if let existing = title.value as? String {
            title.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: existing.count))
        }
        title.typeText(appDisplayName)
        XCTAssertEqual(title.value as? String, appDisplayName)
        attach("02-install-as-web-app")
        safari.buttons["Add"].firstMatch.tap()
        try tapHomeIcon(in: springboard, screenshot: "03-installed-home-screen-icon")
        captureLaunchedWindow(webApp, screenshot: "04-first-web-app-window")
        let first = try await standaloneContent(in: [webApp, safari], screenshot: "04-first-web-app-missing-content")
        XCTAssertTrue(label(containing: heading, in: first).exists)

        // The worker deliberately leaves its first navigation uncontrolled.
        // Reopen once so the new standalone context uses its active worker.
        var readyApp = first
        if !label(containing: verified, in: first).waitForExistence(timeout: 15) {
            webApp.terminate()
            try tapHomeIcon(in: springboard)
            captureLaunchedWindow(webApp, screenshot: "05-second-web-app-window")
            readyApp = try await standaloneContent(in: [webApp, safari], screenshot: "05-second-web-app-missing-content")
        }
        let verifiedShell = label(containing: verified, in: readyApp)
        _ = try XCTUnwrap(verifiedShell.waitForExistence(timeout: 30) ? verifiedShell : nil, readyApp.debugDescription)
        XCTAssertTrue(readyApp.buttons["資料管理"].firstMatch.waitForExistence(timeout: 10))
        attach("06-online-standalone-shell")

        webApp.terminate()
        XCTAssertTrue(webApp.wait(for: .notRunning, timeout: 10))
        await stopOrigin()
        try tapHomeIcon(in: springboard)
        captureLaunchedWindow(webApp, screenshot: "07-offline-web-app-window")
        let offline = try await standaloneContent(in: [webApp, safari], screenshot: "07-offline-web-app-missing-content")
        XCTAssertTrue(label(containing: verified, in: offline).waitForExistence(timeout: 30))
        offline.buttons["資料管理"].firstMatch.tap()
        XCTAssertTrue(offline.buttons["匯出完整 JSON 備份"].firstMatch.waitForExistence(timeout: 10))
        attach("08-offline-standalone-relaunch")
    }

    @MainActor
    private func tapHomeIcon(in springboard: XCUIApplication, screenshot: String? = nil) throws {
        XCUIDevice.shared.press(.home)
        let icon = springboard.icons[appDisplayName].firstMatch
        for _ in 0..<5 where !icon.isHittable {
            springboard.swipeLeft()
        }
        let visibleIcon = try XCTUnwrap(icon.isHittable ? icon : nil, springboard.debugDescription)
        if let screenshot { attach(screenshot) }
        visibleIcon.tap()
    }

    @MainActor
    private func captureLaunchedWindow(_ webApp: XCUIApplication, screenshot: String) {
        XCTAssertTrue(webApp.wait(for: .runningForeground, timeout: 30))
        attach(screenshot)
    }

    @MainActor
    private func standaloneContent(in candidates: [XCUIApplication], screenshot: String) async throws -> XCUIApplication {
        let deadline = Date().addingTimeInterval(35)
        while Date() < deadline {
            for app in candidates where app.state == .runningForeground {
                if label(containing: "QA display mode: standalone", in: app).exists
                    && !app.buttons["MoreMenuButton"].firstMatch.exists {
                    return app
                }
            }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        attach(screenshot)
        let debug = candidates.map { $0.debugDescription }.joined(separator: "\n")
        return try XCTUnwrap(nil as XCUIApplication?,debug)
    }

    @MainActor
    private func openShareSheet(in safari: XCUIApplication) throws {
        let share = safari.descendants(matching: .any)
            .matching(NSPredicate(format: "label IN %@", ["Share", "Share…", "Share..."])).firstMatch
        let more = safari.buttons["MoreMenuButton"].firstMatch
        let tip = safari.otherElements["TipView"].firstMatch
        let close = tip.buttons["xmark.circle.fill"].firstMatch
        for _ in 0..<3 {
            if share.exists && share.isHittable {
                share.tap()
                return
            }
            if tip.exists {
                let dismiss = try XCTUnwrap(close.isHittable ? close : nil, safari.debugDescription)
                dismiss.tap()
                XCTAssertTrue(tip.waitForNonExistence(timeout: 10))
            }
            try XCTUnwrap(more.waitForExistence(timeout: 10) ? more : nil, safari.debugDescription).tap()

            // The first More tap can bring up this native onboarding tip
            // instead of the menu, so check again after the actual tap.
            let menuOrTip = safari.descendants(matching: .any)
                .matching(NSPredicate(format: "identifier == %@ OR label IN %@", "TipView", ["Share", "Share…", "Share..."])).firstMatch
            _ = menuOrTip.waitForExistence(timeout: 8)
        }
        try XCTUnwrap(share.isHittable ? share : nil, safari.debugDescription).tap()
    }

    @MainActor
    private func label(containing text: String, in app: XCUIApplication) -> XCUIElement {
        app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
    }

    @MainActor
    private func attach(_ name: String) {
        let screenshot = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        screenshot.name = name
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

    @MainActor
    private func stopOrigin() async {
        // This control service is a second loopback listener in the test runner.
        // It acknowledges only after the preview listener is closed.
        let connection = NWConnection(host: "127.0.0.1", port: 43278, using: .tcp)
        defer { connection.cancel() }
        let stopped = expectation(description: "Preview HTTP listener is closed")
        let request = Data("POST /offline HTTP/1.1\r\nHost: 127.0.0.1:43278\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8)
        connection.stateUpdateHandler = { state in
            if case .ready = state {
                connection.send(content: request, completion: .contentProcessed { error in
                    if let error { XCTFail(error.localizedDescription); stopped.fulfill(); return }
                    connection.receive(minimumIncompleteLength: 12, maximumLength: 4096) { data, _, _, error in
                        if let error { XCTFail(error.localizedDescription) }
                        let status = String(decoding: data ?? Data(), as: UTF8.self)
                        XCTAssertTrue(status.hasPrefix("HTTP/1.1 200"), status)
                        stopped.fulfill()
                    }
                })
            } else if case .failed(let error) = state {
                XCTFail(error.localizedDescription)
                stopped.fulfill()
            }
        }
        connection.start(queue: .global())
        await fulfillment(of: [stopped], timeout: 15)
    }
}
