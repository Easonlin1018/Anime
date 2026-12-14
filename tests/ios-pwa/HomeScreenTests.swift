import CoreGraphics
import Network
import XCTest

final class HomeScreenTests: XCTestCase {
    private let origin = URL(string: "http://127.0.0.1:43277/")!

    @MainActor
    func testInstallOpenAndReopenWithoutOrigin() async throws {
        continueAfterFailure = false
        let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
        let springboard = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        let webApp = XCUIApplication(bundleIdentifier: "com.apple.webapp")
        let candidates = [webApp, safari]
        let heading = "全自動動漫追番基地"
        let verified = "正在運行 \(homeScreenExpectedRelease) · 快取及 JS 已驗證"

        safari.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        safari.launch()
        let browserHeading = webLabel(containing: heading, in: safari)
        safari.open(URL(string: homeScreenEntryPath, relativeTo: origin)!.absoluteURL)
        if homeScreenEntryPath == "/" {
            try openPreparedPreview(in: safari)
            if !browserHeading.waitForExistence(timeout: 10), webLabel(containing: "離線資源已就緒", in: safari).exists {
                // The prepared gate can remain visible when Safari consumes the link tap.
                safari.open(origin.appendingPathComponent("Anime", isDirectory: true))
            }
        }
        _ = try XCTUnwrap(browserHeading.waitForExistence(timeout: 40) ? browserHeading : nil, safari.debugDescription)
        let browserMode = displayMode("browser", in: safari)
        _ = try XCTUnwrap(browserMode.waitForExistence(timeout: 30) ? browserMode : nil, safari.debugDescription)
        let browserShell = webLabel(containing: verified, in: safari)
        _ = try XCTUnwrap(browserShell.waitForExistence(timeout: 30) ? browserShell : nil, safari.debugDescription)
        print("ANIME_QA_BROWSER \(browserShell.label)")
        attach("01-Safari-isolated-preview")

        let addToHome: XCUIElement
        do {
            addToHome = try addToHomeScreenAction(in: safari)
        } catch ShareSheetError.actionsUnavailable {
            attach("01-Safari-share-empty-before-browser-restart")
            safari.terminate()
            safari.launch()
            safari.open(URL(string: homeScreenEntryPath, relativeTo: origin)!.absoluteURL)
            if homeScreenEntryPath == "/" { try openPreparedPreview(in: safari) }
            _ = try XCTUnwrap(browserHeading.waitForExistence(timeout: 40) ? browserHeading : nil, safari.debugDescription)
            _ = try XCTUnwrap(browserShell.waitForExistence(timeout: 30) ? browserShell : nil, safari.debugDescription)
            addToHome = try addToHomeScreenAction(in: safari, retryEmptySheet: false)
        }
        addToHome.tap()

        let openAsWebApp = safari.switches["Open as Web App"].firstMatch
        if !openAsWebApp.waitForExistence(timeout: 35), addToHome.isHittable {
            attach("02-Safari-add-sheet-still-visible")
            addToHome.tap()
        }
        _ = try XCTUnwrap(openAsWebApp.waitForExistence(timeout: 55) ? openAsWebApp : nil, safari.debugDescription)
        try dismissQuickPathOnboarding(in: safari)
        if openAsWebApp.value as? String == "0" { openAsWebApp.tap() }
        XCTAssertEqual(openAsWebApp.value as? String, "1")

        let addButton = safari.buttons["Add"].firstMatch
        let addDeadline = Date().addingTimeInterval(15)
        while Date() < addDeadline && !(addButton.exists && addButton.isEnabled && addButton.isHittable) {
            try await Task.sleep(nanoseconds: 300_000_000)
        }
        let readyAddButton = try XCTUnwrap(
            addButton.exists && addButton.isEnabled && addButton.isHittable ? addButton : nil, safari.debugDescription
        )
        try dismissQuickPathOnboarding(in: safari)
        attach("02-install-as-web-app")
        readyAddButton.tap()
        // Add hands off to SpringBoard. Avoid asking the previous Safari window for an AX snapshot
        // while that system transition is in progress. The next helper must find and open the real icon.
        try await Task.sleep(nanoseconds: 4_000_000_000)
        attach("02-post-install-transition")
        try await launchFromHome(in: springboard, candidates: candidates,
            iconScreenshot: "03-installed-home-screen-icon", windowScreenshot: "04-first-web-app-window")

        let first = try await waitForStandalone(in: candidates)
        let readyApp: XCUIApplication
        if let first, webLabel(containing: verified, in: first).waitForExistence(timeout: 15) {
            readyApp = first
        } else {
            // Allow one online relaunch when the new Web view is blank or the worker is not controlling it yet.
            attach("04-first-web-app-not-ready")
            terminateSessions(candidates)
            try await launchFromHome(in: springboard, candidates: candidates,
                windowScreenshot: "05-second-web-app-window")
            readyApp = try await standaloneContent(in: candidates, screenshot: "05-second-web-app-missing-content")
        }
        XCTAssertTrue(webLabel(containing: heading, in: readyApp).exists)
        let verifiedShell = webLabel(containing: verified, in: readyApp)
        _ = try XCTUnwrap(verifiedShell.waitForExistence(timeout: 30) ? verifiedShell : nil, readyApp.debugDescription)
        print("ANIME_QA_STANDALONE \(verifiedShell.label)")
        XCTAssertTrue(readyApp.buttons["資料管理"].firstMatch.waitForExistence(timeout: 10))
        attach("06-online-standalone-shell")

        terminateSessions(candidates)
        await stopOrigin()
        try await launchFromHome(in: springboard, candidates: candidates,
            windowScreenshot: "07-offline-web-app-window")
        let offline: XCUIApplication
        if let first = try await waitForStandalone(in: candidates) {
            offline = first
        } else {
            // SpringBoard or WebKit can leave the first relaunch unready. The origin stays stopped.
            attach("07-offline-first-launch-unready")
            terminateSessions(candidates)
            try await launchFromHome(in: springboard, candidates: candidates,
                windowScreenshot: "07-offline-second-window")
            offline = try await standaloneContent(in: candidates, screenshot: "07-offline-web-app-missing-content")
        }
        let offlineShell = webLabel(containing: verified, in: offline)
        XCTAssertTrue(offlineShell.waitForExistence(timeout: 30))
        print("ANIME_QA_OFFLINE \(offlineShell.label)")
        offline.buttons["資料管理"].firstMatch.tap()
        XCTAssertTrue(offline.buttons["匯出完整 JSON 備份"].firstMatch.waitForExistence(timeout: 10))
        attach("08-offline-standalone-relaunch")
    }

