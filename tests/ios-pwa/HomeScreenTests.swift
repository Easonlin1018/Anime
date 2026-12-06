import CoreGraphics
import Network
import XCTest

final class HomeScreenTests: XCTestCase {
    private let appDisplayName = "Anime Home QA"
    private let origin = URL(string: "http://127.0.0.1:43277/")!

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
        let browserHeading = webLabel(containing: heading, in: safari)
        try openPreparedPreview(in: safari, destination: browserHeading)
        let browserLoaded = browserHeading.waitForExistence(timeout: 40)
        if !browserLoaded { attach("01-Safari-preview-navigation-failed") }
        _ = try XCTUnwrap(browserLoaded ? browserHeading : nil, safari.debugDescription)
        let browserMode = displayMode("browser", in: safari)
        _ = try XCTUnwrap(browserMode.waitForExistence(timeout: 30) ? browserMode : nil, safari.debugDescription)
        let browserShell = webLabel(containing: verified, in: safari)
        _ = try XCTUnwrap(browserShell.waitForExistence(timeout: 30) ? browserShell : nil, safari.debugDescription)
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
        XCTAssertTrue(webLabel(containing: heading, in: first).exists)

        // The worker deliberately leaves its first navigation uncontrolled.
        // Reopen once so the new standalone context uses its active worker.
        var readyApp = first
        if !webLabel(containing: verified, in: first).waitForExistence(timeout: 15) {
            webApp.terminate()
            try tapHomeIcon(in: springboard)
            captureLaunchedWindow(webApp, screenshot: "05-second-web-app-window")
            readyApp = try await standaloneContent(in: [webApp, safari], screenshot: "05-second-web-app-missing-content")
        }
        let verifiedShell = webLabel(containing: verified, in: readyApp)
        _ = try XCTUnwrap(verifiedShell.waitForExistence(timeout: 30) ? verifiedShell : nil, readyApp.debugDescription)
        XCTAssertTrue(readyApp.buttons["資料管理"].firstMatch.waitForExistence(timeout: 10))
        attach("06-online-standalone-shell")

        webApp.terminate()
        XCTAssertTrue(webApp.wait(for: .notRunning, timeout: 10))
        await stopOrigin()
        try tapHomeIcon(in: springboard)
        captureLaunchedWindow(webApp, screenshot: "07-offline-web-app-window")
        let offline = try await standaloneContent(in: [webApp, safari], screenshot: "07-offline-web-app-missing-content")
        XCTAssertTrue(webLabel(containing: verified, in: offline).waitForExistence(timeout: 30))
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
                if displayMode("standalone", in: app).exists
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
    private func openPreparedPreview(in safari: XCUIApplication, destination: XCUIElement) throws {
        let web = safari.webViews.firstMatch
        let prepare = web.buttons["準備離線驗收"].firstMatch
        _ = try XCTUnwrap(prepare.waitForExistence(timeout: 40) ? prepare : nil, safari.debugDescription)
        let liveStatus = web.otherElements.matching(NSPredicate(format: "label == %@", "application status")).staticTexts
        let idle = liveStatus["請先保持連線，讓瀏覽器下載整合版本。"].firstMatch
        let ready = liveStatus.matching(NSPredicate(format: "label BEGINSWITH %@", "離線資源已就緒 · series-storage-integration-")).firstMatch
        _ = try XCTUnwrap(idle.waitForExistence(timeout: 5) ? idle : nil, safari.debugDescription)
        try dismissSafariTip(in: safari)
        prepare.tap()
        // Safari can focus an AX element without activating its DOM click handler.
        if !idle.waitForNonExistence(timeout: 7) {
            attach("00-Safari-prepare-gesture-unchanged")
            try dismissSafariTip(in: safari)
            if idle.exists && prepare.exists && prepare.isEnabled {
                _ = tapWebCenter(prepare, in: web, safari: safari)
            }
        }
        let enter = web.links["開啟整合版 App"].firstMatch
        let prepared = ready.waitForExistence(timeout: 65) && enter.waitForExistence(timeout: 5)
        if !prepared { attach("00-Safari-preview-not-prepared") }
        _ = try XCTUnwrap(prepared ? true : nil, safari.debugDescription)
        attach("00-Safari-prepared-preview")

        try dismissSafariTip(in: safari)
        if enter.isHittable {
            enter.tap()
        } else {
            web.swipeUp()
            let tapped = tapWebCenter(enter, in: web, safari: safari)
            if !tapped { attach("00-Safari-prepared-link-not-visible") }
            _ = try XCTUnwrap(tapped ? true : nil, safari.debugDescription)
        }
        if destination.waitForExistence(timeout: 8) { return }
        attach("00-Safari-first-link-navigation-pending")
        if ready.exists && enter.exists {
            try dismissSafariTip(in: safari)
            if ready.exists && enter.exists {
                // Move the link away from the browser chrome before retrying its tap.
                web.swipeUp()
                if tapWebCenter(enter, in: web, safari: safari) && destination.waitForExistence(timeout: 8) { return }
            }
        }
        if !destination.exists && ready.exists && enter.exists {
            attach("00-Safari-prepared-link-remained-on-index")
            // Preserve the real Safari context and use the same destination as the prepared link.
            safari.open(origin.appendingPathComponent("Anime", isDirectory: true))
        }
    }

