/**
 * Qinav qinav.com WeBox 脚本（散修 App）
 * 站点：https://www.qinav.com/ ，Qinav
 * 类型：WeBox，HTML 抓取，用 cheerio 解析
 * 已核实（2026-11-12，curl 实测）：
 * - 普通 HTML 自研站，首页 title“最新视频 Qinav 色情视频”。
 * - 列表 /video/{id}.html ，样本 948209、948137 等；卡片标题在 <li class="title"> 里，
 *   封面是 <img class="lazy" img="https://qin.toolmm.com/upload/...jpg">，
 *   注意真图在 img 属性里，src 只是 loading.gif，本脚本优先取 img 属性。
 * - 分类：/site/5/1.html（亚洲情色，52 条）、/new.html、/hot.html、/like.html、
 *   /rank/index.html；分页 /new-2.html、/site/5/2.html。
 * - 详情 /video/{id}.html ，样本 948209。
 * - 直链已核实：详情页 og:video:url 指向 /embed/{id}.html（注意 /player/{id}.html
 *   实测 403，别走那条）；嵌页 DPlayer 含 const url = 'https://<host>/<日期>/<hash>/index.m3u8'，
 *   明文无 token，实测 200、119 字节、application/vnd.apple.mpegURL。
 * - 搜索是 POST /?module=tags&action=keyword，字段 keyword，成功后跳 /tags/{id}.html；
 *   WeBox 的 ctx.http.post 形态在散修上未完全验证，搜索按 POST 写、搜不到返回空，不编结果。
 * 铁律：播放一律直链，提不到直链就报错，绝不回网页播放。
 * 2026-11-12：按 standalone WeBox 宿主契约改写 filters/list/detail 返回形状
 * （label/type、kind:"movie"、详情 {id,title,kind,poster,summary,groups}），不改网址与解析逻辑。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __SITE = "https://www.qinav.com";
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

function __catUrl(tid, pg) {
    if (tid === "site5") return __SITE + "/site/5/" + pg + ".html";
    if (tid === "rank") return __SITE + "/rank/index.html";
    if (tid === "like") return __SITE + "/like.html";
    if (tid === "hot") return pg <= 1 ? __SITE + "/hot.html" : __SITE + "/hot-" + pg + ".html";
    return pg <= 1 ? __SITE + "/new.html" : __SITE + "/new-" + pg + ".html";
}

WeBox.define({
    api: "1.1",
    id: "user.qinav-com",
    name: "Qinav",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "new", label: "最新"},
                {value: "hot", label: "最热"},
                {value: "site5", label: "亚洲情色"},
                {value: "like", label: "喜欢"},
                {value: "rank", label: "排行"}
            ],
            default: "new"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "new";
        var url = __catUrl(String(cat), page);
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(r.data);
        var out = [];
        var seen = {};
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            var m = href.match(/\/video\/(\d+)\.html/);
            if (!m) return;
            var id = m[1];
            if (seen[id]) return;
            seen[id] = true;
            var title = "";
            var titleLi = $(el).find("li.title").first();
            if (titleLi.length) title = __cleanText(titleLi.text());
            if (!title) title = $(el).attr("title") || __cleanText($(el).text());
            var imgEl = $(el).find("img").first();
            var pic = imgEl.attr("img") || imgEl.attr("data-src") || imgEl.attr("data-original") || "";
            if (!pic) {
                var src = imgEl.attr("src") || "";
                if (src.indexOf("loading.gif") < 0) pic = src;
            }
            var remark = "";
            var noteEl = $(el).find("span.note").first();
            if (noteEl.length) remark = __cleanText(noteEl.text());
            out.push(__card({
                id: id,
                title: __cleanText(title),
                poster: pic ? ctx.url.resolve(pic, __SITE) : "",
                subtitle: remark
            }));
        });
        var next = out.length ? String(page + 1) : null;
        return {items: out, nextCursor: next};
    },

    search: async function (ctx, req) {
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var r;
        try {
            r = await ctx.http.post(__SITE + "/?module=tags&action=keyword", {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/", "Content-Type": "application/x-www-form-urlencoded"}, text: "keyword=" + encodeURIComponent(kw), timeoutMs: 15000});
        } catch (e) {
            return {items: [], nextCursor: null};
        }
        if (!r || r.status !== 200 || !r.data) return {items: [], nextCursor: null};
        var $ = ctx.html.load(r.data);
        var out = [];
        var seen = {};
        $("a").each(function (i, el) {
            var href = $(el).attr("href") || "";
            var m = href.match(/\/video\/(\d+)\.html/);
            if (!m) return;
            var id = m[1];
            if (seen[id]) return;
            seen[id] = true;
            var title = "";
            var titleLi = $(el).find("li.title").first();
            if (titleLi.length) title = __cleanText(titleLi.text());
            if (!title) title = __cleanText($(el).text());
            var imgEl2 = $(el).find("img").first();
            var pic = imgEl2.attr("img") || imgEl2.attr("data-src") || "";
            out.push(__card({
                id: id,
                title: __cleanText(title),
                poster: pic ? ctx.url.resolve(pic, __SITE) : "",
                subtitle: ""
            }));
        });
        return {items: out, nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = String(req.id || "").replace(/^.*\//, "").replace(/\.html.*$/, "");
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var url = __SITE + "/video/" + id + ".html";
        var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(r.data);
        var title = __cleanText($("title").first().text()).split("|")[0].split("-")[0];
        var cover = "";
        var imgEl = $("img").first();
        if (imgEl.length) cover = imgEl.attr("img") || imgEl.attr("data-src") || "";
        return {id: id, title: title || id, kind: "movie", poster: __httpPoster(cover ? ctx.url.resolve(cover, __SITE) : ""), summary: "", groups: __detailGroups([{name: "正片", id: "play", episodes: [{name: "正片", id: id}]}], 1)};
    },

    play: async function (ctx, req) {
        var vid = String(req.episodeId || "").replace(/^.*\//, "").replace(/\.html.*$/, "");
        if (!vid) ctx.fail("NOT_FOUND", "未取到播放地址");
        if (/\.(m3u8|mp4)(\?|#|$)/i.test(vid)) {
            return {sources: [{id: "0", name: "直链", url: vid, mime: vid.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}}]};
        }
        var detailUrl = __SITE + "/video/" + vid + ".html";
        var r = await ctx.http.get(detailUrl, {responseType: "text", headers: {"User-Agent": __UA, "Referer": __SITE + "/"}, timeoutMs: 15000});
        if (r.status !== 200 || !r.data) ctx.fail("NOT_FOUND", "未取到直链");
        var om = r.data.match(/og:video:url[^>]*content=["']([^"']+)["']/i);
        if (!om || !om[1]) ctx.fail("NOT_FOUND", "未取到直链");
        var embed = String(om[1]).replace(/\\\//g, "/");
        if (embed.indexOf("http") !== 0) embed = ctx.url.resolve(embed, __SITE);
        var r2 = await ctx.http.get(embed, {responseType: "text", headers: {"User-Agent": __UA, "Referer": detailUrl}, timeoutMs: 15000});
        if (r2.status !== 200 || !r2.data) ctx.fail("NOT_FOUND", "未取到直链");
        var dm = r2.data.match(/https?:[^"'\\\s]+\.m3u8[^"'\\\s]*/);
        if (!dm) dm = r2.data.match(/https?:[^"'\\\s]+\.mp4[^"'\\\s]*/);
        if (!dm) ctx.fail("NOT_FOUND", "未取到直链");
        var direct = String(dm[0]).replace(/\\\//g, "/");
        return {sources: [{id: "0", name: "直链", url: direct, mime: direct.indexOf(".m3u8") >= 0 ? "application/x-mpegURL" : "video/mp4", headers: {"User-Agent": __UA, "Referer": embed}}]};
    }
});
