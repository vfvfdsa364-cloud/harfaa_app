package com.harfaa.app

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.webkit.JavascriptInterface
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

class HarfaaAlert(private val activity: MainActivity) {
    @JavascriptInterface
    fun incoming(title: String?, body: String?) {
        val safeTitle = title?.trim()?.take(80)?.ifBlank { null } ?: "طلب حرفة"
        val safeBody = body?.trim()?.take(160)?.ifBlank { null } ?: "افتح التطبيق للموافقة"
        activity.runOnUiThread { show(safeTitle, safeBody) }
    }

    private fun show(title: String, body: String) {
        val channelId = "harfaa-orders"
        val manager = activity.getSystemService(NotificationManager::class.java) ?: return
        if (Build.VERSION.SDK_INT >= 26) {
            val channel = NotificationChannel(channelId, "طلبات حرفة", NotificationManager.IMPORTANCE_HIGH)
            channel.lockscreenVisibility = android.app.Notification.VISIBILITY_PUBLIC
            channel.enableVibration(true)
            manager.createNotificationChannel(channel)
        }
        val open = Intent(activity, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            data = Uri.parse("https://www.harfaa.com/captain")
        }
        val pending = PendingIntent.getActivity(
            activity,
            7,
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
            .setVibrate(longArrayOf(280, 120, 280, 120, 420))
            .build()
        if (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(activity, android.Manifest.permission.POST_NOTIFICATIONS) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            manager.notify(7041, notification)
        }
    }
}
