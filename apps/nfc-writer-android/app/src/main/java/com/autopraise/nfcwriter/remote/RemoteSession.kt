package com.autopraise.nfcwriter.remote

import android.os.Build
import com.autopraise.nfcwriter.BuildConfig
import com.autopraise.nfcwriter.PrivacyConsent
import com.autopraise.nfcwriter.data.WriterDatabase
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.time.Instant

/** Called only by the serial I/O executor. All retry identities are committed before transmission. */
class RemoteSession(private val vault: TerminalVault, private val database: WriterDatabase, private val privacy: PrivacyConsent) {
    private val dao = database.remote()
    private fun uuid() = UUID.randomUUID().toString()
    private var serverMillis = 0L
    private var sampledAt = 0L
    private var roundTrip = 0L
    var assignmentStatus: String? = null
        private set
    private fun api(state: JSONObject) = TerminalApi(state.getString("address"), privacy, { state.optString("token").takeIf { it.isNotBlank() } }) { response, duration ->
        if (response.has("serverTime")) { val current = android.os.SystemClock.elapsedRealtime()
            val estimate = if (serverMillis > 0) serverMillis + current - sampledAt else 0L
            serverMillis = maxOf(estimate, Instant.parse(response.getString("serverTime")).toEpochMilli()); sampledAt = current; roundTrip = duration }
    }
    fun timestamp(): String { check(serverMillis > 0) { "请先连接服务" }; return Instant.ofEpochMilli(serverMillis + android.os.SystemClock.elapsedRealtime() - sampledAt).toString() }
    fun terminalId(): String = vault.read().getJSONObject("binding").getJSONObject("terminal").getString("id")
    fun active(): RemoteAttempt? = if (!configured()) null else dao.unresolved().singleOrNull { it.terminalId == terminalId() }
    fun save(attempt: RemoteAttempt) = dao.update(attempt)
    fun transaction(run: () -> Unit) = database.runInTransaction(run)
    fun pending(): Int = active()?.let { dao.pending(it.id).size } ?: 0
    fun pairingCode(): String = vault.read().optJSONObject("pairing")?.optString("pairCode") ?: ""
    fun address(): String = vault.read().optString("address", "https://localhost:19443")
    fun credential(): String = vault.read().getString("token")

