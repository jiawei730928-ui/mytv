/**
 * 91porn 91porn.com WeBox 脚本（散修 App）
 * 站点：https://91porn.com/ ，91porn
 * 类型：WeBox，HTML 抓取，用 cheerio 解析
 * 已核实（2026-11-12，curl 实测，桌面 UA）：
 * - 首页 / 只回 2724 字节小页，别走首页；列表走 /v.php?category={cat}&viewtype=basic，
 *   样本 hot 分类 73KB。分类：hot 热门、top 收藏最多、long 时长最长、rf 最新。
 * - 卡片是 <a href="https://91porn.com/view_video.php?viewkey={key}&page=1&c=cvgqa&viewtype=basic&category=hot">，
 *   里面有 <img src="https://...rsc.cdn77.org/thumb/{vid}.jpg">、<span class="duration">、
 *   <span class="video-title title-truncate m-t-5">标题</span>。
 * - 详情必须带 &c=cvgqa：/view_video.php?viewkey={key}&c=cvgqa，不带这参数样本全部 404。
 * - 直链已核实：详情页里 <source src="https://ccm.91p52.com/...mp4"> 是注释里的旧地址，
 *   真地址在 document.write(strencode2("%3c%73%6f%75%72%63%65...")) 里，
 *   URL 解码后是 <source src='https://la.btc620.com//mp43/{vid}.mp4?st=...&e={时间戳}&k=...&f=...'>，
 *   token 带过期时间戳，必须播放时现取、不能写死；样本实测 Range 206、HEAD 200、
 *   video/mp4、约 197MB。本机直取 mp4 较慢（15 秒约 5.5MB），不是被拦，手机上以实测为准。
 * - 搜索 /search_result.php?search_id={关键词}。
 * 铁律：播放一律直链，提不到直链就 ctx.fail("NOT_FOUND", "未取到直链")，绝不回网页播放。
 * 2026-11-12：按 standalone WeBox 宿主契约改写 filters/list/detail 返回形状
 * （label/type、kind:"movie"、详情 {id,title,kind,poster,summary,groups}），不改网址与解析逻辑。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __SITE = "https://91porn.com";
var __UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";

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

function __listUrl(cat, page) {
    var url = __SITE + "/v.php?category=" + encodeURIComponent(cat) + "&viewtype=basic";
    if (page > 1) url += "&page=" + page;
    return url;
}

function __parseList($, ctx) {
    var out = [];
    var seen = {};
    $("a").each(function (i, el) {
        var href = $(el).attr("href") || "";
        var m = href.match(/viewkey=([a-z0-9]+)/);
        if (!m) return;
        var key = m[1];
        if (seen[key]) return;
        seen[key] = true;
        var title = "";
        var titleEl = $(el).find("span.video-title").first();
        if (titleEl.length) title = __cleanText(titleEl.text());
        if (!title) title = $(el).attr("title") || __cleanText($(el).text());
        var pic = "";
        var imgEl = $(el).find("img").first();
        if (imgEl.length) pic = imgEl.attr("data-src") || imgEl.attr("data-original") || imgEl.attr("src") || "";
        var remark = "";
        var durEl = $(el).find("span.duration").first();
        if (durEl.length) remark = __cleanText(durEl.text());
        out.push(__card({
            id: key,
            title: __cleanText(title),
            poster: pic ? ctx.url.resolve(pic, __SITE) : "",
            subtitle: remark
        }));
    });
    return out;
}

WeBox.define({
    api: "1.1",
    id: "user.91porn-com",
    name: "91porn",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "hot", label: "热门"},
                {value: "top", label: "收藏最多"},
                {value: "long", label: "时长最长"},
                {value: "rf", label: "最新"}
            ],
            default: "hot"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "hot";
        var r = await ctx.http.get(__listUrl(String(cat), page), {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(r.data);
        var items = __parseList($, ctx);
        var next = items.length ? String(page + 1) : null;
        return {items: items, nextCursor: next};
    },

    search: async function (ctx, req) {
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var r = await ctx.http.get(__SITE + "/search_result.php?search_id=" + encodeURIComponent(kw), {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) return {items: [], nextCursor: null};
        var $ = ctx.html.load(r.data);
        return {items: __parseList($, ctx), nextCursor: null};
    },

    detail: async function (ctx, req) {
        var key = String(req.id || "").replace(/^.*viewkey=/, "").replace(/[^a-z0-9].*$/, "");
        if (!key) ctx.fail("NOT_FOUND", "详情不存在");
        var url = __SITE + "/view_video.php?viewkey=" + key + "&c=cvgqa";
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(r.data);
        var title = __cleanText($("title").first().text().split("|")[0]);
        var cover = "";
        var imgEl = $("img").filter(function (i, el) {
            var src = $(el).attr("src") || "";
            return src.indexOf("thumb") >= 0;
        }).first();
        if (imgEl.length) cover = imgEl.attr("src") || "";
        return {id: key, title: title || key, kind: "movie", poster: __httpPoster(cover ? ctx.url.resolve(cover, __SITE) : ""), summary: "", groups: __detailGroups([{name: "正片", id: "play", episodes: [{name: "正片", id: key}]}], 1)};
    },

    play: async function (ctx, req) {
        var key = String(req.episodeId || "").replace(/^.*viewkey=/, "").replace(/[^a-z0-9].*$/, "");
        if (!key) ctx.fail("NOT_FOUND", "未取到直链");
        if (/\.mp4(\?|#|$)/i.test(key)) {
            return {sources: [{id: "0", name: "直链", url: key, mime: "video/mp4", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}}]};
        }
        var detailUrl = __SITE + "/view_video.php?viewkey=" + key + "&c=cvgqa";
        var r = await ctx.http.get(detailUrl, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "未取到直链");
        var direct = "";
        var sm = r.data.match(/strencode2\(["']([^"']+)["']\)/);
        if (sm && sm[1]) {
            var decoded = "";
            try { decoded = decodeURIComponent(sm[1]); } catch (e) { decoded = sm[1]; }
            var dm = decoded.match(/https?:[^"'\\\s]+\.mp4[^"'\\\s]*/);
            if (dm) direct = dm[0];
        }
        if (!direct) {
            var gm = r.data.match(/<source[^>]*src=["']([^"']+\.mp4[^"']*)["']/i);
            if (gm) direct = gm[1];
        }
        if (!direct || !/\.mp4(\?|#|$)/i.test(direct)) ctx.fail("NOT_FOUND", "未取到直链");
        return {sources: [{id: "0", name: "直链", url: direct, mime: "video/mp4", headers: {"User-Agent": __UA, "Referer": detailUrl}}]};
    }
});