    @MainActor
    private func tapWebCenter(_ element: XCUIElement, in web: XCUIElement, safari: XCUIApplication) -> Bool {
        guard element.exists && web.exists else { return false }
        let frame = element.frame
        let window = safari.frame
        let center = CGPoint(x: frame.midX, y: frame.midY)
        guard !frame.isEmpty && web.frame.intersection(window).contains(center) else { return false }
        safari.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: center.x - window.minX, dy: center.y - window.minY)).tap()
        return true
    }

    @MainActor
    private func openShareSheet(in safari: XCUIApplication) throws {
        let share = safari.descendants(matching: .any)
            .matching(NSPredicate(format: "label IN %@", ["Share", "Share…", "Share..."])).firstMatch
        let more = safari.buttons["MoreMenuButton"].firstMatch
        for _ in 0..<4 {
            if share.exists && share.isHittable {
                share.tap()
                return
            }
            try dismissSafariTip(in: safari)
            try XCTUnwrap(more.waitForExistence(timeout: 10) ? more : nil, safari.debugDescription).tap()

            // The first More tap can bring up this native onboarding tip
            // instead of the menu, so check again after the actual tap.
            let menuOrTip = safari.descendants(matching: .any)
                .matching(NSPredicate(format: "identifier == %@ OR label IN %@", "xmark.circle.fill", ["Share", "Share…", "Share..."])).firstMatch
            _ = menuOrTip.waitForExistence(timeout: 8)
        }
        try XCTUnwrap(share.isHittable ? share : nil, safari.debugDescription).tap()
    }

    @MainActor
    private func dismissSafariTip(in safari: XCUIApplication) throws {
        let close = safari.otherElements["TipView"].firstMatch.buttons["xmark.circle.fill"].firstMatch
        guard close.exists else { return }
        if close.isHittable {
            close.tap()
            if close.waitForNonExistence(timeout: 2) { return }
        }
        // Use the actual close button position if Safari left the tip visible after an accessibility tap.
        let button = close.frame
        let window = safari.frame
        guard close.exists && !button.isEmpty && window.contains(button) else { return }
        safari.coordinate(withNormalizedOffset: .zero)
            .withOffset(CGVector(dx: button.midX - window.minX, dy: button.midY - window.minY)).tap()
        let dismissed = close.waitForNonExistence(timeout: 5) || !close.isHittable
        _ = try XCTUnwrap(dismissed ? true : nil, safari.debugDescription)
    }

    @MainActor
    private func displayMode(_ mode: String, in app: XCUIApplication) -> XCUIElement {
        app.webViews.firstMatch.staticTexts["QA display mode: \(mode)"].firstMatch
    }

    @MainActor
    private func webLabel(containing text: String, in app: XCUIApplication) -> XCUIElement {
        app.webViews.firstMatch.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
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
