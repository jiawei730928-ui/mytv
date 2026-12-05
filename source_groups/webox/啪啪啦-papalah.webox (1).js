/**
 * 啪啪啦 papalah.com WeBox 脚本（散修 App）
 * 站点：https://www.papalah.com/ ，啪啪啦
 * 类型：WeBox，HTML 抓取，用 cheerio 解析
 * 已核实（2026-11-12，curl 实测）：
 * - 普通 HTML 站。首页 /，分页 /?page=2；分类 /hot、/top、/tag/{tag}；
 *   详情 /v/{id}/{slug}，样本 109089；搜索 /?q={关键词}（/search?q= 和 /search/{kw} 是 404，别走）。
 * - 列表卡片带 data-link="v/{id}/{slug}"。
 * - 直链已核实：详情页 <source src=""> 是空的，真地址藏在两段内联 JS 数组里——
 *   一段是 12 个 URL 碎片（变量名每页随机，如 _c7e4c1f3），一段是 12 个数字的顺序数组
 *   （变量名也随机，如 _4549471e，值是 0-11 的排列）；还原方法是 result[order[i]] = frag[i]，
 *   拼好后 decodeURIComponent，再在 .mp4 处截断（.mp4 后面还有每页不同的混淆后缀，
 *   如 _ddc6c1、_df9cb6，不能写死、不能留着），得到
 *   https://media.sslah.com/videos/<xx>/<hash>.mp4，无 token；
 *   样本实测 Range 206、video/mp4、约 43MB。
 * 铁律：播放一律直链，提不到直链就 ctx.fail("NOT_FOUND", "未取到直链")，绝不回网页播放。
 * 2026-11-12：按 standalone WeBox 宿主契约改写 filters/list/detail 返回形状
 * （label/type、kind:"movie"、详情 {id,title,kind,poster,summary,groups}），不改网址与解析逻辑。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __SITE = "https://www.papalah.com";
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

function __parseList($, ctx) {
    var out = [];
    var seen = {};
    $("[data-link]").each(function (i, el) {
        var link = $(el).attr("data-link") || "";
        var m = link.match(/^v\/(\d+)\/([^"']+)$/);
        if (!m) return;
        var id = m[1] + "/" + m[2];
        if (seen[id]) return;
        seen[id] = true;
        var title = $(el).attr("data-name") || $(el).attr("title") || "";
        var imgEl = $(el).find("img").first();
        if (!title && imgEl.length) title = imgEl.attr("alt") || "";
        if (!title) title = __cleanText($(el).text());
        var pic = $(el).attr("data-thumb") || "";
        if (imgEl.length && !pic) pic = imgEl.attr("data-src") || imgEl.attr("data-original") || imgEl.attr("data-lazy-src") || imgEl.attr("src") || "";
        if (!pic) pic = $(el).attr("data-original") || $(el).attr("data-src") || "";
        if (pic && (pic.indexOf("load.gif") >= 0 || pic.indexOf("loading.gif") >= 0)) pic = "";
        out.push(__card({
            id: id,
            title: __cleanText(title),
            poster: pic ? ctx.url.resolve(pic, __SITE) : "",
            subtitle: $(el).attr("data-duration") || ""
        }));
    });
    return out;
}

function __directFromDetail(html) {
    if (!html) return "";
    var frags = null;
    var order = null;
    var reStr = /=\s*\[((?:"[^"]+",?)+)\]/g;
    var sm;
    while ((sm = reStr.exec(html)) !== null) {
        var parts = sm[1].match(/"([^"]*)"/g);
        if (parts && parts.length === 12) {
            frags = [];
            for (var i = 0; i < parts.length; i++) frags.push(parts[i].replace(/^"|"$/g, ""));
            break;
        }
    }
    var reNum = /=\s*\[((?:\d+,?)+)\]/g;
    var nm;
    while ((nm = reNum.exec(html)) !== null) {
        var nums = nm[1].split(",");
        if (nums.length === 12) {
            var ok = true;
            var seenN = {};
            for (var j = 0; j < nums.length; j++) {
                var v = parseInt(nums[j], 10);
                if (isNaN(v) || v < 0 || v > 11 || seenN[v]) { ok = false; break; }
                seenN[v] = true;
            }
            if (ok) { order = nums.map(function (x) { return parseInt(x, 10); }); break; }
        }
    }
    if (!frags || !order) return "";
    var placed = [];
    for (var k = 0; k < 12; k++) placed[order[k]] = frags[k];
    var joined = placed.join("");
    var decoded = "";
    try { decoded = decodeURIComponent(joined); } catch (e) { decoded = joined; }
    var cut = decoded.indexOf(".mp4");
    if (cut < 0) return "";
    var url = decoded.slice(0, cut + 4);
    if (url.indexOf("http") !== 0) return "";
    return url;
}

WeBox.define({
    api: "1.1",
    id: "user.papalah-com",
    name: "啪啪啦",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "hot", label: "热门"},
                {value: "top", label: "排行"}
            ],
            default: "hot"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "hot";
        var url = __SITE + "/" + cat;
        if (page > 1) url += "?page=" + page;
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
        var r = await ctx.http.get(__SITE + "/?q=" + encodeURIComponent(kw), {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) return {items: [], nextCursor: null};
        var $ = ctx.html.load(r.data);
        return {items: __parseList($, ctx), nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = String(req.id || "").replace(/^https?:\/\/www\.papalah\.com\//, "").replace(/^\/?v\//, "").replace(/^\//, "");
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var url = __SITE + "/v/" + id;
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(r.data);
        var title = __cleanText($("title").first().text().split("|")[0].split("-")[0]);
        var cover = "";
        $("img").each(function (i, el) {
            if (cover) return;
            var src = $(el).attr("data-src") || $(el).attr("data-original") || $(el).attr("data-lazy-src") || $(el).attr("src") || "";
            if (src && src.indexOf("load.gif") < 0 && src.indexOf("loading.gif") < 0) cover = src;
        });
        return {id: id, title: title || id, kind: "movie", poster: __httpPoster(cover ? ctx.url.resolve(cover, __SITE) : ""), summary: "", groups: __detailGroups([{name: "正片", id: "play", episodes: [{name: "正片", id: id}]}], 1)};
    },

    play: async function (ctx, req) {
        var raw = String(req.episodeId || "");
        if (!raw) ctx.fail("NOT_FOUND", "未取到直链");
        if (/\.mp4(\?|#|$)/i.test(raw)) {
            return {sources: [{id: "0", name: "直链", url: raw, mime: "video/mp4", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}}]};
        }
        var detailUrl = raw.indexOf("http") === 0 ? raw : __SITE + "/v/" + raw.replace(/^\//, "");
        var r = await ctx.http.get(detailUrl, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "未取到直链");
        var direct = __directFromDetail(r.data);
        if (!direct) ctx.fail("NOT_FOUND", "未取到直链");
        return {sources: [{id: "0", name: "直链", url: direct, mime: "video/mp4", headers: {"User-Agent": __UA, "Referer": detailUrl}}]};
    }
});
