import XCTest

/// Finds a real Orion (started by .github/test-orion.sh), signs in and plays a film.
final class OrionTests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() { continueAfterFailure = false }

    func testWatchAFilm() {
        app.launch()
        let page = app.webViews.firstMatch
        let address = page.textFields.firstMatch
        XCTAssert(address.waitForExistence(timeout: 30), "the page that asks for the address")
        address.tap()
        address.typeText("127.0.0.1:3001\n")                     // the server's page: the app must go to the player's

        // With one person on the server, Orion goes straight to their password.
        let name = page.textFields["Your username"], tester = page.buttons.matching(NSPredicate(format: "label CONTAINS 'Tester'")).firstMatch
        let password = page.secureTextFields.firstMatch
        XCTAssert(password.waitForExistence(timeout: 40) || name.exists || tester.exists, "the sign-in: \(app.debugDescription)")
        if name.exists { name.tap(); name.typeText("Tester") } else if !password.exists { tester.tap() }
        XCTAssert(password.waitForExistence(timeout: 10), "the password: \(app.debugDescription)")
        password.tap()
        password.typeText("a-test-only-1\n")

        let movies = page.buttons["Movies"]
        if !movies.waitForExistence(timeout: 15) { page.buttons["Sign In"].firstMatch.tap() }
        XCTAssert(movies.waitForExistence(timeout: 40), "the bar at the bottom: \(app.debugDescription)")
        dismissSavePassword()
        movies.tap()
        let play = page.buttons["Play"].firstMatch
        XCTAssert(play.waitForExistence(timeout: 40), "the film: \(app.debugDescription)")
        play.tap()
        let clock = page.staticTexts.matching(NSPredicate(format: "label MATCHES %@", "0:(0[4-9]|[1-5][0-9])( / .*)?")).firstMatch
        XCTAssert(clock.waitForExistence(timeout: 60), "the film plays: \(app.debugDescription)")
        sleep(4)

        app.terminate()
        app.launch()
        XCTAssert(movies.waitForExistence(timeout: 40), "still signed in after a restart")
    }

    private func dismissSavePassword() {
        let later = XCUIApplication(bundleIdentifier: "com.apple.springboard").buttons["Not Now"]
        if later.waitForExistence(timeout: 3) { later.tap() } else if app.buttons["Not Now"].exists { app.buttons["Not Now"].tap() }
    }
}
