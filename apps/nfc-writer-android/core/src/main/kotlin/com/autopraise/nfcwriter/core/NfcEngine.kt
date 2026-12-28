package com.autopraise.nfcwriter.core

import java.net.URI
import java.util.UUID

enum class ContentState { EMPTY, NONEMPTY, UNKNOWN }
enum class WritePolicy { EMPTY_ONLY, OVERWRITE }
enum class Outcome { READ_OK, SUCCEEDED, FAILED, UNKNOWN_RESULT }
data class TagInfo(
    val technologies: List<String>, val uid: String?, val ndefType: String?,
    val capacity: Int?, val writable: Boolean?,
)
data class RecordInfo(val tnf: Int, val type: String, val empty: Boolean, val uri: String?, val preview: String? = null)
data class TagReading(val info: TagInfo, val content: ContentState, val records: List<RecordInfo>)
data class WriteRequest(
    val id: String = UUID.randomUUID().toString(), val sample: String,
    val url: String, val policy: WritePolicy = WritePolicy.EMPTY_ONLY,
)
data class OperationResult(
    val outcome: Outcome, val code: String, val message: String,
    val reading: TagReading? = null, val request: WriteRequest? = null,
    val readbackUrl: String? = null,
)
class NfcProblem(val code: String, override val message: String) : Exception(message)

interface TagPort : AutoCloseable {
    val info: TagInfo
    fun readLive(): TagReading
    fun write(message: ByteArray)
}
fun interface UriEncoder { fun encode(url: String): ByteArray }
interface WriteJournal {
    /** Must durably commit before the first physical write call. */
    fun intent(request: WriteRequest, before: TagReading)
    fun finish(result: OperationResult)
}

object TargetUrl {
    fun validate(value: String): String {
        if (value.isBlank() || value.length > 2048 || value.any { it.isWhitespace() || it.code < 32 || it.code == 127 })
            throw NfcProblem("URL_INVALID", "请输入不含空白或控制字符的完整 HTTPS 网址")
        val uri = try { URI(value) } catch (_: Exception) { throw NfcProblem("URL_INVALID", "网址格式不正确") }
        if (uri.scheme != "https" || uri.host.isNullOrBlank() || uri.rawUserInfo != null || uri.rawFragment != null)
            throw NfcProblem("URL_INVALID", "只允许 HTTPS 网址，不能包含账户信息或片段")
        if (uri.host.equals("localhost", true) || uri.host == "127.0.0.1" || uri.host == "[::1]")
            throw NfcProblem("URL_LOCAL", "不能把手机自身的 localhost 地址写成交付入口")
        return value // Do not reorder queries, decode escapes, or change signed paths.
    }
}

/** Synchronous NFC orchestration, executed only on the controller's I/O executor. */
class NfcEngine(private val encoder: UriEncoder, private val journal: WriteJournal) {
    fun reconcile(port: TagPort, request: WriteRequest, expectedUid: String?): OperationResult {
        return try {
            val reading = port.readLive()
            if (expectedUid != null && reading.info.uid != expectedUid)
                return OperationResult(Outcome.UNKNOWN_RESULT, "RECONCILE_TAG_MISMATCH", "不是上次记录的原卡，请保留不确定状态", reading, request)
            val record = reading.records.singleOrNull()
            val matches = record?.tnf == 1 && record.type == "55" && record.uri == request.url
            val result = OperationResult(if (matches) Outcome.SUCCEEDED else Outcome.FAILED,
                if (matches) "RECONCILED_MATCH" else "RECONCILED_MISMATCH",
                if (matches) "已只读核对原卡，网址一致；未执行再次写入" else "已只读核对原卡，内容与目标不一致；未执行写入",
                reading, request, record?.uri)
            journal.finish(result)
            result
        } catch (_: Exception) {
            OperationResult(Outcome.UNKNOWN_RESULT, "RECONCILE_READ_FAILED", "只读核对失败，仍保留原不确定结果，不允许直接重写", request = request)
        }
    }

    fun inspect(port: TagPort): OperationResult = try {
        OperationResult(Outcome.READ_OK, "READ_OK", "实时读卡完成，未执行写入", port.readLive())
    } catch (e: Exception) {
        OperationResult(Outcome.FAILED, (e as? NfcProblem)?.code ?: "TAG_READ_FAILED", "读取失败；不能将此标签视为空白卡", TagReading(port.info, ContentState.UNKNOWN, emptyList()))
    }

    fun write(port: TagPort, request: WriteRequest, stillAuthorized: () -> Boolean): OperationResult {
        var mayHaveWritten = false
        var before: TagReading? = null
        val result = try {
            val url = TargetUrl.validate(request.url)
            val message = encoder.encode(url)
            before = port.readLive()
            if (before.info.ndefType == null) throw NfcProblem("TAG_NOT_NDEF", "当前标签不支持 NDEF；不会自动格式化")
            if (before.info.writable != true) throw NfcProblem("TAG_READ_ONLY", "标签不可写入")
            val capacity = before.info.capacity ?: throw NfcProblem("TAG_CAPACITY", "无法确定 NDEF 容量")
            if (message.size > capacity) throw NfcProblem("TAG_CAPACITY", "消息 ${message.size} 字节，超过标签容量 $capacity 字节")
            if (before.content == ContentState.UNKNOWN) throw NfcProblem("TAG_CONTENT_UNKNOWN", "无法确认已有内容，停止写入")
            if (request.policy == WritePolicy.EMPTY_ONLY && before.content != ContentState.EMPTY)
                throw NfcProblem("TAG_NONEMPTY", "标签已有内容，默认不覆盖；请移开后另行授权")
            if (!stillAuthorized()) throw NfcProblem("SESSION_PAUSED", "工作台已暂停，本次未写入")
            journal.intent(request, before)
            if (!stillAuthorized()) throw NfcProblem("SESSION_PAUSED", "工作台已暂停，本次未写入")
            mayHaveWritten = true // A write call can throw after changing the tag.
            port.write(message)
            val after = port.readLive() // Never use discovery-time cached NDEF data.
            val uri = after.records.singleOrNull()?.uri
            if (after.records.size != 1 || after.records[0].tnf != 1 || after.records[0].type != "55" || uri != url)
                OperationResult(Outcome.FAILED, "VERIFY_MISMATCH", "已实时读回，但记录结构或网址不一致", after, request, uri)
            else OperationResult(Outcome.SUCCEEDED, "VERIFIED", "已写入并实时读回验证一致", after, request, uri)
        } catch (e: Exception) {
            OperationResult(
                if (mayHaveWritten) Outcome.UNKNOWN_RESULT else Outcome.FAILED,
                if (mayHaveWritten) "WRITE_UNCERTAIN" else (e as? NfcProblem)?.code ?: "TAG_READ_FAILED",
                if (mayHaveWritten) "可能已经写入，但未取得可靠读回结果。请保留原卡，只读核对，不要直接重写。"
                else (e as? NfcProblem)?.message ?: "读前检查或本地记录失败，本次未执行写入",
                before, request,
            )
        }
        return try {
            journal.finish(result)
            result
        } catch (_: Exception) {
            if (mayHaveWritten) result.copy(outcome = Outcome.UNKNOWN_RESULT, code = "JOURNAL_FAILED", message = "结果保存失败；请保留原卡并只读核对")
            else result.copy(outcome = Outcome.FAILED, code = "JOURNAL_FAILED", message = "本地记录不可用，未写入")
        }
    }
}
