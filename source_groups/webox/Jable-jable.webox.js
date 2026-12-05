/**
 * Jable jable.tv WeBox 脚本（散修 App）
 * 站点：https://fs1.app/ ，Jable（原站当前域名 fs1.app）
 * 类型：WeBox，直连原站抓取
 * 已核实（2026-11-12，curl 现测）：
 * - 原站直连 https://fs1.app/hot/ 现回 200 真实列表（24 条）；Google 翻译代理
 *   fs1-app.translate.goog 从本机 429 限流（5 次全败），已弃用。
 * - 分类 15 个（热门/最近更新/新发布 + 12 主题分类，名取自 /categories/ 卡片 h4）；
 *   列表 /{hot|latest-updates|new-release}/{pg}/ 与 /categories/{slug}/{pg}/，
 *   每页 24 条；封面 img[data-src]（320x180），时长 <span class="label">，
 *   标题 h6.title；搜索 /search/{kw}/ 24 条；详情标题 <title>、封面 og:image、
 *   简介 meta description。
 * - 播放：详情页 var hlsUrl = '...m3u8' 播放时现取（token 带时间戳，现取现用，
 *   绝不写死，实测 200、合法 #EXTM3U）；播放头 Chrome UA + Referer=详情页
 *   + Origin。
 * - 两个坑：① 详情 URL 里的 &amp; 通用解码（__deamp）保留；② 列表/详情页里大量
 *   *_preview.mp4 只是相关视频预览，绝不能当正片，只取 var hlsUrl。
 * 铁律：播放一律直链，提不到直链就 ctx.fail("NOT_FOUND", "未取到直链")，绝不回网页播放。
 * 2026-11-12：按 standalone WeBox 宿主契约改写 filters/list/detail 返回形状
 * （label/type、kind:"movie"、详情 {id,title,kind,poster,summary,groups}），不改网址与解析逻辑。
 * 2026-11-12：翻译代理 429 弃用，改走 fs1.app 直连（列表/详情/搜索/播放同构）。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __BASE = "https://fs1.app";
var __UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

function __pageOf(cursor) {
    if (cursor === null || cursor === undefined || cursor === "" || cursor === "1") return 1;
    var n = parseInt(cursor, 10);
    return isNaN(n) || n < 1 ? 1 : n;
}

function __cleanText(s) {
    if (s === undefined || s === null) return "";
    return String(s).replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/<[^>]*>/g, "")
        .replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "");
}

function __deamp(s) {
    return String(s || "").replace(/&amp;/g, "&");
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

function __listUrl(tid, pg) {
    var tail = (pg && pg > 1) ? (pg + "/") : "";
    if (tid && tid.indexOf("c-") === 0) {
        return __BASE + "/categories/" + tid.slice(2) + "/" + tail;
    }
    return __BASE + "/" + tid + "/" + tail;
}

async function __get(ctx, url, ref) {
    var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": ref || (__BASE + "/"), "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8"}, timeoutMs: 15000});
    if (!r || r.status !== 200 || !r.data) return "";
    return r.data;
}

function __parseList($, ctx) {
    var out = [];
    var seen = {};
    $("div.video-img-box").each(function (i, el) {
        var a = $(el).find("a").filter(function (j, x) {
            var h = $(x).attr("href") || "";
            return h.indexOf("/videos/") >= 0;
        }).first();
        if (!a.length) return;
        var id = __deamp(a.attr("href") || "");
        if (seen[id]) return;
        var titleEl = $(el).find("h6.title a").first();
        if (!titleEl.length) return; // 无标题（轮播图）跳过
        var title = __cleanText(titleEl.text());
        if (!title) return;
        var pic = "";
        var imgEl = $(el).find("img[data-src]").first();
        if (imgEl.length) pic = imgEl.attr("data-src") || "";
        var dur = __cleanText($(el).find("span.label").first().text());
        seen[id] = true;
        out.push(__card({id: id, title: title, poster: pic, subtitle: dur}));
    });
    return out;
}

WeBox.define({
    api: "1.1",
    id: "user.jable-tv",
    name: "Jable",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "hot", label: "热门影片"},
                {value: "latest-updates", label: "最近更新"},
                {value: "new-release", label: "新发布"},
                {value: "c-bdsm", label: "主奴調教"},
                {value: "c-sex-only", label: "直接開啪"},
                {value: "c-chinese-subtitle", label: "中文字幕"},
                {value: "c-insult", label: "凌辱快感"},
                {value: "c-uniform", label: "制服誘惑"},
                {value: "c-roleplay", label: "角色劇情"},
                {value: "c-private-cam", label: "盜攝偷拍"},
                {value: "c-uncensored", label: "無碼解放"},
                {value: "c-pov", label: "男友視角"},
                {value: "c-groupsex", label: "多P群交"},
                {value: "c-pantyhose", label: "絲襪美腿"},
                {value: "c-lesbian", label: "女同歡愉"}
            ],
            default: "hot"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "hot";
        var url;
        if (page <= 1 && !req.filters) {
            url = __BASE + "/";
        } else {
            url = __listUrl(String(cat), page);
        }
        var html = await __get(ctx, url);
        if (!html) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(html);
        var items = __parseList($, ctx);
        var next = items.length ? String(page + 1) : null;
        return {items: items, nextCursor: next};
    },

    search: async function (ctx, req) {
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var html = await __get(ctx, __BASE + "/search/" + encodeURIComponent(kw) + "/");
        if (!html) return {items: [], nextCursor: null};
        var $ = ctx.html.load(html);
        return {items: __parseList($, ctx), nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = __deamp(String(req.id || ""));
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var html = await __get(ctx, id, id);
        if (!html) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(html);
        var title = __cleanText($("title").first().text()).split(" - Jable")[0];
        var pic = "";
        var pm = html.match(/property="og:image" content="([^"]+)"/);
        if (pm) pic = pm[1];
        var desc = __cleanText($('meta[name="description"]').attr("content") || "");
        return {id: id, title: title || id, kind: "movie", poster: __httpPoster(pic), summary: desc || "", groups: __detailGroups([{name: "正片", id: "main", episodes: [{name: "正片", id: id}]}], 1)};
    },

    play: async function (ctx, req) {
        var url = __deamp(String(req.episodeId || ""));
        if (!url) ctx.fail("NOT_FOUND", "未取到直链");
        var html = await __get(ctx, url, url);
        if (!html) ctx.fail("NOT_FOUND", "未取到直链");
        var m = html.match(/var\s+hlsUrl\s*=\s*'([^']+\.m3u8[^']*)'/);
        if (!m) ctx.fail("NOT_FOUND", "未取到直链");
        return {sources: [{id: "0", name: "直链", url: m[1], mime: "application/x-mpegURL", headers: {"User-Agent": __UA, "Referer": url, "Origin": __BASE}}]};
    }
});
