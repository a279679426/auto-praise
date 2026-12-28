package com.autopraise.nfcwriter.remote

import android.content.Context
import androidx.work.*
import com.autopraise.nfcwriter.PrivacyConsent
import com.autopraise.nfcwriter.data.WriterDatabase
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** One serial queue for the UI and background uploader. This worker never arms NFC. */
object WriterIo { val executor = Executors.newSingleThreadExecutor() }

class ResultUploadWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    override fun doWork(): Result = WriterIo.executor.submit<Result> {
        val privacy = PrivacyConsent.from(applicationContext)
        if (isStopped || !privacy.accepted) return@submit Result.success()
        val database = WriterDatabase.open(applicationContext)
        try {
            val session = RemoteSession(TerminalVault(applicationContext), database, privacy)
            if (session.configured()) {
                session.recover()
                session.flushDetections()
            }
            Result.success()
        } catch (e: RemoteProblem) {
            if (e.status in listOf(401, 403, 409, 422)) Result.failure() else Result.retry()
        } catch (_: Exception) { if (privacy.accepted) Result.retry() else Result.success() }
        finally { database.close() }
    }.get()

    companion object {
        private const val WORK_NAME = "nfc-result-upload"
        fun cancel(context: Context) { WorkManager.getInstance(context).cancelUniqueWork(WORK_NAME) }

        fun schedule(context: Context) {
            if (!PrivacyConsent.from(context).accepted) return
            val work = OneTimeWorkRequestBuilder<ResultUploadWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build()
            WorkManager.getInstance(context).enqueueUniqueWork(WORK_NAME, ExistingWorkPolicy.KEEP, work)
        }
    }
}
