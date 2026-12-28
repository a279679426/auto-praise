package com.autopraise.nfcwriter.core

import org.junit.Assert.*
import org.junit.Test

class NfcEngineTest {
    private val url = "https://nfc.example/t/Test?b=2&a=%2F"
    private val info = TagInfo(listOf("NfcA", "Ndef"), "0102", "type2", 137, true)
    private fun reading(content: ContentState = ContentState.EMPTY, records: List<RecordInfo> = emptyList(), tagInfo: TagInfo = info) = TagReading(tagInfo, content, records)
    private fun uri(value: String = url) = reading(ContentState.NONEMPTY, listOf(RecordInfo(1, "55", false, value)))
    private class Port(override val info: TagInfo, private val readings: List<TagReading>) : TagPort {
        var reads = 0; var writes = 0; var failReadAt = -1; var failWrite = false
        override fun readLive(): TagReading {
            reads++
            if (reads == failReadAt) throw Exception("read interrupted")
            return readings[(reads - 1).coerceAtMost(readings.lastIndex)]
        }
        override fun write(message: ByteArray) { writes++; if (failWrite) throw Exception("possibly partial write") }
        override fun close() = Unit
    }
    private class Journal : WriteJournal {
        var intents = 0; var results = mutableListOf<OperationResult>(); var failIntent = false; var failFinish = false
        override fun intent(request: WriteRequest, before: TagReading) { if (failIntent) throw Exception("disk full"); intents++ }
        override fun finish(result: OperationResult) { if (failFinish) throw Exception("disk full"); results.add(result) }
    }
    private fun engine(journal: Journal = Journal(), bytes: Int = 30) = NfcEngine(UriEncoder { ByteArray(bytes) }, journal)
    private fun request(policy: WritePolicy = WritePolicy.EMPTY_ONLY) = WriteRequest(sample = "T001", url = url, policy = policy)

