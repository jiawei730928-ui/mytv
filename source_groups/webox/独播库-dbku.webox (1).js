/**
 * 独播库 dbku.tv WeBox 脚本（散修 App）
 * 站点：https://www.dbku.tv/ ，独播库
 * 类型：WeBox，HTML 抓取，用 cheerio 解析
 * 已核实（2026-11-12，curl 实测）：
 * - 苹果 CMS 接口已关：/api.php/provide/vod/?ac=videolist 返回 404，只能 HTML 抓取。
 * - 分类：1 电影、2 连续剧、3 综艺、4 动漫、13 陆剧、15 日韩剧、14 台泰剧、21 短剧
 *   分类页 /vodtype/{id}.html 与 /vodshow/{id}-----------.html 都能打开（96 条）。
 * - 详情 /voddetail/{id}.html ，样本 149953 是《兰香如故》。
 * - 播放 /vodplay/{影片id}-{线路}-{集}.html ，样本 149953-1-1。
 * - 直链已核实：播放页 var player_data，encrypt:2，字段 "url" 是 base64 字符串，
 *   base64 解码后再 URL 解码，得到 https://vid.dbokutv.com/<日期>/<token>/chunklist.m3u8，
 *   实测 200、28KB、有效 #EXTM3U。WeBox 宿主没有 base64 工具，本脚本自带纯 JS 解码。
 * - 列表卡片封面在 <a class="...thumb lazyload" data-original="..."> 上，没有 <img>，
 *   本脚本先取 a 标签的 data-original/data-src（2026-11-12 在 zxzj 上修过同款 bug）。
 * 铁律：播放一律直链，提不到直链就报错，绝不回网页播放。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __SITE = "https://www.dbku.tv";
var __UA = "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36";

function __pageOf(cursor) {
    if (cursor === null || cursor === undefined || cursor === "" || cursor === "1") return 1;
    var n = parseInt(cursor, 10);
    return isNaN(n) || n < 1 ? 1 : n;
}

function __showUrl(tid, pg) {
    if (pg <= 1) return __SITE + "/vodshow/" + tid + "-----------.html";
    return __SITE + "/vodshow/" + tid + "--------" + pg + "---.html";
}

function __cleanText(s) {
    if (s === undefined || s === null) return "";
    return String(s).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
        .replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
}

function __b64decode(s) {
    var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var out = "";
    var clean = String(s || "").replace(/[^A-Za-z0-9+/=]/g, "");
    var i = 0;
    while (i < clean.length) {
        var c1 = chars.indexOf(clean.charAt(i++));
        var c2 = chars.indexOf(clean.charAt(i++));
        var c3 = chars.indexOf(clean.charAt(i++));
        var c4 = chars.indexOf(clean.charAt(i++));
        if (c1 < 0 || c2 < 0) break;
        out += String.fromCharCode((c1 << 2) | (c2 >> 4));
        if (c3 >= 0) out += String.fromCharCode(((c2 & 15) << 4) | (c3 >> 2));
        if (c4 >= 0) out += String.fromCharCode(((c3 & 3) << 6) | c4);
    }
    return out;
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
    id: "user.dbku-tv",
    name: "独播库",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "1", label: "电影"},
                {value: "2", label: "连续剧"},
                {value: "3", label: "综艺"},
                {value: "4", label: "动漫"},
                {value: "13", label: "陆剧"},
                {value: "15", label: "日韩剧"},
                {value: "14", label: "台泰剧"},
                {value: "21", label: "短剧"}
            ],
            default: "1"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "1";
        var url = __showUrl(String(cat), page);
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(r.data);
        var out = [];
        var seen = {};
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            if (href.indexOf("/voddetail/") < 0) return;
            var m = href.match(/\/voddetail\/(\d+)\.html/);
            if (!m) return;
            var id = m[1];
            if (seen[id]) return;
            seen[id] = true;
            var title = $(el).attr("title") || "";
            if (!title) title = $(el).find("img").attr("alt") || "";
            if (!title) title = __cleanText($(el).text());
            var imgEl = $(el).find("img").first();
            var pic = imgEl.attr("data-src") || imgEl.attr("data-original") || imgEl.attr("data-lazy-src") || imgEl.attr("src") || "";
            if (!pic) pic = $(el).attr("data-original") || $(el).attr("data-src") || $(el).attr("data-lazy-src") || "";
            if (!pic && imgEl.attr("srcset")) pic = String(imgEl.attr("srcset")).split(",")[0].split(" ")[0];
            if (pic && pic.indexOf("load.gif") >= 0) pic = "";
            var remark = "";
            var spans = $(el).find("span");
            if (spans.length) remark = __cleanText($(spans[spans.length - 1]).text());
            out.push(__card(id, title, pic ? ctx.url.resolve(pic, __SITE) : "", remark));
        });
        var next = out.length ? String(page + 1) : null;
        return {items: out, nextCursor: next};
    },

    search: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var url = __SITE + "/vodsearch/-------------.html?wd=" + encodeURIComponent(kw) + "&submit=";
        if (page > 1) url += "&pg=" + page;
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) return {items: [], nextCursor: null};
        var $ = ctx.html.load(r.data);
        var out = [];
        var seen = {};
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            if (href.indexOf("/voddetail/") < 0) return;
            var m = href.match(/\/voddetail\/(\d+)\.html/);
            if (!m) return;
            var id = m[1];
            if (seen[id]) return;
            seen[id] = true;
            var title = $(el).attr("title") || $(el).find("img").attr("alt") || __cleanText($(el).text());
            var imgEl2 = $(el).find("img").first();
            var pic = imgEl2.attr("data-src") || imgEl2.attr("data-original") || imgEl2.attr("data-lazy-src") || imgEl2.attr("src") || "";
            if (!pic) pic = $(el).attr("data-original") || $(el).attr("data-src") || $(el).attr("data-lazy-src") || "";
            if (pic.indexOf("load.gif") >= 0) pic = "";
            out.push(__card(id, title, pic ? ctx.url.resolve(pic, __SITE) : "", ""));
        });
        return {items: out, nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = String(req.id || "").replace(/^.*\//, "").replace(/\.html.*$/, "");
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var url = __SITE + "/voddetail/" + id + ".html";
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(r.data);
        var title = __cleanText($("h1").first().text());
        if (!title) title = __cleanText($("title").first().text());
        var cover = "";
        $("img").each(function (i, el) {
            if (cover) return;
            var src = $(el).attr("data-src") || $(el).attr("data-original") || $(el).attr("data-lazy-src") || $(el).attr("src") || "";
            if (src && src.indexOf("load.gif") < 0) cover = src;
        });
        var bodyText = __cleanText($("body").text());
        var desc = "";
        var di = bodyText.indexOf("简介：");
        if (di >= 0) desc = bodyText.slice(di + 3, di + 503);
        var lineNames = [];
        var nm;
        var reName = /(播放线路\d+)/g;
        while ((nm = reName.exec(r.data)) !== null) lineNames.push(nm[1]);
        var byLine = {};
        var order = [];
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            var m = href.match(/\/vodplay\/(\d+)-(\d+)-(\d+)\.html/);
            if (!m) return;
            var lineIdx = parseInt(m[2], 10);
            var epName = __cleanText($(el).text()) || ("第" + m[3] + "集");
            if (!byLine[lineIdx]) { byLine[lineIdx] = []; order.push(lineIdx); }
            byLine[lineIdx].push({name: epName, id: ctx.url.resolve(href, __SITE)});
        });
        order.sort(function (a, b) { return a - b; });
        var lines = [];
        for (var j = 0; j < order.length; j++) {
            var li = order[j];
            lines.push({name: lineNames[li - 1] || ("线路" + li), id: "line" + li, episodes: byLine[li]});
        }
        if (!lines.length) ctx.fail("NOT_FOUND", "没有找到播放线路");
        var groups = __toGroups(lines, "series");
        if (!groups.length) ctx.fail("NOT_FOUND", "没有找到播放线路");
        return {id: id, title: title || id, kind: "series", poster: __poster(cover, ctx), summary: desc || "", groups: groups};
    },

    play: async function (ctx, req) {
        var playUrl = String(req.episodeId || "");
        if (!playUrl) ctx.fail("NOT_FOUND", "未取到播放地址");
        if (playUrl.indexOf("http") !== 0) playUrl = ctx.url.resolve(playUrl, __SITE);
        if (/\.(m3u8|mp4|flv|mkv|ts|mpd|mov)(\?|#|$)/i.test(playUrl)) {
            return {sources: [{id: "0", name: "直链", url: playUrl, mime: playUrl.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}}]};
        }
        var r = await ctx.http.get(playUrl, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "未取到直链");
        var pidx = r.data.indexOf("player_data");
        if (pidx < 0) ctx.fail("NOT_FOUND", "未取到直链");
        var um = r.data.slice(pidx, pidx + 3000).match(/"url"\s*:\s*"([^"]+)"/);
        if (!um || !um[1]) ctx.fail("NOT_FOUND", "未取到直链");
        var dec = __b64decode(um[1]);
        if (!dec) ctx.fail("NOT_FOUND", "未取到直链");
        try { dec = decodeURIComponent(dec); } catch (e) {}
        if (!/\.(m3u8|mp4)(\?|#|$)/i.test(dec)) ctx.fail("NOT_FOUND", "未取到直链");
        return {sources: [{id: "0", name: "直链", url: dec, mime: dec.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": playUrl}}]};
    }
});
