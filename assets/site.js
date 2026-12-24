/* BNASDAQ 共用腳本：導覽、主題、數字格式、提示框、搜尋、資料日期 */
(function () {
  'use strict';
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));

  // ---- theme ----
  const root = document.documentElement;
  function setTheme(t) { if (t) root.setAttribute('data-theme', t); else root.removeAttribute('data-theme'); try { if (t) localStorage.setItem('bn-theme', t); else localStorage.removeItem('bn-theme'); } catch (e) { } }
  try { const t = localStorage.getItem('bn-theme'); if (t) root.setAttribute('data-theme', t); } catch (e) { }
  window.BN = window.BN || {};
  // 管理員登入時在 <html> 加 bn-admin：site.css 用它決定「最新策略探索進度」的連結要不要顯示（只有管理員看得到）
  try { const s0 = JSON.parse(sessionStorage.getItem('bn-session') || 'null'); if (s0 && s0.user && s0.role === 'admin') root.classList.add('bn-admin'); } catch (e) { }

  // ---- 資料備援讀取（2026-12-02 站主：「所有在今天應該有最新資料的地方都要有…啟動至少兩種備援」）----
  // BN.freshJSON(path)：同時讀「網站上的那一份」與「GitHub main 分支的那一份」（raw.githubusercontent.com），回傳比較新的。
  //   為什麼：資料由 GitHub 流程先提交到 main、再部署成網站；部署失敗、排隊或被取消時，main 已經是新的、網站還是舊的。
  //   新舊的比法：asof（資料日期）→ updated／generated（抓資料的時間）；一樣新就用網站那一份。網站那一份讀不到時也會用 main 的。
  //   回傳的物件多一個不可列舉的 __src（'site'／'main'），畫面要不要註明由呼叫端決定。只給公開資料檔用（不要拿來讀帳號檔）。
  const RAW_MAIN = 'https://raw.githubusercontent.com/WUYANLIN8866/BNASDAQ/main/';
  const stampOf = j => !j || typeof j !== 'object' ? '' : String(j.asof || '') + '|' + String(j.updated || j.generated || j.updated_at || '');
  BN.freshStamp = stampOf;
  BN.freshJSON = function (path, opt) {
    opt = opt || {};
    const one = (u, ms) => { const c = typeof AbortController === 'function' ? new AbortController() : null, tm = c ? setTimeout(() => c.abort(), ms) : 0;
      return fetch(u, { cache: 'no-store', signal: c ? c.signal : undefined }).then(r => { if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); }).finally(() => clearTimeout(tm)); };
    const rawBase = opt.raw || window.BN_RAW_TEST || RAW_MAIN;   // BN_RAW_TEST：測試用（scripts/tests/probhist/t_fresh.js）
    const local = /^(localhost|127\.|\[::1\])/.test(location.host) && !opt.raw && !window.BN_RAW_TEST;   // 本機測試站不去讀正式站的 main
    const site = one(path + '?t=' + Date.now(), opt.ms || 15000).then(j => ({ j }), e => ({ e }));
    const main = local ? Promise.resolve({ e: new Error('local') }) : one(rawBase + path + '?t=' + Math.floor(Date.now() / 60000), opt.rawMs || 6000).then(j => ({ j }), e => ({ e }));
    const tag = (j, src) => { try { Object.defineProperty(j, '__src', { value: src, enumerable: false }); } catch (e) { /* 陣列等：不標 */ } return j; };
    // 網站那一份先到而且讀到了：最多再等 main 那一份 2.5 秒（不讓備援拖慢畫面）
    return site.then(a => a.j ? Promise.race([main, new Promise(r => setTimeout(() => r({ e: new Error('slow') }), opt.wait || 2500))]).then(b => b.j && stampOf(b.j) > stampOf(a.j) ? tag(b.j, 'main') : tag(a.j, 'site'))
      : main.then(b => { if (b.j) return tag(b.j, 'main'); throw a.e; }));
  };

  // ---- 會員專屬名稱（2026-11-21 站主）：BNASDAQ-26113 對沒登入的訪客一律顯示「會員專屬」，數字與圖表照常顯示；登入後顯示原名 ----
  // 靜態文字：頁面原始碼就寫「會員專屬」並標 data-mo，登入後在這裡換回原名。
  // 程式產生的文字（圖表、表格、提示框、下拉選單、公告…）：沒登入時由 MutationObserver 即時把原名換成「會員專屬」。
  (function () {
    // LABEL：英文畫面（assets/i18n.js）用字典裡的英文，中文畫面是「會員專屬」；ZH＝頁面原始碼裡寫的那個字
    const CODE = 'BNASDAQ-26113', ZH = '會員專屬', LABEL = (BN.i18n && BN.i18n.t) ? BN.i18n.t(ZH) : ZH, ATTRS = ['title', 'aria-label', 'alt', 'placeholder'];
    const sessNow = () => { try { const s = JSON.parse(sessionStorage.getItem('bn-session') || 'null'); return s && s.user ? s : null; } catch (e) { return null; } };
    const member = () => !!sessNow();
    // 2026-11-22 站主：每個帳號可以看到哪些模型由管理後台設定（預設只有入門模型）。登入但沒有開通這個模型的會員，和沒登入的訪客看到的一樣（「會員專屬」）。
    // 這次登入可看的策略代號記在 session 的 codes（assets/auth.js「模型權限」）；管理員可以看全部。
    const can = c => { const s = sessNow(); return !!(s && (s.role === 'admin' || (Array.isArray(s.codes) && s.codes.indexOf(c) >= 0))); };
    BN.isMember = member;
    BN.canSee = can;
    BN.mname = c => (c === CODE && !can(CODE)) ? LABEL : c;
    if (can(CODE)) {
      const show = () => document.querySelectorAll('[data-mo]').forEach(el => {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
        while ((n = w.nextNode())) for (const L of (LABEL === ZH ? [ZH] : [ZH, LABEL])) if (n.nodeValue.indexOf(L) >= 0) n.nodeValue = n.nodeValue.split(L).join(CODE);
      });
      if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
      return;
    }
    const RAW = /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT|TEMPLATE)$/;   // 程式碼本身不動（不然會改到還沒執行的程式）
    const text = n => { const v = n.nodeValue; if (v && v.indexOf(CODE) >= 0 && !(n.parentNode && RAW.test(n.parentNode.nodeName))) n.nodeValue = v.split(CODE).join(LABEL); };
    const attrs = el => { if (!el.getAttribute) return; for (const a of ATTRS) { const v = el.getAttribute(a); if (v && v.indexOf(CODE) >= 0) el.setAttribute(a, v.split(CODE).join(LABEL)); } };
    const sweep = r => {
      if (r.nodeType === 3) { text(r); return; }
      if (r.nodeType !== 1 && r.nodeType !== 9 && r.nodeType !== 11) return;
      if (r.nodeType === 1) { if (RAW.test(r.nodeName)) return; attrs(r); }
      const w = document.createTreeWalker(r, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
        { acceptNode: n => (n.nodeType === 1 && RAW.test(n.nodeName)) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
      let n; while ((n = w.nextNode())) { if (n.nodeType === 3) text(n); else attrs(n); }
    };
    // 只給會員看的數字（data-mo-val；2026-11-21 站主：首頁 26113 卡片的 IRR 與倍數）：沒登入時一律顯示「會員專屬」，頁面程式後來填入的數字也立刻換掉
    const lock = el => { if (el.textContent !== LABEL) el.textContent = LABEL; };
    const lockUp = n => { const el = n && (n.nodeType === 1 ? n : n.parentNode), v = el && el.closest && el.closest('[data-mo-val]'); if (v) lock(v); };
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') { text(m.target); lockUp(m.target); }
        else if (m.type === 'attributes') attrs(m.target);
        else { m.addedNodes.forEach(n => { sweep(n); if (n.querySelectorAll) n.querySelectorAll('[data-mo-val]').forEach(lock); }); lockUp(m.target); }
      }
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    sweep(document.documentElement);
    document.querySelectorAll('[data-mo-val]').forEach(lock);
  })();
  BN.toggleTheme = function () {
    const cur = root.getAttribute('data-theme');
    const osDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = cur ? cur === 'dark' : osDark;
    setTheme(isDark ? 'light' : 'dark');
    $$('[data-theme-label]').forEach(b => b.textContent = isDark ? '深色模式' : '淺色模式');
    document.dispatchEvent(new CustomEvent('bn-theme'));
  };

  // ---- formatting ----
  const nf0 = new Intl.NumberFormat('zh-Hant-TW', { maximumFractionDigits: 0 });
  BN.fmt = {
    wan: v => (Math.abs(v) < 1e5 ? (v / 1e4).toFixed(1) : nf0.format(Math.round(v / 1e4))) + ' 萬',
    yi: (v, d) => { d = d == null ? 2 : d; return (v / 1e8).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + ' 億'; },
    big: v => Math.abs(v) >= 1e8 ? BN.fmt.yi(v) : BN.fmt.wan(v),
    money: v => 'NT$ ' + nf0.format(Math.round(v)),
    pct: (x, d) => (x * 100).toFixed(d == null ? 1 : d) + '%',
    pctS: (x, d) => (x >= 0 ? '+' : '−') + (Math.abs(x) * 100).toFixed(d == null ? 1 : d) + '%',
    yrs: (y, d) => y.toFixed(d == null ? 1 : d) + ' 年',
    x: (m, d) => m.toFixed(d == null ? 1 : d) + ' 倍',
    n: v => nf0.format(v)
  };

  // ---- nav ----
  document.addEventListener('DOMContentLoaded', () => {
    const b = $('.nav .burger'), uls = $$('.nav ul');
    if (b && uls.length) b.addEventListener('click', () => { const o = !uls[0].classList.contains('open'); uls.forEach(u => u.classList.toggle('open', o)); b.setAttribute('aria-expanded', o ? 'true' : 'false'); });
    const here = location.pathname.split('/').pop() || 'index.html';
    // 登入後：「會員專區」放在頁首 BNASDAQ 字樣旁（頁首中間那一欄；2026-11-12 從導覽列移過來）
    try {
      const ss = JSON.parse(sessionStorage.getItem('bn-session') || 'null'), slot = $('.brand .wrap > .mark + div');
      if (ss && ss.user && slot && !slot.querySelector('.mlink')) slot.innerHTML = '<a class="mlink" href="member.html"' + (here === 'member.html' ? ' aria-current="page"' : '') + '>會員專區</a>';
    } catch (e) { }
    $$('.nav a').forEach(a => { const h = a.getAttribute('href'); if (h === here || (here === '' && h === 'index.html')) a.setAttribute('aria-current', 'page'); });
    // theme label
    const osDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const cur = root.getAttribute('data-theme'); const isDark = cur ? cur === 'dark' : osDark;
    $$('[data-theme-label]').forEach(el => el.textContent = isDark ? '淺色模式' : '深色模式');
    // search
    $$('form.search').forEach(f => f.addEventListener('submit', e => { e.preventDefault(); const q = $('input', f).value.trim(); location.href = 'search.html?q=' + encodeURIComponent(q); }));
    // account link
    try {
      const s = JSON.parse(sessionStorage.getItem('bn-session') || 'null');
      // 頁首「會員登入」入口（2026-11-21）：登入後隱藏，頁首改顯示商標旁的「會員專區」
      $$('[data-hlogin]').forEach(a => { a.hidden = !!(s && s.user); });
      $$('[data-acct]').forEach(a => { if (s && s.user) { a.textContent = (s.role === 'admin' ? '管理後台' : '會員專區') + '（' + s.user + '）'; a.href = s.role === 'admin' ? 'admin.html' : 'member.html'; } });
    } catch (e) { }
    // data as-of from market.json
    const asofEls = $$('[data-asof]');
    if (asofEls.length) fetch('data/market.json').then(r => r.json()).then(m => { asofEls.forEach(el => el.textContent = m.asof); }).catch(() => { asofEls.forEach(el => el.textContent = '—'); });
    // TOC highlighting
    const toc = $$('.toc a[href^="#"]');
    if (toc.length && 'IntersectionObserver' in window) {
      const map = new Map(toc.map(a => [a.getAttribute('href').slice(1), a]));
      const io = new IntersectionObserver(es => { es.forEach(e => { if (e.isIntersecting) { toc.forEach(a => a.removeAttribute('aria-current')); const a = map.get(e.target.id); if (a) a.setAttribute('aria-current', 'true'); } }); }, { rootMargin: '-20% 0px -70% 0px' });
      map.forEach((a, id) => { const el = document.getElementById(id); if (el) io.observe(el); });
    }
    // 網址帶 #id 且目標是 <details>（或在 <details> 裡）時自動展開，例如 faq.html#account
    const openHash = () => { try { const id = decodeURIComponent(location.hash.slice(1)); if (!id) return; const t = document.getElementById(id); const d = t && (t.tagName === 'DETAILS' ? t : t.closest('details')); if (d) { d.open = true; t.scrollIntoView(); } } catch (e) { } };
    openHash(); window.addEventListener('hashchange', openHash);
    // fill data-site="path" spans from window.SITE
    if (window.SITE) $$('[data-site]').forEach(el => { try { const v = el.getAttribute('data-site').split('.').reduce((o, k) => o[k], window.SITE); const f = el.getAttribute('data-fmt'); el.textContent = f ? BN.fmt[f](v) : v; } catch (e) { } });
  });

  // ---- 策略代號不拆行：瀏覽器可能把「BNASDAQ-26110」在連字號後拆成兩行；畫面上（含程式後來畫出的標題、註解）
  //      出現的代號一律包成不換行。SVG 圖內文字與手機對比表欄名（.mth，刻意允許換行）不處理 ----
  (function () {
    const RE = /BNASDAQ-\d{5}/, REG = /BNASDAQ-\d{5}/g;
    const ok = n => { const p = n.parentElement; return !!p && !p.closest('svg,script,style,textarea,.bn-code,.mth'); };
    function wrap(t) {
      const s = t.nodeValue, f = document.createDocumentFragment(); let i = 0, m; REG.lastIndex = 0;
      while ((m = REG.exec(s))) { if (m.index > i) f.appendChild(document.createTextNode(s.slice(i, m.index))); const sp = document.createElement('span'); sp.className = 'bn-code'; sp.textContent = m[0]; f.appendChild(sp); i = m.index + m[0].length; }
      if (i < s.length) f.appendChild(document.createTextNode(s.slice(i)));
      if (t.__zh !== undefined) { const w = document.createTreeWalker(f, NodeFilter.SHOW_TEXT); let x, first = true; while ((x = w.nextNode())) { x.__zh = first ? t.__zh : ''; first = false; } }   // 英文畫面：保留這段的中文原文（編輯者模式的鍵要用原文算；assets/i18n.js 的 I.zh）
      t.parentNode.replaceChild(f, t);
    }
    function fix(r) {
      if (!r) return;
      if (r.nodeType === 3) { if (RE.test(r.nodeValue) && ok(r)) wrap(r); return; }
      if (r.nodeType !== 1 || r.closest('svg') || !RE.test(r.textContent)) return;
      const tw = document.createTreeWalker(r, NodeFilter.SHOW_TEXT), list = []; let n;
      while ((n = tw.nextNode())) if (RE.test(n.nodeValue) && ok(n)) list.push(n);
      list.forEach(wrap);
    }
    document.addEventListener('DOMContentLoaded', () => { fix(document.body); new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(fix))).observe(document.body, { childList: true, subtree: true }); });
  })();

  // ---- 切頁加速：滑鼠停在站內連結上（手機：手指按下）就先在背景準備下一頁；登入、會員、後台頁不預先載入 ----
  (function () {
    const NOPE = 'a[data-acct], a[target], a[download], a[href^="admin"], a[href^="member"], a[href^="login"], a[href^="http"], a[href^="mailto"]';
    try {
      if (window.HTMLScriptElement && HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
        const s = document.createElement('script'); s.type = 'speculationrules';
        s.textContent = JSON.stringify({ prerender: [{ where: { and: [{ href_matches: '*.html', relative_to: 'document' }, { not: { selector_matches: NOPE } }] }, eagerness: 'moderate' }] });
        document.head.appendChild(s); return;
      }
    } catch (e) { }
    const done = new Set();
    const go = e => { const a = e.target && e.target.closest && e.target.closest('a[href]'); if (!a || a.matches(NOPE) || a.origin !== location.origin || !/\.html$/.test(a.pathname) || a.pathname === location.pathname || done.has(a.pathname)) return; done.add(a.pathname); const l = document.createElement('link'); l.rel = 'prefetch'; l.href = a.pathname; document.head.appendChild(l); };
    document.addEventListener('mouseover', go, { passive: true }); document.addEventListener('touchstart', go, { passive: true });
  })();

  // ---- 字型補字：本站字型只含網站用到的字；畫面出現沒收錄的字（例如新加入的個股名稱）時，
  //      只向 Google Fonts 下載那幾個字（同一套 Noto 字形），外觀不變。閒置時才檢查，不影響操作 ----
  (function () {
    if (!window.fetch || !window.MutationObserver) return;
    const GF = 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;500;700&family=Noto+Serif+TC:wght@600;700&display=swap&text=';
    const SKIP = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|TITLE)$/, WIDE = /[^\x00-\x7e\s]/;
    const idle = window.requestIdleCallback ? (f => requestIdleCallback(f, { timeout: 3000 })) : (f => setTimeout(() => f({ timeRemaining: () => 8 }), 300));
    let COV = null, asked = '', link = null, busy = false; const roots = new Set();
    const faceOf = el => { const cs = getComputedStyle(el), fam = cs.fontFamily, w = parseInt(cs.fontWeight, 10) || 400;
      if (/^"?BN Serif/.test(fam)) return w > 600 ? 's7' : 's6'; if (/^"?BN Sans/.test(fam)) return w > 500 ? 'n7' : w > 400 ? 'n5' : 'n4'; return null; };
    function ask(miss) {
      let add = ''; miss.forEach(c => { if (asked.indexOf(c) < 0) add += c; }); if (!add) return; asked += add;
      const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = GF + encodeURIComponent(asked);
      l.onload = () => { if (link && link !== l) link.remove(); link = l; }; document.head.appendChild(l);
    }
    function work(dl) {
      const miss = new Set(), memo = new Map();
      while (roots.size && dl.timeRemaining() > 2) {
        const r = roots.values().next().value; roots.delete(r); if (!r.isConnected) continue;
        const tw = document.createTreeWalker(r, NodeFilter.SHOW_TEXT); let n = r.nodeType === 3 ? r : tw.nextNode();
        for (; n; n = tw.nextNode()) {
          const s = n.nodeValue, el = n.parentElement; if (!el || !WIDE.test(s) || SKIP.test(el.tagName)) continue;
          let f = memo.get(el); if (f === undefined) { f = faceOf(el); memo.set(el, f); } if (!f || !COV[f]) continue;
          for (const c of s) if (c > '\x7e' && !COV[f].has(c) && !/\s/.test(c)) miss.add(c);
        }
      }
      if (miss.size) ask(miss);
      if (roots.size) idle(work); else busy = false;
    }
    const queue = r => { if (!r) return; roots.add(r); if (!busy && COV) { busy = true; idle(work); } };
    // 字型清單的網址帶 site.css 的版本號：字型一重建 site.css 的版本號就變，清單與字型檔永遠是同一批（不會拿到舊清單）
    const CV = (() => { const l = document.querySelector('link[rel="stylesheet"][href*="assets/site.css"]'), m = l && /[?&]v=([A-Za-z0-9]+)/.exec(l.getAttribute('href') || ''); return m ? '?v=' + m[1] : ''; })();
    const start = () => fetch('assets/fonts/cover.json' + CV).then(r => r.json()).then(j => {
      COV = {}; for (const k in j) COV[k] = new Set(Array.from(j[k]));
      queue(document.body);
      new MutationObserver(ms => ms.forEach(m => queue(m.type === 'characterData' ? m.target.parentNode : m.target))).observe(document.body, { childList: true, subtree: true, characterData: true });
    }).catch(() => { });
    if (document.readyState === 'complete') idle(start); else window.addEventListener('load', () => idle(start));
  })();

  // ---- 動態走勢（2026-11-21 22:23 站主：網頁上所有圖表、所有功能都要能像首頁走勢圖一樣「動態走勢」） ----
  // BN.play.attach(fig, spec)：在圖框右上角放「動態走勢」按鈕（同首頁：按一下播放、再按暫停、播完回到原圖）。
  //   spec.n            幾格（至少 2 格）
  //   spec.frame(i)     第 i 格要顯示的圖（SVG 節點或字串）；回傳 null＝這一格自己改畫面（例：滑桿），不換圖
  //   spec.label(i)     副標題顯示的進度（例：2000-05 → 2013-04（第 156／317 個月））
  //   spec.ms           每格毫秒（預設約 20 秒播完，每格 35～700 毫秒）
  //   spec.target       要被換掉的圖（預設：圖框內第一個 svg）
  //   spec.sub          放進度文字的元素（預設：圖框的副標題；沒有就暫時加一行）；false＝不顯示進度文字
  //   spec.onFrame(i)／spec.onEnd()：每格畫完／回到原圖之後
  // 同一時間只播一張圖：開始播另一張時，正在播的那張先回到原圖。圖被重畫、離開網頁時自動停止。
  // 用字串組 SVG 的圖：<svg' + BN.play.reg(spec) + ' …>，插進網頁後呼叫 BN.play.scan(容器) 接上按鈕。
  BN.play = (function () {
    const REG = new Map(); let seq = 0, active = null;
    const toNode = x => { if (x == null || typeof x !== 'string') return x || null; const t = document.createElement('template'); t.innerHTML = x.trim(); return t.content.firstElementChild; };
    const msOf = n => Math.max(35, Math.min(700, Math.round(20000 / n)));
    function text(P) {
      const b = P.btn, on = !!P.t; b.textContent = on ? '暫停' : (P.orig ? '繼續播放' : (P.spec.txt || '動態走勢')); b.setAttribute('aria-pressed', String(on));
    }
    function subEl(P) {
      const s = P.spec.sub; if (s === false) return null; if (s) return s;
      let el = P.fig.querySelector('.fsub');
      if (!el) { el = document.createElement('p'); el.className = 'fsub fsub-play'; const t = P.fig.querySelector('.ftitle'); if (t) t.after(el); else P.btn.after(el); P.subNew = el; }
      return el;
    }
    function draw(P, i) {
      const node = toNode(P.spec.frame(i));
      if (node && P.cur && P.cur.parentNode) { P.cur.replaceWith(node); P.cur = node; }
      if (P.sub && P.spec.label) P.sub.textContent = '動態走勢：' + P.spec.label(i) + '；再按一次可暫停';
      if (P.spec.onFrame) P.spec.onFrame(i);
    }
    function halt(P) { if (P.t) { clearInterval(P.t); P.t = null; } }
    function end(P) {   // 回到原圖
      halt(P);
      if (P.orig && P.cur && P.cur !== P.orig && P.cur.parentNode) P.cur.replaceWith(P.orig);
      if (P.subNew) { P.subNew.remove(); P.subNew = null; } else if (P.sub && P.subTxt != null) P.sub.textContent = P.subTxt;
      P.orig = null; P.cur = null; P.sub = null; P.subTxt = null; P.i = 0; if (active === P) active = null;
      text(P); if (P.spec.onEnd) P.spec.onEnd();
    }
    function tick(P) {
      if (!P.fig.isConnected) { halt(P); if (active === P) active = null; return; }   // 圖已重畫：舊的播放器作廢
      P.i++; if (P.i >= P.spec.n) { end(P); return; }
      draw(P, P.i);
    }
    function toggle(P) {
      if (P.t) { halt(P); if (active === P) active = null; text(P); return; }   // 暫停
      if (active && active !== P) { if (active.fig.isConnected) end(active); else { halt(active); active = null; } }
      if (!P.orig) {   // 從頭開始
        const tg = typeof P.spec.target === 'function' ? P.spec.target() : P.spec.target;
        P.orig = tg || P.fig.querySelector('svg') || P.fig; P.cur = P.orig; P.i = 0;
        P.sub = subEl(P); P.subTxt = P.sub && !P.subNew ? P.sub.textContent : null;
        if (P.spec.onStart) P.spec.onStart();
        draw(P, 0);
      }
      active = P; P.t = setInterval(() => tick(P), P.spec.ms || msOf(P.spec.n)); text(P);
    }
    function attach(fig, spec) {
      if (!fig || !spec || !(spec.n >= 2)) return null;
      const prev = fig._bnPlay; if (prev) { if (prev.t || prev.orig) end(prev); if (prev.btn) prev.btn.remove(); }
      const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'bt-reset bt-play fig-play' + (spec.place ? ' inl' : '');
      const P = { fig, spec, btn, i: 0, t: null, orig: null, cur: null, sub: null, subTxt: null, subNew: null };
      if (spec.place) spec.place(btn); else fig.insertBefore(btn, fig.firstChild);   // spec.place(btn)：自己決定按鈕放哪裡（例：熱力圖放在分頁按鈕旁）
      btn.addEventListener('click', () => toggle(P)); text(P); fig._bnPlay = P; btn._bnFig = fig;
      return P;
    }
    function detach(fig) { const P = fig && fig._bnPlay; if (!P) return; if (P.t || P.orig) end(P); P.btn.remove(); fig._bnPlay = null; }
    function reg(spec) { const k = 'pk' + (++seq); REG.set(k, spec); if (REG.size > 300) REG.delete(REG.keys().next().value); return ' data-pk="' + k + '"'; }
    function scan(root) {
      (root || document).querySelectorAll('[data-pk]').forEach(el => {
        const k = el.getAttribute('data-pk'), spec = REG.get(k); el.removeAttribute('data-pk'); if (!spec) return; REG.delete(k);
        const fig = (spec.fig && spec.fig(el)) || el.closest('.fig') || el.parentElement;
        try { attach(fig, Object.assign({ target: el }, spec)); } catch (e) { /* 播放功能出錯不影響原圖 */ }
      });
    }
    // 小工具：依「年份格式」判斷進度單位；隨機順序（固定種子，每次播放都一樣）
    function unit(xs) {
      const a = xs.map(String), all = re => a.every(s => re.test(s));
      if (all(/^\d{4}$/)) return { u: '年' };
      if (all(/^\d{4}-\d{2}$/)) {   // 月或季：看相鄰兩點差幾個月
        const m = a.map(x => +x.slice(0, 4) * 12 + +x.slice(5, 7)), g = []; for (let i = 1; i < m.length; i++) g.push(m[i] - m[i - 1]);
        g.sort((p, q) => p - q); const md = g.length ? g[g.length >> 1] : 1; return { u: md >= 12 ? '年' : md >= 3 ? '季' : '個月' };
      }
      if (all(/^\d{4}-\d{2}-\d{2}/)) {
        const t = a.map(s => Date.parse(s.length > 10 ? s : s + 'T00:00:00Z')), g = []; for (let i = 1; i < t.length; i++) g.push((t[i] - t[i - 1]) / 864e5);
        if (!t.every(isFinite)) return null;
        g.sort((p, q) => p - q); const md = g.length ? g[g.length >> 1] : 0, span = (t[t.length - 1] - t[0]) / 864e5;
        if (md >= 25 && md <= 35) return { u: '個月' };
        if (md >= 300) return { u: '年' };
        // 日線、抽樣或盤中紀錄：改用「已播多久」
        return span >= 120 ? { t, k: 365.25 * 864e5, w: '年' } : span >= 3 ? { t, k: 864e5, w: '天' } : { t, k: 36e5, w: '小時' };
      }
      return null;
    }
    function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
    return { attach, detach, reg, scan, unit, rng, msOf, stop: () => { if (active) end(active); }, busy: fig => !!(fig && fig._bnPlay && (fig._bnPlay.t || fig._bnPlay.orig)) };
  })();

  // ---- tooltip ----
  let tip;
  BN.tip = {
    show(html, x, y) { if (!tip) { tip = document.createElement('div'); tip.className = 'tip'; document.body.appendChild(tip); } tip.innerHTML = html; tip.style.display = 'block'; const w = tip.offsetWidth, h = tip.offsetHeight; let L = x + 14, T = y + 14; if (L + w > innerWidth - 8) L = x - w - 14; if (T + h > innerHeight - 8) T = y - h - 14; tip.style.left = L + 'px'; tip.style.top = T + 'px'; },
    hide() { if (tip) tip.style.display = 'none'; }
  };
})();