    @Test fun `inspection never writes`() {
        val port = Port(info, listOf(uri()))
        assertEquals(Outcome.READ_OK, engine().inspect(port).outcome)
        assertEquals(0, port.writes)
    }
    @Test fun `failed read is unknown content rather than empty`() {
        val port = Port(info, listOf(reading())).apply { failReadAt = 1 }
        val result = engine().inspect(port)
        assertEquals(Outcome.FAILED, result.outcome)
        assertEquals(ContentState.UNKNOWN, result.reading?.content)
    }
    @Test fun `success requires two separate reads and durable intent`() {
        val port = Port(info, listOf(reading(), uri())); val journal = Journal()
        val result = engine(journal).write(port, request()) { true }
        assertEquals(Outcome.SUCCEEDED, result.outcome)
        assertEquals(2, port.reads); assertEquals(1, port.writes)
        assertEquals(1, journal.intents); assertEquals(Outcome.SUCCEEDED, journal.results.single().outcome)
    }
    @Test fun `existing content rejected by default`() {
        val port = Port(info, listOf(uri()))
        assertEquals("TAG_NONEMPTY", engine().write(port, request()) { true }.code)
        assertEquals(0, port.writes)
    }
    @Test fun `explicit overwrite still requires readback`() {
        val port = Port(info, listOf(uri("https://old.example/"), uri()))
        assertEquals(Outcome.SUCCEEDED, engine().write(port, request(WritePolicy.OVERWRITE)) { true }.outcome)
        assertEquals(2, port.reads)
    }
    @Test fun `unknown content rejected even with overwrite`() {
        val port = Port(info, listOf(reading(ContentState.UNKNOWN)))
        assertEquals("TAG_CONTENT_UNKNOWN", engine().write(port, request(WritePolicy.OVERWRITE)) { true }.code)
        assertEquals(0, port.writes)
    }
    @Test fun `readonly tag rejected`() {
        val readonly = info.copy(writable = false); val port = Port(readonly, listOf(reading(tagInfo = readonly)))
        assertEquals("TAG_READ_ONLY", engine().write(port, request()) { true }.code)
        assertEquals(0, port.writes)
    }
    @Test fun `non ndef rejected without formatting`() {
        val unsupported = info.copy(ndefType = null); val port = Port(unsupported, listOf(reading(tagInfo = unsupported)))
        assertEquals("TAG_NOT_NDEF", engine().write(port, request()) { true }.code)
        assertEquals(0, port.writes)
    }
    @Test fun `serialized size checked not character count`() {
        val port = Port(info, listOf(reading()))
        assertEquals("TAG_CAPACITY", engine(bytes = 138).write(port, request()) { true }.code)
        assertEquals(0, port.writes)
    }
    @Test fun `exact capacity accepted`() {
        val port = Port(info, listOf(reading(), uri()))
        assertEquals(Outcome.SUCCEEDED, engine(bytes = 137).write(port, request()) { true }.outcome)
    }
    @Test fun `failure on first read never writes`() {
        val port = Port(info, listOf(reading())).apply { failReadAt = 1 }
        assertEquals(Outcome.FAILED, engine().write(port, request()) { true }.outcome)
        assertEquals(0, port.writes)
    }
    @Test fun `exception from write may mean partial change`() {
        val port = Port(info, listOf(reading())).apply { failWrite = true }
        assertEquals(Outcome.UNKNOWN_RESULT, engine().write(port, request()) { true }.outcome)
    }
    @Test fun `failed readback cannot mean success or safe retry`() {
        val port = Port(info, listOf(reading(), uri())).apply { failReadAt = 2 }
        assertEquals(Outcome.UNKNOWN_RESULT, engine().write(port, request()) { true }.outcome)
    }
    @Test fun `real mismatch is a known failure`() {
        val port = Port(info, listOf(reading(), uri("https://wrong.example/")))
        assertEquals("VERIFY_MISMATCH", engine().write(port, request()) { true }.code)
    }
    @Test fun `multiple records rejected even when first URL matches`() {
        val after = uri().copy(records = uri().records + RecordInfo(0, "", true, null))
        assertEquals(Outcome.FAILED, engine().write(Port(info, listOf(reading(), after)), request()) { true }.outcome)
    }
    @Test fun `record must be well known URI`() {
        val after = uri().copy(records = listOf(RecordInfo(4, "55", false, url)))
        assertEquals(Outcome.FAILED, engine().write(Port(info, listOf(reading(), after)), request()) { true }.outcome)
    }
    @Test fun `cannot write when intent cannot be committed`() {
        val journal = Journal().apply { failIntent = true }; val port = Port(info, listOf(reading()))
        assertEquals(Outcome.FAILED, engine(journal).write(port, request()) { true }.outcome)
        assertEquals(0, port.writes)
    }
    @Test fun `result persistence failure after write remains unknown`() {
        val journal = Journal().apply { failFinish = true }; val port = Port(info, listOf(reading(), uri()))
        assertEquals(Outcome.UNKNOWN_RESULT, engine(journal).write(port, request()) { true }.outcome)
    }
    @Test fun `pause between intent and physical write is honored`() {
        var checks = 0; val port = Port(info, listOf(reading()))
        assertEquals("SESSION_PAUSED", engine().write(port, request()) { ++checks == 1 }.code)
        assertEquals(0, port.writes)
    }
    @Test fun `pause before intent prevents write`() {
        val port = Port(info, listOf(reading())); val journal = Journal()
        engine(journal).write(port, request()) { false }
        assertEquals(0, port.writes); assertEquals(0, journal.intents)
    }
    @Test fun `signed URL is preserved byte for byte`() { assertEquals(url, TargetUrl.validate(url)) }
    @Test fun `recovery reads the original without another write`() {
        val port = Port(info, listOf(uri())); val journal = Journal()
        assertEquals(Outcome.SUCCEEDED, engine(journal).reconcile(port, request(), "0102").outcome)
        assertEquals(0, port.writes); assertEquals(1, port.reads)
    }
    @Test fun `different card cannot resolve the original result`() {
        val journal = Journal(); val port = Port(info, listOf(uri()))
        assertEquals(Outcome.UNKNOWN_RESULT, engine(journal).reconcile(port, request(), "other").outcome)
        assertTrue(journal.results.isEmpty()); assertEquals(0, port.writes)
    }
    @Test fun `recovery failure retains uncertainty`() {
        val port = Port(info, listOf(uri())).apply { failReadAt = 1 }
        assertEquals(Outcome.UNKNOWN_RESULT, engine().reconcile(port, request(), "0102").outcome)
        assertEquals(0, port.writes)
    }
    @Test fun `invalid URL rejected before NFC use`() {
        for (bad in listOf("http://site.example/", "https://user:pass@site.example/", "https://site.example/#x", "https://localhost/t/a", "https://site.example/ x", "javascript:alert(1)", "")) {
            val port = Port(info, listOf(reading()))
            val result = engine().write(port, request().copy(url = bad)) { true }
            assertEquals(bad, Outcome.FAILED, result.outcome); assertEquals(0, port.reads); assertEquals(0, port.writes)
        }
    }
}
