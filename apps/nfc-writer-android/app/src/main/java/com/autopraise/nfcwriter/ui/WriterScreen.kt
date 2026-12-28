package com.autopraise.nfcwriter.ui

import android.os.Build
import android.graphics.drawable.GradientDrawable
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.content.Context
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalView
import androidx.compose.foundation.Image
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.Dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.autopraise.nfcwriter.BuildConfig
import com.autopraise.nfcwriter.R
import com.autopraise.nfcwriter.WriterState
import com.autopraise.nfcwriter.WriterViewModel
import com.autopraise.nfcwriter.core.*
import com.autopraise.nfcwriter.data.LocalOperation
import com.autopraise.nfcwriter.nfc.AndroidUriEncoder
import com.autopraise.nfcwriter.ui.IndicatorTone.*
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun WriterScreen(model: WriterViewModel, onRead: () -> Unit,
    onWrite: (String, Boolean) -> String?,
    onStop: () -> Unit, onSettings: () -> Unit, onExport: () -> Unit,
    onReconcile: () -> Unit, onRevokePrivacy: () -> Unit,
) {
    val state by model.state.collectAsStateWithLifecycle()
    val historyScroll = rememberLazyListState()
    LaunchedEffect(state.historyPage) { historyScroll.scrollToItem(0) }
    val activity = LocalView.current.context as com.autopraise.nfcwriter.MainActivity
    var serviceAddress by rememberSaveable { mutableStateOf(if (BuildConfig.DEBUG) "https://localhost:19443" else "") }
    var selectedTab by rememberSaveable { mutableIntStateOf(0) }
    val tab = if (state.remoteBound && selectedTab == 3) 1 else selectedTab
    LaunchedEffect(state.remoteBound) { if (state.remoteBound && selectedTab == 3) selectedTab = 1 }
    var url by rememberSaveable { mutableStateOf("") }
    var overwrite by rememberSaveable { mutableStateOf(false) }
    var deviceInfo by remember { mutableStateOf(false) }
    var privacyOpen by rememberSaveable { mutableStateOf(false) }
    var reviewLinkOpen by rememberSaveable { mutableStateOf(false) }
    var confirmWrite by remember { mutableStateOf(false) }
    var confirmReconcile by remember { mutableStateOf(false) }
    var confirmExport by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf<LocalOperation?>(null) }
    var selectedChip by remember { mutableStateOf<TagReading?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    val keyboard = LocalSoftwareKeyboardController.current
    val hostView = LocalView.current
    fun hideKeyboard() {
        keyboard?.hide()
        (hostView.context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager)
            .hideSoftInputFromWindow(hostView.windowToken, 0)
        hostView.rootView.findFocus()?.clearFocus()
    }
    val snackbar = remember { SnackbarHostState() }
    LaunchedEffect(state.message) {
        val notice = when {
            state.message.startsWith("记录已保存") -> "已导出"
            state.message.startsWith("保存失败") -> "导出失败"
            state.message.contains("未能保存") -> "记录保存失败"
            state.message.contains("数据库不可用") -> "本地记录不可用"
            else -> null
        }
        if (notice != null) snackbar.showSnackbar(notice)
    }
    val dark = isSystemInDarkTheme()
    val colors = if (dark) darkColorScheme(primary = Color(0xFFAFC6FF), background = Color(0xFF10151E), surface = Color(0xFF192231)) else
        lightColorScheme(primary = Color(0xFF1859CF), primaryContainer = Color(0xFFE5EFFF), onPrimaryContainer = Color(0xFF134795),
            background = Color(0xFFF3F6FA), surface = Color.White,
            onSurface = Color(0xFF152136), onSurfaceVariant = Color(0xFF4D5F77), outlineVariant = Color(0xFFDCE5F0))
    val canPrepare = state.enabled && !state.busy && !state.waitingRemoval && !state.unresolved &&
        (!state.active || state.readOnlyMode) && url.isNotBlank() && BuildConfig.LOCAL_VALIDATION && !state.remoteBound
    val inputEnabled = !state.busy && (!state.active || state.readOnlyMode)
    MaterialTheme(colorScheme = colors) {
        if (privacyOpen) PrivacySettings(onClose = { privacyOpen = false }, onRevoke = onRevokePrivacy)
        if (reviewLinkOpen) ReviewLinkDialog(onClose = { reviewLinkOpen = false })
        Scaffold(
            snackbarHost = { SnackbarHost(snackbar) },
            topBar = { Column {
                TopAppBar(title = { Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    NfcMark(Modifier.size(24.dp))
                    Text("NFC Link", fontWeight = FontWeight.Bold)
                } }, actions = {
                    TextButton(onClick = { reviewLinkOpen = true }, modifier = Modifier.heightIn(min = 48.dp)) { Text("评价链接") }
                    TextButton(onClick = { privacyOpen = true }, modifier = Modifier.heightIn(min = 48.dp)) { Text("隐私") }
                    TextButton(onClick = { deviceInfo = true }, modifier = Modifier.heightIn(min = 48.dp)) { Text("设备") }
                })
                TabRow(selectedTabIndex = tab, containerColor = MaterialTheme.colorScheme.surface) {
                    val tabs = if (state.remoteBound) listOf("检测", "写入", "记录") else listOf("检测", "写入", "记录", "终端")
                    tabs.forEachIndexed { index, title ->
                        Tab(selected = tab == index, enabled = !state.busy, unselectedContentColor = MaterialTheme.colorScheme.onSurfaceVariant, onClick = {
                            if (tab != index) { onStop(); hideKeyboard(); selectedTab = index; error = null }
                        }, text = { Text(title, fontWeight = if (tab == index) FontWeight.Bold else FontWeight.Normal) })
                    }
                }
                Box(Modifier.fillMaxWidth().height(2.dp)) { if (state.busy && !state.readOnlyMode) LinearProgressIndicator(Modifier.fillMaxWidth()) }
                HorizontalDivider()
            } },
            bottomBar = { Surface {
                Column { HorizontalDivider()
                    Row(Modifier.fillMaxWidth().navigationBarsPadding().padding(16.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        when (tab) {
                            0 -> Button(onClick = { if (state.active) onStop() else onRead() },
                                enabled = state.active || (state.enabled && !state.busy && !state.waitingRemoval), modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) {
                                Text(if (state.active) "停止检测" else if (state.waitingRemoval) "请移开标签" else "开始检测")
                            }
                            1 -> if (state.remoteBound) {
                                Button(onClick = {
                                    when {
                                        state.active -> onStop()
                                        state.remoteNeedsCheck -> activity.recoverRemote()
                                        else -> activity.beginRemote()
                                    }
                                }, enabled = state.enabled && !state.busy && (state.active || state.remoteNeedsCheck || !state.waitingRemoval),
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) {
                                    Text(when {
                                        state.active -> "取消"
                                        state.remoteNeedsCheck -> "核对原卡"
                                        else -> "开始写卡"
                                    })
                                }
                            } else if (!BuildConfig.LOCAL_VALIDATION) {
                                Button(onClick = { onStop(); selectedTab = 3 }, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) { Text("去配对") }
                            } else {
                                if (state.active && !state.readOnlyMode) OutlinedButton(onClick = onStop, enabled = !state.busy, modifier = Modifier.weight(1f)) { Text("取消") }
                                Button(onClick = { hideKeyboard(); confirmWrite = true }, enabled = canPrepare,
                                    modifier = Modifier.weight(1f).heightIn(min = 48.dp)) {
                                    Text(if (state.waitingRemoval) "请移开标签" else if (state.active && !state.readOnlyMode) "等待标签" else "准备写入")
                                }
                            }
                            3 -> Unit
                            else -> Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                if (state.historyPages > 1) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    TextButton(onClick = { model.loadHistory(state.historyPage - 1) }, enabled = state.historyPage > 1, modifier = Modifier.heightIn(min = 48.dp)) { Text("上一页") }
                                    Text("第 ${state.historyPage} / ${state.historyPages} 页", style = MaterialTheme.typography.bodyMedium)
                                    TextButton(onClick = { model.loadHistory(state.historyPage + 1) }, enabled = state.historyPage < state.historyPages, modifier = Modifier.heightIn(min = 48.dp)) { Text("下一页") }
                                }
                                Button(onClick = { confirmExport = true }, enabled = !state.busy && state.history.isNotEmpty(), modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text("导出记录") }
                            }
                        }
                    }
                }
            } },
        ) { padding ->
            when (tab) {
                0 -> Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("标签检测", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                        NfcAvailability(state)
                    }
                    WorkSurface {
                        SelectionContainer { DataRow("标签编号", state.detectionResult?.reading?.info?.uid ?: "—", 88.dp) }
                    }
                    if (!state.enabled && state.supported) OutlinedButton(onClick = onSettings) { Text("开启 NFC") }
                    val result = state.detectionResult
                    if (result == null) TagPrompt(if (state.active) "请靠近标签" else "尚未读取标签")
                    else WorkSurface {
                        CenteredStatus(resultLabel(result.code), resultTone(result.code, result.outcome.name))
                        result.reading?.let { reading ->
                            OutlinedButton(onClick = { selectedChip = reading }, modifier = Modifier.align(Alignment.CenterHorizontally).heightIn(min = 48.dp)) {
                                Text("查看芯片详情")
                            }
                        }
                    }
                }
                1 -> if (state.remoteBound) Column(Modifier.fillMaxSize().padding(padding).verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    NfcAvailability(state)
                    val result = state.remoteResult
                    if (result == null || state.active) TagPrompt(if (state.busy) "正在处理标签" else state.remoteStatus)
                    else WorkSurface {
                        CenteredStatus(resultLabel(result.code), resultTone(result.code, result.outcome.name))
                        if (state.waitingRemoval || state.remoteNeedsCheck || state.remoteStatus != "已连接") {
                            Text(state.remoteStatus, textAlign = TextAlign.Center,
                                modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite })
                        }
                        result.readbackUrl?.let { SelectionContainer { DataRow("读回", it) } }
                        result.reading?.let { reading ->
                            OutlinedButton(onClick = { selectedChip = reading }, modifier = Modifier.align(Alignment.CenterHorizontally).heightIn(min = 48.dp)) {
                                Text("查看芯片详情")
                            }
                        }
                    }
                } else if (!BuildConfig.LOCAL_VALIDATION) Box(Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
                    Text("请先配对")
                } else Column(Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    val encodedSize = remember(url) { runCatching { AndroidUriEncoder.encode(TargetUrl.validate(url)).size }.getOrNull() }
                    NativeField(url, "网址", inputEnabled, uri = true) { url = it; error = null }
                    encodedSize?.let { Text("$it B", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("覆盖已有内容", modifier = Modifier.padding(top = 12.dp))
                        Switch(checked = overwrite, onCheckedChange = { overwrite = it }, enabled = inputEnabled)
                    }
                    if (state.unresolved) {
                        Text("有未确认结果，请核对原卡", color = MaterialTheme.colorScheme.error)
                        OutlinedButton(onClick = { confirmReconcile = true }, enabled = state.enabled && !state.busy && !state.waitingRemoval) { Text("核对原卡") }
                    } else if (state.waitingRemoval) Text("请移开当前标签", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    else if (state.active && !state.readOnlyMode) Text("请靠近一张标签", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    state.result?.takeIf { it.request != null }?.let { result ->
                        HorizontalDivider()
                        Text(resultLabel(result.code), style = MaterialTheme.typography.titleMedium,
                            color = if (result.outcome == Outcome.SUCCEEDED) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error)
                        result.readbackUrl?.let { DataRow("读回", it) }
                        if (result.code == "TAG_CAPACITY") Text(result.message, style = MaterialTheme.typography.bodyMedium)
                    }
                }
                3 -> Column(Modifier.fillMaxSize().padding(padding).imePadding().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
                    Text(state.remoteStatus, style = MaterialTheme.typography.titleMedium)
                    if (!state.remoteBound) {
                        NativeField(serviceAddress, "服务地址", !state.busy, uri = true) { serviceAddress = it }
                        OutlinedButton(onClick = { hideKeyboard(); model.pair(serviceAddress) }) { Text("获取配对码") }
                        if (state.remoteCode.isNotEmpty()) {
                            DataRow("配对码", state.remoteCode)
                            Button(onClick = { model.completePairing() }) { Text("完成配对") }
                        }
                    }
                }
                else -> if (state.history.isEmpty()) Box(Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
                    Text("暂无记录", color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else LazyColumn(Modifier.fillMaxSize().padding(padding), state = historyScroll,
                    contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    item { Text("操作记录", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(bottom = 4.dp)) }
                    items(state.history, key = { it.id }) { item ->
                        Surface(onClick = { selected = item }, shape = RoundedCornerShape(14.dp),
                            color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
                            Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 12.dp, vertical = 8.dp),
                                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                NfcMark(Modifier.size(22.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(item.sample, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                    Text(localTime(item.recordedAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                StatusBadge(resultLabel(item.code), resultTone(item.code, item.outcome))
                            }
                        }
                    }
                }
            }
            if (deviceInfo) AlertDialog(onDismissRequest = { deviceInfo = false }, title = { Text("设备信息") }, text = {
                Column {
                    DataRow("型号", Build.MODEL)
                    if (state.remoteBound) {
                        TextButton(onClick = {
                            deviceInfo = false
                            if (state.remoteConnectionInvalid) { selectedTab = 3; model.rePair() } else model.rotateRemote()
                        }, enabled = !state.busy && !state.active) { Text(if (state.remoteConnectionInvalid) "重新配对" else "更新连接") }
                    }
                }
            }, confirmButton = { TextButton(onClick = { deviceInfo = false }) { Text("关闭") } })
            if (confirmWrite) AlertDialog(onDismissRequest = { confirmWrite = false }, title = { Text("确认写入") }, text = {
                Column { DataRow("网址", url); DataRow("策略", if (overwrite) "覆盖已有内容" else "仅空白标签") }
            }, confirmButton = { TextButton(onClick = { confirmWrite = false; error = onWrite(url, overwrite); overwrite = false }) { Text("写入") } },
                dismissButton = { TextButton(onClick = { confirmWrite = false }) { Text("取消") } })
            if (confirmReconcile) AlertDialog(onDismissRequest = { confirmReconcile = false }, title = { Text("核对原卡") },
                text = { Text("请使用发生中断的原卡。") },
                confirmButton = { TextButton(onClick = { confirmReconcile = false; onReconcile() }) { Text("开始核对") } },
                dismissButton = { TextButton(onClick = { confirmReconcile = false }) { Text("取消") } })
            if (confirmExport) AlertDialog(onDismissRequest = { confirmExport = false }, title = { Text("导出记录") },
                text = { Text("文件包含标签网址及检测信息。") },
                confirmButton = { TextButton(onClick = { confirmExport = false; onExport() }) { Text("导出") } },
                dismissButton = { TextButton(onClick = { confirmExport = false }) { Text("取消") } })
            selected?.let { item -> AlertDialog(onDismissRequest = { selected = null }, title = { Text("记录详情") }, text = {
                SelectionContainer { Column(Modifier.verticalScroll(rememberScrollState())) {
                    DataRow("编号", item.sample); DataRow("结果", resultLabel(item.code)); DataRow("时间", localTime(item.recordedAt))
                    item.targetUrl?.let { DataRow("网址", it) }
                } }
            }, confirmButton = { TextButton(onClick = { selected = null }) { Text("关闭") } }) }
            selectedChip?.let { reading -> ChipDetails(reading) { selectedChip = null } }
        }
    }
}

private enum class IndicatorTone { Neutral, Info, Success, Warning, Error }

@Composable
private fun StatusBadge(label: String, tone: IndicatorTone) {
    val colors = MaterialTheme.colorScheme
    val dark = isSystemInDarkTheme()
    val (background, foreground) = when (tone) {
        Neutral -> colors.surfaceVariant to colors.onSurfaceVariant
        Info -> colors.primaryContainer to colors.onPrimaryContainer
        Success -> if (dark) Color(0xFF19392D) to Color(0xFF9AE0BC) else Color(0xFFE0F5E9) to Color(0xFF0A613C)
        Warning -> if (dark) Color(0xFF443221) to Color(0xFFFFD28F) else Color(0xFFFFF0DA) to Color(0xFF834509)
        Error -> colors.errorContainer to colors.onErrorContainer
    }
    Surface(color = background, contentColor = foreground, shape = RoundedCornerShape(50)) {
        Text(label, modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            fontWeight = FontWeight.Medium, style = MaterialTheme.typography.labelMedium)
    }
}

private fun resultTone(code: String, outcome: String) = when {
    code == "TAG_NONEMPTY" || outcome in setOf("UNKNOWN_RESULT", "WRITING") -> Warning
    outcome == "SUCCEEDED" -> Success
    outcome == "READ_OK" -> Info
    outcome == "FAILED" -> Error
    else -> Neutral
}

@Composable
private fun CenteredStatus(label: String, tone: IndicatorTone) {
    Box(Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite }, contentAlignment = Alignment.Center) {
        StatusBadge(label, tone)
    }
}

@Composable
private fun ChipDetails(reading: TagReading, close: () -> Unit) {
    AlertDialog(onDismissRequest = close, title = { Text("芯片详情") }, text = {
        SelectionContainer {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                reading.info.uid?.takeIf { it.isNotBlank() }?.let { DataRow("标识", it) }
                if (reading.info.ndefType == "org.nfcforum.ndef.type2") DataRow("类型", "NFC Type 2")
                DataRow("容量", reading.info.capacity?.let { "$it B" } ?: "未知")
                DataRow("可写", when (reading.info.writable) { true -> "是"; false -> "否"; null -> "未知" })
                DataRow("内容", when (reading.content) { ContentState.EMPTY -> "空白"; ContentState.NONEMPTY -> "已有内容"; ContentState.UNKNOWN -> "未知" })
                reading.records.forEach { record ->
                    val uri = record.uri
                    if (uri != null) DataRow("网址", uri)
                    else record.preview?.let { DataRow("文本", it) }
                }
            }
        }
    }, confirmButton = { TextButton(onClick = close) { Text("关闭") } })
}

@Composable
private fun NfcAvailability(state: WriterState) {
    when {
        !state.supported -> StatusBadge("不支持 NFC", Neutral)
        state.enabled -> StatusBadge("NFC 已开启", Success)
        else -> StatusBadge("NFC 未开启", Warning)
    }
}

@Composable
private fun WorkSurface(content: @Composable ColumnScope.() -> Unit) {
    Surface(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface, border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
    }
}

@Composable
private fun TagPrompt(title: String) {
    WorkSurface {
        Column(Modifier.fillMaxWidth().padding(vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp)) {
            Surface(shape = RoundedCornerShape(24.dp), color = MaterialTheme.colorScheme.primaryContainer) {
                Box(Modifier.size(80.dp), contentAlignment = Alignment.Center) { NfcMark(Modifier.size(46.dp)) }
            }
            Text(title, textAlign = TextAlign.Center, fontWeight = FontWeight.SemiBold,
                style = MaterialTheme.typography.titleMedium, modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
        }
    }
}

@Composable
private fun NfcMark(modifier: Modifier) {
    Image(painterResource(R.drawable.ic_nfc), contentDescription = null, modifier = modifier)
}

@Composable
private fun NativeField(value: String, label: String, enabled: Boolean, uri: Boolean = false, change: (String) -> Unit) {
    val currentChange by rememberUpdatedState(change)
    val currentValue by rememberUpdatedState(value)
    val textColor = MaterialTheme.colorScheme.onSurface.toArgb()
    val hintColor = MaterialTheme.colorScheme.onSurfaceVariant.toArgb()
    val strokeColor = MaterialTheme.colorScheme.outline.toArgb()
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        AndroidView(modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp), factory = { context ->
            EditText(context).apply {
                val scale = resources.displayMetrics.density
                inputType = InputType.TYPE_CLASS_TEXT or if (uri) InputType.TYPE_TEXT_VARIATION_URI else InputType.TYPE_TEXT_VARIATION_NORMAL
                setSingleLine(true)
                imeOptions = EditorInfo.IME_ACTION_DONE
                textSize = 16f
                minHeight = (56 * scale).toInt()
                setPadding((16 * scale).toInt(), (12 * scale).toInt(), (16 * scale).toInt(), (12 * scale).toInt())
                contentDescription = label
                background = GradientDrawable().apply {
                    cornerRadius = 4 * scale
                    setColor(android.graphics.Color.TRANSPARENT)
                    setStroke(scale.toInt().coerceAtLeast(1), strokeColor)
                }
                addTextChangedListener(object : TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                    override fun afterTextChanged(s: Editable?) { if (s.toString() != currentValue) currentChange(s.toString()) }
                })
                setOnEditorActionListener { _, action, _ ->
                    if (action == EditorInfo.IME_ACTION_DONE) {
                        (context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager).hideSoftInputFromWindow(windowToken, 0)
                        clearFocus(); true
                    } else false
                }
            }
        }, update = { field ->
            field.isEnabled = enabled
            field.setTextColor(textColor); field.setHintTextColor(hintColor)
            if (field.text.toString() != value) { field.setText(value); field.setSelection(value.length) }
        })
    }
}

@Composable
private fun DataRow(label: String, value: String, labelWidth: Dp = 56.dp) {
    Row(Modifier.fillMaxWidth().padding(vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(label, Modifier.width(labelWidth), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
    }
}
private fun resultLabel(code: String): String = when (code) {
    "READ_OK" -> "已读取"
    "VERIFIED", "RECONCILED_MATCH" -> "已写入"
    "TAG_NONEMPTY" -> "已有内容"
    "TAG_CAPACITY" -> "容量不足"
    "TAG_READ_ONLY" -> "只读标签"
    "TAG_NOT_NDEF" -> "不支持此标签"
    "WRITE_UNCERTAIN", "JOURNAL_FAILED", "WRITE_INTENT", "RECONCILE_READ_FAILED", "RECONCILE_TAG_MISMATCH" -> "待核对"
    "VERIFY_MISMATCH", "RECONCILED_MISMATCH" -> "内容不一致"
    "SESSION_PAUSED" -> "已取消"
    else -> "读取失败"
}
private fun localTime(value: String): String = runCatching {
    Instant.parse(value).atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern("MM-dd HH:mm:ss"))
}.getOrDefault(value)