// ---- 區塊全螢幕：每個區塊（section、h2 段落、.panel）右上角一顆按鈕，按下去只留那一塊並鋪滿整個畫面 ----
// 做法：不搬動任何節點，只把「不是這一塊」的東西加上 .fs-hide 藏起來，離開時還原；所以圖表、表單、事件都照常運作。
(function () {
  'use strict';
  const root = document.documentElement, NS = 'http://www.w3.org/2000/svg';
  let active = null, bar = null, scrollY0 = 0, timer = 0;
  const ICON = 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5';
  function icon() { const s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICON); s.appendChild(p); return s; }
  function mkBtn(kind) { const b = document.createElement('button'); b.type = 'button'; b.className = 'fsbtn fsbtn-' + kind; b.title = '全螢幕'; b.setAttribute('aria-label', '這個區塊全螢幕'); b.appendChild(icon()); return b; }
  function own(el, kind) { for (const c of el.children) if (c.classList && c.classList.contains('fsbtn-' + kind)) return c; return null; }
  // h2 段落＝這個 h2 加上後面一直到下一個 h2 之前的兄弟節點
  function group(h) { const g = [h]; for (let n = h.nextElementSibling; n && n.tagName !== 'H2' && !(n.classList && n.classList.contains('ed-block')); n = n.nextElementSibling) g.push(n); return g; }
  function scan() {
    const main = document.querySelector('main'); if (!main || /(^|\/)login\.html$/.test(location.pathname)) return;
    main.querySelectorAll('section').forEach(s => { if (!own(s, 'sec')) { s.classList.add('fs-host'); s.appendChild(mkBtn('sec')); } });
    main.querySelectorAll('.panel').forEach(p => { if (!own(p, 'pan')) p.insertBefore(mkBtn('pan'), p.firstChild); });
    main.querySelectorAll('h2').forEach(h => {
      if (own(h, 'h2')) return;
      const p = h.parentElement, sec = h.closest('section');
      let n = 0; for (const c of p.children) if (c.tagName === 'H2') n++;
      if (n === 1 && sec && sec.querySelectorAll('h2').length === 1) return; // 整個 section 只有這一個標題：section 的按鈕就夠了
      h.insertBefore(mkBtn('h2'), h.firstChild);
    });
  }
  function blockOf(b) {
    const host = b.parentElement;
    return b.classList.contains('fsbtn-h2') ? group(host) : [host];
  }
  function floating(el) { const p = getComputedStyle(el).position; return p === 'fixed' || p === 'absolute'; }
  function enter(keep) {
    if (active) leave(true);
    scrollY0 = window.scrollY; active = keep;
    let set = new Set(keep), node = keep[0];
    while (node && node !== document.body) {
      const par = node.parentElement; if (!par) break;
      for (const c of par.children) {
        if (set.has(c) || c === bar) continue;
        if (par === document.body && floating(c)) continue; // 提示框、對話框留著
        c.classList.add('fs-hide');
      }
      par.classList.add('fs-path'); set = new Set([par]); node = par;
    }
    keep.forEach(k => k.classList.add('fs-keep'));
    root.classList.add('fs-on');
    if (!bar) { bar = document.createElement('button'); bar.type = 'button'; bar.className = 'fsexit'; bar.textContent = '離開全螢幕'; bar.addEventListener('click', () => leave()); document.body.appendChild(bar); }
    bar.hidden = false;
    window.scrollTo(0, 0);
    try { const r = root.requestFullscreen || root.webkitRequestFullscreen; if (r) { const p = r.call(root); if (p && p.catch) p.catch(() => {}); } } catch (e) {}
    window.dispatchEvent(new Event('resize'));
  }
  function leave(keepNative) {
    if (!active) return;
    document.querySelectorAll('.fs-hide,.fs-path,.fs-keep').forEach(e => e.classList.remove('fs-hide', 'fs-path', 'fs-keep'));
    root.classList.remove('fs-on'); if (bar) bar.hidden = true; active = null;
    if (!keepNative) { try { const fe = document.fullscreenElement || document.webkitFullscreenElement, x = document.exitFullscreen || document.webkitExitFullscreen; if (fe && x) { const p = x.call(document); if (p && p.catch) p.catch(() => {}); } } catch (e) {} }
    window.scrollTo(0, scrollY0);
    window.dispatchEvent(new Event('resize'));
  }
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.fsbtn'); if (!b) return;
    e.preventDefault(); e.stopPropagation(); enter(blockOf(b));
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && active) leave(); });
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(ev => document.addEventListener(ev, () => { if (active && !(document.fullscreenElement || document.webkitFullscreenElement)) leave(true); }));
  function later() { clearTimeout(timer); timer = setTimeout(scan, 150); }
  function start() { scan(); const main = document.querySelector('main'); if (main && window.MutationObserver) new MutationObserver(later).observe(main, { childList: true, subtree: true });
    // 自動換新版（見下方「新版自動重新載入」）前如果正在全螢幕看某一塊，重新載入後回到那一塊（瀏覽器原生全螢幕要使用者手勢，還原的是鋪滿視窗的版面）
    try { const j = JSON.parse(sessionStorage.getItem('bn-ver-fs') || 'null'); sessionStorage.removeItem('bn-ver-fs'); const el = j && Date.now() - j.t < 60000 && document.getElementById(j.id); if (el) enter([el]); } catch (e) {} }
  (window.BN = window.BN || {}).fs = { activeId: () => (active && active.length === 1 && active[0].id) || '', on: () => !!active };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();

