package com.autopraise.nfcwriter

import android.nfc.NdefMessage
import android.nfc.NdefRecord
import androidx.room.Room
import com.autopraise.nfcwriter.core.*
import com.autopraise.nfcwriter.data.*
import com.autopraise.nfcwriter.nfc.AndroidUriEncoder
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.util.UUID
import org.json.JSONArray

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class AndroidNdefAndJournalTest {
    @Test fun sharedServerFixturesMatchAndroidEncoding() {
        val input = requireNotNull(javaClass.classLoader?.getResourceAsStream("ndef-uri-cases.json"))
        val cases = input.bufferedReader(Charsets.UTF_8).use { JSONArray(it.readText()) }
        for (index in 0 until cases.length()) {
            val item = cases.getJSONObject(index)
            assertEquals(item.getString("url"), item.getInt("messageSizeBytes"), AndroidUriEncoder.encode(item.getString("url")).size)
        }
    }
    @Test fun uriUsesStandardRecordAndPreservesQuery() {
        val url = "https://nfc.example/t/A?b=2&a=%2F"
        val message = NdefMessage(AndroidUriEncoder.encode(url))
        assertEquals(1, message.records.size)
        assertEquals(NdefRecord.TNF_WELL_KNOWN, message.records[0].tnf)
        assertArrayEquals(NdefRecord.RTD_URI, message.records[0].type)
        assertEquals(url, message.records[0].toUri().toString())
    }
    @Test fun unicodeSizeUsesUtf8RatherThanCharacters() {
        val chinese = AndroidUriEncoder.encode("https://nfc.example/中文")
        val ascii = AndroidUriEncoder.encode("https://nfc.example/ab")
        assertTrue(chinese.size > ascii.size)
    }
    @Test fun writeIntentSurvivesDatabaseReopen() {
        val context = RuntimeEnvironment.getApplication()
        val name = "journal-${UUID.randomUUID()}.db"
        val request = WriteRequest(sample = "T001", url = "https://nfc.example/t/a")
        val reading = TagReading(TagInfo(listOf("NfcA", "Ndef"), "01", "type2", 137, true), ContentState.EMPTY, emptyList())
        val first = Room.databaseBuilder(context, WriterDatabase::class.java, name).allowMainThreadQueries().build()
        LocalJournal(first.operations()).intent(request, reading)
        first.close()
        val second = Room.databaseBuilder(context, WriterDatabase::class.java, name).allowMainThreadQueries().build()
        try {
            assertEquals(1, second.operations().unresolvedCount())
            assertEquals("WRITING", second.operations().find(request.id)?.outcome)
            LocalJournal(second.operations()).finish(OperationResult(Outcome.UNKNOWN_RESULT, "WRITE_UNCERTAIN", "test", reading, request))
            assertEquals(1, second.operations().unresolvedCount())
            LocalJournal(second.operations()).finish(OperationResult(Outcome.SUCCEEDED, "RECONCILED_MATCH", "test", reading, request, request.url))
            assertEquals(0, second.operations().unresolvedCount())
            assertTrue(second.operations().find(request.id)!!.evidenceJson.contains("before"))
        } finally { second.close(); context.deleteDatabase(name) }
    }
}
