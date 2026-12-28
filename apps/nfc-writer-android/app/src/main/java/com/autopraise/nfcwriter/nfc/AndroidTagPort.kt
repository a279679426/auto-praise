package com.autopraise.nfcwriter.nfc

import android.nfc.NdefMessage
import android.nfc.NdefRecord
import android.nfc.Tag
import android.nfc.TagLostException
import android.nfc.tech.Ndef
import com.autopraise.nfcwriter.core.*

class AndroidTagPort(tag: Tag) : TagPort {
    private val ndef = Ndef.get(tag)
    override val info = TagInfo(
        tag.techList.toList(), tag.id?.joinToString("") { "%02X".format(it) },
        ndef?.type, ndef?.maxSize, ndef?.isWritable,
    )
    private fun connected(): Ndef {
        val tech = ndef ?: throw NfcProblem("TAG_NOT_NDEF", "当前标签没有 NDEF 能力，不会尝试格式化")
        if (!tech.isConnected) tech.connect()
        return tech
    }
    override fun readLive(): TagReading {
        val message = connected().ndefMessage
        val records = message?.records?.map { record ->
            val empty = record.tnf == NdefRecord.TNF_EMPTY && record.type.isEmpty() && record.payload.isEmpty() && record.id.isEmpty()
            val isUri = record.tnf == NdefRecord.TNF_WELL_KNOWN && record.type.contentEquals(NdefRecord.RTD_URI)
            RecordInfo(record.tnf.toInt(), record.type.joinToString("") { "%02X".format(it) }, empty,
                if (isUri) record.toUri()?.toString() else null, textPreview(record))
        } ?: emptyList()
        return TagReading(info, if (records.all { it.empty }) ContentState.EMPTY else ContentState.NONEMPTY, records)
    }
    override fun write(message: ByteArray) = connected().writeNdefMessage(NdefMessage(message))
    override fun close() { ndef?.close() }

    private fun textPreview(record: NdefRecord): String? {
        if (record.tnf != NdefRecord.TNF_WELL_KNOWN || !record.type.contentEquals(NdefRecord.RTD_TEXT)) return null
        val payload = record.payload
        if (payload.isEmpty()) return "无效文本记录"
        val status = payload[0].toInt() and 0xff
        val offset = 1 + (status and 0x3f)
        if (offset > payload.size) return "无效文本记录"
        return try { String(payload, offset, payload.size - offset, if (status and 0x80 == 0) Charsets.UTF_8 else Charsets.UTF_16).take(256) }
        catch (_: Exception) { "文本无法解析" }
    }
}

object AndroidUriEncoder : UriEncoder {
    override fun encode(url: String): ByteArray = NdefMessage(arrayOf(NdefRecord.createUri(url))).toByteArray()
}
