package com.syntrix.mobile

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.ext.junit.rules.ActivityScenarioRule
import androidx.test.espresso.web.assertion.WebViewAssertions.webMatches
import androidx.test.espresso.web.model.Atoms.castOrDie
import androidx.test.espresso.web.model.Atoms.script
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
        // Exercise the actual visible hamburger control used on narrow screens.
        onWebView()
            .withElement(findElement(Locator.ID, "mobile-menu"))
            .perform(webClick())

        // Confirm that the mobile drawer's click handler has opened it.
        onWebView()
            .check(webMatches(
                script(
                    "return document.getElementById('sidebar').classList.contains('open') ? 'open' : 'closed';",
                    castOrDie(String::class.java)
                ),
                containsString("open")
            ))

        // Trigger the same navigation button's DOM click handler. Using the
        // handler avoids a false failure caused by the CSS drawer transition.
        onWebView()
            .check(webMatches(
                script(
                    "document.querySelector(\"[data-panel='synopsis']\").click(); " +
                    "var panel=document.getElementById('panel-synopsis'); " +
                    "var select=document.getElementById('syn-template'); " +
                    "return panel.classList.contains('active') && select && select.options.length >= 10 " +
                    "? 'synopsis-ready' : 'synopsis-not-ready';",
                    castOrDie(String::class.java)
                ),
                containsString("synopsis-ready")
            ))

        onWebView()
            .withElement(findElement(Locator.CSS_SELECTOR, "#panel-synopsis h1"))
            .check(webMatches(getText(), containsString("Synopsis studio")))
    }
}
