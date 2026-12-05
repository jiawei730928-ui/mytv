/**
 * 7MMTV 7mmtv.sx WeBox 脚本（散修 App）
 * 站点：https://7mmtv.sx/ ，7MMTV（JAV 在线看）
 * 类型：WeBox，普通 HTML 抓取
 * 已核实（2026-11-12，curl 现测，见同名 CSP 脚本）：
 * - 列表 /en/{censored|uncensored|amateurjav|amateur|reducing-mosaic|clive|klive}_list/all/{pg}.html，
 *   每页 20 条；卡片 <div class='col-6 col-md-4 col-lg-3 col-item'>，
 *   封面在 <img class='lazyload' data-src='...'>，标题在 <h3 class='video-title'><a> 里，
 *   日期在 <span class='small text-muted'> 里。注意卡片里还有一个 <video data-src='...mp4'>
 *   那是相关视频预览，绝不能当正片直链。
 * - 详情 /en/censored_content/{id}/{slug}.html；标题取 <h1>，封面取 JSON-LD 的
 *   thumbnailUrl，简介取 meta description。
 * - 播放链（已在两部片上跑通，CAWB-079 与 SDJS-390），只走 mvarr['42_1']：
 *   详情页含 mvarr['42_1']=[['a_iframe_id_...','<编码>','<iframe...>','//7mmtv.sx/assets/js/play/play.php?id=','','</iframe>','<a ...>']，
 *   以及一段内联脚本定义四个全局量（每页都不同，必须现取，绝不能写死）：
 *     hcdeedg252（进制，如 18）、hadeedg252（异或值，如 12）、
 *     argdeqweqweqwe（AES 密钥，16 字符）、hdddedg252（AES IV，16 字符）。
 *   解码分两步：1) 编码串按 String.fromCharCode(进制+97) 切分，每段 parseInt(段, 进制)
 *   再异或 hadeedg252，转字符，拼出 base64 密文；2) AES-128-CBC 解密该 base64
 *   （key=Utf8(argdeqweqweqwe)，iv=Utf8(hdddedg252)，Pkcs7），明文就是 play.php 的
 *   真实 id。play.php 页含 const videoSources=[{src:'...m3u8',type:'application/x-mpegURL',size:480},
 *   {src:'...m3u8',...,size:720}]，两档都现测 200 且是合法 #EXTM3U，取 720 档优先、480 兜底。
 *   mvarr 另外三路（37_1、38_1 jwplayer 页无直链；28_1 playmogo 要过 Turnstile）都不走。
 * - 搜索是 POST 到 /en/searchform_search/all/index.html，
 *   字段 search_keyword + search_type=searchall，现测 200 且能命中 CAWB-079。
 * 铁律：播放一律直链，提不到直链就 ctx.fail("NOT_FOUND", "未取到直链")，绝不回网页播放。
 * 2026-11-12：按 standalone WeBox 宿主契约改写 filters/list/detail 返回形状
 * （label/type、kind:"movie"、详情 {id,title,kind,poster,summary,groups}），不改网址与解析逻辑。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 * 注意：WeBox 的 ctx.http.post 形态在散修上未完全验证，搜索按 POST 写、搜不到返回空，不编结果。
 */
