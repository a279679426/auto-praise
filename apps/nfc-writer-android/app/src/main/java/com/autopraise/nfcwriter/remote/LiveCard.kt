package com.autopraise.nfcwriter.remote

import android.nfc.TagLostException
import com.autopraise.nfcwriter.core.OperationResult
import com.autopraise.nfcwriter.core.Outcome
import com.autopraise.nfcwriter.core.TagPort
import java.util.UUID

internal class LiveCard(private val remote: RemoteSession, private val writer: RemoteWriter) {
    data class Completion(val writeResult: OperationResult? = null, val removed: Boolean = false)

    fun open(result: OperationResult): String? {
        val reading = result.reading?.takeIf { !it.info.uid.isNullOrBlank() } ?: return null
        val session = UUID.randomUUID().toString()
        val live = result.outcome == Outcome.READ_OK
        return try {
            if (remote.openCard(session, reading, live).optBoolean("connected")) session else null
        } catch (error: Exception) {
            if (error !is RemoteProblem || error.status !in 400..499) {
                remote.queueDetection(reading, requireNotNull(reading.info.uid), live)
                throw error
            }
            if (error.status == 401) throw error
            null
        }
    }

    fun close(session: String?) {
        if (session != null) remote.cardPresence("close", session)
    }

    fun awaitEdit(
        port: TagPort,
        session: String,
        allowed: () -> Boolean,
        onWrite: () -> Unit,
    ): Completion {
        val uid = requireNotNull(port.info.uid)
        while (allowed()) {
            Thread.sleep(850)
            if (!allowed()) break
            try { port.readLive() } catch (_: TagLostException) { return Completion(removed = true) }
            val presence = remote.cardPresence("renew", session)
            if (!presence.optBoolean("connected")) break
            if (!presence.optBoolean("pending")) continue
            onWrite()
            remote.heartbeat(true, true, true, "IDLE")
            if (remote.claim(session) == null) break
            remote.waitForTag()
            return Completion(writer.write(port, uid, allowed))
        }
        return Completion()
    }
}
