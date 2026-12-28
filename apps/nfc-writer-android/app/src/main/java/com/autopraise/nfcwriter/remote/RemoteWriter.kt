package com.autopraise.nfcwriter.remote

import com.autopraise.nfcwriter.core.*
import com.autopraise.nfcwriter.data.LocalJournal
import com.autopraise.nfcwriter.nfc.AndroidUriEncoder
import org.json.JSONObject

/** No physical call is made until a matching permit and durable intent exist. */
class RemoteWriter(private val session: RemoteSession, private val journal: LocalJournal) {
    fun write(port: TagPort, sample: String, allowed: () -> Boolean): OperationResult {
        val attempt = requireNotNull(session.active())
        check(!attempt.writingIntent && attempt.result == null) { "原任务需要核对" }
        val task = JSONObject(attempt.assignment).getJSONObject("task")
        val request = WriteRequest(attempt.id, sample, task.getString("targetUrl"), WritePolicy.valueOf(task.getString("writePolicy")))
        var permit: JSONObject? = null
        var deadline = 0L
        var written = false
        val remoteJournal = object : WriteJournal {
            override fun intent(request: WriteRequest, before: TagReading) {
                val ob = session.observation(before, sample)
                session.append(attempt.id, "tag_detected", JSONObject().put("observation", ob))
                val precheck = session.append(attempt.id, "precheck_passed", JSONObject().put("observation", ob).put("messageSizeBytes", AndroidUriEncoder.encode(request.url).size))
                val authorization = session.authorize(attempt.id, ob, AndroidUriEncoder.encode(request.url).size, precheck.eventId)
                permit = authorization.first; deadline = authorization.second
                if (!allowed() || android.os.SystemClock.elapsedRealtime() >= deadline) throw NfcProblem("SESSION_PAUSED", "许可已过期或工作台已暂停")
                session.transaction {
                    journal.intent(request, before)
                    session.save(requireNotNull(session.active()).copy(writingIntent = true))
                    session.append(attempt.id, "writing", JSONObject().put("permitId", permit!!.getString("permitId")))
                }
            }
            override fun finish(result: OperationResult) {
                val local = requireNotNull(session.active())
                val evidence = JSONObject().put("outcome", result.outcome.name).put("code", result.code).put("message", result.message)
                val payload: JSONObject
                val type: String
                when {
                    result.outcome == Outcome.SUCCEEDED -> {
                        type = "verified"; payload = JSONObject().put("permitId", permit!!.getString("permitId")).put("readbackUrl", result.readbackUrl)
                            .put("recordsTotal", 1).put("uriRecordCount", 1).put("liveRead", true).put("observedAt", session.timestamp())
                    }
                    local.permit != null && !local.writingIntent -> {
                        type = "write_aborted_before_start"; payload = JSONObject().put("permitId", JSONObject(local.permit).getString("permitId")).put("intentPersisted", false)
                    }
                    local.writingIntent || result.outcome == Outcome.UNKNOWN_RESULT -> {
                        // Mismatch stays conservative until an independent read is submitted.
                        type = "uncertain"; payload = JSONObject().put("code", result.code).put("message", result.message)
                    }
                    else -> { type = "failed"; payload = JSONObject().put("code", result.code).put("message", result.message).put("writeMayHaveOccurred", false) }
                }
                session.transaction {
                    journal.finish(if (type == "uncertain") result.copy(outcome = Outcome.UNKNOWN_RESULT) else result)
                    session.append(attempt.id, type, payload)
                    session.save(requireNotNull(session.active()).copy(result = evidence.toString()))
                }
            }
        }
        val guardedPort = object : TagPort {
            override val info get() = port.info
            override fun readLive(): TagReading {
                if (written) session.append(attempt.id, "verifying", JSONObject().put("permitId", permit!!.getString("permitId")))
                return port.readLive()
            }
            override fun write(message: ByteArray) {
                check(allowed() && android.os.SystemClock.elapsedRealtime() < deadline) { "写入许可已失效" }
                written = true; port.write(message)
            }
            override fun close() = port.close()
        }
        return NfcEngine(AndroidUriEncoder, remoteJournal).write(guardedPort, request) {
            allowed() && (permit == null || android.os.SystemClock.elapsedRealtime() < deadline)
        }
    }
}
