/* BNASDAQ｜公司深度分析（會員專屬；2026-11-30 站主：「為每一家有資料的美股台股公司建立一個專屬 AI Agent」「公司深度分析僅開放會員瀏覽」「不可下載」）
   入口：個股頁（valuation.html）標題右邊的「公司深度分析」按鈕；會員專區（member.html）標題右邊的「深度報告搜尋」。兩邊都呼叫 BN.deep.open(容器, {code, name})。
   兩層內容：
     A＝AI 深度研究：每家公司的專屬 Agent 寫的報告。全文加密後放在 agents 分支的 deep/<代號>.enc.json
        （一次性 AES-256-GCM 金鑰，再用會員規則公鑰 RSA-OAEP 包裝；私鑰以會員主金鑰加密在 data/rules-key.json，所以只有登入的會員解得開；公開 repo 裡只有密文）。
     Q＝量化體檢：還沒輪到 AI 深度研究的公司，用本站公開資料（data/fund、data/company、data/treasury.json）在瀏覽器即時計算，登入後才顯示。
   價值區間：和「個股目標價試算」同一個公式（合理價＝EPS×(1+g)^N×出場本益比÷(1+r)^N；g、本益比各 11 點、N 每年一點，排序取百分位），用最新股價與最新殖利率即時重算。
     A：用 Agent 研究後寫明理由的一組假設——價值買進區間＝第 5～25 百分位、價值賣出區間＝第 75～95 百分位。
     Q：兩組假設——保守（成長率減半、出場本益比壓在 15～25 倍以內、獲利率高於近年中位數時 EPS 先打回中位數）與樂觀（公開試算器的自動參數）。
        價值買進區間＝保守假設的第 5～25 百分位；價值賣出區間＝樂觀假設的第 75～95 百分位（保守也便宜才算便宜、樂觀也貴才算貴）。
   每小時巡檢的事件（新聞、申報、重大訊息、月營收、專利）是公開資訊，放在 agents-live 分支的 ev/<代號>.json，由 scripts/agents/sense.py 產生。
   不可下載：這一頁不提供任何下載或匯出；閱讀區不能選取、複製、拖曳、列印（列印時整塊隱藏），並鋪上帳號浮水印。螢幕截圖技術上擋不住，浮水印用來嚇阻外流。
   這個檔是公開的，不含任何策略規則，也不含任何報告內容。 */
