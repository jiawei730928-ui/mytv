/**
 * 海天影视 seaskytv.com WeBox 脚本（散修 App）
 * 站点：https://www.seaskytv.com/ ，海天影视
 * 类型：WeBox，MacCMS 风格 HTML 抓取，用 cheerio 解析
 * 已核实（2026-11-12，侦察捕获 + curl 现测）：
 * - 首页标题“海天影视”；api.php 与 wp-json 均 404，不走接口。
 * - 分类 /index.php/vod/type/id/{id}.html：1 电影、2 电视剧、3 综艺、4 动漫，
 *   另有 10 恐怖、13 国产、14 港台、15 日韩、16 欧美、20 泰剧等子分类；
 *   第 2 页 /index.php/vod/type/id/1/page/2.html 实测 200 且内容不同。
 * - 列表卡片：<a class="vodlist_thumb lazyload"
 *   href="/index.php/vod/detail/id/{id}.html" title="{片名}"
 *   data-original="{封面}">，角标在 <span class="pic_text"> 里。
 * - 详情 /index.php/vod/detail/id/{id}.html；选集是
 *   /index.php/vod/play/id/{影片}/sid/{线路}/nid/{集}.html，集名在链接文字里，
 *   样本电视剧 75378《若你说出愿望》单线路 16 集。
 * - 搜索 /index.php/vod/search/wd/{关键词}.html，样本“变形金刚”有结果。
 * - 播放 /index.php/vod/play/id/{id}/sid/{s}/nid/{n}.html，
 *   播放页含 var player_aaaa={...}，其顶层 "url" 就是直链 m3u8，
 *   样本 11795：https://play.xluuss.com/play/7axXnGra/index.m3u8，
 *   from 为 xlm3u8、encrypt 为 0；该 m3u8 现测 HEAD 200，
 *   Content-Type 为 application/vnd.apple.mpegurl。
 * - 注意：播放页在 player_aaaa 之前还有别的 "url" 字段
 *   （如 maccms 配置里的 "url":"www.seaskytv.com"），必须先定位
 *   player_aaaa 再取其 url，直接全文取第一个 "url" 会取错。
 * - 铁律：播放一律直链。play 先取 player_aaaa.url，是 m3u8/mp4 就直接回；
 *   不是媒体地址才再取一层嵌页提 m3u8/mp4，提不到就报错，
 *   绝不回网页播放。
 * 宿主规则：
 * - 第一页 cursor 要同时认 null 和 "1"，两者都是第 1 页。
 * - ctx.url.resolve 的参数顺序是 (url, base)，不要写反。
 * - ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 *   ctx.fail 只有 2 个参数。
 * - play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链，其余走网页。
 */
var __SITE = "https://www.seaskytv.com";
var __UA = "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36";

function __pageOf(cursor) {
    if (cursor === null || cursor === undefined || cursor === "" || cursor === "1") return 1;
    var n = parseInt(cursor, 10);
    return isNaN(n) || n < 1 ? 1 : n;
}

function __cleanText(s) {
    if (s === undefined || s === null) return "";
    return String(s).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'").replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
}

