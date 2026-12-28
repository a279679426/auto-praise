package com.autopraise.nfcwriter.remote

import okhttp3.*
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import kotlin.random.Random

class TerminalNotices(private val address: String, private val token: () -> String, private val changed: () -> Unit) {
    private val client = OkHttpClient.Builder().pingInterval(15, TimeUnit.SECONDS).build()
    private val timer = Executors.newSingleThreadScheduledExecutor()
    @Volatile private var closed = false
    private var socket: WebSocket? = null
    private var backoff = 1L
    @Synchronized fun connect() {
        if (closed) return
        val request = Request.Builder().url(address.trimEnd('/').replaceFirst("https://", "wss://") + "/ws/nfc/terminal").header("Authorization", "Bearer " + token()).build()
        socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) { backoff = 1; webSocket.send("{\"protocolVersion\":\"1.0\"}") }
            override fun onMessage(webSocket: WebSocket, text: String) {
                if (text.length > 4096) { webSocket.close(1009, "Message too large"); return }
                runCatching { JSONObject(text) }.getOrNull()?.let { if (it.optString("protocolVersion") == "1.0" && it.optString("eventType") in listOf("task.available", "task.changed", "terminal.revoked", "sync.required")) changed() }
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { retry() }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { if (code != 4001) retry() else changed() }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(code, "") }
        })
    }
    @Synchronized private fun retry() { if (!closed) { val delay = backoff; backoff = (backoff * 2).coerceAtMost(30); timer.schedule({ connect() }, delay * 1000 + Random.nextLong(250), TimeUnit.MILLISECONDS) } }
    @Synchronized fun close() {
        if (closed) return
        closed = true
        socket?.cancel()
        timer.shutdownNow()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }
}
