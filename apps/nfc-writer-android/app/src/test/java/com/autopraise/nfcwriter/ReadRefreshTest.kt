package com.autopraise.nfcwriter

import android.nfc.Tag
import androidx.lifecycle.ViewModelStore
import com.autopraise.nfcwriter.core.*
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.shadow.api.Shadow
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class ReadRefreshTest {
    @Test fun refreshPreservesVisibleResultAndDoesNotDuplicateHistory() {
        val app = RuntimeEnvironment.getApplication()
        assertTrue(PrivacyConsent.from(app).grant())
        app.deleteDatabase("nfc-writer.db")
        val count = AtomicInteger()
        val secondRead = CountDownLatch(1)
        val releaseRead = CountDownLatch(1)
        val finished = java.util.concurrent.LinkedBlockingQueue<Boolean>()
        val model = WriterViewModel(app) {
            object : TagPort {
                override val info = TagInfo(listOf("NfcA", "Ndef"), "01", "type2", 137, true)
                override fun readLive(): TagReading {
                    if (count.incrementAndGet() == 2) { secondRead.countDown(); check(releaseRead.await(10, TimeUnit.SECONDS)) }
                    return TagReading(info, ContentState.EMPTY, emptyList())
                }
                override fun write(message: ByteArray) { error("Only read is allowed") }
                override fun close() = Unit
            }
        }
        val store = ViewModelStore().apply { put("writer", model) }
        try {
            model.resumed(); model.status(true, true); model.startRead()
            val tag = Shadow.newInstanceOf(Tag::class.java)
            val waitForRemoval: (Tag, () -> Unit) -> Boolean = { _, callback -> callback(); finished.add(true); true }
            model.discovered(tag, waitForRemoval)
            assertEquals(true, finished.poll(10, TimeUnit.SECONDS))
            assertEquals(Outcome.READ_OK, model.state.value.result?.outcome)
            model.discovered(tag, waitForRemoval)
            assertTrue(secondRead.await(10, TimeUnit.SECONDS))
            assertNotNull("Do not clear the prior result while a read is in progress", model.state.value.result)
            releaseRead.countDown()
            assertEquals(true, finished.poll(10, TimeUnit.SECONDS))
            assertEquals("Identical reads should not grow history", 1, model.state.value.history.size)
            assertEquals("01", model.state.value.history.single().sample)
            val unsupportedRemoval = CountDownLatch(1)
            model.discovered(tag) { _, _ -> unsupportedRemoval.countDown(); false }
            assertTrue(unsupportedRemoval.await(10, TimeUnit.SECONDS))
            model.stopSession()
            model.startRead()
            for (step in 1..100) {
                if (model.state.value.active && !model.state.value.waitingRemoval) break
                Thread.sleep(10)
                model.startRead()
            }
            assertTrue("A read-only ignore failure must not lock the detector", model.state.value.active)
            assertFalse(model.state.value.waitingRemoval)
        } finally { releaseRead.countDown(); store.clear(); PrivacyConsent.from(app).revoke() }
    }
}
