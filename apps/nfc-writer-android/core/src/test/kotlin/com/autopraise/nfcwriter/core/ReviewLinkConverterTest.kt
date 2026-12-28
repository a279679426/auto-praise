package com.autopraise.nfcwriter.core

import java.net.URI
import java.net.URLEncoder
import java.nio.charset.StandardCharsets
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class ReviewLinkConverterTest {
    private val local = ReviewLinkConverter { error("No network for full store links") }

    @Test fun convertsDianpingStoreShareTextWithoutSendingItToTheNetwork() {
        val result = local.convert("分享店铺 http://m.dianping.com/shopinfo/k1UqlGO6QTaq0r46?msource=Appshare2021")
        assertEquals("大众点评", result.platform)
        assertEquals("dianping://picassobox?contenttype=1&food=1&refertype=0&checkdraft=true" +
            "&ismodal=true&referid=k1UqlGO6QTaq0r46&dotsource=200&picassoid=ugc-addcontent-post%2Findex-bundle.js" +
            "&loadstrategy=1&present=true&isShowLoading=false&notitlebar=1&needLogin=true" +
            "&isshowloading=true&divaminversion=1.1.1137&disabledroplet=true", result.url)
    }

    @Test fun resolvesOnlyTheKnownShortLinkAndBuildsTheExactMeituanEditorUrl() {
        val storeRoute = "imeituan://www.meituan.com/mrn?mrn_biz=meishi&mrn_entry=food-poi&mrn_component=food-poi&poiId=1772363789&poiIdEncrypt=discard"
        val converter = ReviewLinkConverter { requested ->
            assertEquals(URI("https://dpurl.cn/PYr6OSjz"), requested)
            "https://w.dianping.com/cube/evoke/meituan.html?url=" +
                URLEncoder.encode(storeRoute, StandardCharsets.UTF_8.name()) + "&lch=discard"
        }
        val result = converter.convert("复制打开美团 http://dpurl.cn/PYr6OSjz?tracker=discard")
        assertEquals("美团", result.platform)
        assertEquals("imeituan://www.meituan.com/mrn?referType=164&mrn_entry=review-edit-page&source=101" +
            "&entryId=1772363789&isOreo=true&mrn_biz=group&referId=1772363789&referid=1772363789&refertype=164" +
            "&shopId=1772363789&bu_type=food&mrn_component=review-edit-page", result.url)
    }

    @Test fun rejectsUnsupportedOrAmbiguousInput() {
        listOf(
            "http://dpurl.cn.evil.example/PYr6OSjz",
            "https://user@dpurl.cn/PYr6OSjz",
            "https://dpurl.cn/PYr6OSjz/another",
            "https://m.dianping.com/deal/k1UqlGO6QTaq0r46",
            "dianping://shopinfo?shopuuid=first&shopuuid=second",
            "https://m.dianping.com/shop/one https://m.dianping.com/shop/two",
        ).forEach { assertThrows(IllegalArgumentException::class.java) { local.convert(it) } }
        val offPlatform = ReviewLinkConverter { "https://example.org/shop/123" }
        assertThrows(IllegalArgumentException::class.java) { offPlatform.convert("https://dpurl.cn/PYr6OSjz") }
    }
}