// ---- 新版自動重新載入（2026-12-19 站主：「偵測到網站有新版且沒有輸入持有資產時就自動重新載入」）----
// 起因：分頁開很久時行情會自己更新，但頁面程式不會換，站主看到的是前一天的舊版面。
// 新版的定義＝這一頁的 HTML 變了（改程式一定會動到 HTML：引用檔案的 ?v= 版本號或頁內程式；每小時的行情、每日報告只動 data/，不算新版）。
// 做法：載入後抓一次這一頁的 HTML 當基準，之後每 5 分鐘、以及分頁回到前景時再抓一次比對；不一樣就等「可以換」的時候重新載入。
// 不換的時候：游標在輸入欄位、60 秒內有打字或改過欄位、持有資產還在同步、編輯者模式、有對話框開著。同一個新版只自動換一次，避免一直重載。
(function () {
  'use strict';
  const BN = window.BN = window.BN || {}, cfg = { every: 5 * 60e3, quiet: 60e3, tick: 15e3 };
  if (!/^https?:$/.test(location.protocol) || !window.fetch) return;
  const URL0 = location.pathname, KEY = 'bn-ver-done';
  let base = null, want = '', lastInput = 0, busy = false, tk = 0;
  const fp = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return t.length + ':' + (h >>> 0).toString(36); };
  const stamps = t => (t.match(/assets\/[A-Za-z0-9_.\/-]+\.(?:css|js)\?v=[A-Za-z0-9]+/g) || []).filter((x, i, a) => a.indexOf(x) === i).sort().join(',');
  const domStamps = () => stamps([...document.querySelectorAll('script[src],link[href]')].map(e => e.getAttribute('src') || e.getAttribute('href') || '').join(' '));
  const typing = () => { const a = document.activeElement; return !!a && a !== document.body && (/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) || a.isContentEditable); };
  function blocked() {
    if (typing()) return '游標在輸入欄位';
    if (Date.now() - lastInput < cfg.quiet) return '剛輸入過';
    if (document.documentElement.classList.contains('ed-on')) return '編輯者模式';
    const sv = document.getElementById('mh-saved'); if (sv && /同步中|儲存中/.test(sv.textContent)) return '持有資產同步中';
    if (document.querySelector('dialog[open]')) return '對話框開著';
    return '';
  }
  function tryReload() {
    if (!want || blocked()) return false;
    try { if (sessionStorage.getItem(KEY) === want) { want = ''; return false; } sessionStorage.setItem(KEY, want);   // 這個新版已經自動換過一次（例如 CDN 還在給舊檔）：不再重載
      const id = BN.fs && BN.fs.activeId(); if (id) sessionStorage.setItem('bn-ver-fs', JSON.stringify({ id, t: Date.now() })); } catch (e) { return false; }
    location.reload(); return true;
  }
  async function check() {
    if (busy) return want; busy = true;
    try { const r = await fetch(URL0, { cache: 'no-store', credentials: 'same-origin' }); if (!r.ok) return want;
      const t = await r.text(); if (!/<html[\s>]/i.test(t)) return want; const f = fp(t);
      if (base === null) { base = f; if (stamps(t) !== domStamps()) want = f; }   // 第一次：順便比對畫面上實際載入的檔案版本，這一頁本身就是舊快取時也抓得到
      else if (f !== base) want = f;
    } catch (e) { /* 離線、被擋：下次再試 */ } finally { busy = false; }
    if (want) { tryReload(); if (!tk) tk = setInterval(() => { if (!want) { clearInterval(tk); tk = 0; } else tryReload(); }, cfg.tick); }
    return want;
  }
  ['keydown', 'input', 'change', 'paste'].forEach(ev => document.addEventListener(ev, e => { const t = e.target; if (t && t.closest && t.closest('input,textarea,select,[contenteditable]')) lastInput = Date.now(); }, true));
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  document.addEventListener('focusout', () => { if (want) setTimeout(tryReload, 300); }, true);
  setTimeout(check, 4000); setInterval(check, cfg.every);
  BN.ver = { check, cfg, state: () => ({ base, want, blocked: blocked() }) };
})();

