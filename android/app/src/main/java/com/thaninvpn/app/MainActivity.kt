package com.thaninvpn.app

import android.app.Activity
import android.os.Bundle
import android.util.Log
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.Locale
import java.util.concurrent.Executors

class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var assetLoader: WebViewAssetLoader
    private val apiExecutor = Executors.newFixedThreadPool(2)

    inner class NativeInfo {

        @android.webkit.JavascriptInterface
        fun getPlatform(): String = "android"

        @android.webkit.JavascriptInterface
        fun getAppVersion(): String = "0.1.0"

        @android.webkit.JavascriptInterface
        fun request(
            method: String,
            path: String,
            body: String,
            callbackId: String
        ) {
            if (!callbackId.matches(Regex("^[A-Za-z0-9_-]{1,64}$"))) {
                return
            }

            apiExecutor.execute {
                val envelope = try {
                    performApiRequest(method, path, body)
                } catch (_: Exception) {
                    makeEnvelope(
                        502,
                        """{"success":false,"error":"NATIVE_API_ERROR"}"""
                    )
                }

                if (::webView.isInitialized) {
                    webView.post {
                        if (!isFinishing && !isDestroyed) {
                            val idArg = JSONObject.quote(callbackId)
                            val dataArg = JSONObject.quote(envelope)

                            webView.evaluateJavascript(
                                "window.__thaninNativeResolve?.($idArg, $dataArg);",
                                null
                            )
                        }
                    }
                }
            }
        }
    }

    private fun makeEnvelope(status: Int, body: String): String {
        return JSONObject()
            .put("status", status)
            .put("body", body)
            .toString()
    }

    private fun performApiRequest(
        methodInput: String,
        path: String,
        body: String
    ): String {
        val method = methodInput.uppercase(Locale.US)

        val allowed = when (method) {
            "GET" -> path in setOf(
                "/api/vpngate/servers",
                "/api/vpn/profiles",
                "/api/vpn/status",
                "/api/metrics"
            )

            "POST" -> path in setOf(
                "/api/vpngate/import",
                "/api/vpn/profiles",
                "/api/vpn/connect",
                "/api/vpn/disconnect"
            )

            "DELETE" -> Regex(
                "^/api/vpn/profiles/[0-9a-fA-F-]{36}$"
            ).matches(path)

            else -> false
        }

        if (!allowed || path.contains("?") || path.contains("#")) {
            return makeEnvelope(
                403,
                """{"success":false,"error":"NATIVE_ROUTE_BLOCKED"}"""
            )
        }

        val bodyBytes = body.toByteArray(Charsets.UTF_8)

        if (bodyBytes.size > 16384) {
            return makeEnvelope(
                413,
                """{"success":false,"error":"REQUEST_TOO_LARGE"}"""
            )
        }

        if ((method == "GET" || method == "DELETE") && bodyBytes.isNotEmpty()) {
            return makeEnvelope(
                400,
                """{"success":false,"error":"UNEXPECTED_BODY"}"""
            )
        }

        val connection = URL(
            "http://127.0.0.1:3002$path"
        ).openConnection() as HttpURLConnection

        try {
            connection.requestMethod = method
            connection.connectTimeout = 5000
            connection.readTimeout = 20000
            connection.instanceFollowRedirects = false
            connection.doInput = true

            connection.setRequestProperty("Accept", "application/json")

            if (method == "POST") {
                connection.doOutput = true
                connection.setRequestProperty(
                    "Content-Type",
                    "application/json; charset=utf-8"
                )
                connection.outputStream.use { output ->
                    output.write(bodyBytes)
                }
            }

            val status = connection.responseCode
            val stream = if (status >= 400) {
                connection.errorStream
            } else {
                connection.inputStream
            }

            val responseBody = if (stream == null) {
                ""
            } else {
                stream.use { input ->
                    val output = ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    var total = 0

                    while (true) {
                        val count = input.read(buffer)
                        if (count < 0) break

                        total += count
                        if (total > 1048576) {
                            throw IllegalStateException(
                                "Response exceeds limit"
                            )
                        }

                        output.write(buffer, 0, count)
                    }

                    output.toString(Charsets.UTF_8.name())
                }
            }

            return makeEnvelope(status, responseBody)
        } finally {
            connection.disconnect()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler(
                "/assets/",
                WebViewAssetLoader.AssetsPathHandler(this)
            )
            .build()

        webView = WebView(this)

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode =
                android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        }

        webView.webViewClient = object : WebViewClientCompat() {

            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): android.webkit.WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url

                return !(
                    uri.scheme == "https" &&
                    uri.host == "appassets.androidplatform.net"
                )
            }

            override fun onPageFinished(
                view: WebView,
                url: String
            ) {
                super.onPageFinished(view, url)
                Log.i("ThaninVPN-Web", "PAGE_FINISHED: $url")
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(
                consoleMessage: ConsoleMessage
            ): Boolean {
                Log.d(
                    "ThaninVPN-Web",
                    "${consoleMessage.message()} " +
                    "line=${consoleMessage.lineNumber()} " +
                    "source=${consoleMessage.sourceId()}"
                )
                return true
            }
        }

        webView.addJavascriptInterface(NativeInfo(), "ThaninNative")

        setContentView(webView)

        webView.loadUrl(
            "https://appassets.androidplatform.net/assets/www/index.html"
        )
    }

    override fun onDestroy() {
        apiExecutor.shutdownNow()

        if (::webView.isInitialized) {
            webView.removeJavascriptInterface("ThaninNative")
            webView.destroy()
        }

        super.onDestroy()
    }
}