(function () {
  'use strict';
  const BN = window.BN = window.BN || {};
  const RAW_A = 'https://raw.githubusercontent.com/WUYANLIN8866/BNASDAQ/agents/', RAW_L = 'https://raw.githubusercontent.com/WUYANLIN8866/BNASDAQ/agents-live/';
  const API = 'https://api.github.com/repos/WUYANLIN8866/BNASDAQ/contents/';
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rich = t => esc(t).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');   // 報告文字整段跳脫，只認 **粗體**
  const nf2 = new Intl.NumberFormat('zh-Hant-TW', { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  const fp = v => v == null || !isFinite(v) ? '—' : Math.abs(v) >= 1000 ? Math.round(v).toLocaleString('en-US') : nf2.format(v);
  const pc = (v, d) => v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d == null ? 1 : d) + '%';
  const sg = (v, d) => v == null || !isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v * 100).toFixed(d == null ? 1 : d) + '%';
  const getJ = (u, o) => fetch(u, o || {}).then(r => r.ok ? r.json() : null).catch(() => null);
  const sessNow = () => { try { const s = JSON.parse(sessionStorage.getItem('bn-session') || 'null'); return s && s.user && s.ck ? s : null; } catch (e) { return null; } };
  const tpe = sec => { const z = new Date(sec * 1000 + 8 * 36e5), p = v => String(v).padStart(2, '0'); return (z.getUTCMonth() + 1) + '/' + z.getUTCDate() + ' ' + p(z.getUTCHours()) + ':' + p(z.getUTCMinutes()); };
  // 分支上的檔案：先讀 raw（CDN，最多舊 5 分鐘），讀不到再用 GitHub API（未登入每小時 60 次）
  async function branchJ(raw, branch, path) {
    const a = await getJ(raw + path, { cache: 'no-store' }); if (a) return a;
    try { const r = await fetch(API + path + '?ref=' + branch, { headers: { Accept: 'application/vnd.github.raw+json' } }); if (r.ok) return await r.json(); } catch (e) { }
    return null;
  }

  // ---------------------------------------------------------------- 估值引擎（與 valuation.html、scripts/agents/deep_lib.py 逐式相同）
  const TENORS = [['1m', 1 / 12], ['2m', 2 / 12], ['3m', 3 / 12], ['4m', 4 / 12], ['6m', 6 / 12], ['1y', 1], ['2y', 2], ['3y', 3], ['5y', 5], ['7y', 7], ['10y', 10], ['20y', 20], ['30y', 30]];
  const ZN = ['超跌區', '價值買進區', '合理區', '價值賣出區', '過熱區'];
  const steps = (lo, hi, k) => { if (hi < lo) { const t = lo; lo = hi; hi = t; } const o = []; for (let i = 0; i < k; i++) o.push(lo + (hi - lo) * i / (k - 1)); return o; };
  const pct = (s, p) => { const i = (s.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
  const fair = (E, g, n, pe, r) => E * Math.pow(1 + g, n) * pe / Math.pow(1 + r, n);
  function nearestTenor(TSY, n) { const av = TENORS.filter(t => TSY && TSY.tenors && TSY.tenors[t[0]] != null); if (!av.length) return null; let b = av[0]; av.forEach(t => { if (Math.abs(t[1] - n) < Math.abs(b[1] - n)) b = t; }); return { code: b[0], y: TSY.tenors[b[0]] }; }
  function bands(v, TSY) {   // v＝{eps, gLo, gHi（%）, nLo, nHi, peLo, peHi, erp（%）}
    const E = +v.eps; if (!(E > 0) || !TSY) return null;
    const gLo = +v.gLo / 100, gHi = +v.gHi / 100, nLo = Math.round(+v.nLo), nHi = Math.round(+v.nHi), peLo = +v.peLo, peHi = +v.peHi, erp = (v.erp == null ? 4 : +v.erp) / 100, K = 11;
    if (!(nLo >= 1) || !(nHi >= 1) || !(peLo > 0) || !(peHi > 0)) return null;
    const gs = steps(gLo, gHi, K), pes = steps(peLo, peHi, K), nl = Math.min(nLo, nHi), nh = Math.max(nLo, nHi), ns = []; for (let n = nl; n <= nh; n++) ns.push(n);
    const nsU = ns.length > K ? steps(nl, nh, K).map(Math.round).filter((x, i, a) => a.indexOf(x) === i) : ns, rates = {};
    for (const n of nsU) { const t = nearestTenor(TSY, n); if (!t) return null; rates[n] = { r: t.y / 100 + erp, code: t.code, y: t.y }; }
    const vals = []; gs.forEach(g => nsU.forEach(n => pes.forEach(pe => vals.push(fair(E, g, n, pe, rates[n].r))))); vals.sort((a, b) => a - b);
    const nM = nsU[Math.floor((nsU.length - 1) / 2)];
    return { min: vals[0], p5: pct(vals, .05), p25: pct(vals, .25), p50: pct(vals, .5), p75: pct(vals, .75), p95: pct(vals, .95), max: vals[vals.length - 1], n: vals.length, vals, nM, peM: (peLo + peHi) / 2, gM: (gLo + gHi) / 2, rM: rates[nM], E };
  }
  const impliedG = (P, q) => Math.pow(P * Math.pow(1 + q.rM.r, q.nM) / (q.E * q.peM), 1 / q.nM) - 1;
  const zoneOf = (P, Z) => P < Z.buyLo ? 0 : P < Z.buyHi ? 1 : P <= Z.sellLo ? 2 : P <= Z.sellHi ? 3 : 4;

  // ---------------------------------------------------------------- 解密（A：AI 深度研究）
  const b64d = s => Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0));
  async function aesDec(raw, iv, ct) { const k = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']); return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64d(iv) }, k, b64d(ct))); }
  let PKP = null;
  function memberKey(sess) {
    if (!PKP || PKP.ck !== sess.ck) PKP = { ck: sess.ck, p: (async () => { const kf = await getJ('data/rules-key.json', { cache: 'no-store' }); if (!kf || !kf.priv) throw new Error('讀不到會員金鑰檔');
      return crypto.subtle.importKey('pkcs8', await aesDec(b64d(sess.ck), kf.priv.iv, kf.priv.ct), { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']); })() };
    return PKP.p;
  }
  async function openEnv(env, sess) {
    const pk = await memberKey(sess), dk = new Uint8Array(await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, pk, b64d(env.ek.member)));
    return JSON.parse(new TextDecoder().decode(await aesDec(dk, env.iv, env.ct)));
  }

  // ---------------------------------------------------------------- 樣式（只放一次）
  function css() {
    if (document.getElementById('dp-css')) return;
    const s = document.createElement('style'); s.id = 'dp-css';
    s.textContent = '.dp-cta{display:inline-flex;align-items:center;gap:9px;padding:9px 18px;border:1px solid var(--gold-hi);border-radius:2px;background:rgba(205,174,112,.08);color:var(--gold-hi);font:600 15.5px/1.3 var(--sans);letter-spacing:.06em;text-decoration:none;cursor:pointer;white-space:nowrap}' +
      '.dp-cta:hover,.dp-cta.on{background:var(--gold-hi);color:#111}.dp-cta svg{width:16px;height:16px;flex:none}.dp-cta small{font-size:11.5px;font-weight:600;letter-spacing:.08em;color:inherit;border:1px solid currentColor;border-radius:999px;padding:1px 8px}' +
      '.dp-h1row{display:flex;flex-wrap:wrap;align-items:center;gap:10px 22px;margin-bottom:10px}.dp-h1row h1{margin:0}' +
      '.dp-find{display:flex;align-items:stretch;gap:0;flex-wrap:nowrap}.dp-find input{width:292px;max-width:52vw;padding:9px 12px;border:1px solid var(--gold-hi);border-right:0;border-radius:2px 0 0 2px;background:rgba(255,255,255,.06);color:#fff;font:15px var(--sans)}' +
      '.dp-find input::placeholder{color:#a9a69e}.dp-find input:focus{outline:none;box-shadow:var(--focus)}.dp-find button{padding:9px 16px;border:1px solid var(--gold-hi);border-radius:0 2px 2px 0;background:var(--gold-hi);color:#111;font:600 15px var(--sans);letter-spacing:.06em;cursor:pointer;white-space:nowrap}.dp-find button:hover{background:#e0c48d}' +
      '.dp{position:relative;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}.dp ::selection{background:transparent}' +
      '.dp-wm{position:absolute;inset:0;pointer-events:none;z-index:3;opacity:.055;background-repeat:repeat;background-size:340px 190px}[data-theme="dark"] .dp-wm{opacity:.075}' +
      '.dp-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:0 0 16px;padding:10px 14px;border:1px solid var(--line);background:var(--band-2);font-size:13.5px;color:var(--ink-2)}' +
      '.dp-top b{color:var(--ink)}.dp-dot{display:inline-block;width:9px;height:9px;border-radius:50%;background:var(--good);margin-right:6px;vertical-align:1px}.dp-dot.off{background:var(--muted)}.dp-dot.warn{background:var(--warn)}' +
      '.dp-tier{margin-left:auto;font-weight:700;color:var(--ink);border:1px solid var(--gold);padding:2px 10px;border-radius:999px;font-size:12.5px;letter-spacing:.05em}' +
      '.dp-verdict{border-top-color:var(--gold)}.dp-verdict .big{font-family:var(--serif);font-size:clamp(21px,2.4vw,27px);line-height:1.45;margin:4px 0 10px}' +
      '.dp-zone{display:inline-block;font-weight:700;padding:3px 12px;border-radius:2px;font-size:15px;letter-spacing:.06em}.dp-z0,.dp-z1{background:rgba(31,122,58,.14);color:var(--good)}.dp-z2{background:rgba(183,121,31,.16);color:var(--warn)}.dp-z3,.dp-z4{background:rgba(179,38,30,.13);color:var(--bad)}' +
      '.dp-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:12px 0 4px}.dp-kpis div{border:1px solid var(--line);padding:10px 12px;background:var(--paper)}.dp-kpis span{display:block;font-size:12.5px;color:var(--ink-2)}.dp-kpis b{font-size:19px;font-variant-numeric:tabular-nums}' +
      '.dp-adv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:10px 0 6px}@media (max-width:900px){.dp-adv{grid-template-columns:1fr}}' +
      '.dp-adv>div{border:1px solid var(--line);border-top:3px solid var(--gold);padding:14px 16px;background:var(--paper)}.dp-adv h4{margin:0 0 2px;font:700 16.5px var(--sans);color:var(--ink)}.dp-adv .who{font-size:12.5px;color:var(--ink-2);margin:0 0 8px}.dp-adv p{font-size:14.5px;line-height:1.75;margin:0 0 8px}.dp-adv .rk{font-size:12.5px;color:var(--ink-2);border-top:1px dashed var(--line);padding-top:8px;margin:0}' +
      '.dp-adv details{margin-top:8px;font-size:13px}.dp-adv details summary{cursor:pointer;color:var(--ink-2)}.dp-adv details p{font-size:13px;margin:6px 0}' +
      '.dp-toc{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 18px}.dp-toc a{padding:4px 12px;border:1px solid var(--line);border-radius:999px;font-size:13.5px;text-decoration:none;color:var(--ink-2);background:var(--paper)}.dp-toc a:hover{border-color:var(--gold-hi);color:var(--ink)}' +
      '.dp-sec{margin:0 0 26px}.dp-sec>h3{font:600 clamp(19px,2vw,23px) var(--serif);letter-spacing:0;color:var(--ink);margin:0 0 10px;padding-top:14px;border-top:2px solid var(--ink)}.dp-sec h4{font:700 15.5px var(--sans);margin:18px 0 6px;color:var(--ink)}.dp-sec p,.dp-sec li{font-size:15.5px;line-height:1.85;max-width:none}.dp-sec ul{padding-left:1.3em;margin:6px 0 12px}' +
      '.dp-sec .tbl td,.dp-sec .tbl th{text-align:left;font-size:14px;line-height:1.65}.dp-sec .tbl td.n,.dp-sec .tbl th.n{text-align:right;white-space:nowrap}' +
      '.dp .dp-sec .tbl td:not(.n){white-space:normal;overflow-wrap:break-word}.dp .dp-sec .tbl td.w{min-width:min(21em,62vw)}' +
      '.dp-sec .tbl td:first-child,.dp-sec .tbl th:first-child{min-width:7.5em}.dp-sec .tbl td{min-width:5.5em}@media (max-width:640px){.dp-sec .tbl td.n,.dp-sec .tbl th.n{white-space:normal}.dp-kpis{grid-template-columns:1fr 1fr}.dp-top{font-size:12.5px}.dp-tier{margin-left:0}}' +
      '.dp-chk{display:grid;grid-template-columns:repeat(auto-fit,minmax(290px,1fr));gap:12px;margin:8px 0}.dp-chk>div{border:1px solid var(--line);padding:12px 14px;background:var(--paper)}.dp-chk h4{margin:0 0 4px;font:700 15px var(--sans);display:flex;align-items:center;gap:8px}.dp-chk p{font-size:14px;line-height:1.7;margin:0}.dp-chk .nums{font-size:12.5px;color:var(--ink-2);margin-top:6px;font-variant-numeric:tabular-nums}' +
      '.dp-li{width:11px;height:11px;border-radius:50%;flex:none;background:var(--muted)}.dp-li.g{background:var(--good)}.dp-li.w{background:var(--warn)}.dp-li.b{background:var(--bad)}' +
      '.dp-ev{list-style:none;margin:0;padding:0}.dp-ev li{display:grid;grid-template-columns:86px 64px minmax(0,1fr);gap:10px;padding:9px 4px;border-bottom:1px solid var(--line-2);font-size:14.5px;line-height:1.6;margin:0}.dp-ev time{color:var(--ink-2);font-variant-numeric:tabular-nums;font-size:13px}.dp-ev .ty{font-size:12px;font-weight:700;text-align:center;border:1px solid var(--line);border-radius:2px;padding:1px 0;height:max-content;color:var(--ink-2)}' +
      '.dp-ev .im{font-weight:700;margin-right:6px}.dp-ev .im.p{color:var(--good)}.dp-ev .im.m{color:var(--bad)}.dp-ev small{display:block;color:var(--ink-2);font-size:13px}@media (max-width:640px){.dp-ev li{grid-template-columns:64px minmax(0,1fr)}.dp-ev .ty{display:none}}' +
      '.dp-lock{max-width:640px;margin:10px auto 30px;text-align:center;border:1px solid var(--line);border-top:3px solid var(--gold);padding:34px 26px;background:var(--paper)}.dp-lock svg{width:38px;height:38px;color:var(--gold)}.dp-lock h3{font:600 22px var(--serif);margin:10px 0 8px;letter-spacing:0;color:var(--ink)}.dp-lock p{font-size:15px;color:var(--ink-2);margin:0 auto 14px;max-width:46ch}' +
      '.dp-lock ul{text-align:left;display:inline-block;margin:0 0 18px;font-size:14.5px;color:var(--ink-2)}' +
      '.dp-print{display:none}.dp-toast{position:fixed;left:50%;bottom:26px;transform:translateX(-50%);background:#111;color:#fff;padding:10px 18px;border-radius:2px;font-size:14px;z-index:99;box-shadow:0 6px 22px rgba(0,0,0,.3)}' +
      '.dp-bar svg{width:100%;height:auto;display:block}@media (max-width:640px){.dp-bar{overflow-x:auto;-webkit-overflow-scrolling:touch}.dp-bar svg{min-width:600px}}' +   // 手機：區間圖縮到看不清楚，改成可以左右滑

      '@media print{.dp,.dp-reader{display:none!important}.dp-print{display:block!important;padding:30px;font-size:16px}}';
    document.head.appendChild(s);
  }
  const LOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="1.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';

  // ---------------------------------------------------------------- 不可下載：不能選取、複製、拖曳、右鍵、列印、另存
  let guarded = false, toastT = 0;
  function toast(t) { let el = document.querySelector('.dp-toast'); if (!el) { el = document.createElement('div'); el.className = 'dp-toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); } el.textContent = t; clearTimeout(toastT); toastT = setTimeout(() => el.remove(), 2600); }
  const shown = () => { const el = document.querySelector('.dp'); return !!(el && el.offsetParent !== null); };
  function guard() {
    if (guarded) return; guarded = true;
    ['copy', 'cut', 'contextmenu', 'dragstart', 'selectstart'].forEach(ev => document.addEventListener(ev, e => { if (e.target && e.target.closest && e.target.closest('.dp')) { e.preventDefault(); if (ev === 'copy' || ev === 'contextmenu') toast('公司深度分析僅供會員線上閱讀，不提供複製與下載'); } }, true));
    document.addEventListener('keydown', e => { if (!shown()) return; const k = (e.key || '').toLowerCase(); if ((e.ctrlKey || e.metaKey) && (k === 'p' || k === 's')) { e.preventDefault(); toast('公司深度分析僅供會員線上閱讀，不提供列印與下載'); } }, true);
    if (!document.querySelector('.dp-print')) { const p = document.createElement('div'); p.className = 'dp-print'; p.textContent = '公司深度分析僅供 BNASDAQ 會員線上閱讀，不提供列印。'; document.body.appendChild(p); }
  }
  function watermark(sess) {
    const t = (sess.user || '') + '｜BNASDAQ 會員專屬｜' + new Date().toISOString().slice(0, 10);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="340" height="190"><text x="10" y="110" transform="rotate(-22 170 95)" font-family="sans-serif" font-size="15" fill="#808080">' + esc(t) + '</text></svg>';
    return '<div class="dp-wm" aria-hidden="true" style="background-image:url(&quot;data:image/svg+xml;utf8,' + encodeURIComponent(svg) + '&quot;)"></div>';
  }

  // ---------------------------------------------------------------- 圖：價值區間帶（有「動態走勢」）
  function zoneSvg(Z, P, zi, cur, fr, pk) {   // fr＝{z, t, m}：畫到第 z 段（第 z 段畫到 t）；m＝目前股價的三角形滑到哪（0～1，null＝還沒出現）
    const W = 820, H = 132, L = 46, R = 46, lo = Math.min(Z.buyLo, P) * 0.9, hi = Math.max(Z.sellHi, P) * 1.08, LOG = hi / lo > 4, sc = v => LOG ? Math.log(v) : v, x = v => L + (W - L - R) * (sc(v) - sc(lo)) / (sc(hi) - sc(lo));
    const cols = ['rgba(31,122,58,.55)', 'rgba(31,122,58,.28)', 'rgba(183,121,31,.25)', 'rgba(179,38,30,.28)', 'rgba(179,38,30,.55)'], ed = [lo, Z.buyLo, Z.buyHi, Z.sellLo, Z.sellHi, hi];
    let s = '<svg' + (pk || '') + ' viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="價值區間帶：價值買進區間 ' + fp(Z.buyLo) + '～' + fp(Z.buyHi) + '，價值賣出區間 ' + fp(Z.sellLo) + '～' + fp(Z.sellHi) + '，目前股價 ' + fp(P) + '">';
    for (let i = 0; i < 5; i++) { if (fr && i > fr.z) break; const w = Math.max(0, x(ed[i + 1]) - x(ed[i])) * (fr && i === fr.z ? fr.t : 1);
      s += '<rect x="' + x(ed[i]).toFixed(1) + '" y="44" width="' + w.toFixed(1) + '" height="28" fill="' + cols[i] + '"' + (i === zi && (!fr || fr.m === 1) ? ' stroke="var(--gold)" stroke-width="3"' : '') + '/>';
      if (!fr || fr.z > i || fr.t === 1) { const cx = (x(ed[i]) + x(ed[i + 1])) / 2; if (x(ed[i + 1]) - x(ed[i]) > 58) s += '<text x="' + cx.toFixed(1) + '" y="62" text-anchor="middle" font-size="12" font-weight="700" style="fill:var(--ink)">' + ZN[i] + '</text>'; } }
    if (!fr || fr.m != null) [Z.buyLo, Z.buyHi, Z.sellLo, Z.sellHi].forEach((v, i) => { s += '<line x1="' + x(v).toFixed(1) + '" x2="' + x(v).toFixed(1) + '" y1="40" y2="76" stroke="var(--ink)" stroke-width="1"/><text x="' + x(v).toFixed(1) + '" y="' + (i % 2 ? 108 : 92) + '" text-anchor="middle" class="viz-lbl" font-size="12">' + fp(v) + '</text>'; });
    if (!fr || fr.m != null) { const px = fr ? x(lo) + (x(P) - x(lo)) * fr.m : x(P); s += '<polygon points="' + px.toFixed(1) + ',42 ' + (px - 7).toFixed(1) + ',28 ' + (px + 7).toFixed(1) + ',28" fill="var(--gold)" stroke="var(--ink)" stroke-width="1"/>' + (!fr || fr.m === 1 ? '<text x="' + Math.max(70, Math.min(W - 70, px)).toFixed(1) + '" y="18" text-anchor="middle" font-size="13" font-weight="700" style="fill:var(--ink)">目前 ' + fp(P) + ' ' + esc(cur) + '</text>' : ''); }
    return s + '</svg>';
  }
  function zoneFig(Z, P, zi, cur) {
    const ZS = 6, MS = 14, N = 5 * ZS + MS, fr = f => f < 5 * ZS ? { z: Math.floor(f / ZS), t: 1 - Math.pow(1 - (f % ZS + 1) / ZS, 3), m: null } : { z: 4, t: 1, m: Math.min(1, 1 - Math.pow(1 - (f - 5 * ZS + 1) / MS, 3)) };
    const pk = BN.play ? BN.play.reg({ n: N, ms: 70, frame: f => zoneSvg(Z, P, zi, cur, fr(f)), label: f => f < 5 * ZS ? '由低到高畫出五段（第 ' + (Math.floor(f / ZS) + 1) + '／5 段：' + ZN[Math.floor(f / ZS)] + '）' : '目前股價 ' + fp(P) + '：落在「' + ZN[zi] + '」' }) : '';
    const LOG = Math.max(Z.sellHi, P) * 1.08 / (Math.min(Z.buyLo, P) * 0.9) > 4;
    return '<div class="fig dp-bar"><p class="ftitle">目前股價落在哪一段</p>' + zoneSvg(Z, P, zi, cur, null, pk) + '<p class="fnote">綠＝價值買進（股價低於估值）、黃＝合理、紅＝價值賣出（股價高於估值）；三角形＝目前股價。' + (LOG ? '高低差距大，橫軸用對數刻度（每一段寬度代表漲跌的倍數）。' : '') + '</p></div>';
  }
  function barsFig(b) {   // 報告裡的橫條圖：{title, unit, items:[[名稱, 數值], …]}
    const it = b.items || [], W = 760, bh = 28, L = 220, Rr = 90, H = 8 + it.length * bh, mx = Math.max(...it.map(r => Math.abs(r[1])), 1e-9), u = b.unit || '', SG = 8, E = t => 1 - Math.pow(1 - t, 3);
    const draw = fr => { let s = ''; it.forEach((r, i) => { const y = 4 + i * bh, g = fr && i === fr.k ? fr.t : 1, w = (W - L - Rr) * Math.abs(r[1]) / mx * g;
      s += '<text class="viz-lbl" x="' + (L - 8) + '" y="' + (y + bh / 2 + 4) + '" text-anchor="end" font-size="13">' + esc(r[0]) + '</text>'; if (fr && i > fr.k) return;
      s += '<rect x="' + L + '" y="' + (y + 5) + '" width="' + Math.max(1.5, w).toFixed(1) + '" height="' + (bh - 10) + '" rx="2" style="fill:' + (r[1] < 0 ? 'var(--bad)' : 'var(--gold)') + '"/>' + (g < 1 ? '' : '<text class="viz-lbl" x="' + (L + w + 6).toFixed(1) + '" y="' + (y + bh / 2 + 4) + '" font-size="13">' + esc(fp(r[1]) + u) + '</text>'); }); return s; };
    const pk = BN.play && it.length > 1 ? BN.play.reg({ n: it.length * SG, ms: 45, frame: f => '<svg class="hb" viewBox="0 0 ' + W + ' ' + H + '">' + draw({ k: Math.floor(f / SG), t: E((f % SG + 1) / SG) }) + '</svg>', label: f => '逐一畫出（第 ' + (Math.floor(f / SG) + 1) + '／' + it.length + ' 項：' + it[Math.floor(f / SG)][0] + '）' }) : '';
    return '<div class="fig dp-bar">' + (b.title ? '<p class="ftitle">' + esc(b.title) + '</p>' : '') + '<svg class="hb"' + pk + ' viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc((b.title || '') + '：' + it.map(r => r[0] + ' ' + fp(r[1]) + u).join('、')) + '">' + draw(null) + '</svg></div>';
  }

  // ---------------------------------------------------------------- 資料
  const last = a => { const v = (a || []).filter(x => x != null && isFinite(x)); return v.length ? v[v.length - 1] : null; };
  const med = a => { const v = (a || []).filter(x => x != null && isFinite(x)).sort((p, q) => p - q); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
  function maxDD(arr) { let pk = -Infinity, dd = 0; (arr || []).forEach(v => { if (!(v > 0)) return; if (v > pk) pk = v; else dd = Math.min(dd, v / pk - 1); }); return dd; }
  function priceNow(code, mk, F, D) {   // 最新價：即時快照（BN.liveq）→ 基本面檔的最新收盤 → 公司分析檔的最後一筆
    const q = BN.liveq && BN.liveq.get(code, mk === 'TW' ? 'TW' : 'US');
    if (q && q.p > 0) return { p: q.p, tag: q.ses + ' ' + (BN.liveq.tag ? BN.liveq.tag(q) : ''), live: q.ph !== 'close' };
    if (F && F.price > 0) { const lp = D && D.p1y && D.p1y.length ? D.p1y[D.p1y.length - 1] : null, day = lp && lp[1] > 0 && Math.abs(lp[1] / F.price - 1) < 0.005 ? lp[0] : null;   // 收盤日用日線最後一筆的日期（基本面檔的 updated 是抓資料的日子，可能是假日）
      return { p: +F.price, tag: day ? day + ' 收盤' : '最新收盤，資料更新 ' + (F.updated || '') }; }
    const m = D && D.m; if (m && m.last_px > 0) return { p: m.last_px, tag: String(D.updated || '').slice(0, 10) + ' 資料日' };
    return null;
  }
  // Q 層的兩組假設：樂觀＝公開試算器的自動參數；保守＝成長率減半、出場本益比壓在 15～25 倍以內、獲利率高於近年中位數時 EPS 先打回中位數
  function lenses(F, D) {
    const p = F && F.params; if (!p || !(p.eps > 0)) return null;
    const O = { eps: +p.eps, gLo: +p.gLo, gHi: +p.gHi, nLo: +p.nLo, nHi: +p.nHi, peLo: +p.peLo, peHi: +p.peHi, erp: 4 };
    let epsC = O.eps, norm = null;
    const A = (D && D.A) || {}, T = (D && D.T) || {}, nmH = (A.rev || []).map((r, i) => r > 0 && A.ni && A.ni[i] != null ? A.ni[i] / r : null).filter(x => x != null && isFinite(x)), nmT = T.rev > 0 && T.ni != null ? T.ni / T.rev : null, nmM = med(nmH);
    if (nmH.length >= 3 && nmT > 0 && nmM > 0 && nmM < nmT) { epsC = O.eps * nmM / nmT; norm = { nmT, nmM }; }
    let peHi = Math.min(O.peHi, 25), peLo = Math.min(O.peLo, 15); if (!(peLo < peHi)) peLo = Math.max(1, peHi * 0.6);
    const C = { eps: epsC, gLo: O.gLo / 2, gHi: O.gHi / 2, nLo: O.nLo, nHi: O.nHi, peLo, peHi, erp: 4 };
    return { O, C, norm };
  }

  // ---------------------------------------------------------------- 三類投資人（Q 層的通用寫法；A 層用報告裡 Agent 寫的）
  function adviceQ(Z, R) {
    const b = fp(Z.buyLo), B = fp(Z.buyHi), S = fp(Z.sellLo), s = fp(Z.sellHi), mid = fp((Z.buyHi + Z.sellLo) / 2), dd = R.dd5 != null ? Math.round(-R.dd5 * 100) : null, ddT = dd != null ? '這檔近 5 年（月收盤）最大跌幅 ' + dd + '%，占總資產 50% 時等於總資產少 ' + Math.round(dd / 2) + '%' : '單一個股占總資產一半時，個股跌多少、總資產就少一半的幅度';
    return {
      zero: ['股價低於保守估值的下緣（' + b + '）。跌到這裡通常代表市場認定獲利會明顯衰退：先確認最新一季營收與毛利率沒有轉壞（看下方體檢的警訊項與最新事件），確認得了再分批、確認不了先不動。',
        '股價落在價值買進區間（' + b + '～' + B + '）：用保守假設算仍低於合理價。常見做法是分 3～4 批建立部位而不是一次買滿，並先替單一個股訂一個占總資產的上限，把資金留給後面的批次。',
        '股價在合理區，沒有明顯折價。零持股不必急：想參與可以小額定期定額，或等回到 ' + B + ' 以下的價值買進區間再放大。',
        '股價已進入價值賣出區間（' + S + '～' + s + '）：用樂觀假設算也偏貴。這時才進場，安全邊際是負的；列入觀察名單、等回檔比較合理。',
        '股價高於樂觀估值的上緣（' + s + '）：不追價。把它留在觀察名單，等價格回到合理區再評估。'],
      part: ['已持有而股價跌進超跌區：先檢查當初持有的理由是否還成立。理由還在，可以小幅加碼，但加完後單一個股仍控制在總資產 30% 以內；理由變了，不攤平。',
        '價值買進區間：可以照原計畫加碼，加碼後單一個股仍守在總資產 30% 以內；到了上限就停。',
        '合理區：續抱即可，不需要動作。注意力放在下一次財報與下方的追蹤重點。',
        '價值賣出區間：可以開始分批調節（例如每再漲一段減一部分），把一部分獲利換成現金或分散到其他標的；長期看好的核心部位可以保留。',
        '過熱區：至少把部位降回你原本設定的目標比重，超出目標的部分優先獲利了結。'],
      heavy: ['重倉又遇到超跌，最需要處理的是集中度、不是價格：' + ddT + '。不再加碼；若有槓桿或短期內要用的錢，先把風險降下來。',
        '價值買進區間：估值有支撐、可以續抱，但部位已經太集中，不再加碼。先訂好降到 30～40% 的價位計畫（例如回到合理區中段 ' + mid + ' 附近開始分批）。',
        '合理區：適合開始執行分散：每季調節一部分，目標把單一個股降到總資產 30% 左右。' + ddT + '。',
        '價值賣出區間：這是降低集中度最有利的時點，分批調節到總資產 30% 以下。',
        '過熱區：優先大幅降低部位。單一個股占總資產一半以上、價格又過熱，是整體資產最大的風險來源。'],
    };
  }
  function adviceHTML(adv, zi, R, Z) {
    const WHO = [['zero', '零持股・觀望中', '完全沒有持股，有意願投資'], ['part', '部分持股', '已持有，占總資產不到 30%'], ['heavy', '重倉持股', '已大量持有，占總資產超過 50%']];
    const rk = k => { const dd = R.dd5; if (dd == null) return ''; const w = k === 'zero' ? 0.1 : k === 'part' ? 0.3 : 0.5, t = k === 'zero' ? '若先買到總資產 10%' : k === 'part' ? '若占總資產 30%' : '若占總資產 50%';
      return '<p class="rk">風險試算：' + t + '，這檔重演近 5 年最大跌幅（' + Math.round(-dd * 100) + '%）時，總資產約少 ' + (-dd * w * 100).toFixed(1) + '%。</p>'; };
    return '<div class="dp-adv">' + WHO.map(([k, t, w]) => { const a = (adv && adv[k]) || [];
      return '<div><h4>' + t + '</h4><p class="who">' + w + '</p>' + (zi == null ? '<p>' + rich(a[2] || '') + '</p>' : '<p><span class="dp-zone dp-z' + zi + '">' + ZN[zi] + '</span></p><p>' + rich(a[zi] || '') + '</p>') + rk(k) +
        (zi == null ? '' : '<details><summary>股價到其他區間時怎麼做</summary>' + a.map((x, i) => i === zi ? '' : '<p><b>' + ZN[i] + (Z ? '（' + (i === 0 ? '低於 ' + fp(Z.buyLo) : i === 1 ? fp(Z.buyLo) + '～' + fp(Z.buyHi) : i === 2 ? fp(Z.buyHi) + '～' + fp(Z.sellLo) : i === 3 ? fp(Z.sellLo) + '～' + fp(Z.sellHi) : '高於 ' + fp(Z.sellHi)) + '）' : '') + '</b>：' + rich(x) + '</p>').join('') + '</details>') + '</div>'; }).join('') + '</div>' +
      '<p class="small">以上是依「股價落在哪個價值區間」寫的通用做法，沒有考慮你的收入、負債、稅務與其他持股，不是針對個人的投資建議；本站不是持牌投資顧問。比重數字（30%、50%）沿用本頁對三類持股者的定義。</p>';
  }

  // ---------------------------------------------------------------- Q 層：量化體檢（十項，全部由本站公開資料即時算出）
  function checks(D, F, P, Peers, LQ) {
    const m = (D && D.m) || {}, A = (D && D.A) || {}, Q = (D && D.Q) || {}, T = (D && D.T) || {}, out = [], x1 = v => v == null || !isFinite(v) ? '—' : v.toFixed(Math.abs(v) >= 100 ? 0 : 1) + ' 倍';
    const add = (lv, h, t, nums) => out.push({ lv, h, t, nums });
    // 1 市場預期
    if (LQ && LQ.qC && P > 0) { const g = impliedG(P, LQ.qC), h3 = m.rev_cagr3, e1 = m.eps_yoy, ref = [h3, e1].filter(v => v != null && isFinite(v)), lo = ref.length ? Math.min(...ref) : null;
      add(lo == null ? '' : g < lo / 2 ? 'g' : g > Math.max(...ref) ? 'b' : 'w', '股價裡藏了多少成長預期', '以保守假設的出場本益比（' + LQ.qC.peM.toFixed(1) + ' 倍）、' + LQ.qC.nM + ' 年回推，目前股價隱含 EPS 每年成長約 ' + sg(g) + '。' +
        (lo == null ? '' : g < lo / 2 ? '這遠低於過去的實績：實績延續得下去就是低估；若獲利已在高點，則是市場提前打折。' : g > Math.max(...ref) ? '這比過去的實績還高：要靠成長再加速才撐得住目前股價。' : '大致落在過去實績的範圍內：股價沒有明顯多算或少算成長。'),
        '營收 3 年年化 ' + sg(h3) + '｜最新年度 EPS 年增 ' + sg(e1)); }
    // 2 獲利是否在高點
    { const nmH = (A.rev || []).map((r, i) => r > 0 && A.ni && A.ni[i] != null ? A.ni[i] / r : null).filter(v => v != null && isFinite(v)), nmT = T.rev > 0 && T.ni != null ? T.ni / T.rev : m.nm, nmM = med(nmH);
      if (nmT != null && nmM != null) { const d = nmT - nmM; add(d > 0.05 ? 'w' : d < -0.05 ? 'b' : 'g', '獲利是不是在高點', d > 0.05 ? '近四季淨利率比近年中位數高出 ' + (d * 100).toFixed(1) + ' 個百分點：現在的 EPS 可能是循環高點，用它估值要打折（保守假設已把 EPS 打回中位數）。' : d < -0.05 ? '近四季淨利率比近年中位數低 ' + (-d * 100).toFixed(1) + ' 個百分點：獲利正在走弱，先確認是一次性因素還是結構性下滑。' : '近四季淨利率和近年中位數相近：目前的 EPS 沒有明顯偏高或偏低。',
        '近四季淨利率 ' + pc(nmT) + '｜近年中位數 ' + pc(nmM) + '｜毛利率 ' + pc(m.gm) + '（近年變化 ' + sg(m.gm_chg) + '）'); } }
    // 3 獲利品質
    if (m.cash_conv != null || m.accruals != null) { const bad = (m.cash_conv != null && m.cash_conv < 0.8) || (m.accruals != null && m.accruals > 0.1), sbc = m.sbc_int != null && m.sbc_int > 0.1;
      add(bad ? 'w' : 'g', '賺的錢有沒有變成現金', (bad ? '帳上獲利跑得比現金快（營業現金流只有淨利的 ' + (m.cash_conv == null ? '—' : m.cash_conv.toFixed(2)) + ' 倍、應計比率 ' + pc(m.accruals) + '）：留意應收帳款與存貨是否堆高。' : '獲利大致都有收到現金，盈餘品質正常。') + (sbc ? '股票酬勞占營收 ' + pc(m.sbc_int) + '，偏高：實際的股東成本比損益表看到的大。' : ''),
        '營業現金流÷淨利 ' + (m.cash_conv == null ? '—' : m.cash_conv.toFixed(2)) + '｜應計比率 ' + pc(m.accruals) + '｜自由現金流率 ' + pc(m.fcf_margin) + '｜應收天數 ' + (m.dso == null ? '—' : Math.round(m.dso) + ' 天')); }
    // 4 護城河
    if (m.roic_avg != null) { const wide = m.roic_avg >= 0.15 && m.om_std != null && m.om_std < 0.08, nar = m.roic_avg >= 0.08;
      add(wide ? 'g' : nar ? 'w' : 'b', '護城河的財務證據', wide ? '投入資本報酬率長期在 15% 以上、營業利益率穩定：數字上符合寬護城河。' : nar ? '投入資本報酬率在 8% 以上，但還不到又高又穩：屬於窄護城河，' + (m.om_std != null && m.om_std >= 0.08 ? '利潤率波動大（標準差 ' + (m.om_std * 100).toFixed(1) + ' 個百分點），優勢可能來自景氣而不是結構。' : '要看優勢能不能維持。') : '投入資本報酬率不到 8%：數字上看不到明顯護城河，賺的錢大致只夠付資金成本。',
        'ROIC 近年平均 ' + pc(m.roic_avg) + '｜最新 ' + pc(m.roic) + '｜營業利益率 ' + pc(m.om) + '（標準差 ' + (m.om_std == null ? '—' : (m.om_std * 100).toFixed(1) + ' 個百分點') + '）'); }
    // 5 財務韌性
    if (m.nd_ebitda != null || m.current != null) { const net = m.nd_ebitda != null && m.nd_ebitda < 0, hot = (m.nd_ebitda != null && m.nd_ebitda > 3) || (m.int_cov != null && m.int_cov < 3) || (m.altman_z != null && m.altman_z < 1.81);
      add(hot ? 'b' : net ? 'g' : 'w', '撐不撐得過壞年頭', hot ? '負債壓力偏大（淨負債是 EBITDA 的 ' + x1(m.nd_ebitda) + '、利息保障 ' + x1(m.int_cov) + '）：景氣轉差時，還債會排在股東前面。' : net ? '帳上現金比借款多（淨現金）：遇到壞年頭有本錢撐，也有餘力逢低買回自家股票。' : '負債在可控範圍，沒有明顯的財務壓力。',
        '淨負債÷EBITDA ' + x1(m.nd_ebitda) + '｜利息保障 ' + x1(m.int_cov) + '｜流動比 ' + x1(m.current) + (m.altman_z != null ? '｜Altman Z ' + m.altman_z.toFixed(2) : '')); }
    // 6 股東報酬與稀釋
    if (m.sh_yield != null || m.shs_chg != null) { const dil = m.shs_chg != null && m.shs_chg > 0.03, buy = m.shs_chg != null && m.shs_chg < -0.01;
      add(dil ? 'w' : buy || (m.sh_yield != null && m.sh_yield > 0.03) ? 'g' : '', '公司怎麼對待股東的錢', dil ? '股數一年增加 ' + pc(m.shs_chg) + '：每一股能分到的獲利被稀釋，成長要先扣掉這一段。' : buy ? '股數一年減少 ' + pc(-m.shs_chg) + '：公司在買回自家股票，每股獲利的成長會比公司整體快。' : '股數大致持平。',
        '股東回饋率（買回＋股利）' + pc(m.sh_yield) + '｜占淨利 ' + pc(m.payout) + '｜股數變化 ' + sg(m.shs_chg)); }
    // 7 最近幾季的方向
    { const r = (Q.rev || []).filter(v => v != null), n = r.length; if (n >= 2) { const qoq = r[n - 1] / r[n - 2] - 1, yoy = n >= 5 ? r[n - 1] / r[n - 5] - 1 : null, g0 = n >= 3 ? r[n - 2] / r[n - 3] - 1 : null;
      add(yoy != null ? (yoy > 0.1 ? 'g' : yoy < 0 ? 'b' : 'w') : qoq > 0 ? 'g' : 'w', '最近幾季的方向', (yoy != null ? '最新一季營收比去年同季 ' + sg(yoy) + '、比上一季 ' + sg(qoq) + '。' : '最新一季營收比上一季 ' + sg(qoq) + '。') + (g0 != null ? (qoq > g0 ? '季增幅比前一季加快。' : qoq < g0 ? '季增幅比前一季放慢。' : '') : ''),
        '最新季度 ' + String((Q.d || [])[(Q.d || []).length - 1] || '') + '｜近 ' + n + ' 季營收季增：' + r.slice(1).map((v, i) => sg(v / r[i] - 1, 0)).join('、')); } }
    // 8 同業相對估值
    if (Peers && Peers.length && m.pe != null) { const pm = med(Peers.map(x => (x.m || {}).pe).filter(v => v > 0)), em = med(Peers.map(x => (x.m || {}).ev_ebitda).filter(v => v > 0)), k = P > 0 && m.last_px > 0 ? P / m.last_px : 1, pe = m.pe * k;
      if (pm) add(pe > 0 && pe < pm * 0.8 ? 'g' : pe > pm * 1.25 || pe <= 0 ? 'w' : '', '和同業比貴不貴', pe <= 0 ? '近四季虧損，本益比無法比較。' : pe < pm * 0.8 ? '本益比比同業中位數低兩成以上：不是被低估，就是市場認為它的獲利比同業更不持久。' : pe > pm * 1.25 ? '本益比比同業中位數高兩成五以上：股價已經預先反映它比同業好，容錯空間小。' : '本益比和同業中位數相近。',
        '本益比 ' + x1(pe) + '（同業中位數 ' + x1(pm) + '）｜EV/EBITDA ' + x1(m.ev_ebitda) + '（同業 ' + x1(em) + '）｜同業：' + Peers.map(x => x.code).join('、')); }
    // 9 股價風險
    { const dd5 = maxDD((D.p5y || []).map(x => x[1])); add(m.vol_1y > 0.5 || dd5 < -0.5 ? 'w' : '', '抱著它要承受多大的震盪', '近 1 年年化波動 ' + pc(m.vol_1y, 0) + '、Beta ' + (m.beta_1y == null ? '—' : m.beta_1y.toFixed(2)) + '（大盤漲跌 1%，它大約動 ' + (m.beta_1y == null ? '—' : m.beta_1y.toFixed(1)) + '%）。近 5 年月收盤最大跌幅 ' + pc(dd5, 0) + '：部位大小要用「這個跌幅再來一次」受不受得了來決定。',
        '距 52 週高點 ' + sg(m.dd52, 0) + '｜52 週區間位置 ' + pc(m.pos52, 0) + '｜近 1 年報酬 ' + sg(m.ret_1y, 0)); }
    // 10 產業地位
    if (m.ind && m.ind.n) add(m.ind.rank === 1 ? 'g' : '', '在產業裡排第幾', '本站涵蓋的同產業 ' + m.ind.n + ' 家公司中，營收排第 ' + m.ind.rank + '，占合計營收 ' + pc(m.share) + '；產業集中度 HHI ' + m.ind.hhi + (m.ind.hhi > 1800 ? '（高度集中：前幾大有定價權）' : m.ind.hhi > 1000 ? '（中度集中）' : '（分散：價格競爭激烈）') + '。',
      '相對市占（對另一家最大者）' + (m.rel_share == null ? '—' : m.rel_share.toFixed(2) + ' 倍') + '｜產業：' + (m.ind.group || ''));
    return out;
  }

  // ---------------------------------------------------------------- 事件（每小時巡檢）
  const TY = { news: '新聞', filing: '申報', ann: '重大訊息', rev: '月營收', earn: '財報', pat: '專利', px: '股價' };
  function eventsHTML(EV, log) {
    const rows = [];
    (log || []).slice(0, 30).forEach(e => rows.push({ t: Date.parse(e.d + 'T12:00:00Z') / 1000, d: e.d.slice(5).replace('-', '/'), ty: TY[e.ty] || '整合', ti: e.t, u: e.u, note: e.note, im: e.impact }));
    const seen = new Set(rows.map(r => r.u).filter(Boolean));
    ((EV && EV.ev) || []).slice(0, 40).forEach(e => { if (e[3] && seen.has(e[3])) return; rows.push({ t: e[0], d: tpe(e[0]), ty: TY[e[1]] || e[1], ti: e[2], u: e[3], src: e[4] }); });
    rows.sort((a, b) => b.t - a.t);
    if (!rows.length) return '<p class="small">最近 30 天巡檢沒有抓到這家公司的新事件。</p>';
    return '<ul class="dp-ev">' + rows.slice(0, 40).map(r => '<li><time>' + esc(r.d) + '</time><span class="ty">' + esc(r.ty) + '</span><div>' + (r.im ? '<span class="im ' + (r.im === '+' ? 'p' : r.im === '-' ? 'm' : '') + '">' + (r.im === '+' ? '偏多' : r.im === '-' ? '偏空' : '中性') + '</span>' : '') +
      (r.u && /^https:\/\//.test(r.u) ? '<a href="' + esc(r.u) + '" target="_blank" rel="noopener noreferrer">' + esc(r.ti) + '</a>' : esc(r.ti)) + (r.note ? '<small>' + rich(r.note) + '</small>' : r.src ? '<small>' + esc(r.src) + '</small>' : '') + '</div></li>').join('') + '</ul>';
  }

  // ---------------------------------------------------------------- A 層：報告內文
  function bodyHTML(body) {
    return (body || []).map(b => { const k = Object.keys(b)[0], v = b[k];
      if (k === 'p') return '<p>' + rich(v) + '</p>';
      if (k === 'h') return '<h4>' + esc(v) + '</h4>';
      if (k === 'note') return '<div class="note"><p>' + rich(v) + '</p></div>';
      if (k === 'ul') return '<ul>' + v.map(t => '<li>' + rich(t) + '</li>').join('') + '</ul>';
      if (k === 'kv') return '<div class="tblwrap"><table class="tbl"><tbody>' + v.map(r => '<tr><td style="width:28%"><b>' + esc(r[0]) + '</b></td><td>' + rich(r[1]) + '</td></tr>').join('') + '</tbody></table></div>';
      if (k === 'tbl') { const num = c => /^[\s+\-−–~～約]*\$?\d[\d,.\s%～~$BMKx×倍億萬件年天+\-−–]*$/.test(String(c)) && String(c).length < 22, cls = (c, i) => i && num(c) ? ' class="n"' : String(c).length > 40 ? ' class="w"' : '';   // 純數字的格子靠右不換行；長文字的格子給較寬的欄並自動換行 return '<div class="tblwrap"><table class="tbl">' + (v.cap ? '<caption>' + esc(v.cap) + '</caption>' : '') + '<thead><tr>' + v.head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
        v.rows.map(r => '<tr>' + r.map((c, i) => '<td' + cls(c, i) + '>' + rich(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'; }
      if (k === 'bars') return barsFig(v);
      return ''; }).join('');
  }

  // ---------------------------------------------------------------- 主畫面
  let SEQ = 0;
  function lockHTML(code, name) {
    const back = location.pathname.split('/').pop() || 'index.html';
    try { sessionStorage.setItem('bn-deep-next', JSON.stringify({ code, at: Date.now(), page: back })); } catch (e) { }
    return '<div class="dp-lock">' + LOCK + '<h3>公司深度分析僅開放會員瀏覽</h3><p>' + esc(name || code) + ' 的專屬 AI Agent 每小時巡檢新聞、申報、財報與專利，並把結果整合進這份深度分析。登入後即可閱讀。</p>' +
      '<ul><li>價值買進區間與價值賣出區間（可逆向驗算）</li><li>零持股、部分持股、重倉三類投資人的做法</li><li>過去表現 → 市場定位與商業模式 → 未來展望與專案進度</li><li>每小時更新的事件整合</li></ul>' +
      '<p><a class="btn primary" href="login.html?next=' + encodeURIComponent(/^[a-z]+\.html$/.test(back) ? back : 'member.html') + '">會員登入</a></p><p class="small" style="margin:0">會員資格採邀請制，方案見 <a href="plans.html">會員方案</a>。</p></div>';
  }
  async function open(host, o) {
    css(); const code = String(o.code || '').toUpperCase(), my = ++SEQ, sess = sessNow();
    host.classList.add('dp-reader');
    if (!sess) { host.innerHTML = lockHTML(code, o.name); return; }
    guard(); host.innerHTML = '<p class="msg info">' + esc(o.name || code) + ' 的深度分析載入中…</p>';
    if (BN.liveq) BN.liveq.want([/^\d/.test(code) ? 'TW' : 'US']);
    const [D, F, TSY, IDX, ST, EV] = await Promise.all([getJ('data/company/' + encodeURIComponent(code) + '.json', { cache: 'no-store' }), getJ('data/fund/' + encodeURIComponent(code) + '.json'), getJ('data/treasury.json'),
      branchJ(RAW_A, 'agents', 'index.json'), branchJ(RAW_L, 'agents-live', 'status.json'), getJ(RAW_L + 'ev/' + encodeURIComponent(code) + '.json', { cache: 'no-store' })]);
    if (my !== SEQ) return;
    if (!D) { host.innerHTML = '<div class="panel"><p class="msg err" style="margin:0">' + esc(code) + ' 不在本站的公司資料範圍內（目前涵蓋美股 S&P 500、那斯達克 100、費城半導體成分股與台股上市、上櫃公司），所以還沒有專屬 Agent。</p></div>'; return; }
    const name = (F && F.name) || o.name || D.name || code, mk = D.market === 'TW' ? 'TW' : 'US', cur = D.cur || (mk === 'TW' ? 'TWD' : 'USD');
    const ent = IDX && IDX.co && IDX.co[code]; let REP = null, repErr = '';
    if (ent && ent[0] === 'A') { try { const env = await branchJ(RAW_A, 'agents', 'deep/' + encodeURIComponent(code) + '.enc.json'); if (!env || !env.ek || !env.ek.member) throw new Error('讀不到報告檔'); REP = await openEnv(env, sess); if (!REP || REP.code !== code) throw new Error('報告內容不符'); } catch (e) { REP = null; repErr = String(e && e.message || e); } }
    if (my !== SEQ) return;
    const Peers = REP ? [] : (await Promise.all((D.peers || []).slice(0, 5).map(c => getJ('data/company/' + encodeURIComponent(c) + '.json')))).filter(Boolean);
    if (my !== SEQ) return;
    const ctx = { host, code, name, mk, cur, D, F, TSY, IDX, ST, EV, REP, repErr, Peers, sess, ent, o };
    host._dp = ctx; draw(ctx);
    if (BN.liveq && !host._dpSub) { host._dpSub = true; BN.liveq.on(() => { const c = host._dp; if (c && host.isConnected && host.offsetParent !== null && !(BN.play && BN.play.busy && [...host.querySelectorAll('.fig')].some(f => BN.play.busy(f)))) { const pn = priceNow(c.code, c.mk, c.F, c.D); if (pn && c.lastP && Math.abs(pn.p / c.lastP - 1) > 0.002) draw(c); } }); }
  }
  function draw(c) {
    const { host, code, name, mk, cur, D, F, TSY, ST, EV, REP, Peers, sess } = c, m = D.m || {}, pn = priceNow(code, mk, F, D), P = pn ? pn.p : null; c.lastP = P;
    const R = { dd5: (D.p5y || []).length > 6 ? maxDD(D.p5y.map(x => x[1])) : null };
    let Z = null, zi = null, LQ = null, q = null, valNote = '';
    if (REP && REP.val) { q = bands(REP.val, TSY); if (q) Z = { buyLo: q.p5, buyHi: q.p25, sellLo: q.p75, sellHi: q.p95 }; }
    else if (!REP) { const L = lenses(F, D); if (L) { const qC = bands(L.C, TSY), qO = bands(L.O, TSY); if (qC && qO) { LQ = { L, qC, qO }; Z = { buyLo: qC.p5, buyHi: qC.p25, sellLo: Math.max(qO.p75, qC.p25 * 1.0001), sellHi: Math.max(qO.p95, qC.p25 * 1.0002) }; } } }
    if (Z && P > 0) zi = zoneOf(P, Z);
    const adv = REP ? REP.advice : Z ? adviceQ(Z, R) : null;
    // --- 狀態列 ---
    const stOK = ST && ST.at && (Date.now() / 1000 - ST.at) < 3 * 3600, nEv = ((EV && EV.ev) || []).filter(e => Date.now() / 1000 - e[0] < 7 * 86400).length, pos = c.IDX && c.IDX.queue ? c.IDX.queue.indexOf(code) : -1;
    let h = watermark(sess) + '<div class="dp-top"><span><span class="dp-dot' + (stOK ? '' : ST ? ' warn' : ' off') + '"></span><b>' + esc(name) + ' 專屬 AI Agent</b>：每小時巡檢新聞、申報、財報、專利</span>' +
      '<span>上次巡檢 <b>' + (ST && ST.at ? tpe(ST.at) : '尚未開始') + '</b>（台北）</span><span>近 7 天新事件 <b>' + nEv + '</b> 則</span>' +
      '<span class="dp-tier">' + (REP ? 'AI 深度研究 第 ' + REP.ver + ' 版｜' + esc(String(REP.generated).slice(0, 10)) : '量化體檢' + (pos >= 0 ? '｜AI 深度研究排第 ' + (pos + 1) + ' 順位' : '｜AI 深度研究排程中')) + '</span></div>';
    if (c.repErr) h += '<p class="msg err">AI 深度研究報告暫時讀不到（' + esc(c.repErr) + '），先顯示量化體檢；重新整理可再試一次。</p>';
    // --- 結論 ---
    const verdict = REP ? REP.verdict : Z && zi != null ? name + ' 目前股價 ' + fp(P) + ' ' + cur + '，落在量化估值的「' + ZN[zi] + '」：' + ['連保守假設算出的下緣都跌破，市場正在反映獲利會明顯衰退。', '用保守假設算仍低於合理價。', '沒有明顯折價，也沒有明顯溢價。', '用樂觀假設算也偏貴。', '已高於樂觀假設算出的上緣。'][zi] : name + ' 近四季沒有正的每股盈餘（或查無 EPS），本益比法不適用，以下只提供體檢與風險試算。';
    h += '<div class="panel dp-verdict"><p class="small" style="margin:0">' + (REP ? 'Agent 結論' : '量化結論（自動產生，尚未經 AI 逐項研究）') + '</p><p class="big">' + rich(verdict) + '</p>';
    if (Z && P > 0) {
      const up = Z.buyHi / P - 1, near = x => Math.abs(x) < 0.005 ? '不到 1%' : sg(x, 0);   // 剛好在交界時不要顯示「+0%」
      h += '<div class="dp-kpis"><div><span>目前股價（' + esc(pn.tag) + '）</span><b>' + fp(P) + ' ' + esc(cur) + '</b></div><div><span>價值買進區間</span><b>' + fp(Z.buyLo) + '～' + fp(Z.buyHi) + '</b></div><div><span>價值賣出區間</span><b>' + fp(Z.sellLo) + '～' + fp(Z.sellHi) + '</b></div>' +
        '<div><span>' + (zi <= 1 ? '離合理區下緣' : zi === 2 ? '離價值買進區間上緣' : '高於價值賣出區間下緣') + '</span><b>' + near(zi <= 2 ? up : P / Z.sellLo - 1) + '</b></div></div>' + zoneFig(Z, P, zi, cur);
    } else if (Z) h += '<p class="small">讀不到最新股價，暫時無法標示目前落在哪一段。</p>';
    h += '</div>';
    // --- 假設（可逆向驗算）---
    if (Z) {
      const row = (t, a, b) => '<tr><td>' + t + '</td><td class="n">' + a + '</td>' + (b == null ? '' : '<td class="n">' + b + '</td>') + '</tr>', V = REP ? REP.val : null;
      const ap = v => encodeURIComponent(btoa(JSON.stringify({ eps: +(+v.eps).toFixed(4), gLo: v.gLo, gHi: v.gHi, nLo: v.nLo, nHi: v.nHi, peLo: +(+v.peLo).toFixed(2), peHi: +(+v.peHi).toFixed(2), erp: v.erp == null ? 4 : v.erp })));
      const lnk = (v, t) => '<a href="valuation.html#code=' + encodeURIComponent(code) + '&v=an&ap=' + ap(v) + '" data-dp-ap="' + ap(v) + '">' + t + '</a>';
      h += '<div class="dp-sec" id="dp-val"><h3>價值區間怎麼算的（可逆向驗算）</h3><p>公式和「個股目標價試算」相同：合理價＝EPS ×（1＋成長率）<sup>年數</sup> × 出場本益比 ÷（1＋折現率）<sup>年數</sup>；折現率＝最接近年數的美國公債殖利率＋股市風險溢價。成長率與出場本益比各取 11 點、年數每年一點，全部情境排序後取百分位。</p>';
      if (V) { h += '<div class="tblwrap"><table class="tbl"><thead><tr><th>假設</th><th class="n">數值</th></tr></thead><tbody>' + row('每股盈餘（EPS）', fp(V.eps) + ' ' + esc(cur)) + row('盈餘成長率（每年）', V.gLo + '%～' + V.gHi + '%') + row('成長期間', V.nLo + '～' + V.nHi + ' 年') + row('出場本益比', V.peLo + '～' + V.peHi + ' 倍') + row('折現率（中位年數 ' + q.nM + ' 年）', (q.rM.r * 100).toFixed(2) + '%（' + q.rM.code + ' 殖利率 ' + q.rM.y + '%＋風險溢價 ' + (V.erp == null ? 4 : V.erp) + '%）') +
          row('價值買進區間＝第 5～25 百分位', fp(q.p5) + '～' + fp(q.p25)) + row('合理價中位數', fp(q.p50)) + row('價值賣出區間＝第 75～95 百分位', fp(q.p75) + '～' + fp(q.p95)) + (P > 0 ? row('目前股價隱含的每年成長率', sg(impliedG(P, q))) : '') + '</tbody></table></div>' +
          '<ul>' + (V.why || []).map(t => '<li>' + rich(t) + '</li>').join('') + '</ul><p class="small">' + lnk(V, '在試算器套用這組假設，自己驗算') + '（' + q.n.toLocaleString() + ' 種情境；殖利率資料日 ' + esc(TSY.asof || '') + '，區間會隨殖利率與 EPS 更新而變動）。</p>'; }
      else { const { L, qC, qO } = LQ; h += '<div class="tblwrap"><table class="tbl"><thead><tr><th>假設</th><th class="n">保守</th><th class="n">樂觀（公開試算器的自動參數）</th></tr></thead><tbody>' + row('每股盈餘（EPS）', fp(L.C.eps) + (L.norm ? '（淨利率打回近年中位數）' : ''), fp(L.O.eps)) + row('盈餘成長率（每年）', L.C.gLo.toFixed(1) + '%～' + L.C.gHi.toFixed(1) + '%', L.O.gLo + '%～' + L.O.gHi + '%') + row('成長期間', L.C.nLo + '～' + L.C.nHi + ' 年', L.O.nLo + '～' + L.O.nHi + ' 年') +
          row('出場本益比', fp(L.C.peLo) + '～' + fp(L.C.peHi) + ' 倍', L.O.peLo + '～' + L.O.peHi + ' 倍') + row('第 5／25／50／75／95 百分位', [qC.p5, qC.p25, qC.p50, qC.p75, qC.p95].map(fp).join('／'), [qO.p5, qO.p25, qO.p50, qO.p75, qO.p95].map(fp).join('／')) + (P > 0 ? row('目前股價隱含的每年成長率', sg(impliedG(P, qC)), sg(impliedG(P, qO))) : '') + '</tbody></table></div>' +
          '<p><b>價值買進區間＝保守假設的第 5～25 百分位（' + fp(qC.p5) + '～' + fp(qC.p25) + '）；價值賣出區間＝樂觀假設的第 75～95 百分位（' + fp(Z.sellLo) + '～' + fp(Z.sellHi) + '）。</b>意思是：保守算也便宜才算便宜，樂觀算也貴才算貴；兩者之間都算合理區。</p>' +
          '<p class="small">驗算：' + lnk(L.C, '在試算器套用保守假設') + '、' + lnk(L.O, '套用樂觀假設') + '。保守假設的規則：成長率取樂觀的一半；出場本益比上限 25 倍、下限 15 倍（原本更低就用原本的）；' + (L.norm ? '近四季淨利率 ' + pc(L.norm.nmT) + ' 高於近年中位數 ' + pc(L.norm.nmM) + '，EPS 依比例打回中位數。' : '近四季淨利率沒有高於近年中位數，EPS 不調整。') + '這是規則自動產生的初估，沒有考慮這家公司的個別狀況；輪到 AI 深度研究後會換成逐項寫明理由的假設。</p>'; }
      h += '</div>';
    } else if (REP && REP.val_none) h += '<div class="dp-sec" id="dp-val"><h3>為什麼沒有價值區間</h3><p>' + rich(REP.val_none) + '</p></div>';
    // --- 三類投資人 ---
    if (adv) h += '<div class="dp-sec" id="dp-adv"><h3>三類投資人的做法</h3>' + adviceHTML(adv, zi, R, Z) + '</div>';
    // --- 內文 ---
    if (REP) {
      const toc = [['dp-val', '價值區間'], ['dp-adv', '三類投資人']].concat(REP.blocks.map(b => ['dp-b-' + b.id, b.h]), [['dp-pj', '專案進度'], ['dp-watch', '追蹤指標'], ['dp-ev', '最新事件整合'], ['dp-src', '來源與限制']]);
      h = h.replace('<div class="panel dp-verdict">', '<nav class="dp-toc" aria-label="報告章節">' + toc.map(t => '<a href="#' + t[0] + '" data-dp-go="' + t[0] + '">' + esc(t[1]) + '</a>').join('') + '</nav><div class="panel dp-verdict">');
      REP.blocks.forEach(b => { h += '<div class="dp-sec" id="dp-b-' + esc(b.id) + '"><h3>' + esc(b.h) + '</h3>' + bodyHTML(b.body) + '</div>'; });
      h += '<div class="dp-sec" id="dp-pj"><h3>各專案與目標的進度</h3><div class="tblwrap"><table class="tbl"><thead><tr><th>專案／目標</th><th>公司的說法</th><th>目前進度</th><th>證據</th><th>下一個檢查點</th></tr></thead><tbody>' + REP.projects.map(p => '<tr><td><b>' + esc(p.name) + '</b></td><td>' + rich(p.goal) + '</td><td>' + rich(p.status) + '</td><td>' + rich(p.evidence) + '</td><td>' + rich(p.next) + '</td></tr>').join('') + '</tbody></table></div></div>';
      h += '<div class="dp-sec" id="dp-watch"><h3>Agent 每小時在盯什麼</h3><div class="tblwrap"><table class="tbl"><thead><tr><th>追蹤指標</th><th>為什麼重要</th><th>出現什麼就要改變看法</th></tr></thead><tbody>' + REP.watch.map(w => '<tr><td><b>' + esc(w.k) + '</b></td><td>' + rich(w.why) + '</td><td>' + rich(w.trigger) + '</td></tr>').join('') + '</tbody></table></div></div>';
    } else {
      const ck = checks(D, F, P, Peers, LQ);
      h += '<div class="dp-sec" id="dp-chk"><h3>量化體檢：十個問題</h3><p class="small">綠＝正面、黃＝留意、紅＝警訊、灰＝中性；每一項都由本站的財報與股價資料即時算出（資料日 ' + esc(String(D.updated || '').slice(0, 10)) + '）。</p><div class="dp-chk">' +
        ck.map(x => '<div><h4><i class="dp-li ' + x.lv + '"></i>' + esc(x.h) + '</h4><p>' + esc(x.t) + '</p><p class="nums">' + esc(x.nums) + '</p></div>').join('') + '</div></div>';
      h += '<div class="note"><p><b>這家公司的 AI 深度研究還在排程中。</b>專屬 Agent 已經在每小時巡檢它的新聞、申報與公告（見下方）；輪到它時，Agent 會讀財報原文與法說資料，寫出「過去表現 → 市場定位與商業模式 → 未來展望與各專案進度」的完整報告，並把上面的規則式假設換成逐項寫明理由的假設。順序依市值與最近是否有重大事件決定。</p></div>';
    }
    h += '<div class="dp-sec" id="dp-ev"><h3>' + (REP ? '最新事件整合' : '最新事件（每小時巡檢）') + '</h3>' + (REP ? '<p class="small">有標「偏多／中性／偏空」的是 Agent 已經讀過、並寫下對這份報告影響的事件；其餘是巡檢剛抓到、還沒整合的。</p>' : '') + eventsHTML(EV, REP && REP.log) + '</div>';
    // --- 來源與限制 ---
    h += '<div class="dp-sec" id="dp-src"><h3>來源與限制</h3>';
    if (REP) h += '<ul>' + REP.sources.map(s => '<li><a href="' + esc(s.u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.t) + '</a></li>').join('') + '</ul><h4>這份報告的限制</h4><ul>' + REP.limits.map(t => '<li>' + rich(t) + '</li>').join('') + '</ul>';
    else h += '<ul><li>財報與比率：本站公司分析資料（Yahoo Finance 財報、交易所公開資料；每週更新），算法見「個股詳細分析」的資料來源與算法。</li><li>股價：本站即時快照（盤中）或最新收盤。</li><li>殖利率：美國財政部每日公債殖利率（' + esc((TSY && TSY.asof) || '') + '）。</li></ul><h4>限制</h4><ul><li>量化體檢與價值區間是規則自動產生的，沒有讀財報原文、法說內容與產業資訊。</li><li>本益比法不適用於虧損、獲利劇烈波動與金融類公司。</li></ul>';
    h += '<p class="small">本頁是研究資料，不是投資建議，也不保證獲利；所有數字來自公開資料並可逆向驗算。內容僅供會員線上閱讀，不提供下載、列印與轉載。</p></div>';
    const y = host.contains(document.activeElement) ? null : window.scrollY;
    host.innerHTML = '<div class="dp">' + h + '</div>';
    if (BN.play) BN.play.scan(host);
    host.querySelectorAll('[data-dp-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); const el = document.getElementById(a.dataset.dpGo); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
    host.querySelectorAll('[data-dp-ap]').forEach(a => a.addEventListener('click', e => { if (typeof c.o.onApply === 'function') { e.preventDefault(); try { c.o.onApply(JSON.parse(atob(decodeURIComponent(a.dataset.dpAp)))); } catch (err) { } } }));
    if (y != null && Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
  }

  // 會員專區的搜尋框：輸入代號或名稱 → 回傳代號（找不到回 null）
  let LISTP = null;
  function universe() { return LISTP || (LISTP = getJ('data/tw/index.json').then(j => (j && j.list) || []).catch(() => [])); }
  async function resolve(text) {
    const t = String(text || '').trim(); if (!t) return null;
    let c = t.toUpperCase().replace(/\.TWO?$/, ''); if (/^[A-Z]+\.[A-Z]$/.test(c)) c = c.replace('.', '-');
    const L = await universe(), hit = L.find(x => x[0] === c) || L.find(x => x[1] === t) || L.find(x => String(x[1] || '').toUpperCase() === c) || (t.length >= 2 ? L.find(x => String(x[1] || '').indexOf(t) >= 0) : null);
    if (hit) return { code: hit[0], name: hit[1] || '' };
    return /^[0-9A-Z][0-9A-Z.-]{0,9}$/.test(c) ? { code: c, name: '' } : null;
  }
  function ctaHTML() { return '<a class="dp-cta" href="#" id="dpBtn" role="button">' + LOCK + '<span>公司深度分析</span><small>會員專屬</small></a>'; }
  BN.deep = { open, css, ctaHTML, resolve, universe, isMember: () => !!sessNow(), _engine: { bands, impliedG, zoneOf, lenses, maxDD } };
})();