// ---- 「本頁內容」目錄可以收合（2026-12-02 站主：「每個功能的 本頁內容 也要可以收合」）----
// 每一頁右側（手機在頁面下方）的 .side.toc：標題列右邊一顆「收合／展開」，點標題列也可以；收合時只留標題列。
// 每一頁各自記住（localStorage bn-toc:<頁面檔名>＝closed）。標題文字本身不動，管理員編輯者模式（html.ed-on）時點標題是改字、不收合。
// 2026-12-02 02:54 站主：「本頁內容 可收合 也要可以寬度的收合」→ 桌機（兩欄版面，寬度 > 980px）多一顆「收起側欄」：整個右側欄縮成一條
// 直的「本頁內容」細邊、主內容變寬；點細邊展開。每頁各自記住（bn-tocw:<頁面檔名>＝rail）。手機本來就是單欄，不顯示這顆、也不會縮。
(function () {
  'use strict';
  const PAGE = location.pathname.split('/').pop() || 'index.html', KEY = 'bn-toc:' + PAGE, KEYW = 'bn-tocw:' + PAGE;
  function wire() {
    document.querySelectorAll('.side.toc').forEach((box, i) => {
      if (box.querySelector(':scope > .toc-fold')) return;
      const h = box.querySelector(':scope > h3'), list = box.querySelector(':scope > ul'); if (!h || !list) return;
      if (!list.id) list.id = 'toc-list-' + (i + 1);
      const b = document.createElement('button'); b.type = 'button'; b.className = 'toc-fold'; b.setAttribute('aria-controls', list.id);
      const set = (off, save) => {
        box.classList.toggle('toc-off', off); b.setAttribute('aria-expanded', String(!off));
        b.textContent = off ? '展開' : '收合'; b.title = off ? '展開本頁內容' : '收合本頁內容'; b.setAttribute('aria-label', b.title);
        if (save) { try { if (off) localStorage.setItem(KEY, 'closed'); else localStorage.removeItem(KEY); } catch (e) { } }
      };
      let off = false; try { off = localStorage.getItem(KEY) === 'closed'; } catch (e) { }
      set(off, false);
      const flip = () => set(!box.classList.contains('toc-off'), true);
      b.addEventListener('click', flip);
      h.addEventListener('click', () => { if (!document.documentElement.classList.contains('ed-on')) flip(); });
      box.classList.add('toc-fold-on'); box.insertBefore(b, h);
      // 寬度收合：只有放在兩欄版面右側欄（.cols > aside）裡的目錄才有
      const aside = box.parentElement && box.parentElement.matches('.cols > aside') ? box.parentElement : null;
      if (!aside || aside.querySelector(':scope > .side-rail')) return;
      const cols = aside.parentElement;
      const w = document.createElement('button'); w.type = 'button'; w.className = 'toc-wide'; w.textContent = '收起側欄';
      w.title = '把右側欄收到最右邊，主內容變寬'; w.setAttribute('aria-label', w.title);
      const rail = document.createElement('button'); rail.type = 'button'; rail.className = 'side-rail';
      rail.innerHTML = '<span class="side-rail-t">本頁內容</span>'; rail.title = '展開右側欄（本頁內容）'; rail.setAttribute('aria-label', rail.title);
      const setW = (on, save) => {
        cols.classList.toggle('cols-railed', on); rail.setAttribute('aria-expanded', 'false'); w.setAttribute('aria-expanded', String(!on));
        if (save) { try { if (on) localStorage.setItem(KEYW, 'rail'); else localStorage.removeItem(KEYW); } catch (e) { } window.dispatchEvent(new Event('resize')); }
      };
      let railed = false; try { railed = localStorage.getItem(KEYW) === 'rail'; } catch (e) { }
      setW(railed, false);
      w.addEventListener('click', () => { setW(true, true); try { rail.focus({ preventScroll: true }); } catch (e) { } });
      rail.addEventListener('click', () => { setW(false, true); try { w.focus({ preventScroll: true }); } catch (e) { } });
      box.classList.add('toc-wide-on'); box.insertBefore(w, b); aside.insertBefore(rail, aside.firstChild);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
})();

// ---- 管理員編輯者模式的「套用」端（2026-11-30 站主）：每一頁載入時讀 data/edits.json，把管理員改過的文字、區塊順序、插入的區塊、主選單順序套上去 ----
// 編輯畫面在 assets/editor.js（只有管理員登入時才載入）。data/edits.json＝{ schema, updated, nav: [主選單 href 順序], pages: { '頁面檔名'｜'*'（頁首頁尾選單，全站共用）: { text: { 鍵: html }, order: [區塊鍵…], add: [{ id, near, html }] } } }
//   文字的鍵＝標籤 + 原文雜湊 + 第幾個（原文改了就對不上，那一筆自動不套用，不會蓋錯地方）；只認頁面一載入就在的靜態文字，程式後來畫出來的數字、表格不受影響。
//   區塊＝同一層的 h2 段落（h2 到下一個 h2 之前）或並排的 <section>；順序用「先在每個區塊原位放記號，再把區塊照新順序放回記號處」，節點只搬不重建，圖表與事件照常。
//   所有內容套用前都再過一次白名單（clean）：只留文字排版標籤、站內圖片（assets/uploads/）與一般連結，檔案就算被竄改也放不進程式。
(function () {
  'use strict';
  const BN = window.BN = window.BN || {};
  const PAGE = location.pathname.split('/').pop() || 'index.html', CODE = 'BNASDAQ-26113', LABEL = '會員專屬';
  const ELAB = (BN.i18n && BN.i18n.t) ? BN.i18n.t(LABEL) : LABEL;   // 英文畫面的「會員專屬」
  const norm = s => { s = String(s == null ? '' : s).split(CODE).join(LABEL); if (ELAB !== LABEL) s = s.split(ELAB).join(LABEL); return s.replace(/\s+/g, ' ').trim(); };
  const txt = el => (el.ownerDocument === document && BN.i18n && BN.i18n.zh) ? BN.i18n.zh(el) : el.textContent;   // 英文畫面：用中文原文算鍵
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
  const IN = /^(B|STRONG|I|EM|U|BR|SPAN|SMALL|A|SUP|SUB|CODE)$/, BL = /^(H2|H3|H4|P|UL|OL|LI|FIGURE|FIGCAPTION|IMG|DIV|BLOCKQUOTE)$/, DROP = /^(SCRIPT|STYLE|BUTTON|SVG|IFRAME|OBJECT|EMBED|FORM|INPUT|TEXTAREA|SELECT|LINK|META|TEMPLATE|VIDEO|AUDIO|BASE)$/;
  const okHref = v => { v = String(v || '').trim(); return !/^\s*(javascript|data|vbscript):/i.test(v) && /^(https?:\/\/[^\s"'<>]+|mailto:[^\s"'<>]+|#[\w\-]*|[\w\-./]+(\?[\w\-=&%.]*)?(#[\w\-]*)?)$/i.test(v); };
  const okImg = v => /^assets\/uploads\/[\w.\-]+\.(png|jpe?g|webp|gif)$/i.test(String(v || ''));
  function clean(html, block) {
    const t = document.createElement('template'); t.innerHTML = String(html == null ? '' : html);
    (function walk(n) {
      Array.from(n.childNodes).forEach(c => {
        if (c.nodeType === 8) { c.remove(); return; } if (c.nodeType !== 1) return;
        const T = c.tagName.toUpperCase();
        if (DROP.test(T) || (c.classList && c.classList.contains('ed-ui')) || c.namespaceURI !== 'http://www.w3.org/1999/xhtml') { c.remove(); return; }
        walk(c);
        if (IN.test(T) || (block && BL.test(T))) {
          Array.from(c.attributes).forEach(a => { const k = a.name.toLowerCase(), v = a.value; let keep = false;
            if (k === 'class') keep = /^[\w\- ]{1,80}$/.test(v) && !/(^|\s)(ed-|fs-)/.test(v);
            else if (k === 'href' && T === 'A') keep = okHref(v);
            else if (k === 'src' && T === 'IMG') keep = okImg(v);
            else if (k === 'alt' && T === 'IMG') keep = true;
            else if (k === 'data-mo' && T === 'SPAN') keep = true;
            if (!keep) c.removeAttribute(a.name); });
          if (T === 'A' && /^https?:/i.test(c.getAttribute('href') || '')) { c.setAttribute('target', '_blank'); c.setAttribute('rel', 'noopener'); }
          if (T === 'IMG') { if (!c.getAttribute('src')) c.remove(); else c.setAttribute('loading', 'lazy'); }
        } else c.replaceWith.apply(c, Array.from(c.childNodes));
      });
    })(t.content);
    return t.innerHTML;
  }
  // 可以改的文字：頁面上的「文字段落」——裡面沒有別的段落、沒有程式會填的東西
  const SEL = 'h1,h2,h3,h4,h5,p,li,dt,dd,figcaption,summary,blockquote,th,td,label,a.btn,a.more,.eyebrow', BAD = '[id],[data-site],[data-asof],[data-mo-val],[data-acct],[data-hlogin],[data-theme-label],input,select,textarea,button:not(.ed-ui):not(.fsbtn),svg,img,canvas,table,ul,ol,form';
  function scopeOf(el) { return el.closest('.nav,header.brand,footer') ? '*' : PAGE; }
  function cands(doc) {
    const out = [];
    doc.querySelectorAll(SEL).forEach(el => {
      if (!el.closest('body') || el.closest('script,style,svg,.fig,.tip,dialog,[data-noedit],.ed-ui,.ed-block,[hidden]')) return;
      if (el.matches('[data-site],[data-asof],[data-mo-val],[data-acct],[data-hlogin],[data-theme-label]') || (el.id && !/^H[1-5]$/.test(el.tagName))) return;
      if (Array.from(el.querySelectorAll(BAD)).some(x => !x.closest('.fsbtn,.ed-ui')) || el.querySelector(SEL)) return;   // 全螢幕按鈕、編輯工具是後來加的，不算
      if (!norm(el.textContent)) return;
      out.push(el);
    });
    return out;
  }
  // → [{ el, key, scope }]；key＝標籤:原文雜湊:第幾個
  function keyed(doc) {
    const seen = {}, out = [];
    cands(doc).forEach(el => { const sc = doc === document ? scopeOf(el) : (el.closest('.nav,header.brand,footer') ? '*' : PAGE), b = el.tagName.toLowerCase() + ':' + hash(norm(txt(el))), n = seen[sc + b] = (seen[sc + b] || 0) + 1; out.push({ el, key: b + ':' + n, scope: sc }); });
    return out;
  }
  // 區塊：{ key, kind: 'h'（h2 段落）｜'s'（section）｜'x'（插入的）, parent, nodes: [節點…] }
  function blocks(doc) {
    doc = doc || document; const main = doc.querySelector('main'), out = [], used = {}; if (!main) return out;
    const uniq = k => { let n = used[k] = (used[k] || 0) + 1; return n > 1 ? k + '~' + n : k; };
    const first = el => { const h = el.querySelector('h1,h2,h3,h4'); return h ? norm(txt(h)) : ''; };
    [main].concat(Array.from(main.querySelectorAll('*'))).forEach(P => {
      if (P.closest('.fig,.ed-block,svg,table,dialog')) return;
      const kids = Array.from(P.children), hs = kids.filter(c => c.tagName === 'H2'), ss = kids.filter(c => c.tagName === 'SECTION' && !c.classList.contains('ed-block'));
      if (hs.length >= 2) {
        let cur = null;
        kids.forEach(c => {
          if (c.classList.contains('ed-block')) { out.push({ key: 'x:' + c.getAttribute('data-ed'), kind: 'x', parent: P, nodes: [c] }); cur = null; return; }
          if (c.tagName === 'H2') { cur = { key: uniq('h:' + (c.id || hash(norm(c.getAttribute('data-ed-o') || txt(c))))), kind: 'h', parent: P, nodes: [c] }; out.push(cur); return; }
          if (cur && !(c.classList.contains('ed-ui'))) cur.nodes.push(c);
        });
      } else if (ss.length >= 2) {
        kids.forEach((c, i) => {
          if (c.classList.contains('ed-block')) out.push({ key: 'x:' + c.getAttribute('data-ed'), kind: 'x', parent: P, nodes: [c] });
          else if (c.tagName === 'SECTION') out.push({ key: uniq('s:' + (c.id || c.getAttribute('data-ed-o') || hash(first(c) || String(i)))), kind: 's', parent: P, nodes: [c] });
        });
      }
    });
    return out;
  }
  // 把同一個 parent 的區塊照 keys 的順序重排（keys 沒列到的，跟在它原本前一個區塊後面）
  function reorder(list, keys) {
    const pos = k => keys.indexOf(k), known = list.filter(b => pos(b.key) >= 0).sort((a, b) => pos(a.key) - pos(b.key)), res = known.slice();
    list.forEach((b, i) => { if (pos(b.key) >= 0) return; const prev = i > 0 ? list[i - 1] : null, at = prev ? res.indexOf(prev) + 1 : 0; res.splice(at, 0, b); });
    if (res.every((b, i) => b === list[i])) return false;
    const marks = list.map(b => { const m = document.createComment('ed'); b.nodes[0].parentNode.insertBefore(m, b.nodes[0]); return m; });
    const frags = res.map(b => { const f = document.createDocumentFragment(); b.nodes.forEach(n => f.appendChild(n)); return f; });
    marks.forEach((m, i) => { m.parentNode.insertBefore(frags[i], m); m.remove(); });
    return true;
  }
  function mkBlock(a, near) {
    const s = document.createElement('section'); s.className = 'ed-block'; s.setAttribute('data-ed', a.id);
    const inner = clean(tr(a.html), true); s.__edZh = a.html;
    if (near && near.tagName === 'SECTION' && near.classList.contains('band')) { s.className = 'ed-block band'; const w = document.createElement('div'); w.className = 'wrap'; w.innerHTML = inner; s.appendChild(w); s.__edIn = w; } else s.innerHTML = inner;
    s.querySelectorAll('img').forEach(im => im.addEventListener('error', () => { try { const m = JSON.parse(sessionStorage.getItem('bn-ed-img') || '{}'), u = m[im.getAttribute('src')]; if (u && im.src !== u) im.src = u; } catch (e) { } }, { once: true }));   // 剛發布、網站還在部署時：管理員這台先用上傳時留下的預覽
    return s;
  }
  const ST = { keys: null, orig: new Map(), applied: false, doc: null };
  // 2026-12-24 站主：編輯者模式改的內容，中文、英文哪一邊改都要自動有另一種語言。data/edits.json 存的是「站主打的那一種語言」；
  // data/edits.tr.json＝{ t: { <那段 HTML 的雜湊>: <另一種語言的 HTML> } }，由每小時的排程補上（scripts/i18n/edits_tr.py）。
  // 畫面語言和原文語言相同 → 顯示原文；不同 → 有翻譯就顯示翻譯，還沒有就先顯示原文。原文語言＝這段有沒有中文字。
  const ENM = !!(BN.i18n && BN.i18n.lang === 'en'), isZh = h => /[\u3400-\u9fff]/.test(String(h).replace(/<[^>]*>/g, '')); let ENT = null;
  try { ENT = (JSON.parse(localStorage.getItem('bn-edits-tr-cache') || 'null') || {}).t || null; } catch (e) { }
  const tr = h => { if (typeof h !== 'string' || isZh(h) !== ENM || !ENT) return h; const e = ENT[hash(h)]; return typeof e === 'string' && e ? e : h; };
  function enPass() {
    if (!ENT || !ST.keys || document.documentElement.classList.contains('ed-on')) return;
    ST.keys.forEach(k => { const h = k.el.__edZh; if (h && tr(h) !== h) { const e = clean(tr(h)); if (k.el.innerHTML !== e) k.el.innerHTML = e; k.el.__edPend = false; k.el.setAttribute('data-ed-t', '1'); } });
    document.querySelectorAll('[data-ed]').forEach(s => { const h = s.__edZh; if (h && tr(h) !== h) { const tg = s.__edIn || s, e = clean(tr(h), true); if (tg.innerHTML !== e) tg.innerHTML = e; } });
  }
  function snapshot() { if (ST.keys) return; ST.keys = keyed(document); ST.keys.forEach(k => ST.orig.set(k.el, k)); blocks().forEach(b => { if (b.kind === 'h') b.nodes[0].setAttribute('data-ed-o', norm(txt(b.nodes[0]))); else if (b.kind === 's' && !b.nodes[0].id) b.nodes[0].setAttribute('data-ed-o', b.key.slice(2)); }); }
  function navApply(order) {
    if (!Array.isArray(order) || !order.length) return;
    document.querySelectorAll('.nav ul').forEach(ul => {
      const lis = Array.from(ul.children), href = li => { const a = li.querySelector('a'); return a && !a.hasAttribute('data-acct') ? a.getAttribute('href') : null; };
      const pos = li => { const h = href(li); if (h == null) return 1e6; const i = order.indexOf(h); return i < 0 ? 1e5 : i; };
      lis.map((li, i) => ({ li, i, p: pos(li) })).sort((a, b) => a.p - b.p || a.i - b.i).forEach(x => ul.appendChild(x.li));
    });
  }
  // 2026-12-24 站主：可換的照片格（原始碼裡 <img data-ed-img="名稱">）——pages[頁].img[名稱]＝上傳圖路徑（換照片）或 ''（移除，整個 figure 藏起來）；沒有這一項＝原始碼的照片
  function imgApply(pg) {
    const M = (pg && pg.img) || {}; let pv = {}; try { pv = JSON.parse(sessionStorage.getItem('bn-ed-img') || '{}') || {}; } catch (e) { }
    document.querySelectorAll('img[data-ed-img]').forEach(im => { const v = M[im.getAttribute('data-ed-img')], box = im.closest('figure') || im;
      if (!im.hasAttribute('data-ed-img0')) im.setAttribute('data-ed-img0', im.getAttribute('src') || '');
      if (v === '') { box.hidden = true; return; } box.hidden = false;
      im.src = okImg(v) ? (pv[v] || v) : im.getAttribute('data-ed-img0'); });
  }
  function apply(E) {
    if (ST.applied || !E || typeof E !== 'object') return; ST.applied = true; ST.doc = E;
    snapshot();
    try { navApply(E.nav); } catch (e) { }
    const pages = E.pages || {};
    try { ST.keys.forEach(k => { const pg = pages[k.scope], h = pg && pg.text && pg.text[k.key]; if (typeof h === 'string') { k.el.__edZh = h;
      // 2026-12-24 站主：改完的字另一種語言要等排程補翻譯（最長 1 小時）——這段時間另一種語言的畫面先留原本那段（已經是該語言），不要露出還沒翻的原文；翻譯到了 enPass() 會換上
      if (isZh(h) === ENM && tr(h) === h) { k.el.__edPend = true; return; }   // isZh===ENM：原文是中文而畫面是英文（或相反）＝需要翻譯
      k.el.innerHTML = clean(tr(h)); k.el.setAttribute('data-ed-t', '1'); } }); } catch (e) { }
    const pg = pages[PAGE]; if (!pg) return;
    try { imgApply(pg); } catch (e) { }
    try {
      const B0 = blocks();
      (pg.add || []).forEach(a => { if (!a || !/^[\w\-]{4,40}$/.test(a.id || '') || document.querySelector('[data-ed="' + a.id + '"]')) return;
        const nb = B0.find(b => b.key === a.near) || null, par = a.before ? B0.find(b => b.key === a.before) : null;
        if (par) par.nodes[0].parentNode.insertBefore(mkBlock(a, par.nodes[0]), par.nodes[0]);
        else if (nb) { const last = nb.nodes[nb.nodes.length - 1]; last.parentNode.insertBefore(mkBlock(a, nb.nodes[0]), last.nextSibling); } });
      if (Array.isArray(pg.order) && pg.order.length) { const B = blocks(), parents = []; B.forEach(b => { if (parents.indexOf(b.parent) < 0) parents.push(b.parent); }); parents.forEach(P => reorder(B.filter(b => b.parent === P), pg.order)); }
    } catch (e) { }
  }
  const newer = (a, b) => !b || (a && String(a.updated || '') > String(b.updated || ''));
  function start() {
    snapshot();
    let cached = null, local = null;
    try { cached = JSON.parse(localStorage.getItem('bn-edits-cache') || 'null'); } catch (e) { }
    try { local = JSON.parse(localStorage.getItem('bn-edits-local') || 'null'); } catch (e) { }   // 管理員剛發布、網站還沒部署完：這台先看得到
    const first = newer(local, cached) ? local : cached;
    if (first) apply(first);
    fetch('data/edits.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => {
      if (!j) return; try { localStorage.setItem('bn-edits-cache', JSON.stringify(j)); if (local && !newer(local, j)) localStorage.removeItem('bn-edits-local'); } catch (e) { }
      if (!ST.applied) apply(newer(local, j) ? local : j);
    }).catch(() => { }).then(() => { BN.edits.ready = true; document.dispatchEvent(new CustomEvent('bn:edits')); });
    fetch('data/edits.tr.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : null).then(j => { if (!j || !j.t) return; try { localStorage.setItem('bn-edits-tr-cache', JSON.stringify(j)); } catch (e) { } ENT = j.t; const go = () => { try { enPass(); } catch (e) { } }; if (BN.edits.ready) go(); else document.addEventListener('bn:edits', go, { once: true }); }).catch(() => { });
    // 管理員登入：載入編輯工具
    try { const s = JSON.parse(sessionStorage.getItem('bn-session') || 'null'); if (s && s.role === 'admin' && !/(^|\/)login\.html$/.test(location.pathname)) { const sc = document.createElement('script'); sc.src = 'assets/editor.js?v=' + (BN.edits.v || '1'); document.body.appendChild(sc); } } catch (e) { }
  }
  BN.edits = { PAGE, CODE, LABEL, ELAB, EN: ENM, norm, hash, clean, keyed, blocks, reorder, mkBlock, navApply, okImg, imgApply, state: ST, ready: false, v: '20261224c' };   // v＝editor.js 的版本（改了 editor.js 就換，免得瀏覽器用到舊檔）
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
