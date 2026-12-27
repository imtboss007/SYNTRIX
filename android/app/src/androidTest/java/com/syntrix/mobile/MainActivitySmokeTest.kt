package com.syntrix.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.ext.junit.rules.ActivityScenarioRule
import androidx.test.espresso.web.assertion.WebViewAssertions.webMatches
import androidx.test.espresso.web.webdriver.DriverAtoms.getText
import androidx.test.espresso.web.sugar.Web.onWebView
import androidx.test.espresso.web.webdriver.DriverAtoms.findElement
import androidx.test.espresso.web.webdriver.DriverAtoms.webClick
import androidx.test.espresso.web.webdriver.Locator
import org.hamcrest.Matchers.containsString
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivitySmokeTest {
    @get:Rule
    val activityRule = ActivityScenarioRule(MainActivity::class.java)

    @Test
    fun bundledOfflineWorkspaceLoadsInsideAndroidWebView() {
        onWebView()
            .withElement(findElement(Locator.CSS_SELECTOR, ".brand"))
            .check(webMatches(getText(), containsString("SYNTRIX")))

        onWebView()
            .withElement(findElement(Locator.CSS_SELECTOR, "#panel-overview h1"))
            .check(webMatches(getText(), containsString("Good work starts with clear evidence.")))
    }

    @Test
    fun synopsisStudioAndReportTemplateControlsOpenOnAndroid() {
        onWebView()
            .withElement(findElement(Locator.ID, "mobile-menu"))
            .perform(webClick())

        // The mobile sidebar slides in with a short CSS transition.
        // Espresso-Web does not wait for CSS transitions, so wait for it to finish.
        Thread.sleep(300)

        onWebView()
            .withElement(findElement(Locator.CSS_SELECTOR, "[data-panel='synopsis']"))
            .perform(webClick())

        onWebView()
            .withElement(findElement(Locator.CSS_SELECTOR, "#panel-synopsis h1"))
            .check(webMatches(getText(), containsString("Synopsis studio")))

        onWebView()
            .withElement(findElement(Locator.ID, "syn-template"))
            .check(webMatches(getText(), containsString("Professional Evidence Report")))
    }
}
