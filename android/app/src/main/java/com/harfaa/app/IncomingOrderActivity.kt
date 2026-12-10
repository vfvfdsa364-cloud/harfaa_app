package com.harfaa.app

import android.app.KeyguardManager
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.media.AudioAttributes
import android.media.Ringtone
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.enableEdgeToEdge
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class IncomingOrderActivity : AppCompatActivity() {
    companion object {
        const val EXTRA_TITLE = "harfaa_order_title"
        const val EXTRA_BODY = "harfaa_order_body"
        const val EXTRA_URL = "harfaa_order_url"
        const val NOTIFY_ID = 7041
    }

    private var ringtone: Ringtone? = null
    private var vibrator: Vibrator? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private val autoDismissHandler = Handler(Looper.getMainLooper())
    private val autoDismissRunnable = Runnable {
        stopAlertEffects()
        finish()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableLockScreenPresentation()
        enableEdgeToEdge()

        val title = intent?.getStringExtra(EXTRA_TITLE)?.trim()?.take(80)?.ifBlank { null }
            ?: "⚡ طلب حرفة جديد عاجل"
        val body = intent?.getStringExtra(EXTRA_BODY)?.trim()?.take(180)?.ifBlank { null }
            ?: "زبون ينتظرك الآن. افتح التطبيق فوراً للموافقة"
        val targetPath = JumpNotifier.safeRelativePath(intent?.getStringExtra(EXTRA_URL))

        setContentView(buildJumpLayout(title, body, targetPath))
        startAlertEffects()
        autoDismissHandler.postDelayed(autoDismissRunnable, 45_000L)
    }

    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        if (intent == null) return
        setIntent(intent)
        val title = intent.getStringExtra(EXTRA_TITLE)?.trim()?.take(80)?.ifBlank { null }
            ?: "⚡ طلب حرفة جديد عاجل"
        val body = intent.getStringExtra(EXTRA_BODY)?.trim()?.take(180)?.ifBlank { null }
            ?: "زبون ينتظرك الآن. افتح التطبيق فوراً للموافقة"
        val targetPath = JumpNotifier.safeRelativePath(intent.getStringExtra(EXTRA_URL))
        setContentView(buildJumpLayout(title, body, targetPath))
        autoDismissHandler.removeCallbacks(autoDismissRunnable)
        autoDismissHandler.postDelayed(autoDismissRunnable, 45_000L)
    }

    override fun onDestroy() {
        autoDismissHandler.removeCallbacks(autoDismissRunnable)
        stopAlertEffects()
        super.onDestroy()
    }

    private fun enableLockScreenPresentation() {
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or
                    WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        runCatching {
            val pm = getSystemService(PowerManager::class.java)
            @Suppress("DEPRECATION")
            val wl = pm?.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "harfaa:incoming-order-jump"
            )
            wl?.setReferenceCounted(false)
            wl?.acquire(30_000L)
            wakeLock = wl
        }
    }

    private fun buildJumpLayout(title: String, body: String, targetPath: String): View {
        val density = resources.displayMetrics.density
        fun dp(v: Int): Int = (v * density).toInt()

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setBackgroundColor(Color.parseColor("#0D1D33"))
            setPadding(dp(22), dp(36), dp(22), dp(36))
        }

        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            view.setPadding(
                dp(22) + bars.left,
                dp(36) + bars.top,
                dp(22) + bars.right,
                dp(36) + bars.bottom,
            )
            insets
        }

        val badge = TextView(this).apply {
            text = "⚡ نداء حرفة الفوري · طلب جديد"
            setTextColor(Color.parseColor("#10233D"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 14f)
            setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(18), dp(8), dp(18), dp(8))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#F0C014"))
                cornerRadius = dp(999).toFloat()
            }
        }
        root.addView(badge, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(24) })

        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(dp(24), dp(28), dp(24), dp(28))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#162E4E"))
                cornerRadius = dp(24).toFloat()
                setStroke(dp(2), Color.parseColor("#F0C014"))
            }
        }

        val titleView = TextView(this).apply {
            text = title
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
        }
        card.addView(titleView, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(12) })

        val bodyView = TextView(this).apply {
            text = body
            setTextColor(Color.parseColor("#D6E2F0"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f)
            gravity = Gravity.CENTER
            setLineSpacing(dp(4).toFloat(), 1.15f)
        }
        card.addView(bodyView, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(28) })

        val acceptButton = Button(this).apply {
            text = "⚡ فتح الطلب والموافقة فوراً"
            isAllCaps = false
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(20), dp(18), dp(20), dp(18))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#146C36"))
                cornerRadius = dp(18).toFloat()
            }
            setOnClickListener { openOrderNow(targetPath) }
        }
        card.addView(acceptButton, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { bottomMargin = dp(14) })

        val dismissButton = Button(this).apply {
            text = "إغلاق التنبيه"
            isAllCaps = false
            setTextColor(Color.parseColor("#C7D5E6"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 15f)
            setTypeface(typeface, Typeface.BOLD)
            setPadding(dp(16), dp(14), dp(16), dp(14))
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#213D63"))
                cornerRadius = dp(16).toFloat()
            }
            setOnClickListener {
                cancelUrgentNotification()
                stopAlertEffects()
                finish()
            }
        }
        card.addView(dismissButton, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ))

        root.addView(card, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ))

        val footer = TextView(this).apply {
            text = "حرفة · نظام القفز الفوري للكابتن"
            setTextColor(Color.parseColor("#90A9C6"))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f)
            gravity = Gravity.CENTER
        }
        root.addView(footer, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { topMargin = dp(20) })

        return root
    }

    private fun openOrderNow(targetPath: String) {
        cancelUrgentNotification()
        stopAlertEffects()
        val launchMain = {
            val open = Intent(this, MainActivity::class.java).apply {
                action = Intent.ACTION_VIEW
                data = Uri.parse("https://www.harfaa.com$targetPath")
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            startActivity(open)
            finish()
        }
        val km = getSystemService(KeyguardManager::class.java)
        if (Build.VERSION.SDK_INT >= 26 && km != null && km.isKeyguardLocked) {
            km.requestDismissKeyguard(this, object : KeyguardManager.KeyguardDismissCallback() {
                override fun onDismissSucceeded() {
                    launchMain()
                }

                override fun onDismissCancelled() {
                    launchMain()
                }

                override fun onDismissError() {
                    launchMain()
                }
            })
        } else {
            launchMain()
        }
    }

    private fun cancelUrgentNotification() {
        runCatching {
            getSystemService(NotificationManager::class.java)?.cancel(NOTIFY_ID)
        }
    }

    private fun startAlertEffects() {
        runCatching {
            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val tone = RingtoneManager.getRingtone(applicationContext, soundUri)
            if (Build.VERSION.SDK_INT >= 21) {
                tone?.audioAttributes = AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .build()
            }
            if (Build.VERSION.SDK_INT >= 28) {
                tone?.isLooping = true
            }
            tone?.play()
            ringtone = tone
        }

        runCatching {
            val vib = if (Build.VERSION.SDK_INT >= 31) {
                getSystemService(VibratorManager::class.java)?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
            val pattern = longArrayOf(0, 500, 200, 500, 200, 700, 400)
            if (Build.VERSION.SDK_INT >= 26) {
                vib?.vibrate(VibrationEffect.createWaveform(pattern, 0))
            } else {
                @Suppress("DEPRECATION")
                vib?.vibrate(pattern, 0)
            }
            vibrator = vib
        }
    }

    private fun stopAlertEffects() {
        runCatching { ringtone?.stop() }
        ringtone = null
        runCatching { vibrator?.cancel() }
        vibrator = null
        runCatching {
            if (wakeLock?.isHeld == true) wakeLock?.release()
        }
        wakeLock = null
    }
}
