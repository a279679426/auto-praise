package com.autopraise.nfcwriter

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.nfc.NfcAdapter
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import com.autopraise.nfcwriter.ui.WriterScreen
import com.autopraise.nfcwriter.ui.PrivacyScreen
import com.autopraise.nfcwriter.remote.ResultUploadWorker
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : ComponentActivity() {
    private val model: WriterViewModel by viewModels()
    private val privacy by lazy { PrivacyConsent.from(this) }
    private var accepted by mutableStateOf(false)
    private var modelInitialized = false
    private var receiverRegistered = false
    private val readerEnabled = AtomicBoolean(false)
    private val adapter by lazy { NfcAdapter.getDefaultAdapter(this) }
    private val exportFile = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null && privacy.accepted) model.export { json -> lifecycleScope.launch {
            try {
                withContext(Dispatchers.IO) { requireNotNull(contentResolver.openOutputStream(uri)).bufferedWriter(Charsets.UTF_8).use { it.write(json) } }
                model.notice("记录已保存到所选位置")
            } catch (_: Exception) { model.notice("保存失败，请重新选择可写位置") }
        } }
    }
    private val nfcState = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) { updateNfc() }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        accepted = privacy.accepted
        setContent {
            if (!accepted) {
                PrivacyScreen(onAgree = ::acceptPrivacy)
            } else WriterScreen(model,
            onRead = { model.startRead(); enableReader() },
            onWrite = { url, overwrite -> model.arm(url, overwrite).also { if (it == null) enableReader() } },
            onStop = { model.stopSession(); disableReader() },
            onSettings = { startActivity(Intent(Settings.ACTION_NFC_SETTINGS)) },
            onExport = { exportFile.launch("nfc-stage-b-${System.currentTimeMillis()}.json") },
            onReconcile = { model.startReconcile { enableReader() } },
            onRevokePrivacy = ::revokePrivacy,
            )
        }
    }
    private fun acceptPrivacy(): Boolean {
        if (!privacy.grant()) return false
        accepted = true
        if (modelInitialized) model.resumeRemote()
        if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) activateWriter()
        return true
    }
    private fun activateWriter() {
        if (!receiverRegistered) {
            ContextCompat.registerReceiver(this, nfcState, IntentFilter(NfcAdapter.ACTION_ADAPTER_STATE_CHANGED), ContextCompat.RECEIVER_EXPORTED)
            receiverRegistered = true
        }
        modelInitialized = true
        model.resumed()
        updateNfc()
    }
    private fun revokePrivacy() {
        privacy.revoke()
        accepted = false
        model.pause()
        disableReader()
        unregisterNfc()
        ResultUploadWorker.cancel(applicationContext)
    }
    private fun unregisterNfc() {
        if (!receiverRegistered) return
        unregisterReceiver(nfcState)
        receiverRegistered = false
    }
    override fun onResume() {
        super.onResume()
        if (privacy.accepted) activateWriter()
    }
    override fun onPause() {
        if (accepted && modelInitialized) model.pause()
        if (modelInitialized) disableReader()
        super.onPause()
    }
    override fun onDestroy() { unregisterNfc(); super.onDestroy() }
    private fun updateNfc() {
        if (!privacy.accepted) return
        model.status(adapter != null, adapter?.isEnabled == true)
        if (adapter?.isEnabled != true) disableReader()
    }
    fun beginRemote() { model.startRemote { enableReader() } }
    fun recoverRemote() { model.reconcileRemote { enableReader() } }
    private fun enableReader() {
        if (!privacy.accepted || !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED) || !model.state.value.active) return
        val nfc = adapter ?: return
        if (!nfc.isEnabled || !readerEnabled.compareAndSet(false, true)) return
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        try {
            nfc.enableReaderMode(this, { tag ->
                model.discovered(tag) { currentTag, removed ->
                    nfc.ignore(currentTag, 400, { removed() }, Handler(Looper.getMainLooper()))
                }
            }, NfcAdapter.FLAG_READER_NFC_A or NfcAdapter.FLAG_READER_NO_PLATFORM_SOUNDS, null)
        } catch (_: Exception) { readerEnabled.set(false); model.stopSession() }
    }
    private fun disableReader() {
        if (readerEnabled.getAndSet(false)) try { adapter?.disableReaderMode(this) } catch (_: Exception) { }
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
}
