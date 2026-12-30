package com.syntrix.mobile

import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.ext.junit.rules.ActivityScenarioRule
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivitySmokeTest {
    @get:Rule
    val activityRule = ActivityScenarioRule(MainActivity::class.java)

    private fun evaluate(script: String): String {
        val result = AtomicReference<String>("null")
        val latch = CountDownLatch(1)
        activityRule.scenario.onActivity { activity ->
            val root = activity.findViewById<ViewGroup>(android.R.id.content)
            val web = root.getChildAt(0) as WebView
            web.evaluateJavascript(script) { value ->
                result.set(value ?: "null")
                latch.countDown()
            }
        }
        assertTrue("WebView JavaScript evaluation timed out", latch.await(5, TimeUnit.SECONDS))
        return result.get()
    }

    private fun waitForWorkspaceReady() {
        var ready = false
        var startupError = ""
        for (attempt in 0 until 40) {
            if (evaluate("document.getElementById('intake-notice')?.dataset.syntrixReady === 'true'") == "true") {
                ready = true
                break
            }
            if (evaluate("Boolean(document.getElementById('intake-notice')?.dataset.syntrixError)") == "true") {
                startupError = evaluate("document.getElementById('intake-notice')?.dataset.syntrixError || ''")
                break
            }
            Thread.sleep(100)
        }
        assertTrue(
            if (startupError.isNotBlank()) "SYNTRIX local workspace initialization error: $startupError"
            else "SYNTRIX did not finish local workspace initialization",
            ready
        )
    }

    @Test
    fun bundledOfflineWorkspaceLoadsInsideAndroidWebView() {
        waitForWorkspaceReady()
        val result = evaluate(
            "document.querySelector('.brand')?.textContent?.includes('SYNTRIX') && " +
            "document.querySelector('#panel-overview h1')?.textContent?.includes('Good work starts with clear evidence.')"
        )
        assertTrue("SYNTRIX brand or overview did not render in the WebView", result == "true")
    }

    @Test
    fun synopsisStudioAndReportTemplateControlsOpenOnAndroid() {
        waitForWorkspaceReady()
        val result = evaluate(
            "(function() {" +
            "const menu=document.getElementById('mobile-menu');" +
            "if(!menu) return 'menu-missing';" +
            "menu.click();" +
            "const sidebarOpen=document.getElementById('sidebar').classList.contains('open');" +
            "const synopsisNav=document.querySelector(\"[data-panel='synopsis']\");" +
            "if(!synopsisNav) return 'nav-missing';" +
            "synopsisNav.click();" +
            "const panelActive=document.getElementById('panel-synopsis').classList.contains('active');" +
            "const selector=document.getElementById('syn-template');" +
            "return sidebarOpen && panelActive && selector && selector.options.length >= 10 " +
            "? 'synopsis-ready' : 'synopsis-not-ready';" +
            "})()"
        )
        assertTrue("Mobile menu, synopsis navigation or template selector failed: $result",
            result.contains("synopsis-ready"))
    }
}
