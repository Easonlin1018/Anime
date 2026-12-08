import CoreGraphics
import XCTest

@MainActor
enum KeyboardForm {
    static func reveal(_ control: XCUIElement, in app: XCUIApplication,
                       towardTop: Bool = false) throws {
        _ = try XCTUnwrap(control.waitForExistence(timeout: 12) ? control : nil, app.debugDescription)
        let dialog = app.webViews.firstMatch.descendants(matching: .other)
            .matching(NSPredicate(format: "label ENDSWITH %@", ", web dialog")).firstMatch
        _ = try XCTUnwrap(dialog.waitForExistence(timeout: 5) ? dialog : nil, app.debugDescription)
        let cancel = dialog.buttons["取消"].firstMatch
        let save = dialog.buttons["儲存作品"].firstMatch
        _ = try XCTUnwrap(cancel.exists && save.exists ? save : nil, app.debugDescription)

        for _ in 0..<4 {
            let visible = visibleDialog(dialog, in: app)
            if visible.contains(control.frame) && control.isHittable { return }
            guard visible.height >= 70, visible.width >= 40 else { break }
            // Drag within the fields' scrollport, between the fixed editor header and footer.
            let anchor = app.coordinate(withNormalizedOffset: .zero)
            let x = visible.maxX - app.frame.minX - 9
            let top = max(visible.minY, cancel.frame.maxY) - app.frame.minY + 12
            let bottom = min(visible.maxY, save.frame.minY) - app.frame.minY - 12
            guard bottom - top >= 36 else { break }
            let start = anchor.withOffset(CGVector(dx: x, dy: towardTop ? top : bottom))
            let end = anchor.withOffset(CGVector(dx: x, dy: towardTop ? bottom : top))
            start.press(forDuration: 0.04, thenDragTo: end)
        }

        let visible = visibleDialog(dialog, in: app)
        _ = try XCTUnwrap(visible.contains(control.frame) && control.isHittable ? control : nil,
                          "Expected \(control.label) inside unobscured dialog \(visible).\n\(app.debugDescription)")
    }

    static func dismissInputAccessory(in app: XCUIApplication) {
        let done = app.toolbars.buttons.matching(NSPredicate(format: "label IN %@", ["Done", "完成"])).firstMatch
        if done.exists && done.isHittable { done.tap() }
    }

    private static func visibleDialog(_ dialog: XCUIElement, in app: XCUIApplication) -> CGRect {
        let window = app.windows.firstMatch.frame
        let keyboard = app.keyboards.firstMatch
        let toolbar = app.toolbars["Toolbar"].firstMatch
        var bottom = window.maxY
        if keyboard.exists && !keyboard.frame.isEmpty { bottom = min(bottom, keyboard.frame.minY - 10) }
        if toolbar.exists && !toolbar.frame.isEmpty { bottom = min(bottom, toolbar.frame.minY - 10) }
        let unobscured = CGRect(x: window.minX, y: window.minY, width: window.width,
                               height: max(0, bottom - window.minY))
        return dialog.frame.intersection(unobscured)
    }
}
