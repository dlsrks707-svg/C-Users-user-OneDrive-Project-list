package com.dlsrks707.poker21

import android.app.Activity
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.webkit.WebViewAssetLoader

/**
 * 포커 21 게임의 유일한 액티비티.
 *
 * 화면 전체를 WebView 로 채우고 APK 내부 assets 의 index.html 을 불러옵니다.
 * 게임 규칙/렌더링은 assets 의 HTML·CSS·JavaScript 가 담당하며,
 * 이 클래스는 화면 구성과 WebView 초기화만 수행합니다.
 *
 * 이 액티비티는 어떤 상황에서도 "아무 말 없이 강제 종료"되지 않도록 설계했습니다.
 *  - onCreate 의 모든 단계를 개별적으로 감싸 예외가 나도 앱이 죽지 않게 합니다.
 *  - WebView 생성이 실패하면(기기 WebView 미설치/손상 등) 네이티브 화면으로 원인을 보여줍니다.
 *  - 페이지 로드가 실패하면 file:// 경로로 한 번 더 시도하고, 그래도 실패하면 원인을 화면에 표시합니다.
 */
class MainActivity : Activity() {

    private var webView: WebView? = null
    private var content: ViewGroup? = null
    private var assetLoader: WebViewAssetLoader? = null
    private var usedFileFallback = false
    private var lastWebViewError: Throwable? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        // 1) 화면부터 만듭니다. 여기서 실패하면 이후 단계는 시도하지 않습니다.
        val root = try {
            LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }
        } catch (t: Throwable) {
            Log.e(TAG, "root layout creation failed", t)
            return
        }
        root.setBackgroundColor(BG)
        content = root
        try {
            setContentView(root)
        } catch (t: Throwable) {
            Log.e(TAG, "setContentView failed", t)
            return
        }

        // 2) 부가 기능은 전부 개별적으로 보호합니다. 실패해도 게임 진행에 영향이 없습니다.
        try {
            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        } catch (t: Throwable) {
            Log.w(TAG, "FLAG_KEEP_SCREEN_ON failed", t)
        }
        applyImmersiveMode()

        assetLoader = try {
            WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
                .build()
        } catch (t: Throwable) {
            Log.w(TAG, "WebViewAssetLoader init failed; will use file:// fallback", t)
            null
        }

        // 3) WebView 준비. 실패하면 원인을 화면에 보여줍니다.
        val web = try {
            buildWebView()
        } catch (t: Throwable) {
            Log.e(TAG, "WebView creation failed", t)
            null
        }
        if (web == null) {
            showProblemScreen(
                title = "게임 화면을 열 수 없습니다",
                detail = "이 기기에서 안드로이드 WebView 를 시작하지 못했습니다.",
                error = lastWebViewError
            )
            return
        }

        webView = web
        try {
            root.addView(
                web,
                LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.MATCH_PARENT
                )
            )
        } catch (t: Throwable) {
            Log.e(TAG, "attaching WebView failed", t)
            showProblemScreen("게임 화면을 표시할 수 없습니다", "WebView 를 화면에 붙이지 못했습니다.", t)
        }
    }

    /** WebView 를 만들고 게임 페이지를 로드합니다. */
    private fun buildWebView(): WebView {
        val web = try {
            WebView(this)
        } catch (t: Throwable) {
            lastWebViewError = t
            throw t
        }

        web.setBackgroundColor(BG)
        web.isVerticalScrollBarEnabled = false
        web.isHorizontalScrollBarEnabled = false
        web.overScrollMode = View.OVER_SCROLL_NEVER

        try {
            val settings: WebSettings = web.settings
            settings.javaScriptEnabled = true          // 게임 로직 실행
            settings.domStorageEnabled = true          // 전적 저장(localStorage)
            @Suppress("DEPRECATION")
            settings.databaseEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            // 새 APK 로 업데이트해도 WebView 가 예전 assets(index.html/game.js/app.js)을
            // 캐시에서 꺼내 보여주지 않도록, 매번 네트워크(여기서는 APK 내부)에서 새로 읽습니다.
            settings.cacheMode = WebSettings.LOAD_NO_CACHE
            settings.loadWithOverviewMode = false
            settings.useWideViewPort = false
            settings.setSupportZoom(false)
            settings.builtInZoomControls = false
            settings.displayZoomControls = false
            settings.textZoom = 100
            // file:///android_asset 폴백 로드에 필요합니다. (targetSdk 30+ 기본값 false)
            try {
                settings.allowFileAccess = true
            } catch (t: Throwable) {
                Log.w(TAG, "allowFileAccess failed", t)
            }
            try {
                @Suppress("DEPRECATION")
                settings.allowFileAccessFromFileURLs = true
                @Suppress("DEPRECATION")
                settings.allowUniversalAccessFromFileURLs = true
            } catch (t: Throwable) {
                Log.w(TAG, "file URL access flags failed", t)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "WebSettings init failed", t)
        }

        // 실행할 때마다 WebView 캐시를 비웁니다. APK 업데이트 후 예전 화면이 그대로 보이는 문제를 막습니다.
        try {
            web.clearCache(true)
        } catch (t: Throwable) {
            Log.w(TAG, "clearCache failed", t)
        }

        try {
            web.webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                    Log.d(
                        TAG,
                        "js: ${consoleMessage.message()} (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})"
                    )
                    return true
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "WebChromeClient failed", t)
        }

        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                val url = request.url?.toString() ?: return null
                if (!url.startsWith(ASSET_ORIGIN)) return null
                val loader = assetLoader ?: return null
                return try {
                    // 에셋 응답에 "캐시하지 말 것" 헤더를 붙여, 업데이트 후에도 항상 새 파일을 씁니다.
                    withNoStore(loader.shouldInterceptRequest(request.url))
                } catch (t: Throwable) {
                    Log.w(TAG, "asset intercept failed: $url", t)
                    null
                }
            }

            override fun onReceivedError(
                view: WebView,
                request: WebResourceRequest,
                error: WebResourceError
            ) {
                if (!request.isForMainFrame) return
                onMainFrameError(view, "code=${error.errorCode} ${error.description}")
            }

            @Suppress("DEPRECATION", "OverridingDeprecatedMember")
            @Deprecated("Deprecated in Java")
            override fun onReceivedError(
                view: WebView,
                errorCode: Int,
                description: String?,
                failingUrl: String?
            ) {
                onMainFrameError(view, "code=$errorCode ${description ?: ""}")
            }
        }

        try {
            if ((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
                WebView.setWebContentsDebuggingEnabled(true)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "webContentsDebugging failed", t)
        }

        return web.also { startLoading(it) }
    }

    /** 최초 로드: WebViewAssetLoader(https) → 실패 시 file:// → 실패 시 오류 화면. */
    private fun startLoading(web: WebView) {
        val url = if (assetLoader != null) PAGE_URL + versionQuery() else FALLBACK_URL
        usedFileFallback = assetLoader == null
        Log.i(TAG, "loading $url")
        try {
            web.loadUrl(url)
        } catch (t: Throwable) {
            Log.e(TAG, "loadUrl failed: $url", t)
            onMainFrameError(web, t.toString())
        }
    }

    /**
     * 페이지 URL 에 앱 버전을 붙입니다(예: ?v=1.0.3).
     * 캐시 키를 버전마다 바꾸고, 화면(app.js)이 자기 버전과 비교해
     * "예전 화면이 남아 있음"을 바로 알아챌 수 있게 합니다.
     */
    private fun versionQuery(): String {
        return try {
            val info = packageManager.getPackageInfo(packageName, 0)
            val name = info.versionName ?: ""
            if (name.isEmpty()) "" else "?v=" + Uri.encode(name)
        } catch (t: Throwable) {
            Log.w(TAG, "version query failed", t)
            ""
        }
    }

    /** 에셋 응답에 캐시 금지 헤더를 더해 돌려줍니다. */
    private fun withNoStore(response: WebResourceResponse?): WebResourceResponse? {
        if (response == null) return null
        return try {
            val headers = HashMap<String, String>()
            response.responseHeaders?.let { headers.putAll(it) }
            headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
            headers["Pragma"] = "no-cache"
            headers["Expires"] = "0"
            WebResourceResponse(
                response.mimeType,
                response.encoding,
                response.statusCode,
                response.reasonPhrase ?: "OK",
                headers,
                response.data
            )
        } catch (t: Throwable) {
            Log.w(TAG, "no-store header failed", t)
            response
        }
    }

    private fun onMainFrameError(web: WebView, reason: String) {
        Log.e(TAG, "main frame error: $reason (fallback=$usedFileFallback)")
        if (!usedFileFallback) {
            usedFileFallback = true
            try {
                web.loadUrl(FALLBACK_URL)
                return
            } catch (t: Throwable) {
                Log.e(TAG, "file:// fallback failed", t)
            }
        }
        showProblemScreen(
            title = "게임 화면을 불러오지 못했습니다",
            detail = "페이지 로드 오류: $reason",
            error = null
        )
    }

    /**
     * 네이티브 오류 화면. 앱이 그냥 꺼지는 대신 무슨 일이 있었는지 보여줍니다.
     * 사용자가 상황을 그대로 알려줄 수 있도록 기기 정보도 함께 표시합니다.
     */
    private fun showProblemScreen(title: String, detail: String, error: Throwable?) {
        val root = content ?: return
        try {
            runOnUiThread {
                try {
                    root.removeAllViews()

                    val scroll = ScrollView(this)
                    val box = LinearLayout(this)
                    box.orientation = LinearLayout.VERTICAL
                    box.setPadding(dp(24), dp(48), dp(24), dp(48))
                    box.setBackgroundColor(BG)

                    box.addView(label(title, 20f, Color.parseColor("#F6F1E3"), true))
                    box.addView(label(detail, 14f, Color.parseColor("#C9D8CF"), false))
                    box.addView(
                        label(
                            "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})\n" +
                                "기기: ${Build.MANUFACTURER} ${Build.MODEL}\n" +
                                "WebView: ${webViewPackageName()}",
                            12f,
                            Color.parseColor("#8FA79A"),
                            false
                        )
                    )
                    if (error != null) {
                        box.addView(
                            label(
                                "${error.javaClass.name}: ${error.message ?: "(메시지 없음)"}",
                                12f,
                                Color.parseColor("#E8A87C"),
                                false
                            )
                        )
                    }
                    box.addView(
                        label(
                            "안드로이드 설정 > 앱 > Android System WebView / Chrome 을 최신 버전으로 업데이트한 뒤 다시 열어 주세요.",
                            13f,
                            Color.parseColor("#C9D8CF"),
                            false
                        )
                    )

                    val retry = Button(this)
                    retry.text = "다시 시도"
                    retry.setOnClickListener {
                        try {
                            root.removeAllViews()
                            val web = webView ?: buildWebView().also {
                                webView = it
                                root.addView(it, LinearLayout.LayoutParams(-1, -1))
                            }
                            if (web.parent == null) {
                                root.addView(web, LinearLayout.LayoutParams(-1, -1))
                            }
                            usedFileFallback = false
                            startLoading(web)
                        } catch (t: Throwable) {
                            Log.e(TAG, "retry failed", t)
                            showProblemScreen("다시 시도에 실패했습니다", "WebView 를 다시 시작하지 못했습니다.", t)
                        }
                    }
                    box.addView(retry)

                    scroll.addView(box)
                    root.addView(scroll, LinearLayout.LayoutParams(-1, -1))
                } catch (t: Throwable) {
                    Log.e(TAG, "problem screen failed", t)
                }
            }
        } catch (t: Throwable) {
            Log.e(TAG, "problem screen dispatch failed", t)
        }
    }

    private fun label(text: String, sizeSp: Float, color: Int, bold: Boolean): TextView {
        return TextView(this).apply {
            this.text = text
            textSize = sizeSp
            setTextColor(color)
            if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
            setPadding(0, 0, 0, dp(12))
        }
    }

    private fun dp(value: Int): Int {
        val density = resources.displayMetrics.density
        return (value * density).toInt()
    }

    private fun webViewPackageName(): String {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val pkg = WebView.getCurrentWebViewPackage()
                if (pkg != null) "${pkg.packageName} ${pkg.versionName}" else "알 수 없음"
            } else {
                "알 수 없음 (API 26 미만)"
            }
        } catch (t: Throwable) {
            "알 수 없음"
        }
    }

    /** 전체 화면(몰입 모드). 실패해도 앱 동작에는 지장이 없습니다. */
    private fun applyImmersiveMode() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                window.setDecorFitsSystemWindows(false)
                window.insetsController?.let { controller: WindowInsetsController ->
                    controller.hide(WindowInsets.Type.systemBars())
                    controller.systemBarsBehavior =
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                }
            } else {
                @Suppress("DEPRECATION")
                window.decorView.systemUiVisibility = (
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        or View.SYSTEM_UI_FLAG_FULLSCREEN
                        or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    )
            }
        } catch (t: Throwable) {
            Log.w(TAG, "immersive mode failed", t)
        }
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveMode()
    }

    /**
     * 뒤로 가기: 열려 있는 게임 모달(규칙/능력/결과)을 먼저 닫고,
     * 닫을 것이 없을 때만 앱을 종료합니다.
     */
    @Suppress("DEPRECATION")
    override fun onBackPressed() {
        val web = webView
        if (web == null) {
            super.onBackPressed()
            return
        }
        try {
            web.evaluateJavascript(BACK_SCRIPT) { value ->
                val handled = value != null && value != "null" && value != "false"
                if (!handled) {
                    try {
                        finish()
                    } catch (t: Throwable) {
                        Log.w(TAG, "finish failed", t)
                    }
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "back handling failed", t)
            try {
                finish()
            } catch (ignored: Throwable) {
            }
        }
    }

    override fun onPause() {
        try {
            webView?.onPause()
        } catch (t: Throwable) {
            Log.w(TAG, "webView.onPause failed", t)
        }
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        try {
            webView?.onResume()
        } catch (t: Throwable) {
            Log.w(TAG, "webView.onResume failed", t)
        }
        applyImmersiveMode()
    }

    override fun onDestroy() {
        val web = webView
        webView = null
        try {
            if (web != null) {
                web.stopLoading()
                web.loadUrl("about:blank")
                (web.parent as? ViewGroup)?.removeView(web)
                web.destroy()
            }
        } catch (t: Throwable) {
            Log.w(TAG, "webView destroy failed", t)
        }
        super.onDestroy()
    }

    private companion object {
        const val TAG = "Poker21"
        const val PAGE_URL = "https://appassets.androidplatform.net/assets/index.html"
        const val FALLBACK_URL = "file:///android_asset/index.html"
        const val ASSET_ORIGIN = "https://appassets.androidplatform.net/"
        val BG: Int = Color.parseColor("#08251A")

        /** window.__poker21HandleBack() 이 true 를 돌려주면 "모달을 닫았다"는 뜻입니다. */
        const val BACK_SCRIPT =
            "(function(){try{return window.__poker21HandleBack?window.__poker21HandleBack():false}catch(e){return false}})()"
    }
}
