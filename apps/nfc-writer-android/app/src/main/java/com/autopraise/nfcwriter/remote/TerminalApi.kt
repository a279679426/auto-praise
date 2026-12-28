package com.autopraise.nfcwriter.remote

import com.autopraise.nfcwriter.PrivacyConsent
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI

class TerminalApi(private val address: String, private val privacy: PrivacyConsent, private val credential: () -> String?, private val received: (JSONObject, Long) -> Unit = { _, _ -> }) {
    init { validateAddress(address) }
    fun request(path: String, body: JSONObject? = null, authenticated: Boolean = true): JSONObject {
        privacy.requireAccepted()
        val started = android.os.SystemClock.elapsedRealtime()
        require(path.matches(Regex("[A-Za-z0-9_/-]+")))
        val connection = URI(address.trimEnd('/') + "/api/nfc-terminal/" + path).toURL().openConnection() as HttpURLConnection
        val registration = privacy.register { connection.disconnect() }
        try {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.setRequestProperty("Cache-Control", "no-store")
            connection.connectTimeout = 10000; connection.readTimeout = 10000
            connection.requestMethod = if (body == null) "GET" else "POST"
            if (authenticated) connection.setRequestProperty("Authorization", "Bearer " + requireNotNull(credential()) { "终端未配对" })
            if (body != null) {
                val bytes = body.toString().toByteArray(Charsets.UTF_8)
                connection.setRequestProperty("Content-Type", "application/json")
                connection.doOutput = true; connection.setFixedLengthStreamingMode(bytes.size)
                privacy.requireAccepted()
                connection.outputStream.use { privacy.requireAccepted(); it.write(bytes) }
            }
            privacy.requireAccepted()
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val data = stream?.use { input ->
                val buffer = java.io.ByteArrayOutputStream(); val chunk = ByteArray(4096)
                while (true) { val size = input.read(chunk); if (size < 0) break; require(buffer.size() + size <= 2 * 1024 * 1024) { "服务响应过大" }; buffer.write(chunk, 0, size) }
                String(buffer.toByteArray(), Charsets.UTF_8)
            } ?: "{}"
            val result = runCatching { JSONObject(data) }.getOrElse { throw RemoteProblem(status, "RESPONSE_INVALID", "服务响应异常") }
            if (status !in 200..299) throw RemoteProblem(status, result.optString("code", "HTTP_ERROR"), result.optString("message", "请求失败"))
            received(result, android.os.SystemClock.elapsedRealtime() - started)
            return result
        } finally { registration.close(); connection.disconnect() }
    }
    companion object {
        fun validateAddress(value: String) {
            val uri = URI(value)
            require(uri.scheme == "https" && !uri.host.isNullOrBlank() && uri.rawUserInfo == null && uri.rawQuery == null && uri.rawFragment == null && uri.rawPath.orEmpty() in listOf("", "/")) { "请输入 HTTPS 服务地址" }
        }
    }
}
class RemoteProblem(val status: Int, val code: String, override val message: String) : Exception(message)
