package com.autopraise.nfcwriter

import android.app.Application
import android.nfc.NfcAdapter
import android.nfc.Tag
import android.os.Build
import com.autopraise.nfcwriter.remote.*
import android.os.Handler
import android.os.Looper
import androidx.lifecycle.AndroidViewModel
import com.autopraise.nfcwriter.core.*
import com.autopraise.nfcwriter.data.*
import com.autopraise.nfcwriter.nfc.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

private const val HISTORY_PAGE_SIZE = 7

data class WriterState(
    val supported: Boolean = false, val enabled: Boolean = false, val active: Boolean = false,
    val busy: Boolean = false, val waitingRemoval: Boolean = false, val unresolved: Boolean = true,
    val readOnlyMode: Boolean = true,
    val remoteBound: Boolean = false, val remoteCode: String = "", val remoteStatus: String = "未配对",
    val remoteNeedsCheck: Boolean = false, val remoteResult: OperationResult? = null, val remoteConnectionInvalid: Boolean = false,
    val phase: String = "工作台已暂停", val message: String = "先开启只读检测，确认标签能力。",
    val result: OperationResult? = null, val detectionResult: OperationResult? = null, val history: List<LocalOperation> = emptyList(),
    val historyPage: Long = 1, val historyPages: Long = 1,
)
class WriterViewModel @JvmOverloads constructor(
    application: Application,
    private val portFactory: (Tag) -> TagPort = { AndroidTagPort(it) },
) : AndroidViewModel(application) {
    private val database = WriterDatabase.open(application)
    private val dao = database.operations()
    private val journal = LocalJournal(dao)
    private val engine = NfcEngine(AndroidUriEncoder, journal)
    private val privacy = PrivacyConsent.from(application)
    private val remote = RemoteSession(TerminalVault(application), database, privacy)
    private val remoteWriter = RemoteWriter(remote, journal)
    private val liveCard = LiveCard(remote, remoteWriter)
    private val remoteMode = AtomicBoolean(false)
    private val pulse = Executors.newSingleThreadScheduledExecutor()
    private var notices: TerminalNotices? = null
    private var noticeRegistration: AutoCloseable? = null
    private val main = Handler(Looper.getMainLooper())
    private val io = WriterIo.executor
    private val occupied = AtomicBoolean(false)
    private val generation = AtomicLong(0)
    private val port = AtomicReference<TagPort?>(null)
    private val armed = AtomicReference<WriteRequest?>(null)
    private val reconcile = AtomicReference<LocalOperation?>(null)
    private val foreground = AtomicBoolean(false)
    private val _state = MutableStateFlow(WriterState())
    val state = _state.asStateFlow()
    init {
        io.execute { refreshJournal() }
        resumeRemote()
        pulse.scheduleWithFixedDelay({ if (!occupied.get()) io.execute { if (state.value.remoteBound && !occupied.get()) remoteAction {
            remote.active()?.let { remote.flush(it.id) }
            if (!state.value.busy) remote.recover()
            remote.heartbeat(state.value.enabled, foreground.get(), remoteMode.get() && state.value.active, if (remoteMode.get() && state.value.active) "WAITING_TAG" else "STOPPED")
            connectNotices()
            refreshRemote()
            if (!state.value.active) remote.flushDetections()
        } } }, 15, 15, java.util.concurrent.TimeUnit.SECONDS)
    }
    fun resumeRemote() {
        io.execute { remoteAction {
            refreshRemote()
            if (remote.configured()) {
                remote.recover()
                connectNotices()
                remote.flushDetections()
                ResultUploadWorker.schedule(getApplication())
            }
            refreshRemote()
        } }
    }
    private fun remoteAction(run: () -> Unit) {
        if (!privacy.accepted) return
        try { run() } catch (e: Exception) {
            if (!privacy.accepted) return
            val interruptedRemote = remoteMode.getAndSet(false)
            if (interruptedRemote) generation.incrementAndGet()
            val message = when {
                e is RemoteProblem && e.status == 401 -> "连接已失效，请联系管理员"
                e is RemoteProblem && e.code == "PAIRING_PENDING" -> "等待后台确认"
                e is RemoteProblem && e.code == "PAIRING_EXPIRED" -> "配对码已过期，请重新获取"
                e.message in setOf("请先配对", "请先处理本地不确定记录", "暂无待写任务", "任务已停止或需要核对", "无待核对任务", "工作台已暂停", "请输入 HTTPS 服务地址", "请先处理已有配对会话", "原任务需要核对") -> e.message!!
                else -> "连接失败，请重试"
            }
            _state.update { it.copy(active = it.active && !interruptedRemote, remoteStatus = message,
                remoteConnectionInvalid = it.remoteConnectionInvalid || e is RemoteProblem && e.status == 401 && it.remoteBound) }
        }
    }
    private fun refreshRemote() {
        val bound = remote.configured(); val a = if (bound) remote.active() else null
        val needsCheck = a != null && (a.result != null || a.permit != null || a.writingIntent || remote.assignmentStatus in setOf("CANCELLED", "EXPIRED", "UNKNOWN_RESULT"))
        _state.update { it.copy(remoteBound = bound, remoteCode = remote.pairingCode(),
            remoteNeedsCheck = needsCheck, remoteStatus = when {
                !bound -> "未配对"
                it.active && remoteMode.get() -> if (it.readOnlyMode) "请靠近原卡" else "请靠近标签"
                it.waitingRemoval -> "请移开标签"
                needsCheck && a?.removed == true -> "等待后台处理"
                needsCheck -> "待核对"
                else -> "已连接"
            }) }
    }
    fun pair(address: String) { io.execute { remoteAction { remote.startPairing(address, state.value.supported); refreshRemote() } } }
    fun rePair() {
        if (!state.value.remoteConnectionInvalid) return
        io.execute { remoteAction {
            remote.resetInvalidBinding()
            closeNotices()
            _state.update { it.copy(remoteConnectionInvalid = false, remoteResult = null) }
            refreshRemote()
        } }
    }
    fun completePairing() { io.execute { remoteAction { remote.completePairing(); refreshRemote(); connectNotices() } } }
    @Synchronized private fun connectNotices() {
        if (notices != null || !privacy.accepted) return
        val connection = TerminalNotices(remote.address(), { remote.credential() }) {
            if (!occupied.get()) io.execute { if (!occupied.get()) remoteAction { remote.recover(); refreshRemote() } }
        }
        try {
            noticeRegistration = privacy.register { closeNotices() }
            notices = connection
            connection.connect()
        } catch (error: Exception) {
            connection.close()
            closeNotices()
            throw error
        }
    }
    @Synchronized private fun closeNotices() {
        noticeRegistration?.close()
        noticeRegistration = null
        notices?.close()
        notices = null
    }
    fun rotateRemote() { io.execute { remoteAction { remote.rotate(); closeNotices(); connectNotices(); refreshRemote() } } }
    fun startRemote(ready: () -> Unit) {
        if (!canStart()) return
        val epoch = generation.get()
        io.execute { remoteAction {
            check(remote.configured()) { "请先配对" }
            check(dao.unresolved().none { database.remote().find(it.id) == null }) { "请先处理本地不确定记录" }
            remote.recover()
            refreshRemote()
            remote.heartbeat(state.value.enabled, foreground.get(), true, "IDLE")
            if (remote.active() == null) remote.claim()
            check(remote.active() != null) { "暂无待写任务" }
            remote.waitForTag()
            check(epoch == generation.get() && foreground.get() && state.value.enabled) { "工作台已暂停" }
            remoteMode.set(true)
            _state.update { it.copy(active = true, readOnlyMode = false, remoteStatus = "请靠近标签", remoteResult = null) }
            main.post(ready)
        } }
    }
    fun reconcileRemote(ready: () -> Unit) {
        if (!foreground.get() || !state.value.enabled || state.value.busy) return
        // A paused reader can lose its removal callback. Only this read-only path
        // may release that local latch; the server task remains reserved.
        occupied.set(false)
        _state.update { it.copy(waitingRemoval = false) }
        io.execute { remoteAction {
            remote.recover(); check(remote.active() != null) { "无待核对任务" }
            remoteMode.set(true); _state.update { it.copy(active = true, readOnlyMode = true, remoteStatus = "请靠近原卡", remoteResult = null) }; main.post(ready)
        } }
    }


    fun diagnostics(): JSONObject = JSONObject().apply {
        put("manufacturer", Build.MANUFACTURER); put("model", Build.MODEL)
        put("systemBuild", Build.DISPLAY); put("sdkInt", Build.VERSION.SDK_INT)
        put("androidRelease", Build.VERSION.RELEASE); put("appVersion", BuildConfig.VERSION_NAME)
        put("nfcSupported", state.value.supported); put("nfcEnabled", state.value.enabled)
    }
    fun status(supported: Boolean, enabled: Boolean) {
        _state.update { it.copy(supported = supported, enabled = enabled) }
        if (!enabled && state.value.active) stopSession()
    }
    fun resumed() { foreground.set(true) }
    fun pause() {
        foreground.set(false)
        stopSession()
        if (state.value.remoteBound) ResultUploadWorker.schedule(getApplication())
    }
    fun stopSession() {
        val stoppedRemote = remoteMode.getAndSet(false)
        generation.incrementAndGet(); armed.set(null); reconcile.set(null)
        _state.update {
            it.copy(active = false, phase = "工作台已暂停", message = "返回后需重新开启，只读检测不会写入标签。",
                remoteStatus = if (stoppedRemote) "已暂停" else it.remoteStatus)
        }
        // Closing from another thread interrupts pending NFC I/O.
        try { port.getAndSet(null)?.close() } catch (_: Exception) { }
    }
    fun startRead() {
        if (!canStart()) return
        armed.set(null); reconcile.set(null)
        _state.update { it.copy(active = true, readOnlyMode = true, phase = "只读检测已开启", message = "靠近标签读取，移开后可检测下一张。相同结果会合并，不会修改标签。") }
    }
    fun arm(url: String, overwrite: Boolean): String? {
        if (state.value.remoteBound) return "已配对终端仅允许服务端任务"
        if (!BuildConfig.LOCAL_VALIDATION) return "远程任务尚未接入，正式版不允许本地写卡"
        if (!canStart() || state.value.unresolved) return "请先移除当前标签，并处理历史不确定结果"
        return try {
            val request = WriteRequest(sample = "未读取到编号", url = TargetUrl.validate(url), policy = if (overwrite) WritePolicy.OVERWRITE else WritePolicy.EMPTY_ONLY)
            reconcile.set(null); armed.set(request)
            _state.update { it.copy(active = true, readOnlyMode = false, phase = "等待标签 · 单次写入", message = "仅本次样品验证；处理一张后自动撤销写入授权。暂停后才能修改目标。") }
            null
        } catch (e: NfcProblem) { e.message }
    }
    private fun canStart() = privacy.accepted && foreground.get() && state.value.enabled && !occupied.get() && !state.value.waitingRemoval

    fun startReconcile(ready: () -> Unit) {
        if (!canStart()) return
        val epoch = generation.get()
        io.execute {
            val pending = dao.latestLocalUnresolved() ?: return@execute
            main.post {
                if (epoch != generation.get() || !canStart()) return@post
                armed.set(null); reconcile.set(pending)
                _state.update { it.copy(active = true, readOnlyMode = false, phase = "等待原卡 · 只读核对", message = "请放回样品 ${pending.sample} 的原卡。只读核对，不会写入。") }
                ready()
            }
        }
    }

    fun discovered(tag: Tag, waitForRemoval: (Tag, () -> Unit) -> Boolean) {
        if (!privacy.accepted || !foreground.get() || !state.value.active || !occupied.compareAndSet(false, true)) return
        val epoch = generation.get()
        val request = armed.getAndSet(null)
        val recovery = reconcile.getAndSet(null)
        val remoteOperation = remoteMode.get()
        val readingOnly = !remoteOperation && request == null && recovery == null
        val remoteRead = remoteOperation && state.value.readOnlyMode
        val previousResult = state.value.detectionResult
        // Retain the last result during I/O: clearing it removes a large part of
        // the Compose layout on every NFC discovery and visibly moves the page.
        _state.update { it.copy(busy = true, readOnlyMode = readingOnly,
            phase = if (readingOnly) "只读检测已开启" else if (recovery != null) "正在只读核对原卡" else "读前检查、写入及验证") }
        io.execute {
            var localPort: TagPort? = null
            var cardSession: String? = null
            var alreadyRemoved = false
            var liveWrite: OperationResult? = null
            var continueBatch = false
            var sample = "未读取到编号"
            var originalReadConfirmed = false
            val result = try {
                privacy.requireAccepted()
                val connectedPort = portFactory(tag)
                localPort = connectedPort; port.set(connectedPort)
                sample = connectedPort.info.uid ?: sample
                val allowed = { privacy.accepted && foreground.get() && epoch == generation.get() && state.value.enabled }
                val initial = if (readingOnly || remoteOperation) engine.inspect(connectedPort) else null
                if (initial != null && allowed() && state.value.remoteBound && !state.value.remoteConnectionInvalid)
                    remoteAction { cardSession = liveCard.open(initial) }
                if (remoteOperation) {
                    if (remoteRead) {
                        val inspected = requireNotNull(initial)
                        val reading = requireNotNull(inspected.reading)
                        check(inspected.outcome == Outcome.READ_OK) { "读取失败" }
                        val a = requireNotNull(remote.active())
                        val evidence = dao.find(a.id)?.let { JSONObject(it.evidenceJson) }
                        val expectedUid = (evidence?.optJSONObject("before") ?: evidence)?.optString("uid")?.takeIf { it.isNotBlank() && it != "null" }
                        check(expectedUid == null || expectedUid == reading.info.uid) { "请使用原标签" }
                        remote.detection(reading, sample)
                        originalReadConfirmed = true
                        if (a.result == null) {
                            remote.append(a.id, "failed", JSONObject().put("code", "SESSION_PAUSED").put("message", "恢复后只读确认").put("writeMayHaveOccurred", false))
                            remote.save(requireNotNull(remote.active()).copy(result = "{}"))
                        }
                        inspected
                    } else {
                        val task = remote.active()?.let { JSONObject(it.assignment).getJSONObject("task") }
                        continueBatch = task != null && !task.isNull("batchId")
                        remoteWriter.write(connectedPort, sample, allowed)
                    }
                }
                else if (recovery != null) {
                    val saved = JSONObject(recovery.evidenceJson)
                    val before = saved.optJSONObject("before") ?: saved
                    val expectedUid = before.optString("uid").takeIf { it.isNotBlank() && it != "null" }
                    val original = WriteRequest(recovery.id, recovery.sample, recovery.targetUrl ?: "", WritePolicy.EMPTY_ONLY)
                    engine.reconcile(connectedPort, original, expectedUid)
                }
                else if (request == null) {
                    val inspected = requireNotNull(initial)
                    if (inspected != previousResult) journal.saveRead(sample, inspected)
                    if (cardSession != null && allowed() && inspected.outcome == Outcome.READ_OK) {
                        _state.update { it.copy(busy = false, detectionResult = inspected, phase = "标签已连接",
                            message = "保持贴卡可在后台修改网址，移开后可检测下一张。") }
                        remoteAction {
                            val completion = liveCard.awaitEdit(connectedPort, requireNotNull(cardSession), allowed) {
                                _state.update { it.copy(busy = true, phase = "正在写入标签") }
                            }
                            liveWrite = completion.writeResult
                            alreadyRemoved = completion.removed
                        }
                    }
                    liveWrite ?: inspected
                }
                else engine.write(connectedPort, request.copy(sample = sample), allowed)
            } catch (_: Exception) {
                OperationResult(Outcome.FAILED, "TAG_CONNECT_FAILED", "连接标签失败，请移开后重新只读检测")
            } finally {
                try { localPort?.close() } catch (_: Exception) { }
                port.compareAndSet(localPort, null)
                if (cardSession != null) remoteAction { liveCard.close(cardSession) }
            }
            val completedRemote = remoteOperation || liveWrite != null
            _state.update { it.copy(busy = false, waitingRemoval = true, result = result,
                detectionResult = if (readingOnly) result else it.detectionResult,
                remoteResult = if (completedRemote) result else it.remoteResult,
                active = !remoteOperation && it.active && request == null && recovery == null,
                phase = if (readingOnly && it.active) "只读检测已开启" else "请移开当前标签",
                message = if (readingOnly && result.outcome == Outcome.READ_OK) "靠近标签读取，移开后可检测下一张。相同结果会合并，不会修改标签。" else result.message) }
            if (completedRemote) { remoteMode.set(false); remoteAction { remote.active()?.let { remote.flush(it.id) }; refreshRemote() } }
            if (state.value.remoteBound) ResultUploadWorker.schedule(getApplication())
            if (!readingOnly || result != previousResult) refreshJournal()
            val removed = {
                occupied.set(false)
                _state.update { it.copy(waitingRemoval = false, phase = if (it.active) "只读检测已开启" else "本次操作已结束") }
                if (completedRemote && (!remoteRead || originalReadConfirmed)) io.execute {
                    remoteAction { remote.removed(); remote.active()?.let { remote.flush(it.id) }; remote.recover(); refreshRemote() }
                    ResultUploadWorker.schedule(getApplication())
                    if (continueBatch && result.outcome == Outcome.SUCCEEDED && epoch == generation.get())
                        startRemote {}
                }
            }
            val accepted = if (alreadyRemoved) { removed(); true } else try { waitForRemoval(tag, removed) } catch (_: Exception) { false }
            if (!accepted && readingOnly && liveWrite == null) {
                // Some devices refuse ignore() after an already-completed read.
                // Release the read-only latch without certifying removal for a write.
                occupied.set(false)
                _state.update { it.copy(waitingRemoval = false, phase = "只读检测已开启") }
            } else if (!accepted) {
                _state.update { it.copy(active = false, phase = "无法确认标签移除", message = "自动连续模式已暂停。请保留现场并导出记录，不会定时解锁继续写卡。") }
            }
        }
    }
    fun loadHistory(page: Long) { io.execute { refreshJournal(page) } }
    private fun refreshJournal(requestedPage: Long = state.value.historyPage) {
        try {
            database.runInTransaction {
                val count = dao.count()
                val pages = maxOf(1, (count + HISTORY_PAGE_SIZE - 1) / HISTORY_PAGE_SIZE)
                val page = requestedPage.coerceIn(1, pages)
                val rows = dao.page(HISTORY_PAGE_SIZE, (page - 1) * HISTORY_PAGE_SIZE)
                val unresolved = dao.unresolvedCount() > 0
                _state.update { it.copy(unresolved = unresolved, history = rows, historyPage = page, historyPages = pages) }
            }
        }
        catch (_: Exception) { _state.update { it.copy(unresolved = true, message = "本地数据库不可用，禁止写入") } }
    }
    fun export(callback: (String) -> Unit) { io.execute { try { callback(journal.export(diagnostics())) } catch (_: Exception) { callback("{\"error\":\"记录导出失败\"}") } } }
    fun notice(message: String) { _state.update { it.copy(message = message) } }
    override fun onCleared() {
        pause()
        pulse.shutdownNow(); closeNotices()
        io.execute { database.close() }
    }
}
