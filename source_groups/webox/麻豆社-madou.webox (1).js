/**
 * 麻豆社 madou.club WeBox 脚本（散修 App）
 * 站点：https://madou.club/ ，麻豆社-专注国产剧情中文对白小电影
 * 类型：WeBox，HTML 抓取，用 cheerio 解析
 * 已核实（2026-11-12，curl 实测）：
 * - WordPress 外观但 wp-json 已关（根 403、posts 404），只能 HTML 抓取。
 * - 首页 /，卡片是 <a href="/{中文slug}.html">，封面是 img[data-src] /covers/...-240x180.jpg。
 * - 分类 /category/{名称}；详情 /{slug}.html；搜索 /?s={关键词}。
 * - 直链已核实：详情页 iframe 是 https://dash.madou.club/share/{hash}（注意 src 可能不带引号），
 *   嵌页含 var m3u8 = '/videos/{hash}/index.m3u8' 和 var token = "eyJ..."（JWT，600 秒有效，
 *   必须播放时现取、不能写死）；直链 = https://dash.madou.club + m3u8 + ?token=token，
 *   样本实测 200、13961 字节、application/vnd.apple.mpegURL。
 * 铁律：播放一律直链，提不到直链就 ctx.fail("NOT_FOUND", "未取到直链")，绝不回网页播放。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __SITE = "https://madou.club";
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

function __parseList($, ctx) {
    var out = [];
    var byId = {};
    $("a").each(function (i, el) {
        var href = $(el).attr("href") || "";
        var m = href.match(/^\/?([^\/][^"']*)\.html$/);
        if (!m) return;
        if (href.indexOf("/category/") >= 0) return;
        if (href.indexOf("/page/") >= 0) return;
        // 列表 href 是绝对地址（https://madou.club/{slug}.html），去域名取 slug，
        // 与 detail 返回的 id 保持一致（宿主要求 d.id === req.id）。
        var id = m[1].replace(/^https?:\/\/[^\/]+\//, "");
        if (!id) return;
        var imgEl = $(el).find("img").first();
        var title = "";
        if (imgEl.length) title = imgEl.attr("alt") || "";
        if (!title) title = $(el).attr("title") || __cleanText($(el).text());
        var pic = "";
        if (imgEl.length) pic = imgEl.attr("data-src") || imgEl.attr("data-original") || imgEl.attr("data-lazy-src") || imgEl.attr("src") || "";
        if (!pic) pic = $(el).attr("data-original") || $(el).attr("data-src") || "";
        if (pic && (pic.indexOf("load.gif") >= 0 || pic.indexOf("loading.gif") >= 0)) pic = "";
        var prev = byId[id];
        if (prev) {
            // 同一帖子有两个 <a>：缩略图（只有图、无标题）+ 标题链接；
            // 缩略图先出现时标题会 fallback 成 id，后出现的真实标题补上。
            if (prev.title === id && title) {
                var t2 = __cleanText(title);
                if (t2) prev.title = t2.length > 240 ? t2.slice(0, 240) : t2;
            }
            if (!prev.poster && pic) prev.poster = ctx.url.resolve(pic, __SITE);
            return;
        }
        var item = __card(id, title, pic ? ctx.url.resolve(pic, __SITE) : "", "");
        byId[id] = item;
        out.push(item);
    });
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
    id: "user.madou-club",
    name: "麻豆社",
    version: "1.0.0",

    filters: async function (ctx, req) {
        var options = [{value: "__home__", label: "全部"}];
        try {
            var r = await ctx.http.get(__SITE + "/", {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
            if (r.status === 200 && r.data) {
                var $ = ctx.html.load(r.data);
                var seen = {};
                $("a").each(function (i, el) {
                    var href = $(el).attr("href") || "";
                    // 分类链接是绝对地址（https://madou.club/category/xxx），别锚定 ^/category/
                    var m = href.match(/\/category\/([^\/\?#]+)\/?$/);
                    if (!m) return;
                    var id = decodeURIComponent(m[1]);
                    if (seen[id]) return;
                    seen[id] = true;
                    var label = __cleanText($(el).text());
                    if (label) options.push({value: id, label: label});
                });
            }
        } catch (e) {}
        return [{key: "category", label: "分类", type: "select", options: options, default: "__home__"}];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "__home__";
        var url = __SITE + "/";
        if (cat !== "__home__") url = __SITE + "/category/" + encodeURIComponent(cat) + (page > 1 ? "/page/" + page + "/" : "/");
        else if (page > 1) url = __SITE + "/page/" + page + "/";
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
        var r = await ctx.http.get(__SITE + "/?s=" + encodeURIComponent(kw), {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) return {items: [], nextCursor: null};
        var $ = ctx.html.load(r.data);
        return {items: __parseList($, ctx), nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = String(req.id || "").replace(/^https?:\/\/madou\.club\//, "").replace(/^\//, "").replace(/\.html$/, "");
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var url = __SITE + "/" + id + ".html";
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(r.data);
        var title = __cleanText($("h1").first().text());
        if (!title) title = __cleanText($("title").first().text().split("|")[0]);
        var cover = "";
        $("img").each(function (i, el) {
            if (cover) return;
            var src = $(el).attr("data-src") || $(el).attr("data-original") || $(el).attr("data-lazy-src") || $(el).attr("src") || "";
            if (src && src.indexOf("load.gif") < 0 && src.indexOf("loading.gif") < 0) cover = src;
        });
        var sm = r.data.match(/dash\.madou\.club\/share\/([a-z0-9]+)/i);
        if (!sm || !sm[1]) ctx.fail("NOT_FOUND", "没有找到播放地址");
        var groups = __toGroups([{name: "正片", id: "play", episodes: [{name: "正片", id: sm[1]}]}], "movie");
        if (!groups.length) ctx.fail("NOT_FOUND", "没有找到播放地址");
        return {id: id, title: title || id, kind: "movie", poster: __poster(cover, ctx), summary: "", groups: groups};
    },

    play: async function (ctx, req) {
        var raw = String(req.episodeId || "");
        if (!raw) ctx.fail("NOT_FOUND", "未取到直链");
        var hash = raw;
        if (/\.(m3u8)(\?|#|$)/i.test(raw)) {
            return {sources: [{id: "0", name: "直链", url: raw, mime: "application/x-mpegURL", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}}]};
        }
        if (raw.indexOf("/") >= 0 || raw.indexOf(".html") >= 0) {
            var detailUrl = raw.indexOf("http") === 0 ? raw : __SITE + "/" + raw.replace(/^\//, "").replace(/\.html$/, "") + ".html";
            var rd = await ctx.http.get(detailUrl, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
            if (rd.status !== 200 || !rd.data) ctx.fail("NOT_FOUND", "未取到直链");
            var sm = rd.data.match(/dash\.madou\.club\/share\/([a-z0-9]+)/i);
            if (!sm || !sm[1]) ctx.fail("NOT_FOUND", "未取到直链");
            hash = sm[1];
        }
        var embed = "https://dash.madou.club/share/" + hash;
        var r = await ctx.http.get(embed, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "未取到直链");
        var mm = r.data.match(/var m3u8\s*=\s*['"]([^'"]+)['"]/);
        var tm = r.data.match(/var token\s*=\s*['"]([^'"]+)['"]/);
        if (!mm || !mm[1] || !tm || !tm[1]) ctx.fail("NOT_FOUND", "未取到直链");
        var direct = "https://dash.madou.club" + mm[1] + "?token=" + tm[1];
        if (!/\.m3u8(\?|#|$)/i.test(direct)) ctx.fail("NOT_FOUND", "未取到直链");
        return {sources: [{id: "0", name: "直链", url: direct, mime: "application/x-mpegURL", headers: {"User-Agent": __UA, "Referer": embed}}]};
    }
});
