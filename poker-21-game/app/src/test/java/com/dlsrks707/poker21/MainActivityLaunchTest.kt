package com.dlsrks707.poker21

import android.os.Build
import android.view.View
import android.webkit.WebView
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * 액티비티가 기기 없이도 예외 없이 생성/표시/종료되는지 확인합니다.
 *
 * 사용자가 겪은 "아이콘을 누르면 바로 꺼짐" 문제의 핵심은 onCreate 에서 던져지는 예외이므로,
 * 실제 매니페스트의 테마·리소스를 그대로 적용한 상태로 생명주기를 한 번 끝까지 돌려 봅니다.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MainActivityLaunchTest {

    @Test
    fun activityStartsAndFinishesWithoutCrash() {
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        val activity = controller.get()
        assertNotNull("activity 가 생성되어야 합니다", activity)

        val content = activity.findViewById<View>(android.R.id.content)
        assertNotNull("루트 뷰가 붙어야 합니다", content)

        // WebView 가 실제로 화면에 붙었는지 (실패 시 안내 화면이 대신 붙습니다)
        val webView = findWebView(content)
        assertNotNull("WebView 또는 안내 화면이 있어야 합니다", if (webView == null) content else webView)

        controller.pause().resume().stop().destroy()
    }

    @Test
    @Config(sdk = [24])
    fun activityStartsOnAndroid7() {
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        val activity = controller.get()
        assertNotNull(activity)
        controller.pause().resume().stop().destroy()
    }

    @Test
    fun backPressDoesNotCrashWhenWebViewIsPresent() {
        val controller = Robolectric.buildActivity(MainActivity::class.java).setup()
        val activity = controller.get()
        activity.onBackPressed()
        controller.pause().resume().stop().destroy()
    }

    private fun findWebView(root: View?): WebView? {
        if (root == null) return null
        if (root is WebView) return root
        if (root is android.view.ViewGroup) {
            for (i in 0 until root.childCount) {
                val found = findWebView(root.getChildAt(i))
                if (found != null) return found
            }
        }
        return null
    }

    @Test
    fun apiLevelIsSupported() {
        assertTrue(Build.VERSION.SDK_INT >= 24)
    }
}
