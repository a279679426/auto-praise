package com.autopraise.nfcwriter.remote

import androidx.room.*

@Entity(tableName = "remote_attempts")
data class RemoteAttempt(@PrimaryKey val id: String, val terminalId: String, val assignment: String,
    val sequence: Int = 0, val permit: String? = null, val writingIntent: Boolean = false,
    val result: String? = null, val removed: Boolean = false, val reconciled: Boolean = false)
@Entity(tableName = "result_outbox", indices = [Index(value = ["attemptId", "sequence"], unique = true)])
data class OutboxEvent(@PrimaryKey val eventId: String, val attemptId: String, val sequence: Int, val envelope: String)

@Entity(tableName = "detection_outbox", indices = [Index(value = ["terminalId"])])
data class PendingDetection(@PrimaryKey val requestId: String, val terminalId: String, val payload: String)
@Dao
interface RemoteDao {
    @Insert fun insert(attempt: RemoteAttempt)
    @Update fun update(attempt: RemoteAttempt)
    @Query("SELECT * FROM remote_attempts WHERE id=:id") fun find(id: String): RemoteAttempt?
    @Query("SELECT * FROM remote_attempts WHERE reconciled=0") fun unresolved(): List<RemoteAttempt>
    @Insert fun enqueue(event: OutboxEvent)
    @Query("SELECT * FROM result_outbox WHERE attemptId=:id ORDER BY sequence LIMIT 100") fun pending(id: String): List<OutboxEvent>
    @Query("DELETE FROM result_outbox WHERE eventId IN (:ids)") fun acknowledge(ids: List<String>)
    @Insert fun enqueueDetection(detection: PendingDetection)
    @Query("SELECT * FROM detection_outbox WHERE terminalId = :terminalId ORDER BY rowid LIMIT 20")
    fun pendingDetections(terminalId: String): List<PendingDetection>
    @Query("DELETE FROM detection_outbox WHERE requestId = :id") fun acknowledgeDetection(id: String)
}