function __unesc(s) {
    return String(s || "").replace(/\\\//g, "/").replace(/\\u0026/g, "&");
}

function __typeUrl(tid, pg) {
    if (pg <= 1) return __SITE + "/index.php/vod/type/id/" + tid + ".html";
    return __SITE + "/index.php/vod/type/id/" + tid + "/page/" + pg + ".html";
}

function __parseList($, ctx) {
    var out = [];
    var seen = {};
    $("a.vodlist_thumb").each(function (i, el) {
        var href = $(el).attr("href") || "";
        var m = href.match(/\/index\.php\/vod\/detail\/id\/(\d+)\.html/);
        if (!m) return;
        var id = m[1];
        if (seen[id]) return;
        seen[id] = true;
        var title = $(el).attr("title") || "";
        if (!title) title = $(el).find("img").attr("alt") || "";
        if (!title) title = __cleanText($(el).text());
        if (!title) return;
        var pic = $(el).attr("data-original") || $(el).attr("data-src") || $(el).attr("src") || "";
        if (!pic || pic === "/") pic = $(el).find("img").attr("data-original") || $(el).find("img").attr("src") || "";
        if (pic === "/") pic = "";
        var remark = __cleanText($(el).find(".pic_text").first().text());
        out.push(__card(id, title, pic ? ctx.url.resolve(pic, __SITE) : "", remark));
    });
    return out;
}

function __playerUrl(html) {
    if (!html) return "";
    var idx = html.indexOf("player_aaaa");
    if (idx < 0) return "";
    var start = html.indexOf("{", idx);
    if (start < 0) return "";
    var depth = 0;
    var k = start;
    var inStr = false;
    var esc = false;
    while (k < html.length) {
        var ch = html.charAt(k);
        if (inStr) {
            if (esc) esc = false;
            else if (ch === "\\") esc = true;
            else if (ch === '"') inStr = false;
        } else {
            if (ch === '"') inStr = true;
            else if (ch === "{") depth++;
            else if (ch === "}") {
                depth--;
                if (depth === 0) break;
            }
        }
        k++;
    }
    if (depth !== 0) return "";
    var objText = html.slice(start, k + 1);
    try {
        var obj = JSON.parse(objText);
        if (obj && obj.url) return __unesc(obj.url);
    } catch (e) {}
    var um = objText.match(/"url"\s*:\s*"([^"]+)"/);
    return um ? __unesc(um[1]) : "";
}