    fun configured(): Boolean = vault.read().has("binding")
    fun resetInvalidBinding() {
        val state = vault.read()
        check(state.has("binding")) { "请先配对" }
        try {
            api(state).request("sync")
        } catch (e: RemoteProblem) {
            if (e.status != 401 || state.has("rotation")) throw e
            vault.save(JSONObject())
            return
        }
        error("当前连接仍然有效")
    }
    fun startPairing(address: String, supported: Boolean): JSONObject {
        privacy.requireAccepted()
        TerminalApi.validateAddress(address)
        val state = vault.read()
        require(!state.has("binding")) { "终端已配对" }
        require(!state.has("address") || state.getString("address") == address) { "请先处理已有配对会话" }
        state.put("address", address)
        if (!state.has("pairRequest")) state.put("pairRequest", JSONObject().put("requestId", uuid()).put("deviceInfo", JSONObject()
            .put("manufacturer", Build.MANUFACTURER).put("model", Build.MODEL).put("osVersion", Build.DISPLAY)
            .put("sdkInt", Build.VERSION.SDK_INT).put("appVersion", BuildConfig.VERSION_NAME).put("nfcSupported", supported)))
        vault.save(state)
        val session = try { api(state).request("pairing-sessions", state.getJSONObject("pairRequest"), false) }
        catch (e: RemoteProblem) {
            if (e.code != "PAIRING_EXPIRED") throw e
            // A completion response may have been lost. Probe the persisted candidate
            // before creating another identity; never discard it on a network failure.
            val candidate = state.optJSONObject("pairComplete")?.optString("terminalToken")
            if (!candidate.isNullOrBlank()) {
                val probe = JSONObject(state.toString()).put("token", candidate)
                try {
                    val bound = api(probe).request("sync")
                    state.put("token", candidate).put("binding", bound)
                    state.remove("pairing"); state.remove("pairComplete"); state.remove("pairRequest"); vault.save(state)
                    return JSONObject().put("pairCode", "")
                } catch (problem: RemoteProblem) { if (problem.status != 401) throw problem }
            }
            state.remove("pairing"); state.remove("pairComplete"); state.remove("pairRequest"); vault.save(state)
            return startPairing(address, supported)
        }
        state.put("pairing", session)
        if (state.optJSONObject("pairComplete")?.optString("sessionId") != session.getString("sessionId"))
            state.put("pairComplete", JSONObject().put("requestId", uuid()).put("sessionId", session.getString("sessionId"))
            .put("sessionSecret", session.getString("sessionSecret")).put("terminalToken", TerminalVault.newToken()))
        vault.save(state)
        return JSONObject().put("pairCode", session.getString("pairCode")).put("expiresAt", session.getString("expiresAt"))
    }
    fun completePairing(): JSONObject {
        val state = vault.read(); val body = state.getJSONObject("pairComplete")
        val binding = api(state).request("pairing-sessions/complete", body, false)
        state.put("token", body.getString("terminalToken")).put("binding", binding)
        state.remove("pairing"); state.remove("pairComplete"); state.remove("pairRequest"); vault.save(state)
        return binding.getJSONObject("terminal")
    }
    fun rotate(): JSONObject {
        val state = vault.read()
        if (!state.has("rotation")) { state.put("rotation", JSONObject().put("requestId", uuid()).put("newTerminalToken", TerminalVault.newToken())); vault.save(state) }
        val body = state.getJSONObject("rotation"); val binding = api(state).request("credentials/rotate", body)
        state.put("token", body.getString("newTerminalToken")).put("binding", binding); state.remove("rotation"); vault.save(state)
        return binding
    }
    fun sync(): JSONObject {
        val response = api(vault.read()).request("sync")
        val assignment = response.optJSONObject("assignment")
        assignmentStatus = assignment?.getJSONObject("task")?.getString("status")
        if (assignment != null && dao.find(assignment.getString("attemptId")) == null) {
            val task = assignment.getJSONObject("task")
            dao.insert(RemoteAttempt(assignment.getString("attemptId"), terminalId(), assignment.toString(),
                writingIntent = task.getBoolean("writeAuthorized"), result = if (task.getString("status") == "ASSIGNED") null else "NEEDS_RECONCILIATION"))
        }
        return response
    }
    fun recover(): JSONObject {
        val response = sync()
        var local = active() ?: return response
        val task = response.optJSONObject("assignment")?.optJSONObject("task")
        if (local.result == null && (local.writingIntent || local.permit != null || task?.optBoolean("writeAuthorized") == true)) {
            transaction {
                append(local.id, "uncertain", JSONObject().put("code", "PROCESS_INTERRUPTED").put("message", "进程中断，需只读核对"))
                save(requireNotNull(active()).copy(result = JSONObject().put("outcome", "UNKNOWN_RESULT").put("code", "PROCESS_INTERRUPTED").toString()))
            }
        }
        flush(local.id)
        local = active() ?: return sync()
        if (response.isNull("assignment")) {
            val old = JSONObject(local.assignment).optJSONObject("lastAckEvent")
            if (old != null) {
                val ack = api(vault.read()).request("attempts/${local.id}/events", JSONObject().put("events", JSONArray().put(old)))
                if (!ack.getJSONObject("task").getBoolean("slotHeld")) save(local.copy(reconciled = true))
            }
        }
        return sync()
    }
    fun waitForTag() {
        val local = requireNotNull(active())
        check(!local.writingIntent && local.permit == null && local.result == null) { "原任务需要核对" }
        if (local.sequence == 0) { append(local.id, "received", JSONObject()); append(local.id, "waiting_tag", JSONObject()) }
        flush(local.id)
        val status = sync().getJSONObject("assignment").getJSONObject("task").getString("status")
        check(status == "WAITING_TAG") { "任务已停止或需要核对" }
    }
    fun removed() {
        val local = active() ?: return
        if (local.removed) return
        transaction { append(local.id, "tag_removed", JSONObject().put("removalConfirmed", true)); save(requireNotNull(active()).copy(removed = true)) }
    }
    fun claim(cardSessionId: String? = null): JSONObject? {
        require(active() == null) { "请先同步并处理原任务" }
        val state = vault.read()
        val key = if (cardSessionId == null) "claim" else "cardClaim"
        if (!state.has(key) || (cardSessionId != null && state.optString("cardClaimSession") != cardSessionId)) {
            state.put(key, JSONObject().put("requestId", uuid()).put("foreground", true).put("nfcEnabled", true).put("phase", "IDLE"))
            if (cardSessionId != null) state.put("cardClaimSession", cardSessionId)
            vault.save(state)
        }
        val path = if (cardSessionId == null) "tasks/claim" else "cards/$cardSessionId/claim"
        val response = api(state).request(path, state.getJSONObject(key))
        val assignment = response.optJSONObject("assignment")
        if (assignment != null && dao.find(assignment.getString("attemptId")) == null) {
            dao.insert(RemoteAttempt(assignment.getString("attemptId"), state.getJSONObject("binding").getJSONObject("terminal").getString("id"), assignment.toString()))
        }
        state.remove(key)
        if (cardSessionId != null) state.remove("cardClaimSession")
        vault.save(state)
        return assignment
    }
    fun heartbeat(enabled: Boolean, foreground: Boolean, sessionEnabled: Boolean, phase: String): JSONObject {
        val state = vault.read(); val attempt = active()
        val body = JSONObject().put("requestId", uuid()).put("phase", phase).put("nfcEnabled", enabled).put("foreground", foreground)
            .put("sessionEnabled", sessionEnabled).put("activeAttemptId", attempt?.id ?: JSONObject.NULL)
            .put("lastAcceptedSequence", attempt?.let { JSONObject(it.assignment).optJSONObject("lastAckEvent")?.optInt("sequence") } ?: 0)
        return api(state).request("heartbeat", body)
    }
    fun append(attemptId: String, type: String, payload: JSONObject): OutboxEvent {
        lateinit var event: OutboxEvent
        database.runInTransaction {
            val attempt = requireNotNull(dao.find(attemptId)); val assignment = JSONObject(attempt.assignment)
            val eventId = uuid(); val sequence = attempt.sequence + 1
            val envelope = JSONObject().put("protocolVersion", "1.0").put("eventId", eventId).put("terminalId", attempt.terminalId)
                .put("taskId", assignment.getJSONObject("task").getString("id")).put("attemptId", attempt.id).put("sequence", sequence)
                .put("occurredAt", timestamp()).put("fencingToken", assignment.getInt("fencingToken")).put("eventType", type).put("payload", payload)
            event = OutboxEvent(eventId, attempt.id, sequence, envelope.toString())
            dao.enqueue(event); dao.update(attempt.copy(sequence = sequence))
        }
        return event
    }
    fun authorize(attemptId: String, observation: JSONObject, size: Int, precheckId: String): Pair<JSONObject, Long> {
        flush(attemptId)
        val state = vault.read()
        val snapshot = sync().getJSONObject("assignment").getJSONObject("task")
        val attempt = requireNotNull(dao.find(attemptId))
        val assignment = JSONObject(attempt.assignment)
        val key = "permitRequest:" + attemptId
        if (!state.has(key)) { state.put(key, JSONObject().put("requestId", uuid()).put("taskVersion", snapshot.getInt("version"))
            .put("fencingToken", assignment.getInt("fencingToken")).put("observation", observation).put("messageSizeBytes", size).put("precheckEventId", precheckId)); vault.save(state) }
        val permit = api(state).request("attempts/$attemptId/authorize-write", state.getJSONObject(key))
        dao.update(requireNotNull(dao.find(attemptId)).copy(permit = permit.toString()))
        val remaining = Instant.parse(permit.getString("startBefore")).toEpochMilli() - Instant.parse(timestamp()).toEpochMilli() - roundTrip - 250
        return permit to (android.os.SystemClock.elapsedRealtime() + remaining.coerceAtLeast(0))
    }
    fun observation(reading: com.autopraise.nfcwriter.core.TagReading, sample: String): JSONObject = JSONObject()
        .put("sampleLabel", reading.info.uid ?: sample).put("techList", JSONArray(reading.info.technologies)).put("uid", reading.info.uid ?: JSONObject.NULL)
        .put("ndefType", reading.info.ndefType ?: JSONObject.NULL).put("maxSizeBytes", reading.info.capacity ?: JSONObject.NULL)
        .put("writable", reading.info.writable ?: JSONObject.NULL).put("readOutcome", "OK").put("existingContent", reading.content.name).put("recordCount", reading.records.size)
    fun detection(reading: com.autopraise.nfcwriter.core.TagReading, sample: String) {
        api(vault.read()).request("detections", detectionPayload(reading, sample, uuid(), timestamp()).put("purpose", "RECOVERY"))
    }
    fun queueDetection(reading: com.autopraise.nfcwriter.core.TagReading, sample: String, liveRead: Boolean = true) {
        val id = uuid()
        val observed = runCatching { timestamp() }.getOrElse { Instant.now().toString() }
        val payload = detectionPayload(reading, sample, id, observed, liveRead).put("purpose", "DETECTION")
        dao.enqueueDetection(PendingDetection(id, terminalId(), payload.toString()))
    }
    fun openCard(sessionId: String, reading: com.autopraise.nfcwriter.core.TagReading, liveRead: Boolean): JSONObject {
        val report = detectionPayload(reading, "未读取到编号", uuid(), timestamp(), liveRead).put("purpose", "DETECTION")
        return cardPresence("open", sessionId, report)
    }
    fun cardPresence(action: String, sessionId: String, report: JSONObject? = null): JSONObject {
        val input = JSONObject().put("action", action).put("sessionId", sessionId)
        if (report != null) input.put("report", report)
        return api(vault.read()).request("cards/presence", input)
    }
    private fun detectionPayload(reading: com.autopraise.nfcwriter.core.TagReading, sample: String, id: String, observedAt: String, liveRead: Boolean = true): JSONObject {
        val url = reading.records.singleOrNull()?.uri?.takeIf { it.startsWith("https://") && it.length <= 2048 && it.none(Char::isWhitespace) }
        val observation = observation(reading, sample)
        if (!liveRead) observation.put("readOutcome", if (reading.info.ndefType == null) "NOT_NDEF" else "FAILED")
        return JSONObject().put("requestId", id).put("observedAt", observedAt).put("observation", observation)
            .put("readbackUrl", url ?: JSONObject.NULL).put("liveRead", liveRead).put("recordsTotal", reading.records.size)
            .put("uriRecordCount", reading.records.count { it.tnf == 1 && it.type == "55" })
    }
    fun flushDetections() {
        val client = api(vault.read())
        dao.pendingDetections(terminalId()).forEach { pending ->
            client.request("detections", JSONObject(pending.payload))
            dao.acknowledgeDetection(pending.requestId)
        }
    }
    fun flush(attemptId: String): JSONObject? {
        val state = vault.read(); val pending = dao.pending(attemptId)
        if (pending.isEmpty()) return null
        val response = api(state).request("attempts/$attemptId/events", JSONObject().put("events", JSONArray(pending.map { JSONObject(it.envelope) })))
        val ids = response.getJSONArray("acceptedEventIds"); val accepted = (0 until ids.length()).map { ids.getString(it) }
        require(accepted.toSet() == pending.map { it.eventId }.toSet()) { "事件确认不完整" }
        require(response.getInt("lastAcceptedSequence") >= pending.last().sequence) { "事件确认序号无效" }
        val task = response.getJSONObject("task")
        database.runInTransaction {
            dao.acknowledge(accepted)
            val attempt = requireNotNull(dao.find(attemptId))
            val assignment = JSONObject(attempt.assignment).put("lastAckEvent", JSONObject(pending.last().envelope))
            dao.update(attempt.copy(assignment = assignment.toString(), reconciled = !task.getBoolean("slotHeld")))
        }
        return response
    }
}
