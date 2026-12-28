package com.autopraise.nfcwriter

import android.content.Context
import com.autopraise.nfcwriter.remote.TerminalApi
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class PrivacyConsentTest {
    @Test fun missingConsentBlocksPairingAndRevocationBlocksFurtherRequests() {
        val app = RuntimeEnvironment.getApplication()
        val consent = PrivacyConsent.from(app)
        val prefs = app.getSharedPreferences("privacy_consent", Context.MODE_PRIVATE)
        val api = TerminalApi("https://localhost:19443", consent, { error("Credential should not be read") })

        fun assertRequestBlocked() {
            val error = assertThrows(IllegalStateException::class.java) {
                api.request("pairing-sessions", authenticated = false)
            }
            assertEquals("请先同意隐私政策", error.message)
        }

        assertFalse(consent.accepted)
        assertRequestBlocked()
        assertTrue(consent.grant())
        assertEquals(PrivacyConsent.POLICY_VERSION, prefs.getInt("accepted_version", 0))

        var cancelled = false
        var finishedCancelled = false
        val registration = consent.register { cancelled = true }
        consent.register { finishedCancelled = true }.close()
        consent.revoke()
        registration.close()

        assertTrue(cancelled)
        assertFalse(finishedCancelled)
        assertFalse(consent.accepted)
        assertEquals(0, prefs.getInt("accepted_version", 0))
        assertRequestBlocked()
    }
}
