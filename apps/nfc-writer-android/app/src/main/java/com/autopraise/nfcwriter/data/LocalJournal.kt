package com.autopraise.nfcwriter.data

import android.content.Context
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import com.autopraise.nfcwriter.remote.*
import androidx.room.*
import com.autopraise.nfcwriter.core.*
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant

@Entity(tableName = "local_operations", indices = [Index(value = ["recordedAt", "id"])])
data class LocalOperation(
    @PrimaryKey val id: String, val sample: String, val targetUrl: String?,
    val outcome: String, val code: String, val recordedAt: String, val evidenceJson: String,
)
@Dao
interface OperationDao {
    @Insert(onConflict = OnConflictStrategy.REPLACE) fun save(value: LocalOperation)
    @Query("SELECT * FROM local_operations ORDER BY recordedAt DESC LIMIT 200") fun recent(): List<LocalOperation>
    @Query("SELECT * FROM local_operations ORDER BY recordedAt DESC, id DESC LIMIT :limit OFFSET :offset")
    fun page(limit: Int, offset: Long): List<LocalOperation>
    @Query("SELECT COUNT(*) FROM local_operations") fun count(): Long
    @Query("SELECT * FROM local_operations WHERE id = :id") fun find(id: String): LocalOperation?
    @Query("SELECT COUNT(*) FROM local_operations WHERE outcome IN ('WRITING', 'UNKNOWN_RESULT')") fun unresolvedCount(): Int
    @Query("SELECT * FROM local_operations WHERE outcome IN ('WRITING', 'UNKNOWN_RESULT') ORDER BY recordedAt DESC, id DESC") fun unresolved(): List<LocalOperation>
    @Query("SELECT * FROM local_operations WHERE outcome IN ('WRITING', 'UNKNOWN_RESULT') AND id NOT IN (SELECT id FROM remote_attempts) ORDER BY recordedAt DESC, id DESC LIMIT 1")
    fun latestLocalUnresolved(): LocalOperation?
}
@Database(entities = [LocalOperation::class, RemoteAttempt::class, OutboxEvent::class, PendingDetection::class], version = 4, exportSchema = true)
abstract class WriterDatabase : RoomDatabase() {
    abstract fun operations(): OperationDao
    abstract fun remote(): RemoteDao
    companion object {
        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("CREATE TABLE IF NOT EXISTS remote_attempts (id TEXT NOT NULL PRIMARY KEY, terminalId TEXT NOT NULL, assignment TEXT NOT NULL, sequence INTEGER NOT NULL, permit TEXT, writingIntent INTEGER NOT NULL, result TEXT, removed INTEGER NOT NULL, reconciled INTEGER NOT NULL)")
                db.execSQL("CREATE TABLE IF NOT EXISTS result_outbox (eventId TEXT NOT NULL PRIMARY KEY, attemptId TEXT NOT NULL, sequence INTEGER NOT NULL, envelope TEXT NOT NULL)")
                db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS index_result_outbox_attemptId_sequence ON result_outbox (attemptId, sequence)")
            }
        }
        val MIGRATION_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("CREATE INDEX IF NOT EXISTS index_local_operations_recordedAt_id ON local_operations (recordedAt, id)")
            }
        }
        val MIGRATION_3_4 = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL("CREATE TABLE IF NOT EXISTS detection_outbox (requestId TEXT NOT NULL PRIMARY KEY, terminalId TEXT NOT NULL, payload TEXT NOT NULL)")
                db.execSQL("CREATE INDEX IF NOT EXISTS index_detection_outbox_terminalId ON detection_outbox (terminalId)")
            }
        }
        fun open(context: Context) = Room.databaseBuilder(context.applicationContext, WriterDatabase::class.java, "nfc-writer.db")
            .addMigrations(MIGRATION_1_2, MIGRATION_2_3, MIGRATION_3_4).build()
    }
}

fun TagReading.json(): JSONObject = JSONObject().apply {
    put("techList", JSONArray(info.technologies)); put("uid", info.uid ?: JSONObject.NULL)
    put("ndefType", info.ndefType ?: JSONObject.NULL); put("maxSizeBytes", info.capacity ?: JSONObject.NULL)
    put("writable", info.writable ?: JSONObject.NULL); put("content", content.name)
    put("records", JSONArray(records.map { JSONObject().apply { put("tnf", it.tnf); put("type", it.type); put("uri", it.uri ?: JSONObject.NULL); put("preview", it.preview ?: JSONObject.NULL) } }))
}
class LocalJournal(private val dao: OperationDao) : WriteJournal {
    override fun intent(request: WriteRequest, before: TagReading) {
        dao.save(LocalOperation(request.id, request.sample, request.url, "WRITING", "WRITE_INTENT", Instant.now().toString(), before.json().toString()))
    }
    override fun finish(result: OperationResult) {
        val request = result.request ?: return
        val previous = dao.find(request.id)
        val previousJson = previous?.let { JSONObject(it.evidenceJson) }
        dao.save(LocalOperation(request.id, request.sample, request.url, result.outcome.name, result.code, Instant.now().toString(), JSONObject().apply {
            put("mode", "LOCAL_VALIDATION"); put("policy", request.policy.name)
            put("before", previousJson?.optJSONObject("before") ?: previousJson ?: JSONObject.NULL)
            put("message", result.message); put("readbackUrl", result.readbackUrl ?: JSONObject.NULL)
            put("reading", result.reading?.json() ?: JSONObject.NULL)
        }.toString()))
    }
    fun saveRead(sample: String, result: OperationResult) {
        dao.save(LocalOperation(java.util.UUID.randomUUID().toString(), sample, null, result.outcome.name, result.code,
            Instant.now().toString(), result.reading?.json()?.toString() ?: "{}"))
    }
    fun export(diagnostics: JSONObject): String = JSONObject().apply {
        put("formatVersion", "stage-b/1"); put("mode", "LOCAL_VALIDATION")
        put("exportedAt", Instant.now().toString()); put("device", diagnostics)
        put("operations", JSONArray(dao.recent().map { JSONObject().apply {
            put("id", it.id); put("sample", it.sample); put("targetUrl", it.targetUrl ?: JSONObject.NULL)
            put("outcome", it.outcome); put("code", it.code); put("recordedAt", it.recordedAt); put("evidence", JSONObject(it.evidenceJson))
        } }))
    }.toString(2)
}
