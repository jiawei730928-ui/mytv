/**
 * 饭搭子影视 fdzys.net WeBox 脚本（散修 App）
 * 站点：https://fdzys.net/ ，饭搭子影视
 * 类型：WeBox，HTML 抓取，用 cheerio 解析
 * 已核实（2026-11-12，curl 实测）：
 * - 苹果 CMS 接口已关：/api.php/provide/ 返回 404，只能 HTML 抓取。
 * - 分类是 slug：movie 电影、tv 电视剧、dongman 动漫、zongyi 综艺、tiyu 体育、duanju 短剧，
 *   分类页 /movie、/tv……，翻页 /movie?page=2（翻页字节数与第 1 页相同，翻页未完全确认）。
 * - 详情 /{分类}/{slug} ，样本 /movie/chu-ru-ping-an 是《出入平安》，
 *   /tv/jia-jin-cha 是电视剧。详情页选集是不同版本链接，如
 *   /movie/chu-ru-ping-an/tc、/hd、/hd-zhong-zi?sid=2、/zheng-pian?sid=6 等，
 *   电视剧是 /tv/{slug}/1、/2……共 715 集一类；每条都是一个播放页，各自有自己的直链。
 * - 直链已核实：每个播放页含 var player_aaaa，但不同片、不同 sid 的线路不一样：
 *   电影《出入平安》默认线就是 dplayer 直链 m3u8（v3.wsyzym3u8.com，实测 200）；
 *   电视剧默认线 sid=1 是 dytt 分享页（vip.dytt-tvs.com/share/...，对本机 403 地域拒绝，
 *   手机上也报“没有拿到播放地址”，2026-11-12 用户实测《伟大的长征》《尚公主》《一瓯春》都这样），
 *   但换 sid 就有 dplayer 直链：尚公主 sid=2、一瓯春 sid=2、伟大的长征 sid=5、电影 sid=6，
 *   都是 https://<host>/.../index.m3u8，实测 200。所以 play 会先试原地址，
 *   再按 sid=2..9 逐个试，第一个出直链 m3u8 的就返回；分享页只在最后再取一层提 m3u8。
 *   2026-11-12 补 m3u8 探针：有的线给的 m3u8 只回 403 空页（如 vvvip-plays33），
 *   直接返回会在手机上播报错，现先取一次验 200+#EXTM3U 才返回，失败换下一线。
 *   注意不要用页面里别的 "url" 字段，先定位 player_aaaa 再取。
 * - 搜索 GET /search?wd=关键词 只回无结果空壳，搜索未实测通过，本脚本按同格式写，
 *   搜不到就返回空列表，不编结果。
 * 铁律：播放一律直链，提不到直链就报错，绝不回网页播放。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __SITE = "https://fdzys.net";
var __UA = "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36";

function __pageOf(cursor) {
    if (cursor === null || cursor === undefined || cursor === "" || cursor === "1") return 1;
    var n = parseInt(cursor, 10);
    return isNaN(n) || n < 1 ? 1 : n;
}

function __cleanText(s) {
    if (s === undefined || s === null) return "";
    return String(s).replace(/<[^>]*>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
        .replace(/^[\s\u3000]+|[\s\u3000]+$/g, "");
}

function __playerUrl(html) {
    if (!html) return "";
    var idx = html.indexOf("player_aaaa");
    if (idx < 0) return "";
    var sub = html.slice(idx, idx + 3000);
    var um = sub.match(/"url"\s*:\s*"([^"]+)"/);
    return um ? String(um[1]).replace(/\\\//g, "/") : "";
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
    id: "user.fdzys-net",
    name: "饭搭子影视",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "movie", label: "电影"},
                {value: "tv", label: "电视剧"},
                {value: "dongman", label: "动漫"},
                {value: "zongyi", label: "综艺"},
                {value: "tiyu", label: "体育"},
                {value: "duanju", label: "短剧"}
            ],
            default: "movie"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "movie";
        var url = __SITE + "/" + cat;
        if (page > 1) url += "?page=" + page;
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(r.data);
        var out = [];
        var seen = {};
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            var m = href.match(/\/(movie|tv|dongman|zongyi|tiyu|duanju)\/([a-z0-9\-]+)(?:\/|\?|#|$)/);
            if (!m) return;
            var id = m[1] + "/" + m[2];
            if (seen[id]) return;
            seen[id] = true;
            var title = $(el).attr("title") || "";
            if (!title) title = $(el).find("img").attr("alt") || "";
            if (!title) title = __cleanText($(el).text());
            var imgEl = $(el).find("img").first();
            var pic = imgEl.attr("data-src") || imgEl.attr("data-original") || imgEl.attr("data-lazy-src") || imgEl.attr("src") || "";
            if (!pic) pic = $(el).attr("data-original") || $(el).attr("data-src") || "";
            if (pic && (pic.indexOf("load.gif") >= 0 || pic.indexOf("loading.gif") >= 0)) pic = "";
            out.push(__card(id, title, pic ? ctx.url.resolve(pic, __SITE) : "", ""));
        });
        var next = out.length ? String(page + 1) : null;
        return {items: out, nextCursor: next};
    },

    search: async function (ctx, req) {
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var r = await ctx.http.get(__SITE + "/yu-" + encodeURIComponent(kw) + "-xianguan-de-yingpian-shippin-zhibo", {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) return {items: [], nextCursor: null};
        var $ = ctx.html.load(r.data);
        var out = [];
        var seen = {};
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            var m = href.match(/\/(movie|tv|dongman|zongyi|tiyu|duanju)\/([a-z0-9\-]+)(?:\/|\?|#|$)/);
            if (!m) return;
            var id = m[1] + "/" + m[2];
            if (seen[id]) return;
            seen[id] = true;
            var title = $(el).attr("title") || $(el).find("img").attr("alt") || __cleanText($(el).text());
            var imgEl2 = $(el).find("img").first();
            var pic = imgEl2.attr("data-src") || imgEl2.attr("data-original") || imgEl2.attr("data-lazy-src") || imgEl2.attr("src") || "";
            out.push(__card(id, title, pic ? ctx.url.resolve(pic, __SITE) : "", ""));
        });
        return {items: out, nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = String(req.id || "").replace(/^https?:\/\/fdzys\.net\//, "").replace(/^\//, "");
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var url = __SITE + "/" + id;
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(r.data);
        var title = __cleanText($("h1").first().text());
        if (!title) title = __cleanText($("title").first().text());
        var cover = "";
        $("img").each(function (i, el) {
            if (cover) return;
            var src = $(el).attr("data-src") || $(el).attr("data-original") || $(el).attr("data-lazy-src") || $(el).attr("src") || "";
            if (src && src.indexOf("load.gif") < 0 && src.indexOf("loading.gif") < 0) cover = src;
        });
        var bodyText = __cleanText($("body").text());
        var desc = "";
        var di = bodyText.indexOf("简介");
        if (di >= 0) desc = bodyText.slice(di, di + 500);
        var eps = [];
        var seenEp = {};
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            if (href.indexOf("/" + id + "/") < 0) return;
            if (href.indexOf("gbook") >= 0) return;
            var baseHref = href.split("?")[0];
            if (seenEp[baseHref]) return;
            seenEp[baseHref] = true;
            // 选集锚点里嵌 <style>（.active-route…），text() 会把 CSS 也当名字；
            // 先去 <style>/<script> 再取文本，真名在 <span> 里（如“天堂云”）。
            var inner = $(el).html() || "";
            inner = inner.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "");
            var name = __cleanText(inner);
            if (!name) {
                var nm = baseHref.match(/\/([^\/]+)$/);
                name = nm ? nm[1] : "正片";
            }
            eps.push({name: name, id: ctx.url.resolve(baseHref, __SITE)});
        });
        if (!eps.length) ctx.fail("NOT_FOUND", "没有找到播放线路");
        var groups = __toGroups([{name: "播放", id: "play", episodes: eps}], "series");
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
        var shareUrl = "";
        var tries = [playUrl];
        for (var sid = 2; sid <= 9; sid++) tries.push(playUrl + (playUrl.indexOf("?") >= 0 ? "&sid=" : "?sid=") + sid);
        for (var t = 0; t < tries.length; t++) {
            var r = await ctx.http.get(tries[t], {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
            if (r.status !== 200 || !r.data) continue;
            var embed = __playerUrl(r.data);
            if (!embed) continue;
            if (/\.(m3u8|mp4)(\?|#|$)/i.test(embed)) {
                // m3u8 探针（2026-11-12）：先取一次，200 且含 #EXTM3U 才算可播；
                // 有的线（如 vvvip-plays33）只给 403 空页，直接返回会在手机上播报错，
                // 探针失败就换下一线。mp4 不探针（整文件太大），按原逻辑直接返回。
                if (/\.m3u8(\?|#|$)/i.test(embed)) {
                    var pr = await ctx.http.get(embed, {responseType: "text", headers: {"User-Agent": __UA, "Referer": tries[t]}, timeoutMs: 10000});
                    if (!pr || pr.status !== 200 || !pr.data || pr.data.indexOf("#EXTM3U") < 0) continue;
                }
                return {sources: [{id: "0", name: "直链", url: embed, mime: embed.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": tries[t]}}]};
            }
            if (!shareUrl && embed.indexOf("http") === 0) shareUrl = embed;
        }
        if (shareUrl) {
            var r2 = await ctx.http.get(shareUrl, {responseType: "text", headers: {"User-Agent": __UA, "Referer": playUrl}, timeoutMs: 15000});
            if (r2.status === 200 && r2.data) {
                var dm = r2.data.match(/https?:[^"'\\\s]+\.m3u8[^"'\\\s]*/);
                if (!dm) dm = r2.data.match(/https?:[^"'\\\s]+\.mp4[^"'\\\s]*/);
                if (dm) {
                    var direct = String(dm[0]).replace(/\\\//g, "/");
                    return {sources: [{id: "0", name: "直链", url: direct, mime: direct.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": shareUrl}}]};
                }
            }
        }
        ctx.fail("NOT_FOUND", "未取到直链");
    }
});
