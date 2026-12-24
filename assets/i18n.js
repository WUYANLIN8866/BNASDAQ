/* BNASDAQ 語言（2026-12-23 站主：「整個 BNASDAQ 預設語言設成英文，並且每個帳號都要可以個別設定顯示的英文或中文」）
   - 預設英文；頁首有切換鈕（英文畫面顯示「中文」、中文畫面顯示「EN」）。
   - 記在哪裡：登入的帳號記在這台瀏覽器的 localStorage 'bn-lang:<帳號>'，並寫到同步用的私人 repo（lang1/<檔名>.json，和會員資產同步共用 data/sync-key.json），
     所以同一個帳號換裝置登入也是同一個語言；2026-12-23 站主要求：只有登入後才能改中文——沒登入的訪客一律英文、沒有切換鈕，?lang= 也只對登入的帳號有效（會記住）。
     帳號沒設定過 → 用這台瀏覽器訪客的設定 → 都沒有就是英文。
   - 做法：頁面原始碼維持中文（中文畫面和改版前逐字相同）。英文畫面由這支程式在瀏覽器裡把中文文字換成英文：
     字典 assets/i18n/en-<頁面>.js（scripts/i18n/build.py 由 scripts/i18n/en.json 產生）。
     文字節點先整句查字典 → 把數字換成 # 再查 → 都查不到就用字典裡的片段由長到短逐段替換（程式用 + 接起來的句子）；查不到的部分維持中文。
   - 不翻的區塊：標了 data-i18n-skip 的元素（自動產生的長篇中文內容：每日市場分析的報告文字、公司深度報告、公告內文）。
   - 金額單位：「萬／億／兆」在英文畫面換算成 K／M／B／T（數字和單位分開放在兩個元素時也會一起換算，頁面程式之後再改數字會重新換算）。
   - 新增或修改中文文字後：python3 scripts/i18n/extract.py && python3 scripts/i18n/build.py（列出還沒翻的片段；補進 scripts/i18n/en.json 再跑一次），最後跑 scripts/stamp_assets.py。 */
