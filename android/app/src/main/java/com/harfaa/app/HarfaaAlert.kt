package com.harfaa.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.webkit.JavascriptInterface
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

class HarfaaAlert(private val activity: MainActivity) {
    @JavascriptInterface
    fun incoming(title: String?, body: String?) {
        val safeTitle = title?.trim()?.take(80)?.ifBlank { null } ?: "⚡ طلب حرفة جديد عاجل"
        val safeBody = body?.trim()?.take(160)?.ifBlank { null } ?: "زبون ينتظرك الآن. افتح التطبيق فوراً للموافقة"
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            show(safeTitle, safeBody)
        }
    }

    @JavascriptInterface
    fun exitApp() {
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            activity.exitAppDirectly()
        }
    }

    private fun show(title: String, body: String) {
        val channelId = "harfaa-orders-urgent"
        val manager = activity.getSystemService(NotificationManager::class.java) ?: return
        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(channelId, "طلبات حرفة العاجلة", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "إشعار ملء الشاشة لطلبات الكابتن العاجلة أثناء استخدام التطبيقات الأخرى"
                lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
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
        val open = Intent(activity, MainActivity::class.java).apply {
            action = Intent.ACTION_VIEW
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            data = Uri.parse("https://www.harfaa.com/captain")
        }
        val pending = PendingIntent.getActivity(
            activity,
            7041,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(activity, channelId)
            .setSmallIcon(android.R.drawable.stat_sys_warning)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setFullScreenIntent(pending, true)
            .setContentIntent(pending)
            .setAutoCancel(true)
            .setSound(soundUri)
            .setVibrate(longArrayOf(0, 500, 200, 500, 200, 800))
            .addAction(android.R.drawable.ic_menu_send, "⚡ فتح الطلب والموافقة فوراً", pending)
            .build()
        if (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(activity, android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            manager.notify(7041, notification)
        }
    }
}
