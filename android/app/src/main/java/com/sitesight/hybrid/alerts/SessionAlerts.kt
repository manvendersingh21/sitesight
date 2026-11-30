package com.sitesight.hybrid.alerts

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
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.sitesight.hybrid.data.ClientFlowStore
import com.sitesight.hybrid.model.CallMode
import com.sitesight.hybrid.model.CallStatus
import com.sitesight.hybrid.model.ContractorCalendar
import com.sitesight.hybrid.model.FlowRoles
import com.sitesight.hybrid.model.InboxItem
import com.sitesight.hybrid.model.InboxKinds
import com.sitesight.hybrid.model.LiveCallItem
import com.sitesight.hybrid.ui.MainActivity
import com.sitesight.hybrid.voice.CallTones
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.launch
import java.time.Duration
import java.time.Instant

data class AlertSession(
    val isContractor: Boolean,
    val contractorId: String?,
    val email: String,
)

object SessionAlerts {
    const val CHANNEL_REQUESTS = "sitesight_requests"
    const val CHANNEL_MESSAGES = "sitesight_messages"
    const val CHANNEL_CALLS = "sitesight_calls"
    const val EXTRA_THREAD_ID = "sitesight_thread_id"
    const val EXTRA_INBOX_ID = "sitesight_inbox_id"
    const val EXTRA_CALL_ID = "sitesight_call_id"
    private const val PREFS = "sitesight_alerts"
    private const val KEY_NOTIFIED = "notified_ids"
    private val NOTIFY_WINDOW: Duration = Duration.ofMinutes(30)
    private val RING_WINDOW: Duration = Duration.ofSeconds(60)

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var job: Job? = null
    private var session: AlertSession? = null
    private var ringingCallId: String? = null

    @Volatile
    var appVisible: Boolean = false

    private val _inbox = MutableStateFlow<List<InboxItem>>(emptyList())
    val inbox: StateFlow<List<InboxItem>> = _inbox.asStateFlow()

    private val _incomingCall = MutableStateFlow<LiveCallItem?>(null)
    val incomingCall: StateFlow<LiveCallItem?> = _incomingCall.asStateFlow()

