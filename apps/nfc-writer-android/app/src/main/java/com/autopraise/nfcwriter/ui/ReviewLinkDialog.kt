package com.autopraise.nfcwriter.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.unit.dp
import com.autopraise.nfcwriter.PrivacyConsent
import com.autopraise.nfcwriter.core.ReviewEditorLink
import com.autopraise.nfcwriter.core.ReviewLinkConverter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.net.HttpURLConnection
import java.net.URI

@Composable
fun ReviewLinkDialog(onClose: () -> Unit) {
    var input by remember { mutableStateOf("") }
    var result by remember { mutableStateOf<ReviewEditorLink?>(null) }
    var message by remember { mutableStateOf("") }
    var working by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf(false) }
    val clipboard = LocalClipboardManager.current
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    val converter = remember(context) {
        val privacy = PrivacyConsent.from(context)
        ReviewLinkConverter { address -> shortLinkLocation(privacy, address) }
    }
    fun edited(value: String) {
        input = value.take(4096)
        result = null
        message = ""
        error = false
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text("评价链接转换") },
        text = {
            Column(
                Modifier.heightIn(max = 360.dp).verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedTextField(
                    value = input, onValueChange = ::edited, readOnly = working,
                    label = { Text("美团或大众点评店铺链接") },
                    modifier = Modifier.fillMaxWidth(), maxLines = 3,
                )
                TextButton(onClick = {
                    val pasted = clipboard.getText()?.text
                    if (pasted.isNullOrBlank()) {
                        message = "剪贴板没有文本。"
                        error = true
                    } else edited(pasted)
                }, enabled = !working) { Text("粘贴店铺链接") }
                result?.let { link ->
                    Text("${link.platform}评价页直达链接", style = MaterialTheme.typography.titleSmall)
                    SelectionContainer { Text(link.url) }
                    Text("把直达链接填入商家后台「评价设置」，提交审核。")
                    TextButton(onClick = {
                        clipboard.setText(AnnotatedString(link.url))
                        message = "已复制评价链接"
                        error = false
                    }) { Text("复制评价链接") }
                }
                if (message.isNotEmpty()) {
                    Text(message, color = if (error) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurface)
                }
            }
        },
        confirmButton = {
            TextButton(enabled = !working && input.isNotBlank(), onClick = {
                val value = input
                working = true
                result = null
                message = ""
                error = false
                scope.launch {
                    try {
                        result = withContext(Dispatchers.IO) { converter.convert(value) }
                    } catch (problem: IllegalArgumentException) {
                        message = problem.message ?: "无法转换这个店铺链接。"
                        error = true
                    } catch (_: java.io.IOException) {
                        message = "短链接暂时无法解析，请检查网络后重试。"
                        error = true
                    } finally {
                        working = false
                    }
                }
            }) { Text(if (working) "正在转换…" else "生成评价链接") }
        },
        dismissButton = { TextButton(onClick = onClose) { Text("关闭") } },
    )
}

private fun shortLinkLocation(privacy: PrivacyConsent, address: URI): String? {
    privacy.requireAccepted()
    val connection = address.toURL().openConnection() as HttpURLConnection
    val registration = privacy.register { connection.disconnect() }
    return try {
        connection.instanceFollowRedirects = false
        connection.useCaches = false
        connection.connectTimeout = 8000
        connection.readTimeout = 8000
        privacy.requireAccepted()
        if (connection.responseCode in 300..399) connection.getHeaderField("Location") else null
    } finally {
        registration.close()
        connection.disconnect()
    }
}
