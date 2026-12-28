package com.autopraise.nfcwriter

import android.content.Context

/** Shared by the activity and background workers in the application process. */
class PrivacyConsent private constructor(context: Context) {
    private val prefs = context.getSharedPreferences("privacy_consent", Context.MODE_PRIVATE)
    private val lock = Any()
    private val requests = mutableSetOf<() -> Unit>()
    @Volatile var accepted = prefs.getInt("accepted_version", 0) == POLICY_VERSION
        private set

    fun grant(): Boolean = synchronized(lock) {
        prefs.edit().putInt("accepted_version", POLICY_VERSION).commit().also { accepted = it }
    }

    fun revoke() {
        val pending = synchronized(lock) {
            accepted = false
            // apply also removes the value from the process's preferences immediately.
            prefs.edit().remove("accepted_version").apply()
            requests.toList().also { requests.clear() }
        }
        pending.forEach { runCatching { it() } }
    }

    fun register(cancel: () -> Unit): AutoCloseable = synchronized(lock) {
        requireAccepted()
        requests.add(cancel)
        AutoCloseable { synchronized(lock) { requests.remove(cancel) } }
    }

    fun requireAccepted() = check(accepted) { "请先同意隐私政策" }

    companion object {
        const val POLICY_VERSION = 1
        @Volatile private var instance: PrivacyConsent? = null

        fun from(context: Context): PrivacyConsent = instance ?: synchronized(this) {
            instance ?: PrivacyConsent(context.applicationContext).also { instance = it }
        }
    }
}
