package com.autopraise.nfcwriter

import android.database.sqlite.SQLiteDatabase
import androidx.room.Room
import com.autopraise.nfcwriter.data.WriterDatabase
import com.autopraise.nfcwriter.remote.*
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.util.UUID

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class RemoteMigrationTest {
    @Test fun upgradesExistingRecordsAndPersistsOutboxAcrossReopen() {
        val context = RuntimeEnvironment.getApplication()
        val name = "remote-migration-${UUID.randomUUID()}.db"
        val path = context.getDatabasePath(name); path.parentFile!!.mkdirs()
        SQLiteDatabase.openOrCreateDatabase(path, null).use { old ->
            old.execSQL("CREATE TABLE local_operations (id TEXT NOT NULL PRIMARY KEY, sample TEXT NOT NULL, targetUrl TEXT, outcome TEXT NOT NULL, code TEXT NOT NULL, recordedAt TEXT NOT NULL, evidenceJson TEXT NOT NULL)")
            old.execSQL("INSERT INTO local_operations VALUES ('old','T001',NULL,'FAILED','TAG_NONEMPTY','2026-11-17T00:00:00Z','{}')")
            old.version = 1
        }
        fun open() = Room.databaseBuilder(context, WriterDatabase::class.java, name)
            .addMigrations(WriterDatabase.MIGRATION_1_2, WriterDatabase.MIGRATION_2_3, WriterDatabase.MIGRATION_3_4).allowMainThreadQueries().build()
        val db = open()
        try {
            assertEquals("T001", db.operations().find("old")!!.sample)
            db.runInTransaction {
                db.remote().insert(RemoteAttempt("a", "terminal", "{}", sequence = 1))
                db.remote().enqueue(OutboxEvent("event", "a", 1, "immutable envelope"))
            }
        } finally { db.close() }
        val reopened = open()
        try {
            assertEquals("immutable envelope", reopened.remote().pending("a").single().envelope)
            assertEquals(1, reopened.remote().find("a")!!.sequence)
            assertNotNull(reopened.operations().find("old"))
            reopened.remote().acknowledge(listOf("event"))
            assertTrue(reopened.remote().pending("a").isEmpty())
        } finally { reopened.close(); context.deleteDatabase(name) }
    }

    @Test fun pagesKeepAStableOrderWhenTimestampsTie() {
        val context = RuntimeEnvironment.getApplication()
        val database = Room.inMemoryDatabaseBuilder(context, WriterDatabase::class.java).allowMainThreadQueries().build()
        try {
            val dao = database.operations()
            for (index in 0..15) {
                val id = index.toString().padStart(2, '0')
                dao.save(com.autopraise.nfcwriter.data.LocalOperation(id, id, null, "READ_OK", "READ_OK", "2026-11-18T00:00:00Z", "{}"))
            }
            assertEquals(16L, dao.count())
            assertEquals(listOf("15", "14", "13", "12", "11", "10", "09"), dao.page(7, 0).map { it.id })
            assertEquals(listOf("08", "07", "06", "05", "04", "03", "02"), dao.page(7, 7).map { it.id })
            assertEquals(listOf("01", "00"), dao.page(7, 14).map { it.id })
        } finally { database.close() }
    }
}