var __SITE = "https://7mmtv.sx";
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
        .replace(/&#39;/g, "'").replace(/&quots/g, '"').replace(/&rsquo;/g, "'")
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

/* ---------- 纯 JS 加密件：UTF-8 / base64 解码 / AES-128-CBC 解密 ---------- */
/* 与同名 CSP 脚本同一份实现（宿主没有 CryptoJS），已用 Node 对照 CryptoJS 验过。 */
function __utf8Bytes(s) {
    var out = [], i, c;
    for (i = 0; i < s.length; i++) {
        c = s.charCodeAt(i);
        if (c < 128) out.push(c);
        else if (c < 2048) { out.push(192 | (c >> 6)); out.push(128 | (c & 63)); }
        else if (c >= 55296 && c < 57344 && i + 1 < s.length) {
            var c2 = s.charCodeAt(i + 1);
            if (c2 >= 56320 && c2 < 57344) {
                var cp = 65536 + ((c - 55296) << 10) + (c2 - 56320);
                out.push(240 | (cp >> 18)); out.push(128 | ((cp >> 12) & 63)); out.push(128 | ((cp >> 6) & 63)); out.push(128 | (cp & 63));
                i++;
            } else { out.push(224 | (c >> 12)); out.push(128 | ((c >> 6) & 63)); out.push(128 | (c & 63)); }
        } else { out.push(224 | (c >> 12)); out.push(128 | ((c >> 6) & 63)); out.push(128 | (c & 63)); }
    }
    return out;
}
function __bytesToUtf8(bytes) {
    var out = "", i, c;
    for (i = 0; i < bytes.length; i++) {
        c = bytes[i];
        if (c < 128) out += String.fromCharCode(c);
        else if ((c & 224) === 192) { out += String.fromCharCode(((c & 31) << 6) | (bytes[i + 1] & 63)); i++; }
        else if ((c & 240) === 224) { out += String.fromCharCode(((c & 15) << 12) | ((bytes[i + 1] & 63) << 6) | (bytes[i + 2] & 63)); i += 2; }
        else if ((c & 248) === 240) {
            var cp = ((c & 7) << 18) | ((bytes[i + 1] & 63) << 12) | ((bytes[i + 2] & 63) << 6) | (bytes[i + 3] & 63);
            cp -= 65536;
            out += String.fromCharCode(55296 + (cp >> 10), 56320 + (cp & 1023));
            i += 3;
        }
    }
    return out;
}
function __b64decode(s) {
    var alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var out = [], i, v = 0, bits = 0;
    for (i = 0; i < s.length; i++) {
        var ch = s.charAt(i);
        if (ch === "=") break;
        var idx = alpha.indexOf(ch);
        if (idx < 0) continue;
        v = (v << 6) | idx; bits += 6;
        if (bits >= 8) { bits -= 8; out.push((v >> bits) & 255); v &= (1 << bits) - 1; }
    }
    return out;
}
var __AES = (function () {
    function xtime(a) { return ((a << 1) ^ ((a & 128) ? 0x1b : 0)) & 255; }
    function gmul(a, b) {
        var r = 0;
        while (b > 0) { if (b & 1) r ^= a; a = xtime(a); b >>= 1; }
        return r;
    }
    function ginv(a) {
        if (a === 0) return 0;
        var r = 1;
        for (var i = 0; i < 254; i++) r = gmul(r, a);
        return r;
    }
    function rotl8(x, n) { return ((x << n) | (x >> (8 - n))) & 255; }
    var S = [], Si = [], i, x;
    for (i = 0; i < 256; i++) {
        x = ginv(i);
        S[i] = (x ^ rotl8(x, 1) ^ rotl8(x, 2) ^ rotl8(x, 3) ^ rotl8(x, 4) ^ 0x63) & 255;
    }
    for (i = 0; i < 256; i++) Si[S[i]] = i;
    var Rcon = [1, 2, 4, 8, 16, 32, 64, 128, 27, 54];
    function keyExpand(key) {
        var w = [], t;
        for (i = 0; i < 4; i++) w[i] = [key[4 * i], key[4 * i + 1], key[4 * i + 2], key[4 * i + 3]];
        for (i = 4; i < 44; i++) {
            t = w[i - 1].slice(0);
            if (i % 4 === 0) t = [S[t[1]] ^ Rcon[i / 4 - 1], S[t[2]], S[t[3]], S[t[0]]];
            w[i] = [w[i - 4][0] ^ t[0], w[i - 4][1] ^ t[1], w[i - 4][2] ^ t[2], w[i - 4][3] ^ t[3]];
        }
        return w;
    }
    function subBytes(s, inv) {
        var box = inv ? Si : S, r, c;
        for (r = 0; r < 4; r++) for (c = 0; c < 4; c++) s[r][c] = box[s[r][c]];
    }
    function shiftRows(s, inv) {
        var t, r, c;
        for (r = 1; r < 4; r++) {
            t = s[r].slice(0);
            for (c = 0; c < 4; c++) s[r][c] = inv ? t[(c - r + 4) % 4] : t[(c + r) % 4];
        }
    }
    function mixColumns(s, inv) {
        var c, a = [];
        for (c = 0; c < 4; c++) {
            a[0] = s[0][c]; a[1] = s[1][c]; a[2] = s[2][c]; a[3] = s[3][c];
            if (!inv) {
                s[0][c] = gmul(a[0], 2) ^ gmul(a[1], 3) ^ a[2] ^ a[3];
                s[1][c] = a[0] ^ gmul(a[1], 2) ^ gmul(a[2], 3) ^ a[3];
                s[2][c] = a[0] ^ a[1] ^ gmul(a[2], 2) ^ gmul(a[3], 3);
                s[3][c] = gmul(a[0], 3) ^ a[1] ^ a[2] ^ gmul(a[3], 2);
            } else {
                s[0][c] = gmul(a[0], 14) ^ gmul(a[1], 11) ^ gmul(a[2], 13) ^ gmul(a[3], 9);
                s[1][c] = gmul(a[0], 9) ^ gmul(a[1], 14) ^ gmul(a[2], 11) ^ gmul(a[3], 13);
                s[2][c] = gmul(a[0], 13) ^ gmul(a[1], 9) ^ gmul(a[2], 14) ^ gmul(a[3], 11);
                s[3][c] = gmul(a[0], 11) ^ gmul(a[1], 13) ^ gmul(a[2], 9) ^ gmul(a[3], 14);
            }
        }
    }
    function addRoundKey(s, w, round) {
        for (var c = 0; c < 4; c++)
            for (var r = 0; r < 4; r++)
                s[r][c] ^= w[round * 4 + c][r];
    }
    function decryptBlock(block, w) {
        var s = [[], [], [], []], r, c;
        for (c = 0; c < 4; c++) for (r = 0; r < 4; r++) s[r][c] = block[4 * c + r];
        addRoundKey(s, w, 10);
        for (var round = 9; round >= 1; round--) {
            shiftRows(s, true);
            subBytes(s, true);
            addRoundKey(s, w, round);
            mixColumns(s, true);
        }
        shiftRows(s, true);
        subBytes(s, true);
        addRoundKey(s, w, 0);
        var out = [];
        for (c = 0; c < 4; c++) for (r = 0; r < 4; r++) out.push(s[r][c]);
        return out;
    }
    return {
        decryptB64: function (b64, keyBytes, ivBytes) {
            var data = __b64decode(b64);
            if (data.length === 0 || data.length % 16 !== 0) return "";
            var w = keyExpand(keyBytes);
            var out = [], prev = ivBytes.slice(0), i, blk, dec, j;
            for (i = 0; i < data.length; i += 16) {
                blk = data.slice(i, i + 16);
                dec = decryptBlock(blk, w);
                for (j = 0; j < 16; j++) out.push(dec[j] ^ prev[j]);
                prev = blk;
            }
            var pad = out[out.length - 1];
            if (pad >= 1 && pad <= 16) out = out.slice(0, out.length - pad);
            return __bytesToUtf8(out);
        }
    };
})();

/* ---------- mvarr 编码解码（hsdfdg252 + decr_sun） ---------- */
function __globals(html) {
    var m;
    var g = {radix: 0, xorv: 0, key: "", iv: ""};
    m = html.match(/hcdeedg252\s*=\s*(\d+)/);
    if (m) g.radix = parseInt(m[1], 10);
    m = html.match(/hadeedg252\s*=\s*(\d+)/);
    if (m) g.xorv = parseInt(m[1], 10);
    m = html.match(/var argdeqweqweqwe\s*=\s*'([^']+)'/);
    if (m) g.key = m[1];
    m = html.match(/var hdddedg252\s*=\s*'([^']+)'/);
    if (m) g.iv = m[1];
    if (!g.radix || !g.key || !g.iv) return null;
    return g;
}
function __hsdf(enc, radix, xorv) {
    var r = radix <= 25 ? radix : radix % 25;
    var sp = String.fromCharCode(r + 97);
    var parts = enc.split(sp), out = "", i, v;
    for (i = 0; i < parts.length; i++) {
        if (!parts[i]) continue;
        v = parseInt(parts[i], r);
        if (isNaN(v)) return "";
        out += String.fromCharCode(v ^ xorv);
    }
    return out;
}
/* 从详情页解出 play.php 的完整地址；解不出返回 ""。 */
function __playPhpUrl(html) {
    var g = __globals(html);
    if (!g) return "";
    var re = /mvarr\['(\d+_\d+)'\]=\[\['([^']*)','([^']*)','[^']*','([^']*)'/g;
    var m, enc = "", host = "";
    while ((m = re.exec(html)) !== null) {
        if (m[4] && m[4].indexOf("play.php") >= 0) { enc = m[3]; host = m[4]; break; }
    }
    if (!enc) {
        m = html.match(/mvarr\['42_1'\]=\[\['[^']*','([^']*)'/);
        if (m) { enc = m[1]; host = "//7mmtv.sx/assets/js/play/play.php?id="; }
    }
    if (!enc) return "";
    var b64 = __hsdf(enc, g.radix, g.xorv);
    if (!b64) return "";
    var plain = __AES.decryptB64(b64, __utf8Bytes(g.key), __utf8Bytes(g.iv));
    if (!plain) return "";
    var url = host + plain;
    if (url.indexOf("http") !== 0 && url.indexOf("//") === 0) url = "https:" + url;
    return url;
}

function __extractM3u8(html) {
    var re = /src:\s*'([^']+\.m3u8[^']*)'[^}]*?size:\s*(\d+)/g;
    var m, best = "", bestSize = -1;
    while ((m = re.exec(html)) !== null) {
        var sz = parseInt(m[2], 10);
        if (sz > bestSize) { bestSize = sz; best = m[1]; }
    }
    if (best) return best;
    var m2 = html.match(/https?:\/\/[^\s"'<>]+\.m3u8[^\s"'<>]*/);
    return m2 ? m2[0] : "";
}

async function __get(ctx, url, ref) {
    var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": ref || __SITE}, timeoutMs: 15000});
    if (!r || r.status !== 200 || !r.data) return "";
    return r.data;
}

function __parseList($, ctx) {
    var out = [];
    var seen = {};
    $("div.col-item").each(function (i, el) {
        var a = $(el).find("h3.video-title a").first();
        var href = a.attr("href") || "";
        if (!href) return;
        var url = ctx.url.resolve(href, __SITE);
        if (seen[url]) return;
        seen[url] = true;
        var pic = "";
        var imgEl = $(el).find("img.lazyload").first();
        if (imgEl.length) pic = imgEl.attr("data-src") || imgEl.attr("src") || "";
        var title = __cleanText(a.text());
        if (!title) {
            var altEl = $(el).find("img[alt]").first();
            if (altEl.length) title = __cleanText(altEl.attr("alt"));
        }
        var date = __cleanText($(el).find("span.small.text-muted").first().text());
        if (!title) return;
        out.push(__card({id: url, title: title, poster: pic ? ctx.url.resolve(pic, __SITE) : "", subtitle: date}));
    });
    return out;
}

WeBox.define({
    api: "1.1",
    id: "user.7mmtv-sx",
    name: "7MMTV",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "censored", label: "Censored 有码"},
                {value: "uncensored", label: "Uncensored 无码"},
                {value: "amateurjav", label: "Amateur JAV 素人"},
                {value: "amateur", label: "Chinese AV 国产"},
                {value: "reducing-mosaic", label: "Reducing Mosaic 减码"},
                {value: "clive", label: "Chinese Live 国产直播"},
                {value: "klive", label: "Korean Live 韩国直播"}
            ],
            default: "censored"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "censored";
        var html = await __get(ctx, __SITE + "/en/" + String(cat) + "_list/all/" + page + ".html");
        if (!html) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(html);
        var items = __parseList($, ctx);
        var next = items.length ? String(page + 1) : null;
        return {items: items, nextCursor: next};
    },

    search: async function (ctx, req) {
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var r;
        try {
            r = await ctx.http.post(__SITE + "/en/searchform_search/all/index.html", {responseType: "text", headers: {"User-Agent": __UA, "Content-Type": "application/x-www-form-urlencoded", "Referer": __SITE + "/en/censored_list/all/1.html"}, text: "search_keyword=" + encodeURIComponent(kw) + "&search_type=searchall", timeoutMs: 15000});
        } catch (e) {
            return {items: [], nextCursor: null};
        }
        if (!r || r.status !== 200 || !r.data) return {items: [], nextCursor: null};
        var $ = ctx.html.load(r.data);
        return {items: __parseList($, ctx), nextCursor: null};
    },

    detail: async function (ctx, req) {
        var id = String(req.id || "");
        if (!id) ctx.fail("NOT_FOUND", "详情不存在");
        var html = await __get(ctx, id, __SITE);
        if (!html) ctx.fail("NOT_FOUND", "详情不存在");
        var $ = ctx.html.load(html);
        var title = __cleanText($("h1").first().text());
        if (!title) title = __cleanText($("title").first().text()).split(" - 7mmtv.sx")[0];
        if (title.length > 240) title = title.slice(0, 240); // 宿主 detail 校验 title 上限 240 字，超长会报 invalid string
        var pic = "";
        var pm = html.match(/"thumbnailUrl":\s*"([^"]+)"/);
        if (pm) pic = pm[1];
        var desc = __cleanText($('meta[name="description"]').attr("content") || "");
        var playUrl = __playPhpUrl(html);
        var eps = [];
        if (playUrl) eps.push({name: "正片", id: playUrl});
        return {id: id, title: title || id, kind: "movie", poster: __httpPoster(pic ? ctx.url.resolve(pic, __SITE) : ""), summary: desc || "", groups: __detailGroups([{name: "正片", id: "main", episodes: eps}], 1)};
    },

    play: async function (ctx, req) {
        var ep = String(req.episodeId || "");
        var playUrl = ep;
        if (!playUrl || playUrl.indexOf("play.php") < 0) {
            // 兜底：episodeId 若是详情页地址，从详情页现解一次
            var detailHtml = "";
            if (ep && ep.indexOf("http") === 0) detailHtml = await __get(ctx, ep, __SITE);
            if (!detailHtml) ctx.fail("NOT_FOUND", "未取到直链");
            playUrl = __playPhpUrl(detailHtml);
            if (!playUrl) ctx.fail("NOT_FOUND", "未取到直链");
        }
        var html = await __get(ctx, playUrl, __SITE);
        if (!html) ctx.fail("NOT_FOUND", "未取到直链");
        var direct = __extractM3u8(html);
        if (!direct || direct.indexOf(".m3u8") < 0) ctx.fail("NOT_FOUND", "未取到直链");
        return {sources: [{id: "0", name: "直链", url: direct, mime: "application/x-mpegURL", headers: {"User-Agent": __UA, "Referer": playUrl}}]};
    }
});
