/**
 * 嘀嗒影视 didahd.xyz WeBox 脚本（散修 App）
 * 站点：https://www.didahd.xyz/ ，嘀嗒影视
 * 类型：WeBox，MacCMS 风格 HTML 抓取（api.php/provide 被 Cloudflare 拦，不走接口）
 * 已核实（2026-11-12，curl 现测，见同名 CSP 脚本）：
 * - 首页标题“嘀嗒影视”；分类 /type/{id}.html：1 电影、2 电视剧、3 纪录片、4 动漫、
 *   5 综艺；分页 /type/{id}-{pg}.html。列表卡片
 *   <a class="myui-vodlist__thumb lazyload" href="/detail/{id}.html" title="{片名}"
 *   data-original="{封面}">，角标 <span class="pic-tag"> 里是评分。
 * - 详情 /detail/{id}.html；选集在 <div id="playlistN"> 里，线名在
 *   <a href="#playlistN" data-toggle="tab">NAME</a>，每集是
 *   <a class="btn btn-default" href="/play/{vid}-{line}-{ep}.html">第01集</a>。
 *   含“网盘”二字的线（UC/夸克/百度网盘）直接跳过不收录。
 * - 搜索 GET /search/-------------.html?wd={关键词}。
 * - 播放链（已在两部片上跑通，2816 JOJO 与 3694，4kvm 线）：
 *   播放页 /play/{vid}-{line}-{ep}.html 含 var player_aaaa={...}，其 "url" 是
 *   hex 密文（encrypt 恒为 3），"from" 是线路名（BBA / 4kvm / NBY / rrmj 等）；
 *   网盘线 url 是百度盘地址、无 from 的 48 字符 hex 是占位空线，脚本都会跳过。
 *   hex 原样拼进 iframe 地址 /static/player/artplayer/?url={hex}，该页服务端渲染出
 *   const timestamp="..." 与 const qualities=[{"html":"HD","url":"<base64 密文>"}]。
 *   解密：h = MD5(timestamp + "RY7e48naFXPsLJC")（32 位 hex 小写），key = h 后 16 位、
 *   iv = h 前 16 位（UTF-8 字节），AES-128-CBC 解 qualities[0].url 的 base64 密文，
 *   明文就是 /video_m3u8/secure.php?skey=....m3u8（拼上本站域名即直链）。
 *   该直链两部片都现测 200、合法 #EXTM3U。盐是播放器脚本里的固定常量，若站点重新
 *   混淆部署导致盐变化，需按同名 CSP 文件头所述方法重新抓取。
 *   BBA / NBY 线在抽查的几部片里 qualities 为空，脚本按 [所选线,5,2,6,3,4,1] 的
 *   顺序自动换线重试，只到取到直链为止；所有线都空就 ctx.fail。
 * 铁律：播放一律直链，提不到直链就 ctx.fail("NOT_FOUND", "未取到直链")，绝不回网页播放。
 * 2026-11-12：按 standalone WeBox 宿主契约改写 filters/list/detail 返回形状
 * （label/type、kind:"movie"/"series"、详情 {id,title,kind,poster,summary,groups}），不改网址与解析逻辑。
 * 宿主规则：第一页 cursor 要同时认 null 和 "1"；ctx.url.resolve 的参数顺序是 (url, base)；
 * ctx.cache.generation 恒为 0，compute 的 timeoutMs 不生效，signal.aborted 恒为 false，
 * ctx.fail 只有 2 个参数；play 返回的非 http 链接会被丢弃，.m3u8/.mp4 走直链。
 */
var __SITE = "https://www.didahd.xyz";
var __UA = "Mozilla/5.0 (Linux; Android 12; Pixel 6) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Mobile Safari/537.36";
// 播放器内联脚本里的固定盐（execB 解密用）。
var __SALT = "RY7e48naFXPsLJC";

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

