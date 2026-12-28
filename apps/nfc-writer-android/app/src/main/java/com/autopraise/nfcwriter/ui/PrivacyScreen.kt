package com.autopraise.nfcwriter.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.unit.dp
import com.autopraise.nfcwriter.BuildConfig

@Composable
fun PrivacyScreen(onAgree: () -> Boolean) {
    var declined by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable { mutableStateOf(false) }
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) darkColorScheme() else lightColorScheme()) {
        Surface(modifier = Modifier.fillMaxSize()) {
            Box(Modifier.fillMaxSize().safeDrawingPadding(), contentAlignment = Alignment.TopCenter) {
                Column(
                    Modifier.widthIn(max = 560.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text("NFC Link 隐私说明", style = MaterialTheme.typography.headlineSmall)
                    if (declined) {
                        Text("工作台已停用。你仍可查看隐私说明，或重新选择是否同意。")
                        PolicyLink()
                        OutlinedButton(onClick = { declined = false }) { Text("重新查看隐私说明") }
                    } else {
                        PolicyDetails()
                        if (error) Text("未能保存同意状态，请重试。", color = MaterialTheme.colorScheme.error)
                        Button(onClick = { error = !onAgree() }, modifier = Modifier.fillMaxWidth()) { Text("同意") }
                        OutlinedButton(
                            onClick = { declined = true; error = false },
                            modifier = Modifier.fillMaxWidth(),
                        ) { Text("不同意") }
                    }
                }
            }
        }
    }
}

@Composable
fun PrivacySettings(onClose: () -> Unit, onRevoke: () -> Unit) {
    var confirming by rememberSaveable { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(if (confirming) "撤回隐私同意" else "隐私说明") },
        text = {
            if (confirming) {
                Text("撤回后将停止工作台和数据同步。你的配对和已有记录会保留，撤回不会删除已同步的数据。")
            } else {
                Column(Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    PolicyDetails()
                }
            }
        },
        confirmButton = {
            if (confirming) TextButton(onClick = { onClose(); onRevoke() }) { Text("确认撤回") }
            else TextButton(onClick = onClose) { Text("关闭") }
        },
        dismissButton = {
            if (confirming) TextButton(onClick = { confirming = false }) { Text("取消") }
            else TextButton(onClick = { confirming = true }) { Text("撤回同意") }
        },
    )
}

@Composable
private fun PolicyDetails() {
    Text("NFC Link 用于检测和写入 NFC 标签。同意后，工作台才会启用。")
    Text("终端配对会向你配置的服务发送设备厂商、型号、系统和应用版本及 NFC 能力，用于识别和管理写卡终端。")
    Text("检测和写入会保存标签编号、卡片状态、读回网址及操作结果。终端已配对时，相关记录会同步到服务，网络恢复后可补传待上传结果。")
    Text("使用评价链接转换时，店铺网址通常在本机解析。美团短链接需要连接短链接服务以获取公开店铺编号。")
    Text("你可以从工作台顶部的「隐私」撤回同意。撤回会停止读写和上传，并保留已有记录和配对。")
    PolicyLink()
}

@Composable
private fun PolicyLink() {
    if (BuildConfig.PRIVACY_POLICY_URL.isEmpty()) return
    val uriHandler = LocalUriHandler.current
    var unavailable by remember { mutableStateOf(false) }
    TextButton(onClick = {
        unavailable = runCatching { uriHandler.openUri(BuildConfig.PRIVACY_POLICY_URL) }.isFailure
    }) { Text("查看完整隐私政策") }
    if (unavailable) Text("无法打开隐私政策，请稍后重试。", color = MaterialTheme.colorScheme.error)
}
