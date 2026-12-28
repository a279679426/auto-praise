package com.autopraise.nfcwriter

import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Rect
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.uiautomator.By
import androidx.test.uiautomator.Direction
import androidx.test.uiautomator.StaleObjectException
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiObject2
import androidx.test.uiautomator.Until
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class ReviewEditorTest {
    private data class Platform(
        val packageName: String,
        val scheme: String,
        val host: String,
        val ratingLabels: List<String>,
    )

    private val instrumentation = InstrumentationRegistry.getInstrumentation()
    private val args = InstrumentationRegistry.getArguments()
    private val device = UiDevice.getInstance(instrumentation)

    private val platform get() = when (args.getString("platform")) {
        "meituan" -> Platform("com.sankuai.meituan", "imeituan", "www.meituan.com",
            listOf("很糟", "较差", "一般", "不错", "超赞"))
        "dianping" -> Platform("com.dianping.v1", "dianping", "picassobox",
            listOf("很糟糕", "较差", "一般", "还可以", "很棒"))
        else -> error("请指定 platform=meituan 或 dianping")
    }

    @Test
    fun fillAndReadBackChineseDraft() {
        openReview()
        val editor = device.findObjects(By.pkg(platform.packageName).clazz("android.widget.EditText"))
            .filter { isPlaceholder(it.text) }
            .singleOrNull() ?: error("找不到唯一的空白评价文案框，未写入")
        try {
            editor.text = draft
            assertTrue("评价框未返回测试文案", device.wait(Until.hasObject(draftSelector()), timeout))
            assertEquals(draft, device.findObject(draftSelector()).text)
        } finally {
            device.findObject(draftSelector())?.clear()
            assertTrue("未确认测试文案已清除", device.wait(Until.gone(draftSelector()), timeout))
        }
        report("评价文案", "中文文案写入、读回并清除")
    }

    @Test
    fun identifyRatingsAndVerifyFiveStars() {
        openReview()
        val labels = platform.ratingLabels
        val selectedHighestLabel = if (platform.scheme == "dianping") "超预期" else labels.last()
        val first = By.pkg(platform.packageName).text(labels.first())
        val scroll = By.pkg(platform.packageName).scrollable(true)
        repeat(3) {
            if (!device.hasObject(first)) device.findObject(scroll)?.scroll(Direction.UP, 0.85f)
        }
        val firstLabel = device.findObject(first) ?: error("无法定位总评区域")
        val rowBounds = firstLabel.visibleBounds
        val ratings = labels.map { label ->
            val names = if (label == labels.last()) listOf(label, selectedHighestLabel).distinct() else listOf(label)
            names.flatMap { device.findObjects(By.pkg(platform.packageName).text(it)) }
                .filter { it.visibleBounds.centerY() in rowBounds.top..rowBounds.bottom }
                .singleOrNull()
                ?: error("总评缺少唯一选项：$label")
        }
        assertTrue("总评选项未按顺序排列", ratings.zipWithNext().all { (a, b) ->
            a.visibleCenter.x < b.visibleCenter.x
        })
        val highest = ratings.last()
        val alreadyFive = isSelected(highest) ||
            (highest.text == selectedHighestLabel && selectedHighestLabel != labels.last())
        val control = generateSequence(highest) { it.parent }.firstOrNull { node ->
            node.isClickable && node.visibleBounds.width() <= device.displayWidth / 3 &&
                node.visibleBounds.height() <= device.displayHeight / 4 &&
                labels.dropLast(1).none { node.hasObject(By.text(it)) } &&
                !node.hasObject(By.text("发布"))
        }
        if (!alreadyFive) {
            if (control != null) {
                assertFalse("发布控件不能作为评分目标", control.text == "发布")
                control.click()
            } else {
                assumeTrue("五星未暴露独立的可点击控件，未尝试猜测坐标", platform.scheme == "dianping")
                val centerX = highest.parent?.visibleCenter?.x ?: error("找不到五星选项列")
                val candidate = device.findObjects(By.pkg(platform.packageName).clickable(true))
                    .filter {
                        val region = it.visibleBounds
                        centerX in region.left until region.right && region.top in rowBounds.bottom..(rowBounds.bottom + rowBounds.height()) &&
                            region.height() in rowBounds.height()..(rowBounds.height() * 4) && !it.hasObject(By.text("发布"))
                    }.singleOrNull() ?: error("未能唯一定位大众点评总评点击区域")
                assertTrue("无法点击大众点评的五星选项", device.click(centerX, candidate.visibleCenter.y))
            }
            assertTrue("未能读回五星选中状态", waitForSelection {
                val selected = device.findObject(By.pkg(platform.packageName).text(selectedHighestLabel))
                selected != null && (selectedHighestLabel != labels.last() || isSelected(selected))
            })
        }
        report("总评", fiveStarResult(alreadyFive))
    }

    @Test
    fun fillAndVerifySubratings() {
        openReview()
        val dimensions = if (platform.scheme == "dianping") {
            listOf("口味", "环境", "服务")
        } else {
            listOf("口味", "服务", "性价比", "环境")
        }
        val first = By.pkg(platform.packageName).text(dimensions.first())
        repeat(3) {
            if (device.findObjects(first).none { !it.visibleBounds.isEmpty }) {
                device.findObject(By.pkg(platform.packageName).scrollable(true))
                    ?.scroll(Direction.UP, 0.85f)
            }
        }
        for (dimension in dimensions) {
            var located: List<Rect>? = null
            assertTrue("无法唯一定位 $dimension 的五颗星", waitForSelection {
                located = subratingStars(dimension)
                located != null
            })
            val stars = checkNotNull(located)
            val alreadyFive = allStarsHighlighted(stars)
            if (!alreadyFive) {
                val fifthStar = stars.last()
                // 大众点评将一颗星的左右区域分别用于半星和整星。
                val tapX = if (platform.scheme == "dianping") {
                    fifthStar.right - (fifthStar.width() / 20).coerceAtLeast(1)
                } else {
                    fifthStar.centerX()
                }
                assertTrue("无法点击 $dimension 的第五颗星", device.click(tapX, fifthStar.centerY()))
            }
            assertTrue("$dimension 未显示五颗整星", waitForSelection {
                subratingStars(dimension)?.let(::allStarsHighlighted) == true
            })
            report(dimension, fiveStarResult(alreadyFive))
        }
    }

    private fun subratingStars(dimension: String): List<Rect>? = try {
        val labels = device.findObjects(By.pkg(platform.packageName).text(dimension))
            .map { it.visibleBounds }.filter { !it.isEmpty }.distinct()
        val images = device.findObjects(By.pkg(platform.packageName).clazz("android.widget.ImageView"))
            .map { it.visibleBounds }.filter { !it.isEmpty }.distinct()
        labels.map { label ->
            images.filter { image ->
                image.left >= label.right && label.centerY() in image.top until image.bottom &&
                    image.width() == image.height() && image.height() in label.height()..(label.height() * 3)
            }.sortedBy { it.left }
        }.singleOrNull { stars -> stars.size == 5 && stars.zipWithNext().all { (a, b) -> a.right <= b.left } }
    } catch (_: StaleObjectException) {
        // A star selection redraws the panel. Retry against the updated UI hierarchy.
        null
    }

    private fun allStarsHighlighted(stars: List<Rect>): Boolean {
        val screenshot = instrumentation.uiAutomation.takeScreenshot() ?: return false
        return try {
            stars.all { hasHighlight(screenshot, it) }
        } finally {
            screenshot.recycle()
        }
    }

    private fun hasHighlight(bitmap: Bitmap, bounds: Rect): Boolean {
        if (bounds.left < 0 || bounds.top < 0 || bounds.right > bitmap.width ||
            bounds.bottom > bitmap.height) return false
        if (platform.scheme == "imeituan") {
            val insetX = bounds.width() / 4
            val insetY = bounds.height() / 4
            return highlightedPixels(bitmap, bounds.left + insetX, bounds.top + insetY,
                bounds.width() - 2 * insetX, bounds.height() - 2 * insetY, 5)
        }
        val width = (bounds.width() / 5).coerceAtLeast(1)
        val height = (bounds.height() / 3).coerceAtLeast(1)
        val top = bounds.centerY() - height / 2
        return highlightedPixels(bitmap, bounds.centerX() - width - 1, top, width, height) &&
            highlightedPixels(bitmap, bounds.centerX() + 1, top, width, height)
    }

    private fun highlightedPixels(
        bitmap: Bitmap,
        left: Int,
        top: Int,
        width: Int,
        height: Int,
        minimumCoverageDivisor: Int = 3,
    ): Boolean {
        val pixels = IntArray(width * height)
        bitmap.getPixels(pixels, 0, width, left, top, width, height)
        return pixels.count {
            Color.red(it) >= 185 && Color.red(it) - Color.green(it) >= 40 &&
                Color.green(it) - Color.blue(it) >= 15
        } * minimumCoverageDivisor >= pixels.size
    }

    private fun report(field: String, result: String) {
        instrumentation.sendStatus(2, Bundle().apply {
            putString("reviewCheck", "${platform.packageName} $field：$result")
        })
    }

    private fun fiveStarResult(alreadyFive: Boolean): String =
        if (alreadyFive) "读回已有五星" else "点击后读回五星"

    private fun openReview() {
        // Default Android test runs never touch real review screens without an explicit link.
        val supplied = args.getString("reviewUrl")
        assumeTrue("需要显式提供测试门店的 reviewUrl", !supplied.isNullOrBlank())
        val link = Uri.parse(supplied)
        val destination = platform
        require(link.scheme == destination.scheme && link.host == destination.host && link.fragment == null)
        when (destination.scheme) {
            "imeituan" -> require(link.path == "/mrn" &&
                link.getQueryParameter("mrn_entry") == "review-edit-page" &&
                link.getQueryParameter("mrn_component") == "review-edit-page")
            "dianping" -> require(link.getQueryParameter("picassoid") == "ugc-addcontent-post/index-bundle.js")
        }
        instrumentation.targetContext.startActivity(
            Intent(Intent.ACTION_VIEW, link).setPackage(destination.packageName)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
        )
        assertTrue("未进入平台评价编辑页", device.wait(
            Until.hasObject(By.pkg(destination.packageName).text("发布")), timeout,
        ))
    }

    private fun draftSelector() =
        By.pkg(platform.packageName).clazz("android.widget.EditText").text(draft)

    private fun isPlaceholder(text: String?): Boolean =
        text?.let { it.startsWith("说说菜品") || it.startsWith("大家都在问：") } == true

    private fun isSelected(node: UiObject2?) =
        node?.let { it.isSelected || it.isChecked || it.parent?.isSelected == true } == true

    private fun waitForSelection(selected: () -> Boolean): Boolean {
        val end = SystemClock.uptimeMillis() + timeout
        do {
            if (selected()) return true
            SystemClock.sleep(250)
        } while (SystemClock.uptimeMillis() < end)
        return false
    }

    private companion object {
        const val timeout = 12_000L
        const val draft = "自动化验收测试文案，请勿发布。"
    }
}