    @MainActor
    private func dismissQuickPathOnboarding(in safari: XCUIApplication) throws {
        let prompt = safari.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@",
            "Speed up your typing by sliding your finger")).firstMatch
        guard prompt.exists else { return }
        let promptFrame = prompt.frame
        guard !promptFrame.isEmpty, safari.frame.contains(promptFrame) else { return }

        let continueButton = safari.buttons["Continue"].firstMatch
        attach("02-Safari-QuickPath-onboarding")
        let ready = continueButton.waitForExistence(timeout: 5) && continueButton.isEnabled
            && continueButton.isHittable && continueButton.frame.midY > promptFrame.midY
        _ = try XCTUnwrap(ready ? continueButton : nil, safari.debugDescription).tap()
        let dismissed = prompt.waitForNonExistence(timeout: 8)
        if !dismissed { attach("02-Safari-QuickPath-still-visible") }
        _ = try XCTUnwrap(dismissed ? true : nil, safari.debugDescription)
        attach("02-Safari-QuickPath-dismissed")
    }

    @MainActor
    private func launchFromHome(in springboard: XCUIApplication, candidates: [XCUIApplication],
                                iconScreenshot: String? = nil, windowScreenshot: String) async throws {
        for attempt in 0..<2 {
            try await tapHomeIcon(in: springboard, screenshot: attempt == 0 ? iconScreenshot : nil)
            let deadline = Date().addingTimeInterval(12)
            repeat {
                if candidates.contains(where: { $0.state == .runningForeground }) {
                    attach(windowScreenshot)
                    // A foreground web app can still be loading its AX tree. Let WebKit attach the
                    // first document before querying its display mode and verified offline shell.
                    try await Task.sleep(nanoseconds: 12_000_000_000)
                    return
                }
                try await Task.sleep(nanoseconds: 300_000_000)
            } while Date() < deadline
            attach("\(windowScreenshot)-wrong-foreground-\(attempt + 1)")
        }
        _ = try XCTUnwrap(nil as XCUIApplication?,
            "The installed web app did not enter the foreground after tapping \(homeScreenAppDisplayName)")
    }

    @MainActor
    private func tapHomeIcon(in springboard: XCUIApplication, screenshot: String?) async throws {
        XCUIDevice.shared.press(.home)
        XCTAssertTrue(springboard.wait(for: .runningForeground, timeout: 10))
        let icon = springboard.icons[homeScreenAppDisplayName].firstMatch
        var previousFrame = CGRect.null
        for page in 0..<6 {
            let deadline = Date().addingTimeInterval(3)
            repeat {
                if icon.exists {
                    let frame = icon.frame
                    let window = springboard.frame
                    if !frame.isEmpty && window.contains(frame) {
                        if icon.isHittable {
                            if let screenshot { attach(screenshot) }
                            icon.tap()
                            return
                        }
                        // Some SpringBoard icons have a frame before AX can provide an activation point.
                        if frame == previousFrame {
                            if let screenshot { attach(screenshot) }
                            springboard.coordinate(withNormalizedOffset: .zero)
                                .withOffset(CGVector(dx: frame.midX - window.minX, dy: frame.midY - window.minY)).tap()
                            return
                        }
                        previousFrame = frame
                    } else {
                        previousFrame = .null
                    }
                } else {
                    previousFrame = .null
                }
                try await Task.sleep(nanoseconds: 300_000_000)
            } while Date() < deadline
            if page < 5 {
                springboard.swipeLeft()
                previousFrame = .null
            }
        }
        _ = try XCTUnwrap(nil as XCUIElement?, springboard.debugDescription)
    }

    @MainActor
    private func terminateSessions(_ candidates: [XCUIApplication]) {
        for app in candidates where app.state != .notRunning {
            app.terminate()
            XCTAssertTrue(app.wait(for: .notRunning, timeout: 10))
        }
    }

    @MainActor
    private func waitForStandalone(in candidates: [XCUIApplication]) async throws -> XCUIApplication? {
        let deadline = Date().addingTimeInterval(45)
        while Date() < deadline {
            for app in candidates where app.state == .runningForeground {
                if displayMode("standalone", in: app).exists
                    && !safariMoreButton(in: app).exists {
                    return app
                }
            }
            try await Task.sleep(nanoseconds: 500_000_000)
        }
        return nil
    }

    @MainActor
    private func standaloneContent(in candidates: [XCUIApplication], screenshot: String) async throws -> XCUIApplication {
        if let app = try await waitForStandalone(in: candidates) { return app }
        attach(screenshot)
        let debug = candidates.map { $0.debugDescription }.joined(separator: "\n")
        return try XCTUnwrap(nil as XCUIApplication?,debug)
    }

    @MainActor
    private func openPreparedPreview(in safari: XCUIApplication) throws {
        let web = safari.webViews.firstMatch
        let prepare = web.buttons["準備離線驗收"].firstMatch
        if !prepare.waitForExistence(timeout: 8) {
            let card = safari.cells["onboardingItemIdentifierContent-CustomizeStartPage"].firstMatch
            let close = card.buttons["close"].firstMatch
            if close.isHittable {
                attach("00-Safari-start-page-onboarding")
                close.tap()
                safari.open(origin)
            }
        }
        _ = try XCTUnwrap(prepare.waitForExistence(timeout: 40) ? prepare : nil, safari.debugDescription)
        try dismissSafariTip(in: safari)
        prepare.tap()
        let enter = web.links["開啟整合版 App"].firstMatch
        let initial = web.staticTexts["請先保持連線，讓瀏覽器下載整合版本。"].firstMatch
        let tipClose = safariTipClose(in: safari)
        if !enter.waitForExistence(timeout: 6), initial.exists, prepare.exists, prepare.isEnabled {
            // Safari can consume the first tap while showing or dismissing its tip.
            if tipClose.exists {
                attach("00-Safari-tip-intercepted-prepare")
                try dismissSafariTip(in: safari)
            }
            if !enter.exists, initial.exists, prepare.exists, prepare.isEnabled, prepare.isHittable {
                attach("00-prepare-still-initial-before-retry")
                prepare.tap()
            }
        }
        _ = try XCTUnwrap(enter.waitForExistence(timeout: 60) ? enter : nil, safari.debugDescription)
        XCTAssertTrue(webLabel(containing: "離線資源已就緒", in: safari).exists, safari.debugDescription)
        enter.tap()
    }

    @MainActor
    private func safariMoreButton(in app: XCUIApplication) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "identifier == %@ OR label == %@", "MoreMenuButton", "More")).firstMatch
    }

    private enum ShareSheetError: Error { case actionsUnavailable }

    @MainActor
    private func addToHomeScreenAction(in safari: XCUIApplication, retryEmptySheet: Bool = true) throws -> XCUIElement {
        let action = label(containing: "Add to Home Screen", in: safari)
        let remote = safari.otherElements["ShareSheet.RemoteContainerView"].firstMatch
        let popover = safari.popovers.firstMatch
        let sheet = safari.sheets.firstMatch

        for attempt in 0..<2 {
            try openShareSheet(in: safari)
            if action.waitForExistence(timeout: 5), action.isHittable { return action }
            _ = remote.waitForExistence(timeout: 5)

            // iPhone Safari can present Share as a popover instead of an AX sheet.
            for _ in 0..<4 {
                if action.exists && action.isHittable { return action }
                if popover.exists { popover.swipeUp() }
                else if sheet.exists { sheet.swipeUp() }
                else { break }
            }
            if action.exists && action.isHittable { return action }

            // Reopen once only when the native remote view never exposed any actions.
            let dismiss = safari.otherElements["PopoverDismissRegion"].firstMatch
            guard attempt == 0, !action.exists, remote.exists, popover.exists, dismiss.exists else { break }
            let content = [XCUIElement.ElementType.button, .cell, .staticText]
                .contains { remote.descendants(matching: $0).firstMatch.exists }
            let window = safari.frame
            let panel = popover.frame
            guard !content, !panel.isEmpty, panel.minY > window.minY else { break }
            attach("01-Safari-share-empty-before-reopen")
            safari.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: window.width / 2, dy: (panel.minY - window.minY) / 2)).tap()
            guard popover.waitForNonExistence(timeout: 5) else { break }
        }
        if retryEmptySheet, !action.exists, remote.exists, popover.exists {
            let hasActions = [XCUIElement.ElementType.button, .cell, .staticText]
                .contains { remote.descendants(matching: $0).firstMatch.exists }
            if !hasActions { throw ShareSheetError.actionsUnavailable }
        }
        return try XCTUnwrap(action.exists && action.isHittable ? action : nil, safari.debugDescription)
    }

    @MainActor
    private func openShareSheet(in safari: XCUIApplication) throws {
        let share = safari.descendants(matching: .any)
            .matching(NSPredicate(format: "label IN %@", ["Share", "Share…", "Share..."])).firstMatch
        let more = safariMoreButton(in: safari)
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
    private func safariTipClose(in safari: XCUIApplication) -> XCUIElement {
        safari.otherElements["TipView"].firstMatch.buttons["xmark.circle.fill"].firstMatch
    }

    @MainActor
    private func dismissSafariTip(in safari: XCUIApplication) throws {
        let close = safariTipClose(in: safari)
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
        app.staticTexts["QA display mode: \(mode)"].firstMatch
    }

    @MainActor
    private func webLabel(containing text: String, in app: XCUIApplication) -> XCUIElement {
        // MobileSafari can expose several nested or transient web views. The product-only label
        // is a stronger locator than assuming the first web view owns the accessibility tree.
        app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", text)).firstMatch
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
