package com.harfaa.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.Intent
import android.content.pm.PackageManager
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.GeolocationPermissions
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.IntegrityTokenRequest
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONObject
import java.lang.ref.WeakReference

class MainActivity : AppCompatActivity() {
    companion object {
        @Volatile
        private var activeInstance: WeakReference<MainActivity>? = null

        fun deliverPushToken(token: String) {
            val activity = activeInstance?.get() ?: return
            activity.runOnUiThread {
                activity.injectNativeToken(token)
            }
        }
    }

    private lateinit var web: WebView
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var wentBackgroundAt: Long = 0L
    @Volatile
    private var trustedPageSnapshot: Boolean = false

    private val askPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (this::web.isInitialized && isTrustedPage()) {
            web.evaluateJavascript("window.dispatchEvent(new Event('harfaa:native-token'));", null)
        }
    }

    private val pickFile = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val uri = result.data?.data
        fileCallback?.onReceiveValue(if (uri != null) arrayOf(uri) else null)
        fileCallback = null
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        activeInstance = WeakReference(this)
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                android.view.WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                android.view.WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
            )
        }
        enableEdgeToEdge()
        if (!isOnline()) Toast.makeText(this, R.string.offline, Toast.LENGTH_LONG).show()

        WebView.setWebContentsDebuggingEnabled(false)
        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true
        web.settings.setGeolocationEnabled(true)
        web.settings.mediaPlaybackRequiresUserGesture = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.settings.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        web.settings.cacheMode = WebSettings.LOAD_NO_CACHE
        if (Build.VERSION.SDK_INT >= 26) web.settings.safeBrowsingEnabled = true

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url ?: return true
                if (isAppHost(url)) return false
                val scheme = url.scheme?.lowercase() ?: return true
                val allowedExternal = scheme == "https" || scheme == "tel" || scheme == "mailto" || scheme == "geo" || scheme == "waze"
                if (!allowedExternal) return true
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, url))
                } catch (_: Exception) {
                    Toast.makeText(this@MainActivity, "تعذر فتح الرابط", Toast.LENGTH_SHORT).show()
                }
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                val parsed = url?.let { runCatching { Uri.parse(it) }.getOrNull() }
                trustedPageSnapshot = parsed != null && isAppHost(parsed)
                view?.clearHistory()
                if (trustedPageSnapshot) {
                    val cached = JumpNotifier.readToken(this@MainActivity)
                    if (cached.isNotEmpty()) injectNativeToken(cached)
                    refreshFcmToken()
                }
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onGeolocationPermissionsShowPrompt(origin: String?, callback: GeolocationPermissions.Callback?) {
                val parsed = origin?.let { runCatching { Uri.parse(it) }.getOrNull() }
                val allowedHost = parsed != null && isAppHost(parsed)
                val granted = hasLocation()
                callback?.invoke(origin, allowedHost && granted, false)
            }

            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?,
            ): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = filePathCallback
                val intent = fileChooserParams?.createIntent() ?: Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = "image/*"
                }
                return try {
                    pickFile.launch(intent)
                    true
                } catch (_: Exception) {
                    fileCallback = null
                    false
                }
            }
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                exitAppDirectly()
            }
        })

        ViewCompat.setOnApplyWindowInsetsListener(web) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
            insets
        }
        setContentView(web)
        web.addJavascriptInterface(HarfaaAlert(this), "HarfaaAlert")
        explainThenAsk()
        refreshFcmToken()
        if (isOnline()) web.clearCache(false)
        web.loadUrl(startUrl(intent?.data))
    }

    override fun onDestroy() {
        if (activeInstance?.get() === this) {
            activeInstance = null
        }
        super.onDestroy()
    }

    override fun onStop() {
        super.onStop()
        wentBackgroundAt = System.currentTimeMillis()
    }

    override fun onRestart() {
        super.onRestart()
        if (!this::web.isInitialized) return
        web.clearHistory()
        if (!isOnline()) return
        web.settings.cacheMode = WebSettings.LOAD_NO_CACHE
        web.clearCache(false)
        if (isTrustedPage()) {
            web.evaluateJavascript(
                "window.dispatchEvent(new Event('harfaa:app-resume'));window.dispatchEvent(new Event('harfaa:native-token'));",
                null,
            )
        } else if (wentBackgroundAt > 0L) {
            web.loadUrl(startUrl(null))
        }
    }

    internal fun exitAppDirectly() {
        if (this::web.isInitialized) web.clearHistory()
        if (Build.VERSION.SDK_INT >= 21) finishAndRemoveTask()
        else finish()
    }

    internal fun requestPushPermission() {
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            askPermissions.launch(arrayOf(Manifest.permission.POST_NOTIFICATIONS))
        } else {
            val intent = Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, packageName)
            }
            runCatching { startActivity(intent) }
        }
    }

    private fun refreshFcmToken() {
        runCatching {
            FirebaseMessaging.getInstance().token.addOnSuccessListener { token ->
                if (!token.isNullOrBlank()) {
                    JumpNotifier.saveToken(applicationContext, token)
                }
            }
        }
    }

    internal fun injectNativeToken(token: String) {
        if (!this::web.isInitialized || !isTrustedPage()) return
        val quoted = JSONObject.quote(token)
        web.evaluateJavascript(
            "window.__harfaaAndroidToken=$quoted;window.dispatchEvent(new Event('harfaa:native-token'));",
            null,
        )
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        val target = intent?.data
        if (isOnline() && this::web.isInitialized) {
            web.settings.cacheMode = WebSettings.LOAD_NO_CACHE
            web.clearCache(false)
        }
        if (target != null && isAppHost(target)) {
            web.loadUrl(target.toString())
        } else if (target == null && this::web.isInitialized) {
            web.loadUrl("https://www.harfaa.com/captain")
        }
    }

    private fun startUrl(data: Uri?): String {
        if (data != null && isAppHost(data)) return data.toString()
        return "https://www.harfaa.com/"
    }

    internal fun isTrustedPageSnapshot(): Boolean = trustedPageSnapshot

    internal fun isTrustedPage(): Boolean {
        if (!this::web.isInitialized) return false
        val current = web.url?.let { runCatching { Uri.parse(it) }.getOrNull() } ?: return false
        val ok = isAppHost(current)
        trustedPageSnapshot = ok
        return ok
    }

    private fun isAppHost(url: Uri): Boolean {
        if (url.scheme?.lowercase() != "https") return false
        if (!url.userInfo.isNullOrEmpty()) return false
        val host = url.host?.lowercase() ?: return false
        return host == "www.harfaa.com" || host == "harfaa.com"
    }

    private fun isOnline(): Boolean {
        val cm = getSystemService(ConnectivityManager::class.java) ?: return true
        val net = cm.activeNetwork ?: return false
        val caps = cm.getNetworkCapabilities(net) ?: return false
        return caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
    }

    private fun hasLocation(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    private fun explainThenAsk() {
        val needed = mutableListOf<String>()
        if (!hasLocation()) {
            needed += Manifest.permission.ACCESS_FINE_LOCATION
            needed += Manifest.permission.ACCESS_COARSE_LOCATION
        }
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            needed += Manifest.permission.POST_NOTIFICATIONS
        }
        if (needed.isEmpty()) return
        AlertDialog.Builder(this)
            .setTitle(R.string.perm_title)
            .setMessage(R.string.perm_body)
            .setNegativeButton(R.string.perm_later, null)
            .setPositiveButton(R.string.perm_allow) { _, _ ->
                askPermissions.launch(needed.toTypedArray())
            }
            .show()
    }

    fun requestIntegrity(nonce: String) {
        if (nonce.length < 16) return
        val manager = IntegrityManagerFactory.create(applicationContext)
        val request = IntegrityTokenRequest.builder().setNonce(nonce).build()
        manager.requestIntegrityToken(request)
            .addOnSuccessListener { }
            .addOnFailureListener { }
    }
}