    private val _errors = MutableStateFlow<String?>(null)
    val errors: StateFlow<String?> = _errors.asStateFlow()

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        val ringtone = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        val calls = NotificationChannel(CHANNEL_CALLS, "Incoming calls", NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(
                ringtone,
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build(),
            )
            enableVibration(true)
        }
        val requests = NotificationChannel(CHANNEL_REQUESTS, "Requests", NotificationManager.IMPORTANCE_HIGH)
        val messages = NotificationChannel(CHANNEL_MESSAGES, "Messages", NotificationManager.IMPORTANCE_DEFAULT)
        manager.createNotificationChannels(listOf(calls, requests, messages))
    }

    fun start(context: Context, store: ClientFlowStore, next: AlertSession) {
        if (session == next && job?.isActive == true) return
        stop(context)
        session = next
        val appContext = context.applicationContext
        ensureChannels(appContext)
        val contractorId = next.contractorId.takeIf { next.isContractor }
        val email = next.email.takeUnless { next.isContractor }
        val myRole = if (next.isContractor) FlowRoles.CONTRACTOR else FlowRoles.CUSTOMER
        job = scope.launch {
            launch {
                store.observeInbox(contractorId, email)
                    .catch { err -> _errors.value = "Live alerts stopped: ${err.message}" }
                    .collect { items ->
                        val mine = items.filter { it.recipientRole == myRole }.sortedByDescending { it.createdAt }
                        _inbox.value = mine
                        mine.filter { !it.read && isRecent(it.createdAt, NOTIFY_WINDOW) }
                            .forEach { item -> notifyOnce(appContext, item) }
                    }
            }
            launch {
                store.observeCalls(contractorId, email)
                    .catch { err -> _errors.value = "Live calls stopped: ${err.message}" }
                    .collect { calls ->
                        val ringing = calls
                            .filter { it.mode == CallMode.DIRECT && CallStatus.isRinging(it.status) && it.callerRole != myRole }
                            .filter { isRecent(it.createdAt, RING_WINDOW) }
                            .maxByOrNull { it.createdAt }
                        _incomingCall.value = ringing
                        updateRinging(appContext, ringing)
                    }
            }
        }
    }

    fun stop(context: Context) {
        job?.cancel()
        job = null
        session = null
        _inbox.value = emptyList()
        _incomingCall.value = null
        updateRinging(context.applicationContext, null)
    }

    fun silenceRinging(context: Context) {
        CallTones.stopRingtone()
        ringingCallId?.let { NotificationManagerCompat.from(context).cancel(it.hashCode()) }
    }

    private fun isRecent(createdAt: String, window: Duration): Boolean {
        val at = ContractorCalendar.parseInstant(createdAt) ?: return false
        return Duration.between(at, Instant.now()) < window
    }

    private fun canNotify(context: Context): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun openIntent(context: Context, requestCode: Int, extras: Map<String, String?>): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            extras.forEach { (key, value) -> if (value != null) putExtra(key, value) }
        }
        return PendingIntent.getActivity(
            context,
            requestCode,
            intent,
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
        )
    }

    private fun alreadyNotified(context: Context, id: String): Boolean {
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val seen = prefs.getString(KEY_NOTIFIED, "").orEmpty().split('|').filter { it.isNotBlank() }
        if (id in seen) return true
        prefs.edit().putString(KEY_NOTIFIED, (seen + id).takeLast(200).joinToString("|")).apply()
        return false
    }

    private fun notifyOnce(context: Context, item: InboxItem) {
        if (!canNotify(context) || alreadyNotified(context, item.id)) return
        val channel = if (item.kind == InboxKinds.MESSAGE) CHANNEL_MESSAGES else CHANNEL_REQUESTS
        val notification = NotificationCompat.Builder(context, channel)
            .setSmallIcon(if (item.kind == InboxKinds.MESSAGE) android.R.drawable.sym_action_chat else android.R.drawable.ic_dialog_info)
            .setContentTitle(item.title.ifBlank { "SiteSight" })
            .setContentText(item.body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(item.body))
            .setPriority(if (channel == CHANNEL_REQUESTS) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
            .setAutoCancel(true)
            .setContentIntent(
                openIntent(
                    context,
                    item.id.hashCode(),
                    mapOf(EXTRA_INBOX_ID to item.id, EXTRA_THREAD_ID to item.threadId, EXTRA_CALL_ID to item.callId),
                ),
            )
            .build()
        runCatching { NotificationManagerCompat.from(context).notify(item.id.hashCode(), notification) }
    }

    private fun updateRinging(context: Context, call: LiveCallItem?) {
        val previous = ringingCallId
        if (call?.id == previous) return
        if (previous != null) {
            CallTones.stopRingtone()
            runCatching { NotificationManagerCompat.from(context).cancel(previous.hashCode()) }
        }
        ringingCallId = call?.id
        if (call == null) return
        if (appVisible) CallTones.startRingtone(context)
        if (!canNotify(context)) return
        val caller = if (call.callerRole == FlowRoles.CONTRACTOR) call.contractorName else call.callerName
        val notification = NotificationCompat.Builder(context, CHANNEL_CALLS)
            .setSmallIcon(android.R.drawable.sym_call_incoming)
            .setContentTitle("Incoming call")
            .setContentText("$caller is calling you on SiteSight")
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setSilent(appVisible)
            .setOngoing(true)
            .setAutoCancel(true)
            .setTimeoutAfter(RING_WINDOW.toMillis())
            .setContentIntent(openIntent(context, call.id.hashCode(), mapOf(EXTRA_CALL_ID to call.id, EXTRA_THREAD_ID to call.threadId)))
            .build()
        if (!appVisible) notification.flags = notification.flags or Notification.FLAG_INSISTENT
        runCatching { NotificationManagerCompat.from(context).notify(call.id.hashCode(), notification) }
    }
}