/* ---------- 纯 JS 加密件：UTF-8 / MD5 / base64 解码 / AES-128-CBC 解密 ---------- */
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
function __hex(bytes) {
    var h = "0123456789abcdef", out = "", i;
    for (i = 0; i < bytes.length; i++) out += h.charAt((bytes[i] >> 4) & 15) + h.charAt(bytes[i] & 15);
    return out;
}
function __md5Hex(str) {
    var bytes = __utf8Bytes(str);
    var bitLen = bytes.length * 8;
    bytes.push(128);
    while (bytes.length % 64 !== 56) bytes.push(0);
    for (var i = 0; i < 8; i++) bytes.push((bitLen / Math.pow(2, i * 8)) & 255);
    var a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
    var S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
             5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
             4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
             6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
    var K = [], j;
    for (j = 0; j < 64; j++) K.push(Math.floor(Math.abs(Math.sin(j + 1)) * 4294967296) >>> 0);
    function rol(x, c) { return ((x << c) | (x >>> (32 - c))) >>> 0; }
    function add() { var s = 0; for (var k = 0; k < arguments.length; k++) s = (s + (arguments[k] >>> 0)) >>> 0; return s >>> 0; }
    for (var off = 0; off < bytes.length; off += 64) {
        var M = [];
        for (j = 0; j < 16; j++) M.push((bytes[off + j * 4] | (bytes[off + j * 4 + 1] << 8) | (bytes[off + j * 4 + 2] << 16) | (bytes[off + j * 4 + 3] << 24)) >>> 0);
        var A = a0, B = b0, C = c0, D = d0, F, g;
        for (j = 0; j < 64; j++) {
            if (j < 16) { F = (B & C) | ((~B) & D); g = j; }
            else if (j < 32) { F = (D & B) | ((~D) & C); g = (5 * j + 1) % 16; }
            else if (j < 48) { F = B ^ C ^ D; g = (3 * j + 5) % 16; }
            else { F = C ^ (B | (~D)); g = (7 * j) % 16; }
            F = add(F, A, K[j], M[g]);
            A = D; D = C; C = B;
            B = add(B, rol(F, S[j]));
        }
        a0 = add(a0, A); b0 = add(b0, B); c0 = add(c0, C); d0 = add(d0, D);
    }
    function le(n) { return [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255]; }
    return __hex(le(a0).concat(le(b0), le(c0), le(d0)));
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

/* ---------- 站点逻辑 ---------- */
function __typeUrl(tid, pg) {
    if (pg <= 1) return __SITE + "/type/" + tid + ".html";
    return __SITE + "/type/" + tid + "-" + pg + ".html";
}

function __parseList($, ctx) {
    var out = [];
    var seen = {};
    $("a.myui-vodlist__thumb").each(function (i, el) {
        var href = $(el).attr("href") || "";
        if (href.indexOf("/detail/") !== 0) return;
        var url = ctx.url.resolve(href, __SITE);
        if (seen[url]) return;
        seen[url] = true;
        var title = __cleanText($(el).attr("title") || "");
        var pic = $(el).attr("data-original") || $(el).attr("data-src") || "";
        var remark = __cleanText($(el).find("span.pic-tag").first().text());
        out.push(__card({id: url, title: title, poster: pic ? ctx.url.resolve(pic, __SITE) : "", subtitle: remark}));
    });
    return out;
}

async function __get(ctx, url, ref) {
    var r = await ctx.http.get(url, {responseType: "text", headers: {"User-Agent": __UA, "Referer": ref || __SITE}, timeoutMs: 15000});
    if (!r || r.status !== 200 || !r.data) return "";
    return r.data;
}

/* 解密一路播放器页的 qualities，返回直链 m3u8；解不出返回 ""。 */
function __decryptArtplayer(artHtml) {
    var tm = artHtml.match(/const timestamp\s*=\s*"([^"]+)"/);
    if (!tm) return "";
    var qm = artHtml.match(/const qualities\s*=\s*(\[.*?\]);/s);
    if (!qm) return "";
    var arr;
    try { arr = JSON.parse(qm[1]); } catch (e) { return ""; }
    if (!arr || arr.length === 0) return "";
    var h = __md5Hex(tm[1] + __SALT);
    var key = __utf8Bytes(h.slice(16));
    var iv = __utf8Bytes(h.slice(0, 16));
    var i, plain;
    for (i = 0; i < arr.length; i++) {
        if (!arr[i] || !arr[i].url) continue;
        plain = "";
        try { plain = __AES.decryptB64(arr[i].url, key, iv); } catch (e) { plain = ""; }
        if (!plain) continue;
        if (plain.indexOf("/video_m3u8/") === 0) return __SITE + plain;
        if (plain.indexOf("https://") === 0 && plain.indexOf(".m3u8") > 0) return plain;
        if (plain.indexOf("http://") === 0 && plain.indexOf(".m3u8") > 0) return plain;
    }
    return "";
}

