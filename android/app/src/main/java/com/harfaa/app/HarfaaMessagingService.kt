package com.harfaa.app

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

object JumpNotifier {
    const val CHANNEL_ID = "harfaa-orders-urgent-v2"
    private const val PREFS_NAME = "harfaa_push"
    private const val KEY_FCM_TOKEN = "fcm_token"

    fun saveToken(context: Context, token: String) {
        val clean = token.trim()
        if (clean.length < 16 || clean.length > 512) return
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FCM_TOKEN, clean)
            .apply()
        MainActivity.deliverPushToken(clean)
    }

    fun readToken(context: Context): String {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_FCM_TOKEN, "")
            .orEmpty()
            .trim()
    }

    fun safeRelativePath(raw: String?): String {
        val trimmed = raw?.trim().orEmpty()
        if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.contains("://")) {
            return trimmed.take(180)
        }
        return "/captain/jobs"
    }

    fun canUseFullScreenIntent(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < 34) return true
        val manager = context.getSystemService(NotificationManager::class.java) ?: return false
        return manager.canUseFullScreenIntent()
    }

    fun canDrawOverlays(context: Context): Boolean {
        return Settings.canDrawOverlays(context)
    }

    fun isBatteryUnrestricted(context: Context): Boolean {
        val pm = context.getSystemService(PowerManager::class.java) ?: return true
        return pm.isIgnoringBatteryOptimizations(context.packageName)
    }

    fun hasNotifications(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < 33) return true
        return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
            PackageManager.PERMISSION_GRANTED
    }

    fun notifyIncoming(
        context: Context,
        title: String?,
        body: String?,
        url: String? = "/captain/jobs",
        forceDirectLaunch: Boolean = false,
    ) {
        val safeTitle = title?.trim()?.take(80)?.ifBlank { null } ?: "⚡ طلب حرفة جديد عاجل"
        val safeBody = body?.trim()?.take(180)?.ifBlank { null } ?: "زبون ينتظرك الآن. افتح التطبيق فوراً للموافقة"
        val safePath = safeRelativePath(url)

        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "طلبات حرفة العاجلة (القفز الفوري)",
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = "إشعار ملء الشاشة لقفز طلبات حرفة الجديدة على هاتف الكابتن حتى عند القفل"
                lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                enableVibration(true)
                vibrationPattern = longArrayOf(0, 500, 200, 500, 200, 800)
                setBypassDnd(true)
                val audioAttributes = AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .build()
                setSound(soundUri, audioAttributes)
            }
            manager.createNotificationChannel(channel)
        }

        val incomingIntent = Intent(context, IncomingOrderActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP or
                Intent.FLAG_ACTIVITY_NO_USER_ACTION
            putExtra(IncomingOrderActivity.EXTRA_TITLE, safeTitle)
            putExtra(IncomingOrderActivity.EXTRA_BODY, safeBody)
            putExtra(IncomingOrderActivity.EXTRA_URL, safePath)
        }
        val incomingPending = PendingIntent.getActivity(
            context,
            IncomingOrderActivity.NOTIFY_ID,
            incomingIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val directMainIntent = Intent(context, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            data = Uri.parse("https://www.harfaa.com$safePath")
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_SINGLE_TOP or
                Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val directMainPending = PendingIntent.getActivity(
            context,
            IncomingOrderActivity.NOTIFY_ID + 1,
            directMainIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle(safeTitle)
            .setContentText(safeBody)
            .setStyle(NotificationCompat.BigTextStyle().bigText(safeBody))
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(incomingPending, true)
            .setContentIntent(directMainPending)
            .setAutoCancel(true)
            .setOngoing(false)
            .setSound(soundUri)
            .setVibrate(longArrayOf(0, 500, 200, 500, 200, 800))
            .addAction(android.R.drawable.ic_menu_send, "⚡ فتح الطلب والموافقة فوراً", directMainPending)
            .build()

        if (hasNotifications(context)) {
            manager.notify(IncomingOrderActivity.NOTIFY_ID, notification)
        }

        // Direct activity launch works immediately when user enabled Overlay ("الظهور فوق التطبيقات")
        // or when explicitly testing jump while app is in foreground.
        if (forceDirectLaunch || canDrawOverlays(context)) {
            runCatching {
                context.startActivity(incomingIntent)
            }
        }
    }
}

class HarfaaMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        super.onNewToken(token)
        JumpNotifier.saveToken(applicationContext, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val data = message.data
        val title = data["title"] ?: message.notification?.title ?: "⚡ طلب حرفة جديد عاجل"
        val body = data["body"] ?: message.notification?.body ?: "زبون ينتظرك الآن. افتح التطبيق فوراً للموافقة"
        val url = data["url"] ?: "/captain/jobs"

        val pm = getSystemService(PowerManager::class.java)
        val cpuWake = runCatching {
            pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "harfaa:fcm-wake")?.apply {
                setReferenceCounted(false)
                acquire(12_000L)
            }
        }.getOrNull()

        try {
            JumpNotifier.notifyIncoming(
                context = applicationContext,
                title = title,
                body = body,
                url = url,
                forceDirectLaunch = false,
            )
        } finally {
            runCatching {
                if (cpuWake?.isHeld == true) cpuWake.release()
            }
        }
    }
}
