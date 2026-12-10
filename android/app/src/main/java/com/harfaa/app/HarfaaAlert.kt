package com.harfaa.app

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.webkit.JavascriptInterface
import org.json.JSONObject

class HarfaaAlert(private val activity: MainActivity) {
    @JavascriptInterface
    fun incoming(title: String?, body: String?) {
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            JumpNotifier.notifyIncoming(
                context = activity,
                title = title,
                body = body,
                url = "/captain/jobs",
                forceDirectLaunch = false,
            )
        }
    }

    @JavascriptInterface
    fun testJump(title: String?, body: String?) {
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            JumpNotifier.notifyIncoming(
                context = activity,
                title = title,
                body = body,
                url = "/captain/jobs",
                forceDirectLaunch = true,
            )
        }
    }

    @JavascriptInterface
    fun getJumpStatus(): String {
        val trusted = activity.isTrustedPageSnapshot()
        if (!trusted) return "{}"
        val obj = JSONObject()
        obj.put("notifications", JumpNotifier.hasNotifications(activity))
        obj.put("fullScreen", JumpNotifier.canUseFullScreenIntent(activity))
        obj.put("overlay", JumpNotifier.canDrawOverlays(activity))
        obj.put("batteryUnrestricted", JumpNotifier.isBatteryUnrestricted(activity))
        obj.put("hasNativeToken", JumpNotifier.readToken(activity).isNotEmpty())
        return obj.toString()
    }

    @JavascriptInterface
    fun getPushToken(): String {
        if (!activity.isTrustedPageSnapshot()) return ""
        return JumpNotifier.readToken(activity)
    }

    @JavascriptInterface
    fun requestNotificationPermission() {
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            activity.requestPushPermission()
        }
    }

    @JavascriptInterface
    fun openFullScreenSettings() {
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            val intent = if (Build.VERSION.SDK_INT >= 34) {
                Intent(
                    Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                    Uri.parse("package:${activity.packageName}"),
                )
            } else {
                Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                    putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
                }
            }
            runCatching { activity.startActivity(intent) }
        }
    }

    @JavascriptInterface
    fun openOverlaySettings() {
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:${activity.packageName}"),
            )
            runCatching { activity.startActivity(intent) }
        }
    }

    @JavascriptInterface
    fun requestBatteryExemption() {
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            val intent = Intent(
                Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                Uri.parse("package:${activity.packageName}"),
            )
            val launched = runCatching { activity.startActivity(intent) }.isSuccess
            if (!launched) {
                runCatching {
                    activity.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
                }
            }
        }
    }

    @JavascriptInterface
    fun exitApp() {
        activity.runOnUiThread {
            if (!activity.isTrustedPage()) return@runOnUiThread
            activity.exitAppDirectly()
        }
    }
}