function __extractDirect(html) {
    if (!html) return "";
    var m = html.match(/https?:\\?\/\\?\/[^"'\\\s]+\.m3u8[^"'\\\s]*/);
    if (m && m[0]) return __unesc(m[0]);
    var list = html.match(/https?:\\?\/\\?\/[^"'\\\s]+\.mp4[^"'\\\s]*/g);
    if (list) {
        for (var i = 0; i < list.length; i++) {
            var u = __unesc(list[i]);
            if (u.indexOf("preview.mp4") < 0) return u;
        }
    }
    return "";
}


/* 原生宿主契约（2026-11-12）：card 只认 id/title/kind/poster/subtitle/rating，
   kind 限 movie/series/live/unknown；detail 只认 {id,title,kind,poster,summary,groups}。 */
function __card(id, title, poster, subtitle) {
    var t = __cleanText(title);
    if (!t) t = String(id || "");
    if (t.length > 240) t = t.slice(0, 240);
    var p = poster || "";
    if (p.indexOf("http") !== 0) p = "";
    return {id: String(id || ""), title: t, kind: "movie", poster: p, subtitle: String(subtitle || "")};
}

function __poster(u, ctx) {
    if (!u) return "";
    var p = ctx.url.resolve(u, __SITE);
    if (p.indexOf("http") !== 0) return "";
    return p;
}

function __toGroups(lines, kind) {
    var groups = [];
    for (var i = 0; i < (lines || []).length; i++) {
        var ln = lines[i] || {};
        var gname = __cleanText(ln.name || "") || ("线路" + (i + 1));
        var gid = String(ln.id || "") || ("group" + (i + 1));
        var eps = [];
        var seen = {};
        var src = ln.episodes || [];
        for (var j = 0; j < src.length; j++) {
            var e = src[j] || {};
            var eid = String(e.id || "");
            if (!eid || seen[eid]) continue;
            seen[eid] = true;
            var ename = __cleanText(e.name || "") || eid;
            if (!ename) ename = "第" + (j + 1) + "集";
            eps.push({id: eid, name: ename});
            if (kind === "movie" && eps.length >= 1) break;
        }
        if (!eps.length) continue;
        groups.push({id: gid, name: gname, episodes: eps});
    }
    return groups;
}

WeBox.define({
    api: "1.1",
    id: "user.seaskytv-com",
    name: "海天影视",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "1", label: "电影"},
                {value: "2", label: "电视剧"},
                {value: "3", label: "综艺"},
                {value: "4", label: "动漫"},
                {value: "10", label: "恐怖"},
                {value: "13", label: "国产"},
                {value: "14", label: "港台"},
                {value: "15", label: "日韩"},
                {value: "16", label: "欧美"},
                {value: "20", label: "泰剧"}
            ],
            default: "1"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "1";
        var url = __typeUrl(String(cat), page);
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(r.data);
        var items = __parseList($, ctx);
        var next = items.length ? String(page + 1) : null;
        return {items: items, nextCursor: next};
    },

    search: async function (ctx, req) {
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var url = __SITE + "/index.php/vod/search/wd/" + encodeURIComponent(kw) + ".html";
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) return {items: [], nextCursor: null};
        var $ = ctx.html.load(r.data);
        return {items: __parseList($, ctx), nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = String(req.id || "").replace(/^.*\//, "").replace(/\.html.*$/, "");
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var url = __SITE + "/index.php/vod/detail/id/" + id + ".html";
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(r.data);
        var title = $("a.vodlist_thumb").first().attr("title") || "";
        if (!title) {
            var t = $("title").first().text() || "";
            title = __cleanText(t).replace(/ - 海天影视.*$/, "");
            var us = title.indexOf("_");
            if (us > 0) title = title.slice(0, us);
        }
        var cover = $("a.vodlist_thumb").first().attr("data-original") || "";
        if (!cover) cover = $("a.vodlist_thumb img").first().attr("data-original") || $("a.vodlist_thumb img").first().attr("src") || "";
        var bodyText = __cleanText($("body").text());
        var desc = "";
        var di = bodyText.indexOf("简介");
        if (di >= 0) desc = bodyText.slice(di + 2, di + 502);
        var byLine = {};
        var order = [];
        var seenEp = {};
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            var m = href.match(/\/index\.php\/vod\/play\/id\/(\d+)\/sid\/(\d+)\/nid\/(\d+)\.html/);
            if (!m) return;
            var lineIdx = parseInt(m[2], 10);
            var nid = m[3];
            var key = lineIdx + "-" + nid;
            if (seenEp[key]) return;
            seenEp[key] = true;
            var epName = __cleanText($(el).text()) || ("第" + nid + "集");
            if (!byLine[lineIdx]) { byLine[lineIdx] = []; order.push(lineIdx); }
            byLine[lineIdx].push({name: epName, id: ctx.url.resolve(href, __SITE)});
        });
        order.sort(function (a, b) { return a - b; });
        var lines = [];
        for (var j = 0; j < order.length; j++) {
            var li = order[j];
            lines.push({name: "线路" + li, id: "line" + li, episodes: byLine[li]});
        }
        if (!lines.length) ctx.fail("NOT_FOUND", "没有找到播放线路");
        var groups = __toGroups(lines, "series");
        if (!groups.length) ctx.fail("NOT_FOUND", "没有找到播放线路");
        return {id: id, title: __cleanText(title) || id, kind: "series", poster: __poster(cover, ctx), summary: desc || "", groups: groups};
    },

    play: async function (ctx, req) {
        var playUrl = String(req.episodeId || "");
        if (!playUrl) ctx.fail("NOT_FOUND", "未取到播放地址");
        if (playUrl.indexOf("http") !== 0) playUrl = ctx.url.resolve(playUrl, __SITE);
        if (/\.(m3u8|mp4|flv|mkv|ts|mpd|mov)(\?|#|$)/i.test(playUrl)) {
            return {sources: [{id: "0", name: "直链", url: playUrl, mime: playUrl.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}}]};
        }
        var html = "";
        for (var t = 0; t < 2 && !html; t++) {
            var r = await ctx.http.get(playUrl, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
            if (r.status === 200 && r.data) html = r.data;
        }
        if (!html) ctx.fail("NOT_FOUND", "未取到直链");
        var embed = __playerUrl(html);
        if (!embed) ctx.fail("NOT_FOUND", "未取到直链");
        if (embed.indexOf("pan.baidu.com") >= 0) ctx.fail("NOT_FOUND", "该线路是网盘，不是视频直链");
        if (/\.(m3u8|mp4)(\?|#|$)/i.test(embed)) {
            return {sources: [{id: "0", name: "直链", url: embed, mime: embed.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": playUrl}}]};
        }
        var direct = "";
        for (var k = 0; k < 2 && !direct; k++) {
            var r2 = await ctx.http.get(embed, {responseType: "text", headers: {"User-Agent": __UA, "Referer": playUrl}, timeoutMs: 15000});
            if (r2.status === 200 && r2.data) direct = __extractDirect(r2.data);
        }
        if (!direct) ctx.fail("NOT_FOUND", "未取到直链");
        return {sources: [{id: "0", name: "直链", url: direct, mime: direct.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": embed}}]};
    }
});