(function () {
  'use strict';
  var BN = window.BN = window.BN || {}, root = document.documentElement, me = document.currentScript;
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { } return null; }
  function sess() { try { var s = JSON.parse(sessionStorage.getItem('bn-session') || 'null'); return s && s.user ? s : null; } catch (e) { return null; } }
  var ok = function (v) { return v === 'en' || v === 'zh'; };
  var S = sess(), KEY = 'bn-lang';
  // 網址參數 ?lang=：切換並記住
  try { var q = new URLSearchParams(location.search).get('lang'); if (S && ok(q)) { ls(KEY + ':' + S.user, q); ls('bn-lang-at:' + S.user, String(Date.now())); } } catch (e) { }
  // 本機測試用：只有在 localhost／127.0.0.1 才讀 'bn-lang-dev'（既有測試比對中文畫面）；正式網站不讀，訪客一律英文
  var DEV = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? ls('bn-lang-dev') : null;
  // 2026-12-25 站主：未登入也可以切換中英文（頁首原本「會員登入」的位置改成語言切換鈕）；選擇記在這台瀏覽器的 'bn-lang:guest'，預設仍是英文
  function resolve() { var v = ls(KEY + ':' + (S ? S.user : 'guest')); if (!ok(v)) v = DEV; return ok(v) ? v : 'en'; }
  var lang = resolve();
  root.setAttribute('lang', lang === 'en' ? 'en' : 'zh-Hant');
  root.classList.add('lang-' + lang);

  var I = BN.i18n = { lang: lang, miss: Object.create(null), t: function (s) { return s; }, add: function () { } };

  // ---------- 帳號的語言跨裝置同步（私人 repo 的 lang1/<檔名>.json；內容只有語言與時間）----------
  var b64d = function (s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };
  var hex = function (u) { return Array.prototype.map.call(u, function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join(''); };
  function cloud() {   // → Promise<{api, token, fid}｜null>
    var s = sess(); if (!s || !s.ck || !s.uk || !window.crypto || !crypto.subtle) return Promise.resolve(null);
    return fetch('data/sync-key.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      if (!j || !j.iv || !j.ct) return null;
      return crypto.subtle.importKey('raw', b64d(s.ck), 'AES-GCM', false, ['decrypt']).then(function (k) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(j.iv) }, k, b64d(j.ct)); }).then(function (buf) {
        var o = JSON.parse(new TextDecoder().decode(buf)); if (!o || !/^[\w.-]+\/[\w.-]+$/.test(o.repo || '') || !o.token) return null;
        var pre = new TextEncoder().encode('bnasdaq-lang-file-v1|'), uk = b64d(s.uk), all = new Uint8Array(pre.length + uk.length); all.set(pre); all.set(uk, pre.length);
        return crypto.subtle.digest('SHA-256', all).then(function (h) { return { api: 'https://api.github.com/repos/' + o.repo + '/contents/lang1/' + hex(new Uint8Array(h)).slice(0, 40) + '.json', token: o.token }; });
      });
    }).catch(function () { return null; });
  }
  var head = function (c, more) { var h = { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + c.token }; for (var k in more || {}) h[k] = more[k]; return h; };
  function cloudGet(c) { return fetch(c.api, { headers: head(c), cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { if (!j) return null; var o = JSON.parse(atob(String(j.content || '').replace(/\s/g, ''))); o.sha = j.sha; return o; }).catch(function () { return null; }); }
  function push(v, at) {
    return cloud().then(function (c) {
      if (!c) return false;
      return cloudGet(c).then(function (cur) {
        var body = { message: 'lang', content: btoa(JSON.stringify({ lang: v, at: at })) }; if (cur && cur.sha) body.sha = cur.sha;
        return fetch(c.api, { method: 'PUT', headers: head(c, { 'Content-Type': 'application/json' }), body: JSON.stringify(body), keepalive: true }).then(function (r) { return r.ok; });
      });
    }).catch(function () { return false; });
  }
  function pull() {   // 登入後每 10 分鐘最多查一次：別台裝置改過語言就跟著換
    var s = sess(); if (!s) return;
    var last = 0; try { last = +sessionStorage.getItem('bn-lang-pull') || 0; } catch (e) { }
    if (Date.now() - last < 600000) return;
    try { sessionStorage.setItem('bn-lang-pull', String(Date.now())); } catch (e) { }
    cloud().then(function (c) { return c ? cloudGet(c) : null; }).then(function (o) {
      if (!o || !ok(o.lang)) return;
      var mine = ls(KEY + ':' + s.user), at = +ls('bn-lang-at:' + s.user) || 0;
      if (+o.at > at) { ls(KEY + ':' + s.user, o.lang); ls('bn-lang-at:' + s.user, String(+o.at)); if (o.lang !== (ok(mine) ? mine : lang)) location.reload(); }
    });
  }
  I.set = function (v) {
    if (!ok(v)) return;
    var s = sess(), at = Date.now(), go = function () { try { var u = new URL(location.href); if (u.searchParams.has('lang')) { u.searchParams.delete('lang'); location.replace(u.toString()); return; } } catch (e) { } location.reload(); };
    if (!s) { ls(KEY + ':guest', v); go(); return; }   // 沒登入：只記在這台瀏覽器
    try { if (document.documentElement.classList.contains('ed-on')) sessionStorage.setItem('bn-ed-reopen', '1'); } catch (e) { }   // 編輯者模式中切換語言：重新載入後回到編輯者模式
    ls(KEY + ':' + s.user, v); ls('bn-lang-at:' + s.user, String(at));
    var done = false, fin = function () { if (!done) { done = true; go(); } };
    push(v, at).then(fin, fin); setTimeout(fin, 2500);   // 雲端寫入最多等 2.5 秒（keepalive：換頁後請求仍會送完）
  };

  // ---------- 切換鈕 ----------
  function button() {
    var box = document.querySelector('.brand .htools'); if (!box || !box.querySelector('.themebtn') || box.querySelector('.langbtn')) return !!box && !!box.querySelector('.langbtn');
    var b = document.createElement('button'); b.type = 'button'; b.className = 'themebtn langbtn'; b.setAttribute('translate', 'no'); b.setAttribute('data-i18n-skip', '');
    b.textContent = lang === 'en' ? '中文' : 'EN';
    b.setAttribute('aria-label', lang === 'en' ? 'Switch to Chinese' : '切換為英文'); b.title = lang === 'en' ? 'Switch to Chinese' : '切換為英文';   // 提示文字用目前畫面的語言
    b.addEventListener('click', function () { b.disabled = true; I.set(lang === 'en' ? 'zh' : 'en'); });
    box.insertBefore(b, box.querySelector('.themebtn')); if (!sess()) box.classList.add('guest-lang');   // 沒登入：語言鈕取代頁首的登入鈕（登入入口在主選單與頁尾）
    return true;
  }
  // 頁首多了一顆語言鈕：窄螢幕把三顆按鈕縮小，免得蓋到商標
  try { var st = document.createElement('style'); st.textContent = '.brand .htools.guest-lang .hlogin{display:none!important}@media (max-width:560px){.brand .wrap>.htools{gap:6px}.brand .htools .themebtn,.brand .htools .hlogin{padding:6px 8px;font-size:12.5px;line-height:1.5}}@media print{.langbtn{display:none!important}}html.lang-en .cols>*{min-width:0}html.daily-en #i18n-note{display:none}'; (document.head || root).appendChild(st); } catch (e) { }
  function ready(f) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', f); else f(); }
  // 頁首一出現就放上切換鈕（不等整頁載完，免得按鈕晚一步才跳出來）
  if (!button() && window.MutationObserver) { var bo = new MutationObserver(function () { if (button()) bo.disconnect(); }); bo.observe(root, { childList: true, subtree: true }); ready(function () { button(); bo.disconnect(); }); }
  ready(function () { button(); pull(); });

  if (lang !== 'en') return;   // 中文：到這裡為止，頁面和改版前一樣

  // =====================================================  以下只有英文畫面會執行  =====================================================
  var FW = /[\u3001\u3002\u3008-\u3011\u3014\u3015\u3400-\u9fff\uff01-\uff5e]/, CJK = /[\u3400-\u9fff]/, CJKG = /[\u3400-\u9fff]/g;
  var D = Object.create(null), N = Object.create(null), K = Object.create(null), K1 = Object.create(null), sorted = true;
  var NUM = /\d[\d,]*(?:\.\d+)?/g;
  I.add = function (o) {
    for (var k in o) {
      var v = o[k]; D[k] = v;
      if (/\d/.test(k)) {   // 含數字的句子：數字換成 # 也查得到（譯文裡每個數字都要對得上原文的數字才登記）
        var kn = k.match(NUM) || [], used = [], good = true;
        var tv = v.replace(NUM, function (m) { for (var i = 0; i < kn.length; i++) if (!used[i] && kn[i] === m) { used[i] = 1; return '\u0001' + i + '\u0002'; } good = false; return m; });
        for (var i = 0; i < kn.length; i++) if (!used[i]) good = false;
        var nk = k.replace(NUM, '#'); if (good && !(nk in N)) N[nk] = tv;
      }
      if (k.length >= 2) { (K[k.charAt(0)] || (K[k.charAt(0)] = [])).push(k); sorted = false; } else K1[k] = v;
    }
    cache = Object.create(null);
  };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'], mon = function (m) { return MON[(+m - 1)] || m; };
  var n2 = function (x) { return (+String(x).replace(/,/g, '')); };
  var MULT = { '萬': 1e4, '億': 1e8, '兆': 1e12 };
  function unitOf(v) { v = Math.abs(v); return v >= 1e12 ? [1e12, 'T'] : v >= 1e9 ? [1e9, 'B'] : v >= 1e6 ? [1e6, 'M'] : v >= 1e3 ? [1e3, 'K'] : [1, '']; }
  function scaled(v, u) { return (v / u[0]).toLocaleString('en-US', { maximumFractionDigits: 2 }); }
  function amt(num, zh) { var v = n2(num) * MULT[zh], u = unitOf(v); return scaled(v, u) + u[1]; }
  var NM = '(\\d[\\d,]*(?:\\.\\d+)?)';
  // 日期與單位（查字典、片段替換之後，對還留著中文單位的地方套用）
  var RULES = [
    [new RegExp(NM + '\\s*(?:～|~|–|至)\\s*' + NM + '\\s*(萬|億|兆)\\s*(?:元|台幣|美元)?', 'g'), function (m, a, b, u) { var vb = n2(b) * MULT[u], un = unitOf(vb); return scaled(n2(a) * MULT[u], un) + '–' + scaled(vb, un) + un[1]; }],
    [new RegExp(NM + '\\s*(萬|億|兆)\\s*(?:元|台幣)?', 'g'), function (m, a, u) { return amt(a, u); }],
    [/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/g, function (m, y, mo, d) { return mon(mo) + ' ' + (+d) + ', ' + y; }],
    [/(\d{4})\s*年\s*(\d{1,2})\s*月底/g, function (m, y, mo) { return 'end of ' + mon(mo) + ' ' + y; }],
    [/(\d{4})\s*年\s*(\d{1,2})\s*月/g, function (m, y, mo) { return mon(mo) + ' ' + y; }],
    [/(\d{1,2})\s*月\s*(\d{1,2})\s*日/g, function (m, mo, d) { return mon(mo) + ' ' + (+d); }],
    [/(\d{1,2})\s*月底/g, function (m, mo) { return 'end of ' + mon(mo); }],
    [/(\d{1,2})\s*月初/g, function (m, mo) { return 'early ' + mon(mo); }],
    [/(\d{1,2})\s*月份?(?![\u3400-\u9fff])/g, function (m, mo) { return +mo >= 1 && +mo <= 12 ? mon(mo) : m; }],
    [/(\d{4})\s*年(?!化)/g, '$1'],
    [/第\s*(\d+)\s*輪/g, 'Round $1'], [/第\s*(\d+)\s*台/g, 'Server $1'], [/第\s*(\d+)\s*季/g, 'Q$1'], [/第\s*(\d+)\s*名/g, '#$1'], [/第\s*(\d+)\s*關/g, 'Gate $1'],
    [/第\s*(\d+)\s*步/g, 'Step $1'], [/第\s*(\d+)\s*項/g, 'item $1'], [/第\s*(\d+)\s*年/g, 'year $1'], [/第\s*(\d+)\s*個月/g, 'month $1'], [/第\s*(\d+)\s*百分位/g, 'P$1'],
    [new RegExp(NM + '\\s*個月', 'g'), '$1 mo'], [new RegExp(NM + '\\s*年', 'g'), '$1 yr'], [new RegExp(NM + '\\s*倍', 'g'), '$1×'], [new RegExp(NM + '\\s*次', 'g'), '$1×'],
    [new RegExp(NM + '\\s*個?交易日', 'g'), '$1 trading days'], [new RegExp(NM + '\\s*天', 'g'), '$1 days'], [new RegExp(NM + '\\s*日(?![\u3400-\u9fff])', 'g'), '$1 days'], [new RegExp(NM + '\\s*週', 'g'), '$1 wk'],
    [new RegExp(NM + '\\s*小時', 'g'), '$1 h'], [new RegExp(NM + '\\s*分鐘', 'g'), '$1 min'], [new RegExp(NM + '\\s*秒', 'g'), '$1 s'],
    [new RegExp(NM + '\\s*個百分點', 'g'), '$1 pp'], [new RegExp(NM + '\\s*元', 'g'), '$1'], [new RegExp(NM + '\\s*股(?![\u3400-\u9fff])', 'g'), '$1 sh'], [new RegExp(NM + '\\s*張', 'g'), '$1 lots'],
    [new RegExp(NM + '\\s*檔', 'g'), '$1 stocks'], [new RegExp(NM + '\\s*家(?![\u3400-\u9fff])', 'g'), '$1 cos.'], [new RegExp(NM + '\\s*筆', 'g'), '$1 rows'], [new RegExp(NM + '\\s*項', 'g'), '$1 items'],
    [new RegExp(NM + '\\s*組', 'g'), '$1 sets'], [new RegExp(NM + '\\s*種', 'g'), '$1 kinds'], [new RegExp(NM + '\\s*個', 'g'), '$1'], [new RegExp(NM + '\\s*台(?![\u3400-\u9fff])', 'g'), '$1 servers'],
    [new RegExp(NM + '\\s*歲', 'g'), 'age $1'], [new RegExp(NM + '\\s*人(?![\u3400-\u9fff])', 'g'), '$1 people'], [new RegExp(NM + '\\s*碼', 'g'), '$1 chars'], [new RegExp(NM + '\\s*字(?![\u3400-\u9fff])', 'g'), '$1 chars'],
    [new RegExp(NM + '\\s*輪', 'g'), '$1 rounds'], [new RegExp(NM + '\\s*頁(?![\u3400-\u9fff])', 'g'), '$1 pages'], [new RegExp(NM + '\\s*格(?![\u3400-\u9fff])', 'g'), '$1 cells'], [new RegExp(NM + '\\s*票(?![\u3400-\u9fff])', 'g'), '$1 votes'],
    [new RegExp(NM + '\\s*點(?![\u3400-\u9fff])', 'g'), '$1:00']
  ];
  var PUNCT = { '，': ', ', '。': '. ', '：': ': ', '；': '; ', '、': ', ', '（': ' (', '）': ') ', '「': '“', '」': '”', '『': '‘', '』': '’', '！': '! ', '？': '? ', '～': '–', '／': '/', '｜': ' | ', '％': '%', '＋': '+', '－': '-', '＝': ' = ', '【': '[', '】': '] ', '《': '“', '》': '”', '〈': '‘', '〉': '’', '．': '.', '＞': '>', '＜': '<', '＆': '&', '＊': '*', '＃': '#', '＠': '@', '〔': '(', '〕': ')' };
  var PUNCT_RE = /[，。：；、（）「」『』！？～／｜％＋－＝【】《》〈〉．＞＜＆＊＃＠〔〕]/g;
  var cache = Object.create(null), cacheN = 0;
  var A1 = /[A-Za-z0-9%)\]”’.,:;!?\u3400-\u9fff]/, B1 = /[A-Za-z0-9(\[“‘$#\u3400-\u9fff]/;
  function join(a, b) { if (!a || !b) return a + b; return (A1.test(a.charAt(a.length - 1)) && B1.test(b.charAt(0)) && !(CJK.test(a.charAt(a.length - 1)) && CJK.test(b.charAt(0)))) ? a + ' ' + b : a + b; }
  function greedy(s) {
    if (!sorted) { for (var c in K) K[c].sort(function (x, y) { return y.length - x.length; }); sorted = true; }
    var out = '', i = 0, n = s.length, hit = 0, raw = '';
    while (i < n) {
      var list = K[s.charAt(i)], m = null;
      if (list) for (var j = 0; j < list.length; j++) if (s.startsWith(list[j], i)) { m = list[j]; break; }
      if (m) { if (raw) { out = join(out, raw); raw = ''; } out = join(out, D[m]); i += m.length; hit++; }
      else { raw += s.charAt(i); i++; }
    }
    if (raw) out = join(out, raw);
    return hit ? out : s;
  }
  function singles(s) {   // 單一個字的片段（的、與、年、倍…）：兩邊都不是還沒翻的中文時才換
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i), t = K1[c];
      if (t !== undefined && CJK.test(c) && !(i > 0 && CJK.test(s.charAt(i - 1))) && !(i + 1 < s.length && CJK.test(s.charAt(i + 1)))) out = join(out, t) + (t && /[A-Za-z0-9]$/.test(t) && i + 1 < s.length && /[A-Za-z0-9]/.test(s.charAt(i + 1)) ? ' ' : '');
      else out += c;
    }
    return out;
  }
  function tidy(s) {
    return s.replace(PUNCT_RE, function (c) { return PUNCT[c]; }).replace(/[ \t]{2,}/g, ' ').replace(/ ([,.;:!?)”’%])/g, '$1').replace(/([(“‘]) /g, '$1').replace(/([A-Za-z0-9%])\(/g, '$1 (').replace(/\) (?=[,.;:!?)])/g, ')').replace(/([,;:!?]) (?=[,.;:!?])/g, '$1');
  }
  // 一段文字 → 英文（查不到的部分維持原樣）
  function tr(str) {
    if (!str || !FW.test(str)) return str;
    var hit = cache[str]; if (hit !== undefined) return hit;
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(str), s = m[2].replace(/\s+/g, ' '), r;
    if (s in D) r = D[s];
    else {
      var nk = s.replace(NUM, '#'), tp = nk !== s ? N[nk] : undefined;
      if (tp !== undefined) { var nums = s.match(NUM); r = tp.replace(/\u0001(\d+)\u0002/g, function (x, i) { return nums[+i]; }); }
      else {
        r = CJK.test(s) ? greedy(s) : s;
        if (CJK.test(r)) { for (var i = 0; i < RULES.length; i++) r = r.replace(RULES[i][0], RULES[i][1]); }
        if (CJK.test(r)) r = singles(r);
        r = tidy(r).replace(/^ +| +$/g, '');
        if (CJK.test(r)) {   // 還有沒翻到的中文：留下的比例太高（中英夾雜難讀）就整段維持中文
          var left = r.match(CJKG).length, all = (s.match(CJKG) || []).length;
          if (left === all) r = s; else { I.miss[s] = r; if (left > 6 || left > all * 0.25) r = s; }
          if (r === s) I.miss[s] = '';
        }
      }
    }
    r = m[1] + r + m[3];
    if (cacheN++ > 20000) { cache = Object.create(null); cacheN = 0; }
    cache[str] = r; return r;
  }
  // 2026-12-25 站主：未登入一律英文，功能點開後也一樣——資料檔裡的台股公司名／產業名（兩千多個）在英文畫面：字典有英文名就用，沒有就顯示代號
  I.name = function (n, code) { if (I.lang !== 'en' || typeof n !== 'string' || !CJK.test(n)) return n; var t = I.t(n); return CJK.test(t) ? String(code == null ? '' : code) : t; };
  I.enData = function (o) {   // 就地改寫：[代號, 名稱, 產業, …] 這種列的名稱與產業；物件裡 name／n／sector／s 這幾欄
    if (I.lang !== 'en' || !o || typeof o !== 'object') return o;
    var CODE = /^[0-9A-Za-z.\-^=]{1,10}$/, sec = function (s) { var t = I.t(s); return CJK.test(t) ? 'Other' : t; };
    (function walk(x) {
      if (Array.isArray(x)) {
        if (typeof x[0] === 'string' && CODE.test(x[0]) && typeof x[1] === 'string') { if (CJK.test(x[1])) x[1] = I.name(x[1], x[0]); for (var i = 2; i < x.length; i++) if (typeof x[i] === 'string' && CJK.test(x[i])) x[i] = sec(x[i]); }
        else for (var j = 0; j < x.length; j++) { if (x[j] && typeof x[j] === 'object') walk(x[j]); }
      } else { for (var k in x) { var v = x[k]; if (v && typeof v === 'object') walk(v); else if (typeof v === 'string' && CJK.test(v) && v.length <= 14) { if (k === 'name' || k === 'n') x[k] = I.name(v, x.code || x.c || x.id || k); else if (k === 'sector' || k === 's' || k === 'ind') x[k] = sec(v); } }
      }
    })(o);
    return o;
  };
  I.t = function (s) { return typeof s === 'string' ? String(s).split('\n').map(tr).join('\n') : s; };

  // ---------- 套到畫面 ----------
  var RAW = /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT|TEMPLATE|CODE|PRE)$/, ATTRS = ['title', 'aria-label', 'placeholder', 'alt', 'data-tip', 'label', 'data-c'];   // data-c：首頁指標卡用 CSS 顯示的模型名稱
  // 管理後台（admin.html）的主內容維持中文：只有站主使用、內容多為策略與帳號管理的操作說明；頁首、選單、頁尾照樣換成英文
  var ADMIN = /(^|\/)admin\.html$/.test(location.pathname), SKIPSEL = '[data-i18n-skip],[contenteditable="true"],[translate="no"],.ed-bar,.ed-dlg,.ed-t,.ed-block,.ed-ui' + (ADMIN ? ',main' : '');
  var skipEl = function (el) { return !!(el && el.closest && el.closest(SKIPSEL)); };
  // 自動產生的長文所在的區塊（每日市場分析的報告、公告、公司深度報告、公司資料的重大訊息）
  var STRICT = '[data-i18n-strict],#ann-list,#dev-ann,.dp-sec,.dp-ev,.dp-pj,#co-ann';
  var NAV = { '首頁': 'Home', '每日市場分析': 'Daily', '個股對比': 'Compare', '個股目標價試算': 'Target Price', '投資組合透視': 'Look-Through', '研究與回測': 'Research', '定期定額與退休': 'DCA', '目標資產試算': 'Calculator', '最新策略探索進度': 'Exploration', '風險與代價': 'Risks', '會員方案': 'Plans', '關於 BNASDAQ': 'About', '常見問題': 'FAQ', '登入／會員專區': 'Log in' };
  var UNIT = /^\s*(萬|億|兆)(元)?\s*$/, NUMONLY = /^\s*[−\-+]?\d[\d,]*(?:\.\d+)?\s*$/, SEP = /^\s*(?:～|~|–|—|-|至)?\s*$/;
  var PAIR = new WeakMap();   // 數字所在的節點（或元素）→ { unit: 單位的文字節點, zh: 萬｜億｜兆, raw: 原本的數字, shown: 換算後顯示的字 }
  // 一個元素的中文原文（編輯者模式的鍵是原文雜湊；英文畫面要用原文才對得到 data/edits.json）
  I.zh = function (el) { var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), n, o = ''; while ((n = w.nextNode())) { var r = PAIR.get(n); o += n.__zh !== undefined ? n.__zh : (r && typeof r.raw === 'string' ? r.raw : n.nodeValue); } return o; };
  var firstText = function (n) { if (n.nodeType === 3) return n; var w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), t; while ((t = w.nextNode())) if (t.nodeValue.trim()) return t; return null; };
  var firstTextAll = function (n) { if (n.nodeType === 3) return n; var w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), t; while ((t = w.nextNode())) if (t.nodeValue) return t; return null; };
  function pairUnit(un, zh) {   // un＝單位的文字節點（原文是 萬／億／兆）
    var holder = (un.parentNode && un.parentNode.childNodes.length === 1) ? un.parentNode : un, nums = [], p = holder.previousSibling, guard = 0;
    while (p && guard++ < 8) {
      var tx = p.nodeType === 3 ? p.nodeValue : (p.nodeType === 1 ? p.textContent : ''), rec = PAIR.get(p);
      if (rec && rec.shown === tx.trim()) nums.push([p, rec.raw]);
      else if (NUMONLY.test(tx)) nums.push([p, tx.trim()]);
      else if (!SEP.test(tx)) break;
      if (nums.length >= 2) break;
      p = p.previousSibling;
    }
    if (!nums.length) { if (un.__zh === undefined) un.__zh = un.nodeValue; un.__pend = [zh, un.nodeValue]; un.nodeValue = un.nodeValue.replace(zh, zh === '萬' ? '×10K' : zh === '億' ? '×100M' : 'T'); return; }   // 前面還不是數字（例：之後才填入）：先記著，數字出現時 repair() 會重算
    un.__pend = null;
    var top = Math.max.apply(null, nums.map(function (x) { return Math.abs(n2(x[1].replace('−', '-'))) * MULT[zh]; })), u = unitOf(top);
    nums.forEach(function (x) {
      var v = n2(x[1].replace('−', '-')) * MULT[zh], shown = (v < 0 ? '−' : '') + scaled(Math.abs(v), u), t = firstText(x[0]);
      PAIR.set(x[0], { unit: un, zh: zh, raw: x[1], shown: shown });
      if (t && t.nodeValue.trim() !== shown) t.nodeValue = t.nodeValue.replace(t.nodeValue.trim(), shown);
    });
    un.__zh = zh; var want = u[1] || ''; if (un.nodeValue.trim() !== want) un.nodeValue = want;
  }
  function repair(n) {   // 頁面程式改了已換算的數字 → 重新換算
    var el = n.nodeType === 3 ? n.parentNode : n, rec = PAIR.get(n) || (el && PAIR.get(el));
    if (!rec) {   // 數字是後來才填進來的，後面那個單位先前找不到數字（2026-12-24：首頁旗艦卡顯示成 530.8 ×100M）→ 現在重新配對
      var hs = [n, el], k; for (k = 0; k < hs.length; k++) { var sb = hs[k] && hs[k].nextSibling, ut = sb ? firstTextAll(sb) : null; if (ut && ut.__pend) { var pd = ut.__pend; ut.nodeValue = pd[1]; pairUnit(ut, pd[0]); return; } }
      return; }
    if (!rec.unit.isConnected) return;
    var holder = PAIR.get(n) ? n : el, tx = (holder.nodeType === 3 ? holder.nodeValue : holder.textContent).trim();
    if (tx === rec.shown || !NUMONLY.test(tx)) return;
    PAIR.delete(holder); pairUnit(rec.unit, rec.zh);
  }
  function text(n) {
    var v = n.nodeValue; if (!v) return;
    var p = n.parentNode; if (!p || (p.nodeType === 1 && RAW.test(p.nodeName))) return;
    if (!FW.test(v)) { repair(n); return; }
    if (skipEl(p.nodeType === 1 ? p : null)) return;
    var um = UNIT.exec(v); if (um) { pairUnit(n, um[1]); return; }
    if (p.nodeType === 1 && NAV[v.trim()] && p.closest('.nav')) { if (n.__zh === undefined) n.__zh = v; n.nodeValue = NAV[v.trim()]; return; }   // 主選單用短名稱（英文較長，一列放不下）
    var r = tr(v); if (r === v) return;
    if (CJK.test(r) && p.nodeType === 1 && p.closest(STRICT) && !(v.trim() in D)) return;   // 自動產生的長文區：整句翻得完才換，否則維持中文
    // 中文在行內元素之間不留空白；換成英文後補上
    if (/^[A-Za-z0-9(“$#]/.test(r) && n.previousSibling && !/^\s/.test(v) && /[A-Za-z0-9%)”.,:;]$/.test(n.previousSibling.textContent || '')) r = ' ' + r;
    if (/[A-Za-z0-9%)”,:;]$/.test(r) && n.nextSibling && !/\s$/.test(v) && /^[A-Za-z0-9(“$#\u3400-\u9fff]/.test(n.nextSibling.textContent || '')) r = r + ' ';
    if (n.__zh === undefined) n.__zh = v;
    n.nodeValue = r;
  }
  function attrs(el) {
    if (!el.getAttribute) return;
    for (var i = 0; i < ATTRS.length; i++) { var v = el.getAttribute(ATTRS[i]); if (v && FW.test(v)) { var r = I.t(v); if (r !== v) el.setAttribute(ATTRS[i], r); } }
    if (el.nodeName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type || '') && FW.test(el.value || '')) el.value = tr(el.value);
    if (el.nodeName === 'META' && /^(description|og:title|og:description|twitter:title|twitter:description|apple-mobile-web-app-title)$/.test(el.getAttribute('name') || el.getAttribute('property') || '')) { var c = el.getAttribute('content'); if (c && FW.test(c)) el.setAttribute('content', tr(c)); }
  }
  function sweep(r) {
    if (r.nodeType === 3) { text(r); return; }
    if (r.nodeType !== 1 && r.nodeType !== 9 && r.nodeType !== 11) return;
    if (r.nodeType === 1) { if (RAW.test(r.nodeName) || skipEl(r)) return; attrs(r); }
    var w = document.createTreeWalker(r, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: function (n) { return n.nodeType === 1 && (RAW.test(n.nodeName) || n.matches(SKIPSEL)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
    var n, list = []; while ((n = w.nextNode())) list.push(n);
    for (var i = 0; i < list.length; i++) { if (list[i].nodeType === 3) text(list[i]); else attrs(list[i]); }
  }
  I.sweep = function () { sweep(document.documentElement); };
  var started = false;
  function start() {
    if (started) return; started = true;
    new MutationObserver(function (list) {
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m.type === 'characterData') text(m.target);
        else if (m.type === 'attributes') { if (m.target === root) { } else if (!skipEl(m.target)) attrs(m.target); }
        else { for (var j = 0; j < m.addedNodes.length; j++) { var a = m.addedNodes[j]; if (a.nodeType === 3) text(a); else if (a.nodeType === 1 && !skipEl(a)) sweep(a); } if (m.addedNodes.length && PAIR.get(m.target)) repair(m.target); }
      }
    }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat(['value', 'content', 'class']) });
    sweep(root);
  }
  // 每日市場分析：報告內文由排程以中文產生，英文畫面在報告上方註明
  ready(function () {
    if (!/(^|\/)daily\.html$/.test(location.pathname)) return;   // 2026-12-25：這段說明只屬於每日市場分析（完整回測頁也有 id=report，原本會誤放）
    var rep = document.getElementById('report'); if (!rep || document.getElementById('i18n-note')) return;
    var n = document.createElement('p'); n.id = 'i18n-note'; n.className = 'small'; n.setAttribute('data-i18n-skip', '');
    n.style.cssText = 'margin:0 0 14px;padding:10px 14px;border:1px solid var(--line,#d9d6cf);border-radius:4px;opacity:.85';
    n.textContent = 'The analysis text of each report is currently produced in Chinese only. Charts, tables, quotes and labels are shown in English; ' + 'switch to 中文 at the top right for the full Chinese page.';
    var host = rep.closest('.cols') || rep; host.parentNode.insertBefore(n, host);   // 放在兩欄版面的外面（放進去會多佔一格）
  });

  // 對話框與畫布上的文字
  ['alert', 'confirm', 'prompt'].forEach(function (f) { var o = window[f]; if (typeof o === 'function') window[f] = function (msg) { var a = Array.prototype.slice.call(arguments); if (typeof a[0] === 'string') a[0] = I.t(a[0]); return o.apply(window, a); }; });
  try { var CP = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype; if (CP) ['fillText', 'strokeText', 'measureText'].forEach(function (f) { var o = CP[f]; CP[f] = function (s) { var a = Array.prototype.slice.call(arguments); if (typeof a[0] === 'string' && FW.test(a[0])) a[0] = tr(a[0]); return o.apply(this, a); }; }); } catch (e) { }

  // ---------- 載入字典 ----------
  var dict = me && me.getAttribute('data-dict'); if (dict) dict = 'assets/i18n/' + dict.replace(/[^A-Za-z0-9_-]/g, '') + '.js?h=' + String(me.getAttribute('data-dv') || '').replace(/[^A-Za-z0-9]/g, '');   // ?h=：見 scripts/i18n/build.py 的說明
  I.ready = false;
  window.__bnI18nGo = function () { I.ready = true; start(); };
  if (dict && document.readyState === 'loading' && me && !me.async && !me.defer) {
    // 字典要在頁面內容之前就位（不然會先閃一下中文）：和這支程式一樣用同步載入
    document.write('<script src="' + dict.replace(/"/g, '') + '" onerror="__bnI18nGo()"><\/script><script>__bnI18nGo()<\/script>');
  } else if (dict) {
    var sc = document.createElement('script'); sc.src = dict; sc.onload = sc.onerror = window.__bnI18nGo; document.head.appendChild(sc);
  } else start();
})();
