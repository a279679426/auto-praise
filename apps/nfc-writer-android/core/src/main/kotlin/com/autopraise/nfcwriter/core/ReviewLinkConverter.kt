package com.autopraise.nfcwriter.core

import java.net.URI
import java.net.URLDecoder
import java.nio.charset.StandardCharsets
import java.util.Locale

data class ReviewEditorLink(val platform: String, val url: String)

class ReviewLinkConverter(private val shortLinkLocation: (URI) -> String?) {
    fun convert(input: String): ReviewEditorLink {
        val text = input.trim()
        require(text.length <= 4096) { "店铺链接太长，请只粘贴一条链接。" }
        val links = webLink.findAll(text).map { it.value.trimEnd('.', ',', ';', ')', ']', '，', '。', '；', '）') }.distinct().toList()
        require(links.size == 1) { "请粘贴一条美团或大众点评的店铺分享链接。" }
        val uri = parse(links.single())
        return when {
            uri.host.equals("dpurl.cn", true) -> resolveShortLink(uri)
            else -> fromStorePage(uri)
        }
    }

    private fun resolveShortLink(uri: URI): ReviewEditorLink {
        require(uri.scheme.lowercase(Locale.ROOT) in setOf("https", "http") &&
            shortPath.matches(uri.path.orEmpty())) { "美团短链接格式不正确，请重新分享店铺。" }
        // Short links are resolved over HTTPS. The redirect target is inspected locally.
        val location = shortLinkLocation(URI("https://dpurl.cn${uri.path}"))
            ?: throw IllegalArgumentException("没能解析这个短链接，请重新分享店铺或稍后再试。")
        return fromStorePage(parse(location))
    }

    private fun fromStorePage(uri: URI): ReviewEditorLink {
        val host = uri.host.orEmpty().lowercase(Locale.ROOT)
        if (uri.scheme.equals("dianping", true) && host == "shopinfo" && uri.path.orEmpty().isEmpty()) {
            val id = queryValue(uri, "shopuuid") ?: queryValue(uri, "id")
            return dianping(id)
        }
        if (uri.scheme.equals("imeituan", true)) return fromMeituanAppStore(uri)
        require(uri.scheme.equals("https", true) || uri.scheme.equals("http", true)) { unsupportedStore }
        if (host == "w.dianping.com" && uri.path == "/cube/evoke/meituan.html") {
            val store = queryValue(uri, "url")?.let(::parse)
                ?: throw IllegalArgumentException(unsupportedStore)
            return fromMeituanAppStore(store)
        }
        if (host == "m.dianping.com" || host == "www.dianping.com" || host == "dianping.com") {
            return dianping(dianpingPath.matchEntire(uri.path.orEmpty())?.groupValues?.get(1))
        }
        if (host == "i.meituan.com" || host == "www.meituan.com" || host == "meituan.com") {
            return meituan(meituanPath.matchEntire(uri.path.orEmpty())?.groupValues?.get(1))
        }
        throw IllegalArgumentException(unsupportedStore)
    }

    private fun fromMeituanAppStore(uri: URI): ReviewEditorLink {
        require(uri.scheme.equals("imeituan", true) && uri.host.equals("www.meituan.com", true) &&
            uri.path in listOf("/mrn", "/standardmrn") && queryValue(uri, "mrn_entry") == "food-poi") { unsupportedStore }
        return meituan(queryValue(uri, "poiId"))
    }

    private fun meituan(shopId: String?): ReviewEditorLink {
        require(shopId != null && meituanId.matches(shopId)) { "没有找到美团店铺编号，请粘贴店铺页的分享链接。" }
        return ReviewEditorLink("美团", "imeituan://www.meituan.com/mrn?referType=164&mrn_entry=review-edit-page&source=101" +
            "&entryId=$shopId&isOreo=true&mrn_biz=group&referId=$shopId&referid=$shopId&refertype=164" +
            "&shopId=$shopId&bu_type=food&mrn_component=review-edit-page")
    }

    private fun dianping(shopId: String?): ReviewEditorLink {
        require(shopId != null && dianpingId.matches(shopId)) { "没有找到大众点评店铺编号，请粘贴店铺页的分享链接。" }
        return ReviewEditorLink("大众点评", "dianping://picassobox?contenttype=1&food=1&refertype=0&checkdraft=true" +
            "&ismodal=true&referid=$shopId&dotsource=200&picassoid=ugc-addcontent-post%2Findex-bundle.js" +
            "&loadstrategy=1&present=true&isShowLoading=false&notitlebar=1&needLogin=true" +
            "&isshowloading=true&divaminversion=1.1.1137&disabledroplet=true")
    }

    private fun parse(value: String): URI {
        val uri = runCatching { URI(value) }.getOrElse { throw IllegalArgumentException("链接格式有误，请重新复制。") }
        require(!uri.host.isNullOrBlank() && uri.rawUserInfo == null && uri.port == -1) { "链接格式有误，请重新复制。" }
        return uri
    }

    private fun queryValue(uri: URI, name: String): String? {
        val matches = uri.rawQuery.orEmpty().split('&').mapNotNull {
            val (key, value) = it.split('=', limit = 2).let { parts -> parts[0] to parts.getOrNull(1) }
            if (key == name && value != null) URLDecoder.decode(value, StandardCharsets.UTF_8.name()) else null
        }
        require(matches.size <= 1) { "链接包含多个店铺参数，请重新复制。" }
        return matches.singleOrNull()
    }

    private companion object {
        const val unsupportedStore = "暂时无法识别这个链接，请复制美团或大众点评的餐饮店铺分享链接。"
        val webLink = Regex("""(?i)(?:https?://|imeituan://|dianping://)[^\s<>"'，。；！）】]+""")
        val shortPath = Regex("/[A-Za-z0-9_-]{1,64}")
        val meituanId = Regex("[0-9]{1,24}")
        val dianpingId = Regex("[A-Za-z0-9]{1,32}")
        val meituanPath = Regex("/(?:shop|poi)/([0-9]{1,24})/?")
        val dianpingPath = Regex("/(?:shop|shopinfo)/([A-Za-z0-9]{1,32})/?")
    }
}
