/**
 * 九色 91porny.com WeBox 脚本（散修 App）
 * 站点：https://91porny.com/ ，九色|91PORNY
 * 类型：WeBox，普通 HTML 抓取
 * 已核实（2026-11-12，curl 现测，见同名 CSP 脚本）：
 * - 首页 https://91porny.com/ 混排两个池子：/video/view/{hex}（91自拍）
 *   与 /videos/view/{id}/{slug}/（聚合视频），都是 <div class="colVideoList">
 *   里的 <div class="video-elem">；封面在 .img 的 background-image url() 里，
 *   时长在 <small class="layer"> 里，标题在 <a class="title"> 里。
 *   注意页里还有 target=_blank 的外链广告块，解析时只认 /video/view/ 与
 *   /videos/view/ 开头的站内链接。
 * - 分类 /videos/latest-updates/{pg}（最近更新）、/videos/most-popular/{pg}
 *   （最受欢迎）、/videos/top-rated/{pg}（最高评分），每页 24 条。
 * - 搜索 GET /search?keywords={关键词}，样本“大一新生”命中 24 条。
 * - 详情分三种，只做前两种：
 *   1) /video/view/{hex}：<video id="video-play" data-src="https://cdn2.jiuse3.cloud/s/{过期}/{token}/hls/{id}/index.m3u8">，
 *      该 m3u8 现测 200、合法 #EXTM3U。
 *   2) /videos/view/{id}/{slug}/：data-src 是
 *      https://cdn.cdnkdjs.com/get_file/3/{hash}/{n}/{id}/{id}.mp4?t={ts}&m={sig}，
 *      现测 302 到 cdnkd.jiuse3.cloud 后 200，Range 请求 206，可直接播。
 *      早前两次 404 是 token 刚过期/瞬时问题，同一条链接现测已通；token 带过期
 *      时间戳，播放时必须现取，绝不能写死。
 *   3) /video/viewhd/{hex}（高清分类）：data-src=""，是 VIP 墙，不可做；
 *      脚本不收录该分类，碰到也返回空地址。
 * - 播放时重新抓一次详情页取新鲜 data-src（token 有过期时间），一律直链；
 *   提不到就 ctx.fail，绝不回网页播放。
 * 2026-11-12：按 standalone WeBox 宿主契约改写 filters/list/detail 返回形状
 * （label/type、kind:"movie"、详情 {id,title,kind,poster,summary,groups}），不改网址与解析逻辑。
 * 2026-11-12：默认列表改走首页混排——/videos/latest-updates 只出 mp4 池，
 *   站方文件缺失、新片 2/3 现验 404；HLS 池（/video/view）现验 200；首页混排
 *   9 条 HLS + 12 条 mp4。默认分类改为 home（首页 /，无翻页），其余三分类不变。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __SITE = "https://91porny.com";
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

/* ---------- standalone WeBox 宿主契约归一化（2026-11-12） ---------- */
/* filters 须有 label/type；列表卡片只允许 id/title/kind/poster/subtitle/rating，
   kind 只能是 movie/series/live/unknown；详情只认 {id,title,kind,poster,summary,groups}。 */
function __httpPoster(u) {
    var s = String(u || "");
    return s.indexOf("http") === 0 ? s : "";
}
function __card(item) {
    var t = __cleanText(item.title || "");
    if (!t) t = String(item.id || "");
    if (t.length > 240) t = t.slice(0, 240);
    return {id: String(item.id || ""), title: t, kind: "movie", poster: __httpPoster(item.poster), subtitle: String(item.subtitle || "")};
}
function __detailGroups(lines, maxEp) {
    var groups = [], seenG = {}, i, j;
    for (i = 0; i < (lines || []).length; i++) {
        var ln = lines[i] || {};
        var gid = String(ln.id || "");
        var gname = __cleanText(ln.name || "") || gid;
        if (!gid || !gname) continue;
        if (seenG[gid]) continue;
        seenG[gid] = true;
        var eps = [], seenE = {};
        for (j = 0; j < (ln.episodes || []).length; j++) {
            var ep = ln.episodes[j] || {};
            var eid = String(ep.id || "");
            var ename = __cleanText(ep.name || "") || eid;
            if (!eid || !ename) continue;
            if (seenE[eid]) continue;
            seenE[eid] = true;
            eps.push({id: eid, name: ename});
            if (maxEp && eps.length >= maxEp) break;
        }
        if (!eps.length) continue;
        groups.push({id: gid, name: gname, episodes: eps});
    }
    return groups;
}