/* 尝试一条线路：取播放页 hex → 取 artplayer 页 → 解密。返回直链或 ""。 */
async function __tryLine(ctx, vid, line, ep, detailUrl) {
    var playUrl = __SITE + "/play/" + vid + "-" + line + "-" + ep + ".html";
    var r = await ctx.http.get(playUrl, {responseType: "text", headers: {"User-Agent": __UA, "Referer": detailUrl}, timeoutMs: 8000});
    if (!r || r.status !== 200 || !r.data) return "";
    var html = r.data;
    var pi = html.indexOf("player_aaaa");
    if (pi < 0) return "";
    var seg = html.slice(pi, pi + 3000);
    var um = seg.match(/"url"\s*:\s*"([^"]+)"/);
    var fm = seg.match(/"from"\s*:\s*"([^"]*)"/);
    if (!um || !fm || !fm[1]) return "";
    var hex = um[1];
    if (hex.indexOf("http://") === 0 || hex.indexOf("https://") === 0) return "";
    if (hex.length < 64) return "";
    var art = await ctx.http.get(__SITE + "/static/player/artplayer/?url=" + hex, {responseType: "text", headers: {"User-Agent": __UA, "Referer": playUrl}, timeoutMs: 10000});
    if (!art || art.status !== 200 || !art.data) return "";
    return __decryptArtplayer(art.data);
}

WeBox.define({
    api: "1.1",
    id: "user.didahd-xyz",
    name: "嘀嗒影视",
    version: "1.0.0",

    filters: async function (ctx, req) {
        return [{
            key: "category",
            label: "分类",
            type: "select",
            options: [
                {value: "1", label: "电影"},
                {value: "2", label: "电视剧"},
                {value: "3", label: "纪录片"},
                {value: "4", label: "动漫"},
                {value: "5", label: "综艺"}
            ],
            default: "1"
        }];
    },

    list: async function (ctx, req) {
        var page = __pageOf(req.cursor);
        var cat = (req.filters && req.filters.category) || "1";
        var html = await __get(ctx, __typeUrl(String(cat), page));
        if (!html) ctx.fail("NETWORK", "列表请求失败");
        var $ = ctx.html.load(html);
        var items = __parseList($, ctx);
        var next = items.length ? String(page + 1) : null;
        return {items: items, nextCursor: next};
    },

    search: async function (ctx, req) {
        var kw = req.query || "";
        if (!kw) return {items: [], nextCursor: null};
        var html = await __get(ctx, __SITE + "/search/-------------.html?wd=" + encodeURIComponent(kw));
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
        var title = __cleanText($("title").first().text()).split(" - 嘀嗒影视")[0];
        var pic = "";
        var picEl = $("a.myui-vodlist__thumb").first();
        if (picEl.length) pic = picEl.attr("data-original") || "";
        if (!pic) {
            var pm = html.match(/data-original="([^"]+)"/);
            if (pm) pic = pm[1];
        }
        var desc = __cleanText($('meta[name="description"]').attr("content") || "");
        // 选集：tab 名在 <a href="#playlistN" data-toggle="tab">NAME</a>，
        // 每集在 <div id="playlistN"> 里的 <a class="btn btn-default" href="/play/{vid}-{line}-{ep}.html">。
        var lines = [];
        $("a[data-toggle=\"tab\"]").each(function (i, el) {
            var href = $(el).attr("href") || "";
            if (href.indexOf("#playlist") !== 0) return;
            var pname = __cleanText($(el).text());
            if (!pname || pname.indexOf("网盘") >= 0) return;
            var pid = href.slice(1);
            var eps = [];
            $("#" + pid + " a.btn.btn-default").each(function (j, a) {
                var h = $(a).attr("href") || "";
                var em = h.match(/^\/play\/(\d+)-(\d+)-(\d+)\.html$/);
                if (!em) return;
                eps.push({name: __cleanText($(a).text()), id: em[1] + "|" + em[2] + "|" + em[3]});
            });
            if (eps.length) lines.push({name: pname, id: pid, episodes: eps});
        });
        return {id: id, title: title || id, kind: "series", poster: __httpPoster(pic ? ctx.url.resolve(pic, __SITE) : ""), summary: desc || "", groups: __detailGroups(lines, 0)};
    },

    play: async function (ctx, req) {
        var raw = String(req.episodeId || "");
        if (!raw) ctx.fail("NOT_FOUND", "未取到直链");
        var parts = raw.split("|");
        if (parts.length < 3) ctx.fail("NOT_FOUND", "未取到直链");
        var vid = parts[0], line = parseInt(parts[1], 10), ep = parts[2];
        var detailUrl = __SITE + "/detail/" + vid + ".html";
        var order = [line, 5, 2, 6, 3, 4, 1];
        var tried = {}, i, direct;
        for (i = 0; i < order.length; i++) {
            var ln = order[i];
            if (tried[ln]) continue;
            tried[ln] = 1;
            direct = await __tryLine(ctx, vid, ln, ep, detailUrl);
            if (direct) {
                return {sources: [{id: "0", name: "直链", url: direct, mime: "application/x-mpegURL", headers: {"User-Agent": __UA, "Referer": __SITE + "/static/player/artplayer/"}}]};
            }
        }
        ctx.fail("NOT_FOUND", "未取到直链");
    }
});
