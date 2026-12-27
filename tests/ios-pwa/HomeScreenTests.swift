import CoreGraphics
import Network
import UIKit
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
        let releaseNumber = Int(homeScreenExpectedRelease.split(separator: "-").last ?? "") ?? 0
        // The historical v45 synchronization release did not include the v44 library.
        let librarySupported = releaseNumber == 44 || releaseNumber >= 46
        let syncSupported = releaseNumber >= 45
        let requireFirstWindow = homeScreenEntryPath != "/"

        safari.launchArguments = ["-AppleLanguages", "(en)", "-AppleLocale", "en_US"]
        safari.launch()
        // The native start-page introduction can still be visible when Safari
        // receives its first URL. Handle it before navigating. Do not open a
        // preparation page or reload the candidate if the cold launch fails.
        if homeScreenEntryPath != "/" {
            let card = safari.collectionViews["StartPageCollectionView"]
                .cells["onboardingItemIdentifierContent-CustomizeStartPage"].firstMatch
            if card.waitForExistence(timeout: 5) {
                let close = card.buttons["close"].firstMatch
                if close.waitForExistence(timeout: 3), close.isEnabled, close.isHittable {
                    close.tap()
                    print("ANIME_QA_START_TIP_DISMISSED")
                }
                XCTAssertTrue(card.waitForNonExistence(timeout: 8), "Safari start page tip still visible")
            }
        }
        let browserHeading = webLabel(containing: heading, in: safari)
        safari.open(URL(string: homeScreenEntryPath, relativeTo: origin)!.absoluteURL)
        if homeScreenEntryPath == "/" {
            try openPreparedPreview(in: safari)
            if !browserHeading.waitForExistence(timeout: 10), webLabel(containing: "離線資源已就緒", in: safari).exists {
                // The prepared gate can remain visible when Safari consumes the link tap.
                safari.open(origin.appendingPathComponent("Anime", isDirectory: true))
            }
        }
        guard browserHeading.waitForExistence(timeout: 40) else {
            let loading = safari.buttons["StopButton"].firstMatch.exists
            print("ANIME_QA_MISSING_HEADING loading=\(loading)")
            attach("00-Safari-missing-heading")
            XCTFail("Missing first-launch heading. " + safari.debugDescription)
            return
        }
        let browserMode = displayMode("browser", in: safari)
        _ = try XCTUnwrap(browserMode.waitForExistence(timeout: 30) ? browserMode : nil, safari.debugDescription)
        let browserShell = webLabel(containing: verified, in: safari)
        _ = try XCTUnwrap(browserShell.waitForExistence(timeout: 30) ? browserShell : nil, safari.debugDescription)
        print("ANIME_QA_BROWSER \(browserShell.label)")
        attach("01-Safari-isolated-preview")

        let addToHome = try addToHomeScreenAction(in: safari)
        addToHome.tap()

        let openAsWebApp = safari.switches["Open as Web App"].firstMatch
        if !openAsWebApp.waitForExistence(timeout: 35), addToHome.isHittable {
            attach("02-Safari-add-sheet-still-visible")
            addToHome.tap()
        }
        _ = try XCTUnwrap(openAsWebApp.waitForExistence(timeout: 55) ? openAsWebApp : nil, safari.debugDescription)
        try await dismissQuickPathOnboarding(in: safari)
        if openAsWebApp.value as? String == "0" { openAsWebApp.tap() }
        _ = try XCTUnwrap(openAsWebApp.value as? String == "1" ? openAsWebApp : nil, safari.debugDescription)

        let installBar = safari.navigationBars["Add to Home Screen"].firstMatch
        let addButton = installBar.buttons["Add"].firstMatch
        attach("02-install-as-web-app")
        try await tapStableNativeControl(addButton, within: installBar, in: safari)
        // Once the native sheet disappears Safari may hand off to SpringBoard.
        // Querying that dismissed sheet again can stall the accessibility service.
        if !installBar.waitForNonExistence(timeout: 10) {
            if safari.state == .runningForeground, installBar.exists, openAsWebApp.value as? String == "1" {
                try await dismissQuickPathOnboarding(in: safari)
                if installBar.exists {
                    _ = try XCTUnwrap(openAsWebApp.value as? String == "1" ? openAsWebApp : nil, safari.debugDescription)
                    print("ANIME_QA_INSTALL_RETRY native Add sheet is still open")
                    try await tapStableNativeControl(addButton, within: installBar, in: safari)
                }
            }
            guard installBar.waitForNonExistence(timeout: 12) else {
                attach("02-native-install-sheet-did-not-close")
                XCTFail("The native Add to Home Screen sheet did not close. " + safari.debugDescription)
                return
            }
        }
        print("ANIME_QA_INSTALL_SHEET_CLOSED")
        try await launchFromHome(in: springboard, candidates: candidates,
            iconScreenshot: "03-installed-home-screen-icon", windowScreenshot: "04-first-web-app-window")

        let first = try await waitForStandalone(in: candidates)
        let readyApp: XCUIApplication
        if let first, webLabel(containing: verified, in: first).waitForExistence(timeout: 15) {
            readyApp = first
        } else if requireFirstWindow {
            // A single AX query can outlast the polling deadline. Inspect that
            // same foreground window again, without a second launch or reload.
            attach("04-first-window-recheck")
            readyApp = try await standaloneContent(in: candidates, screenshot: "04-first-window-missing-content")
        } else {
            // Preserve the historical v7 control's online relaunch allowance.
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
        if requireFirstWindow { print("ANIME_QA_FIRST_WINDOW_ONLINE") }
        XCTAssertTrue(readyApp.buttons["資料管理"].firstMatch.waitForExistence(timeout: 10))
        attach("06-online-standalone-shell")
        if syncSupported {
            try verifyStandaloneEmail(in: readyApp)
        }
        if homeScreenHasLibraryRoute {
            try tapLibraryControl("我的書房", in: readyApp)
            try verifyLibraryRoom(in: readyApp)
            let settings = readyApp.webViews.firstMatch.buttons.matching(
                NSPredicate(format: "label BEGINSWITH %@", "設定書房同步")).firstMatch
            _ = try XCTUnwrap(settings.waitForExistence(timeout: 15)
                && settings.isEnabled && settings.isHittable ? settings : nil, readyApp.debugDescription)
            settings.tap()
            try verifyLibraryRoute("/Anime/#book-sync-controls", in: readyApp)
            let enableBooks = readyApp.webViews.firstMatch.buttons["開啟書房同步"].firstMatch
            XCTAssertTrue(enableBooks.waitForExistence(timeout: 15))
            XCTAssertTrue(webLabel(containing: "尚未開啟。書房資料保存在這台裝置", in: readyApp).exists)
            XCTAssertFalse(readyApp.webViews.firstMatch.buttons["立即同步"].firstMatch.exists)
            print("ANIME_QA_LIBRARY_SYNC_SEPARATE")
            try tapLibraryControl("回到我的書房", in: readyApp)
            try verifyLibraryRoom(in: readyApp)
            print("ANIME_QA_LIBRARY_ONLINE")
        }

        terminateSessions(candidates)
        await stopOrigin()
        try await launchFromHome(in: springboard, candidates: candidates,
            windowScreenshot: "07-offline-web-app-window")
        let offline: XCUIApplication
        if let first = try await waitForStandalone(in: candidates) {
            offline = first
        } else if requireFirstWindow {
            attach("07-offline-window-recheck")
            offline = try await standaloneContent(in: candidates, screenshot: "07-offline-window-missing-content")
        } else {
            // Only the historical control may launch a second time offline.
            attach("07-offline-first-launch-unready")
            terminateSessions(candidates)
            try await launchFromHome(in: springboard, candidates: candidates,
                windowScreenshot: "07-offline-second-window")
            offline = try await standaloneContent(in: candidates, screenshot: "07-offline-web-app-missing-content")
        }
        let offlineShell = webLabel(containing: verified, in: offline)
        let shellVerified = offlineShell.waitForExistence(timeout: 30)
        if !shellVerified {
            attach("07-offline-shell-not-verified")
        }
        let verifiedOffline = try XCTUnwrap(shellVerified ? offlineShell : nil, offline.debugDescription)
        print("ANIME_QA_OFFLINE \(verifiedOffline.label)")
        if requireFirstWindow { print("ANIME_QA_FIRST_WINDOW_OFFLINE") }
        if homeScreenHasLibraryRoute {
            try verifyLibraryRoom(in: offline)
            print("ANIME_QA_LIBRARY_OFFLINE \(homeScreenExpectedRelease)")
            attach("09-offline-library")
            if releaseNumber >= 49 { try verifyUpdatesOffline(in: offline) }
            if releaseNumber >= 48 { try verifyYearOffline(in: offline) }
            try tapLibraryControl("備份", in: offline, centered: true)
            try verifyLibraryGesture("backup", in: offline)
            let backup = offline.webViews.firstMatch.buttons["下載書房備份"].firstMatch
            _ = try XCTUnwrap(backup.waitForExistence(timeout: 15) ? backup : nil, offline.debugDescription)
            try verifyLibraryRoute("/Anime/library/", in: offline)
            print("ANIME_QA_LIBRARY_BACKUP_OFFLINE")
            try tapLibraryControl("回主站", in: offline, centered: true)
            try verifyLibraryGesture("backup/return", in: offline)
            try verifyLibraryRoute("/Anime/", in: offline)
            print("ANIME_QA_LIBRARY_RETURN_TO_MAIN_OFFLINE")
        }
        offline.buttons["資料管理"].firstMatch.tap()
        let exportTitle = librarySupported ? "匯出主收藏 JSON" : "匯出完整 JSON 備份"
        XCTAssertTrue(offline.buttons[exportTitle].firstMatch.waitForExistence(timeout: 10))
        attach("08-offline-standalone-relaunch")
        if librarySupported && !homeScreenHasLibraryRoute {
            let library = offline.buttons["我的書房"].firstMatch
            XCTAssertTrue(library.waitForExistence(timeout: 10))
            library.tap()
            XCTAssertTrue(offline.buttons["重新檢查"].firstMatch.waitForExistence(timeout: 15))
            XCTAssertTrue(offline.buttons["足跡"].firstMatch.exists)
            print("ANIME_QA_LIBRARY_OFFLINE \(homeScreenExpectedRelease)")
            attach("09-offline-library")
            if syncSupported {
                offline.buttons["資料管理"].firstMatch.tap()
            }
        }
        if syncSupported {
            let entry = offline.buttons["前往雲端同步"].firstMatch
            XCTAssertTrue(entry.waitForExistence(timeout: 10))
            entry.tap()
            let notice = webLabel(containing: "尚未設定雲端同步", in: offline)
            _ = try XCTUnwrap(notice.waitForExistence(timeout: 10) ? notice : nil, offline.debugDescription)
            XCTAssertFalse(offline.buttons["立即同步"].firstMatch.exists)
            let retained = webLabel(containing: "QA offline: original progress retained", in: offline)
            _ = try XCTUnwrap(retained.waitForExistence(timeout: 10) ? retained : nil, offline.debugDescription)
            print("ANIME_QA_HOME_RETAINED \(retained.label)")
            print("ANIME_QA_SYNC_ENTRY \(notice.label)")
            attach("09-offline-sync-entry")
            try verifySafariSyncTap(in: safari, verified: verified)
        }
    }

    @MainActor
    private func tapLibraryControl(_ title: String, in app: XCUIApplication, centered: Bool = false) throws {
        let web = app.webViews.firstMatch
        let button = web.buttons[title].firstMatch
        _ = try XCTUnwrap(button.waitForExistence(timeout: 15) && button.isEnabled && button.isHittable
            ? button : nil, app.debugDescription)
        if centered {
            // A foreground standalone WebView can expose a correct AX frame
            // even when XCTest cannot deliver the element's activation point.
            let frame = button.frame
            let webFrame = web.frame
            let center = CGPoint(x: frame.midX, y: frame.midY)
            guard !frame.isEmpty, webFrame.intersection(app.frame).contains(center) else {
                XCTFail("The \(title) button center is outside the visible web app.")
                throw NSError(domain: "AnimeHomeScreenQA", code: 1)
            }
            web.coordinate(withNormalizedOffset: .zero)
                .withOffset(CGVector(dx: center.x - webFrame.minX, dy: center.y - webFrame.minY)).tap()
        } else {
            button.tap()
        }
    }

    @MainActor
    private func verifyLibraryGesture(_ sequence: String, in app: XCUIApplication) throws {
        let receipt = app.webViews.firstMatch.staticTexts["QA library tap " + sequence].firstMatch
        _ = try XCTUnwrap(receipt.waitForExistence(timeout: 10) ? receipt : nil, app.debugDescription)
        print("ANIME_QA_LIBRARY_GESTURE \(receipt.label)")
    }

    @MainActor
    private func verifyLibraryRoute(_ path: String, in app: XCUIApplication) throws {
        let address = app.webViews.firstMatch.staticTexts["QA route " + path].firstMatch
        _ = try XCTUnwrap(address.waitForExistence(timeout: 20) ? address : nil, app.debugDescription)
        XCTAssertTrue(displayMode("standalone", in: app).exists)
    }

    @MainActor
    private func verifyLibraryRoom(in app: XCUIApplication) throws {
        try verifyLibraryRoute("/Anime/library/", in: app)
        let web = app.webViews.firstMatch
        let directory = (Int(homeScreenExpectedRelease.split(separator: "-").last ?? "") ?? 0) >= 47
        if directory {
            let updates = web.buttons.matching(NSPredicate(format: "label CONTAINS %@", "續作")).firstMatch
            _ = try XCTUnwrap(updates.waitForExistence(timeout: 15) && updates.isHittable ? updates : nil, app.debugDescription)
            for hint in ["原作接續", "查缺冊", "遊戲", "年度回顧"] {
                XCTAssertTrue(web.buttons.matching(NSPredicate(format: "label CONTAINS %@", hint)).firstMatch.exists, hint)
            }
            try tapLibraryControl(updates.label, in: app, centered: true)
        }
        XCTAssertTrue(web.buttons["重新檢查"].firstMatch.waitForExistence(timeout: 15))
        XCTAssertTrue(web.buttons["足跡"].firstMatch.exists)
        if directory {
            try tapLibraryControl("書房首頁", in: app, centered: true)
            XCTAssertTrue(web.buttons.matching(NSPredicate(format: "label CONTAINS %@", "年度回顧"))
                .firstMatch.waitForExistence(timeout: 10))
            print("ANIME_QA_LIBRARY_DIRECTORY_RETURN")
        }
    }

    @MainActor
    private func verifyUpdatesOffline(in app: XCUIApplication) throws {
        let web = app.webViews.firstMatch
        let entry = web.links["更新紀錄"].firstMatch
        _ = try XCTUnwrap(entry.waitForExistence(timeout: 12) && entry.isHittable ? entry : nil, app.debugDescription)
        entry.tap()
        // iOS exposes an aria-pressed web control as a switch.
        let filter = web.switches["只看修復"].firstMatch
        _ = try XCTUnwrap(filter.waitForExistence(timeout: 12) && filter.isHittable ? filter : nil, app.debugDescription)
        attach("09a-offline-updates")
        filter.tap()
        let filtered = webLabel(containing: "含修復的更新", in: app)
        _ = try XCTUnwrap(filtered.waitForExistence(timeout: 12) ? filtered : nil, app.debugDescription)
        let issue = webLabel(containing: "書價", in: app)
        _ = try XCTUnwrap(issue.waitForExistence(timeout: 12) ? issue : nil, app.debugDescription)
        attach("09b-offline-updates-fixed")
        try tapLibraryControl("關閉更新紀錄", in: app, centered: true)
        XCTAssertTrue(filter.waitForNonExistence(timeout: 10))
        try verifyLibraryRoute("/Anime/library/", in: app)
        print("ANIME_QA_RELEASE_NOTES_OFFLINE")
    }

    @MainActor
    private func verifyYearOffline(in app: XCUIApplication) throws {
        let web = app.webViews.firstMatch
        let reader = web.buttons.matching(NSPredicate(format: "label CONTAINS %@", "年度回顧")).firstMatch
        _ = try XCTUnwrap(reader.waitForExistence(timeout: 12) && reader.isHittable ? reader : nil, app.debugDescription)
        try tapLibraryControl(reader.label, in: app, centered: true)
        try tapLibraryControl("播放 2025 年度回顧", in: app, centered: true)
        let exit = web.buttons["關閉回顧"].firstMatch
        _ = try XCTUnwrap(exit.waitForExistence(timeout: 15) ? exit : nil, app.debugDescription)
        attach("10-offline-year")
        // The single-day anime fixture has three pages. The player may already
        // have advanced while XCTest enumerated the foreground WebView.
        let download = web.links["下載海報"].firstMatch
        for label in ["下一頁", "看海報"] {
            let action = web.buttons[label].firstMatch
            if action.exists && action.isHittable {
                try tapLibraryControl(label, in: app, centered: true)
            }
        }
        _ = try XCTUnwrap(download.waitForExistence(timeout: 30) && download.isHittable ? download : nil, app.debugDescription)
        attach("11-offline-year-poster")
        try tapLibraryControl("關閉回顧", in: app, centered: true)
        XCTAssertTrue(web.buttons["播放 2025 年度回顧"].firstMatch.waitForExistence(timeout: 10))
        try tapLibraryControl("書房首頁", in: app, centered: true)
        XCTAssertTrue(reader.waitForExistence(timeout: 10))
        print("ANIME_QA_YEAR_POSTER_OFFLINE")
    }

    // The local mail service starts signed out. Native typing drives the
    // product's real verifyOtp call in the installed Web app, not in Safari.
    @MainActor
    private func verifyStandaloneEmail(in app: XCUIApplication) throws {
        let page = app.webViews.firstMatch
        let ready = webLabel(containing: "QA data ready", in: app)
        _ = try XCTUnwrap(ready.waitForExistence(timeout: 25) ? ready : nil, app.debugDescription)
        let data = page.buttons["資料管理"].firstMatch
        XCTAssertTrue(data.isEnabled && data.isHittable, app.debugDescription)
        data.tap()
        let gesture = webLabel(containing: "QA data touchstart/touchend/click", in: app)
        let entry = page.buttons["前往雲端同步"].firstMatch
        guard gesture.waitForExistence(timeout: 10) && entry.waitForExistence(timeout: 10) else {
            attach("06a-data-entry-failed")
            let state = webLabel(containing: "QA data ", in: app)
            print("ANIME_QA_DATA_FAILURE \(state.exists ? state.label : "no page signal")")
            XCTFail(app.debugDescription)
            return
        }
        XCTAssertEqual(gesture.label, "QA data touchstart/touchend/click")
        print("ANIME_QA_DATA_TAP \(gesture.label)")
        entry.tap()
        let unsigned = webLabel(containing: "尚未登入", in: app)
        _ = try XCTUnwrap(unsigned.waitForExistence(timeout: 10) ? unsigned : nil, app.debugDescription)
        XCTAssertFalse(page.buttons["立即同步"].firstMatch.exists)
        attach("06a-Home-email-signed-out")
        try typeLoginField(in: app, label: "主站帳號信箱", id: "v11-sync-email", value: "home@example.invalid")
        try tapLoginButton("寄送登入信", in: app)
        let sent = webLabel(containing: "登入信已寄出", in: app)
        if !sent.waitForExistence(timeout: 15) {
            attach("06b-Home-mail-request-failed")
            XCTFail(app.debugDescription)
            return
        }
        XCTAssertTrue(sent.label.contains("別點連結"))
        attach("06b-Home-email-code")
        try typeLoginField(in: app, label: "信箱驗證碼", id: "v11-sync-code", value: "01234567")
        try tapLoginButton("驗證並登入", in: app)
        let proof = webLabel(containing: "QA email: verified in app, 0 library requests", in: app)
        _ = try XCTUnwrap(proof.waitForExistence(timeout: 15) ? proof : nil, app.debugDescription)
        XCTAssertTrue(displayMode("standalone", in: app).exists)
        print("ANIME_QA_HOME_LOGIN \(proof.label)")
        attach("06c-Home-verified-no-transfer")
        let sync = page.buttons["立即同步"].firstMatch
        _ = try XCTUnwrap(sync.waitForExistence(timeout: 10) && sync.isEnabled ? sync : nil, app.debugDescription)
        sync.tap()
        let prompt = label(containing: "要開始同步嗎", in: app)
        _ = try XCTUnwrap(prompt.waitForExistence(timeout: 15) ? prompt : nil, app.debugDescription)
        let container = app.alerts.firstMatch.exists ? app.alerts.firstMatch : app
        let accept = container.buttons.matching(NSPredicate(format: "label IN %@", ["OK", "確定", "確認"])).firstMatch
        _ = try XCTUnwrap(accept.waitForExistence(timeout: 10) && accept.isHittable ? accept : nil, app.debugDescription)
        attach("06d-Home-first-sync-confirmation")
        accept.tap()
        let saved = webLabel(containing: "QA email: 3 trusted taps, confirmed, 1 read, 1 save", in: app)
        _ = try XCTUnwrap(saved.waitForExistence(timeout: 15) ? saved : nil, app.debugDescription)
        XCTAssertTrue(webLabel(containing: "同步完成", in: app).exists)
        print("ANIME_QA_HOME_SAVED \(saved.label)")
        attach("06e-Home-upload-complete")
    }

    @MainActor
    private func tapLoginButton(_ title: String, in app: XCUIApplication) throws {
        let page = app.webViews.firstMatch
        let button = page.buttons[title].firstMatch
        _ = try XCTUnwrap(button.waitForExistence(timeout: 10) && button.isEnabled ? button : nil, app.debugDescription)
        // The numeric keyboard can cover the action without a Done accessory.
        // Keep a native tap even then. The test rejects programmatic clicks.
        if !button.isHittable && app.keyboards.firstMatch.exists {
            let start = page.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.44))
            let end = page.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.22))
            start.press(forDuration: 0.08, thenDragTo: end)
        }
        XCTAssertTrue(button.isHittable, app.debugDescription)
        button.tap()
    }

    @MainActor
    private func typeLoginField(in app: XCUIApplication, label: String, id: String, value: String) throws {
        let page = app.webViews.firstMatch
        let field = page.textFields.matching(NSPredicate(format: "label CONTAINS %@ OR identifier == %@", label, id)).firstMatch
        _ = try XCTUnwrap(field.waitForExistence(timeout: 10) ? field : nil, app.debugDescription)
        field.tap()
        field.typeText(value)
        // Some iOS runtimes keep the keyboard above the next control.
        let done = app.toolbars.buttons.matching(NSPredicate(format: "label IN %@", ["Done", "完成"])).firstMatch
        if app.keyboards.firstMatch.exists && done.exists && done.isHittable { done.tap() }
    }

    // WebDriver can fall back to a programmatic click. Exercise the real
    // Safari control and the system confirmation with one native tap instead.
    @MainActor
    private func verifySafariSyncTap(in safari: XCUIApplication, verified: String) throws {
        safari.launch()
        safari.open(URL(string: "http://127.0.0.1:43279/Anime/#v11-sync-controls")!)
        let shell = webLabel(containing: verified, in: safari)
        _ = try XCTUnwrap(shell.waitForExistence(timeout: 45) ? shell : nil, safari.debugDescription)
        try dismissSafariTip(in: safari)
        let sync = safari.buttons["立即同步"].firstMatch
        _ = try XCTUnwrap(sync.waitForExistence(timeout: 20) && sync.isEnabled ? sync : nil, safari.debugDescription)
        XCTAssertTrue(sync.isHittable, safari.debugDescription)
        attach("10-Safari-sync-action")
        sync.tap()
        let message = NSPredicate(format: "label CONTAINS %@ AND label CONTAINS %@",
                                  "要開始同步嗎", "local@example.invalid")
        let prompt = safari.descendants(matching: .any).matching(message).firstMatch
        _ = try XCTUnwrap(prompt.waitForExistence(timeout: 20) ? prompt : nil, safari.debugDescription)
        let cancel = safari.buttons.matching(NSPredicate(format: "label IN %@", ["Cancel", "取消"])).element
        _ = try XCTUnwrap(cancel.waitForExistence(timeout: 15) && cancel.isHittable ? cancel : nil, safari.debugDescription)
        attach("11-Safari-first-sync-prompt")
        cancel.tap()
        XCTAssertTrue(prompt.waitForNonExistence(timeout: 10), safari.debugDescription)
        print("ANIME_QA_SAFARI_FIRST_PROMPT_CLOSED")
        let result = webLabel(containing: "已取消首次同步", in: safari)
        _ = try XCTUnwrap(result.waitForExistence(timeout: 15) ? result : nil, safari.debugDescription)
        let proof = webLabel(containing: "QA sync tap: trusted, 1 read, 0 writes, unbound", in: safari)
        _ = try XCTUnwrap(proof.waitForExistence(timeout: 10) ? proof : nil, safari.debugDescription)
        XCTAssertTrue(sync.isEnabled)
        print("ANIME_QA_SAFARI_SYNC_TAP \(proof.label)")
        attach("12-Safari-sync-cancelled")
    }

    @MainActor
    private func dismissQuickPathOnboarding(in safari: XCUIApplication) async throws {
        let message = NSPredicate(format: "label BEGINSWITH %@", "Speed up your typing by sliding your finger")
        // Match only the keyboard onboarding, not another Safari Continue button.
        guard safari.staticTexts.matching(message).firstMatch.exists else { return }
        let tutorial = safari.otherElements["UIContinuousPathIntroductionView"].firstMatch
        let prompt = tutorial.staticTexts.matching(message).firstMatch
        _ = try XCTUnwrap(prompt.waitForExistence(timeout: 5) ? prompt : nil, safari.debugDescription)
        let proceed = tutorial.buttons["Continue"].firstMatch
        for attempt in 1...2 {
            try await tapStableNativeControl(proceed, within: tutorial, in: safari)
            if tutorial.waitForNonExistence(timeout: 8) {
                print("ANIME_QA_QUICKPATH_DISMISSED attempts=\(attempt)")
                return
            }
            // A native tap can be consumed while the keyboard sheet is animating.
            // Retry only if this exact tutorial still covers the keyboard.
            if !prompt.exists || !tutorial.frame.intersects(safari.frame) { break }
        }
        attach("02-quickpath-not-dismissed")
        _ = try XCTUnwrap(nil as XCUIElement?, "The QuickPath tutorial did not dismiss. " + safari.debugDescription)
    }

    @MainActor
    private func tapStableNativeControl(_ button: XCUIElement, within container: XCUIElement,
                                        in safari: XCUIApplication) async throws {
        let deadline = ProcessInfo.processInfo.systemUptime + 15
        var previous = CGRect.null
        repeat {
            if container.exists, button.exists, button.isEnabled, button.isHittable {
                let frame = button.frame
                let window = safari.frame
                let center = CGPoint(x: frame.midX, y: frame.midY)
                if !frame.isEmpty, container.frame.intersection(window).contains(center) {
                    if frame == previous {
                        // The keyboard and install sheet are remote native views.
                        // Tap the center confirmed by their stable AX geometry.
                        safari.coordinate(withNormalizedOffset: .zero)
                            .withOffset(CGVector(dx: center.x - window.minX, dy: center.y - window.minY)).tap()
                        return
                    }
                    previous = frame
                } else {
                    previous = .null
                }
            } else {
                previous = .null
            }
            try await Task.sleep(nanoseconds: 250_000_000)
        } while ProcessInfo.processInfo.systemUptime < deadline
        _ = try XCTUnwrap(nil as XCUIElement?, "The native sheet control was not stable and hittable. " + safari.debugDescription)
    }

    // Reading the WebView accessibility tree on the blank launch surface
    // can block XCTest until "Failed to get matching snapshots". The QA
    // preview already paints a blue status strip. Use it only to schedule
    // the first AX query. All acceptance checks below still use the live UI.
    @MainActor
    private func previewStripIsVisible() -> Bool {
        guard let image = XCUIScreen.main.screenshot().image.cgImage,
              let space = CGColorSpace(name: CGColorSpace.sRGB) else { return false }
        let width = 80, height = 160
        var pixels = [UInt8](repeating: 0, count: width * height * 4)
        return pixels.withUnsafeMutableBytes { (bytes: UnsafeMutableRawBufferPointer) -> Bool in
            let info = CGBitmapInfo.byteOrder32Big.rawValue | CGImageAlphaInfo.premultipliedLast.rawValue
            guard let context = CGContext(data: bytes.baseAddress, width: width, height: height,
                                          bitsPerComponent: 8, bytesPerRow: width * 4,
                                          space: space, bitmapInfo: info) else { return false }
            context.draw(image, in: CGRect(x: 0, y: 0, width: CGFloat(width), height: CGFloat(height)))
            // Match the preview banner (#1e3a54) across several rows, with
            // room for color conversion and text. Exclude both system bars.
            var rows = 0
            for y in 10..<(height - 10) {
                var matches = 0
                for x in 5..<(width - 5) {
                    let i = (y * width + x) * 4
                    if abs(Int(bytes[i]) - 30) <= 13 && abs(Int(bytes[i+1]) - 58) <= 13
                        && abs(Int(bytes[i+2]) - 84) <= 13 { matches += 1 }
                }
                if matches >= 32 { rows += 1 }
                if rows >= 3 { return true }
            }
            return false
        }
    }

    @MainActor
    private func waitBeforeReadingWebView(_ screenshot: String) async throws -> Bool {
        let start = ProcessInfo.processInfo.systemUptime
        var frames = 0
        repeat {
            frames = previewStripIsVisible() ? frames + 1 : 0
            if frames == 2 {
                print("ANIME_QA_PAINTED \(screenshot) seconds=\(ProcessInfo.processInfo.systemUptime - start)")
                attach("\(screenshot)-painted")
                return true
            }
            try await Task.sleep(nanoseconds: 1_500_000_000)
        } while ProcessInfo.processInfo.systemUptime - start < 75
        // A restored scroll position can hide the strip. Preserve evidence
        // and let the normal standalone, shell and control checks decide.
        print("ANIME_QA_PAINT_NOT_OBSERVED \(screenshot)")
        attach("\(screenshot)-before-content-check")
        return false
    }

    @MainActor
    private func requestStandaloneAccessibility(in installedApp: XCUIApplication, stage: String) {
        guard installedApp.state == .runningForeground, installedApp.windows.count == 1 else { return }
        let window = installedApp.windows.firstMatch
        let frame = window.frame
        guard window.exists, !frame.isEmpty,
            !window.webViews.firstMatch.waitForExistence(timeout: 3),
            installedApp.state == .runningForeground,
            window.exists, window.frame == frame else { return }
        // A painted iOS Web App can expose only its native window and no
        // remote WebView in AX. Nudge that same foreground surface once.
        // An upward drag cannot pull to refresh, and no control is tapped.
        let start = window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.82))
        let end = window.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.74))
        start.press(forDuration: 0.08, thenDragTo: end)
        print("ANIME_QA_STANDALONE_AX_REQUESTED \(stage)")
    }

    @MainActor
    private func launchFromHome(in springboard: XCUIApplication, candidates: [XCUIApplication],
                                iconScreenshot: String? = nil, windowScreenshot: String) async throws {
        let maxLaunches = homeScreenEntryPath == "/" ? 2 : 1
        for attempt in 0..<maxLaunches {
            try await tapHomeIcon(in: springboard, screenshot: attempt == 0 ? iconScreenshot : nil)
            // Wait only for the OS handoff here. An installed app can spend
            // most of the old 12 + 45 seconds waiting for a foreground process.
            // The caller must still verify standalone mode and the exact shell
            // in this same window, with its own full content wait.
            let started = ProcessInfo.processInfo.systemUptime
            let deadline = started + (maxLaunches == 1 ? 57.0 : 12.0)
            var recordedDelay = false
            repeat {
                if candidates.contains(where: { $0.state == .runningForeground }) {
                    let elapsed = ProcessInfo.processInfo.systemUptime - started
                    print("ANIME_QA_FOREGROUND \(windowScreenshot) seconds=\(elapsed)")
                    attach(windowScreenshot)
                    let painted = try await waitBeforeReadingWebView(windowScreenshot)
                    if maxLaunches == 1, painted, let installedApp = candidates.first {
                        requestStandaloneAccessibility(in: installedApp, stage: windowScreenshot)
                    }
                    return
                }
                if maxLaunches == 1 && !recordedDelay && ProcessInfo.processInfo.systemUptime - started >= 12 {
                    recordedDelay = true
                    attach("\(windowScreenshot)-foreground-pending")
                }
                try await Task.sleep(nanoseconds: 300_000_000)
            } while ProcessInfo.processInfo.systemUptime < deadline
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

    @MainActor
    private func addToHomeScreenAction(in safari: XCUIApplication) throws -> XCUIElement {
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
            if !popover.waitForNonExistence(timeout: 5) {
                // A first tap can be ignored while the native share service is
                // starting. Never drag a populated panel or act on its items.
                if action.exists && action.isHittable { return action }
                guard remote.exists, popover.exists, !action.exists,
                    ![XCUIElement.ElementType.button, .cell, .staticText]
                        .contains(where: { remote.descendants(matching: $0).firstMatch.exists }) else { break }
                attach("01-Safari-share-empty-before-dismiss")
                let grabber = popover.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.025))
                grabber.press(forDuration: 0.1, thenDragTo: popover.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.95)))
                guard popover.waitForNonExistence(timeout: 5) else { break }
            }
            guard !remote.exists && safariMoreButton(in: safari).isHittable else { break }
            print("ANIME_QA_SAFARI_REOPEN_EMPTY_SHARE")
        }
        return try XCTUnwrap(action.isHittable ? action : nil, safari.debugDescription)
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