async function __get(ctx, url, ref) {
    var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": ref || __SITE}, timeoutMs: 15000});
    if (!r || r.status !== 200 || !r.data) return "";
    return r.data;
}

function __parseList($, ctx) {
    var out = [];
    var seen = {};
    $("div.video-elem").each(function (i, el) {
        var a = $(el).find("a").filter(function (j, x) {
            var h = $(x).attr("href") || "";
            return h.indexOf("/video/view/") === 0 || h.indexOf("/videos/view/") === 0;
        }).first();
        if (!a.length) return;
        var href = a.attr("href") || "";
        var url = ctx.url.resolve(href, __SITE);
        if (seen[url]) return;
        seen[url] = true;
        var pic = "";
        var imgEl = $(el).find(".img").first();
        if (imgEl.length) {
            var style = imgEl.attr("style") || "";
            var pm = style.match(/url\('([^']+)'\)/) || style.match(/url\("([^"]+)"\)/);
            if (pm) pic = pm[1];
        }
        var title = "";
        var titleEl = $(el).find("a.title").first();
        if (titleEl.length) title = __cleanText(titleEl.text());
        if (!title) title = __cleanText(a.attr("title") || "");
        var dur = __cleanText($(el).find("small.layer").first().text());
        if (!title) return;
        out.push(__card({id: url, title: title, poster: pic ? ctx.url.resolve(pic, __SITE) : "", subtitle: dur}));
    });
    return out;
}

WeBox.define({
    api: "1.1",
    id: "user.91porny-com",
    name: "九色",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "home", label: "首页推荐"},
                {value: "latest-updates", label: "最近更新"},
                {value: "most-popular", label: "最受欢迎"},
                {value: "top-rated", label: "最高评分"}
            ],
            default: "home"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "home";
        var url;
        if (cat === "home" || (page <= 1 && !req.filters)) {
            // 首页：混排两池（HLS 池 + mp4 池），无翻页
            url = __SITE + "/";
        } else {
            url = __SITE + "/videos/" + String(cat) + "/" + page;
        }
        var html = await __get(ctx, url);
        if (!html) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(html);
        var items = __parseList($, ctx);
        var next = (cat === "home") ? null : (items.length ? String(page + 1) : null);
        return {items: items, nextCursor: next};
    },

    search: async function (ctx, req) {
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var html = await __get(ctx, __SITE + "/search?keywords=" + encodeURIComponent(kw));
        if (!html) return {items: [], nextCursor: null};
        var $ = ctx.html.load(html);
        return {items: __parseList($, ctx), nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = String(req.id || "");
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var html = await __get(ctx, id, __SITE);
        if (!html) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(html);
        var title = __cleanText($("title").first().text()).split(" - ")[0];
        var pic = "";
        var videoEl = $("video#video-play").first();
        if (videoEl.length) pic = videoEl.attr("data-poster") || videoEl.attr("poster") || "";
        var desc = __cleanText($('meta[name="description"]').attr("content") || "");
        return {id: id, title: title || id, kind: "movie", poster: __httpPoster(pic ? ctx.url.resolve(pic, __SITE) : ""), summary: desc || "", groups: __detailGroups([{name: "正片", id: "main", episodes: [{name: "正片", id: id}]}], 1)};
    },

    play: async function (ctx, req) {
        var url = String(req.episodeId || "");
        if (!url) ctx.fail("NOT_FOUND", "未取到直链");
        var html = await __get(ctx, url, __SITE);
        if (!html) ctx.fail("NOT_FOUND", "未取到直链");
        var m = html.match(/<video[^>]*id="video-play"[^>]*data-src="([^"]*)"/);
        if (!m || !m[1]) ctx.fail("NOT_FOUND", "未取到直链");
        var direct = m[1].replace(/&amp;/g, "&");
        if (direct.indexOf(".m3u8") < 0 && direct.indexOf(".mp4") < 0) ctx.fail("NOT_FOUND", "未取到直链");
        var mime = direct.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4";
        return {sources: [{id: "0", name: "直链", url: direct, mime: mime, headers: {"User-Agent": __UA, "Referer": url}}]};
    }
});
