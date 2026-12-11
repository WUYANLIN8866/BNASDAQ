/* BNASDAQ｜公司深度分析（會員專屬；2026-11-30 站主：「為每一家有資料的美股台股公司建立一個專屬 AI Agent」「公司深度分析僅開放會員瀏覽」「不可下載」）
   入口：個股頁（valuation.html）標題右邊的「公司深度分析」按鈕；會員專區（member.html）標題右邊的「深度報告搜尋」。兩邊都呼叫 BN.deep.open(容器, {code, name})。
   版面（2026-11-30 19:54 站主：「報告請大量減少文字，多使用圖表及流程說明；文不如表、表不如圖、圖不如影」）：
     一句話結論＋四個數字＋區間帶 → 每一章先放一句重點與圖（橫條、直條、組成、流程、時間軸、重點數字），
     長段文字與長表格一律收進「展開」。2026-11-30 21:02 站主再指示「不要影片 圖片 圖表 說明 就好」：動態導覽（自動播放的短片）預設關閉（TOUR＝false）。報告格式見 scripts/agents/FORMAT.md，由 scripts/agents/deep_lib.py 的 validate() 把關。
   兩層內容：
     A＝AI 深度研究：每家公司的專屬 Agent 寫的報告。全文加密後放在 agents 分支的 deep/<代號>.enc.json
        （一次性 AES-256-GCM 金鑰，再用會員規則公鑰 RSA-OAEP 包裝；私鑰以會員主金鑰加密在 data/rules-key.json，所以只有登入的會員解得開；公開 repo 裡只有密文）。
     範圍（2026-12-11 站主修正：「深度報告的篩選條件是市值一兆台幣以上」）：市值換成新台幣 ≥ 一兆的公司才分析——台股看 data/company 的 cap_bn（十億新台幣）；
        美股（含存託憑證）＝cap_bn（十億美元）× data/tw/latest.json 的美元兌台幣匯率；和排程（scripts/agents/research_queue.py 的 eligible、gate.py）同一個算法。沒到門檻的公司只顯示說明，不顯示 A 也不顯示 Q。
     Q＝量化體檢：達門檻但還沒輪到 AI 深度研究的公司，用本站公開資料（data/fund、data/company、data/treasury.json）在瀏覽器即時計算，登入後才顯示。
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
      '.dp-bar svg{width:100%;height:auto;display:block}@media (max-width:640px){.dp-bar{overflow-x:auto;-webkit-overflow-scrolling:touch}.dp-bar svg{min-width:600px}.dp-bar.nw svg{min-width:0}.dp-bar.nw{overflow-x:visible}}' +   // 手機：區間圖縮到看不清楚，改成可以左右滑

      '.dp-key{font:600 16.5px/1.65 var(--sans);margin:0 0 12px;padding:9px 14px;border-left:4px solid var(--gold);background:var(--band-2);color:var(--ink);max-width:none}.dp-more{margin:8px 0 14px;border:1px solid var(--line);background:var(--paper)}.dp-more>summary{padding:9px 14px;font-size:14px;font-weight:400;line-height:1.6;color:var(--ink-2)}.dp-more>summary:hover,.dp-more>summary b{color:var(--ink)}.dp-more>div{padding:4px 16px 12px;border-top:1px dashed var(--line)}.dp .dp-more>div p,.dp .dp-more>div li{font-size:14.5px;line-height:1.8}.dp-tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(158px,1fr));gap:10px;margin:10px 0 14px}.dp-tiles>div{border:1px solid var(--line);border-left:4px solid var(--gold);padding:10px 12px;background:var(--paper)}.dp-tiles>div.p{border-left-color:var(--good)}.dp-tiles>div.m{border-left-color:var(--bad)}.dp-tiles span{display:block;font-size:12.5px;color:var(--ink-2)}.dp-tiles b{display:block;font-size:21px;line-height:1.35;font-variant-numeric:tabular-nums;color:var(--ink);overflow-wrap:anywhere}.dp-tiles>div.p b{color:var(--good)}.dp-tiles>div.m b{color:var(--bad)}.dp-tiles small{display:block;font-size:12px;color:var(--ink-2)}.dp-pj{list-style:none;margin:6px 0 0;padding:0;display:block}.dp .dp-sec .dp-pj>li{border-bottom:1px solid var(--line-2);margin:0;font-size:15px;line-height:1.6}.dp-pj summary{justify-content:flex-start;gap:10px;align-items:center;padding:10px 4px;font-weight:400}.dp-pj summary b{flex:1;min-width:0;font-weight:600}.dp-pj .tag{font-size:12.5px;border:1px solid var(--line);border-radius:999px;padding:1px 10px;color:var(--ink-2);white-space:nowrap}.dp-pj details>div{padding:0 4px 12px 25px}.dp .dp-sec .dp-pj details>div p{font-size:14px;line-height:1.75;margin:0 0 6px}.dp-pj .nums{color:var(--ink-2);font-variant-numeric:tabular-nums}.dp-tour{border-color:var(--gold);margin:14px 0 10px}.dp-g2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 16px;align-items:start}.dp-g2>.fig:last-child:nth-child(odd){grid-column:1/-1}@media (max-width:1099px){.dp-g2{display:block}}.dp-verdict .dp-more{margin-bottom:0}.dp-ev small{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}.dp-ev li.op small{white-space:normal}' +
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
  // ---------------------------------------------------------------- 圖形庫（2026-11-30 19:54 站主：報告大量減少文字，文不如表、表不如圖、圖不如影）
  // 每一種圖回傳 G＝{W, H, n, ms, svg(f), label(f), aria}：svg(null)＝完成圖（不含外層 <svg>），svg(f)＝動態走勢的第 f 格。
  const TOUR = false;   // 動態導覽（把整份報告的圖串成自動播放的短片）預設關閉：2026-11-30 21:02 站主「不要影片 圖片 圖表 說明 就好」。程式保留，網址加 ?tour=1（例：valuation.html?tour=1#code=NVDA&v=dp）可以打開來看。
  let NAR = false;   // 窄螢幕（手機直式）：圖改用直式版面與較窄的畫布，不必左右滑；draw() 每次重畫時依容器寬度設定
  const E3 = t => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
  const cw = ch => ch.charCodeAt(0) > 0x2e7f ? 1 : 0.56;   // 以一個中文字的寬度為 1
  const tw = s => { let w = 0; for (const ch of String(s)) w += cw(ch); return w; };
  function wrap(s, max, lines) {   // 依估計寬度斷行（中英混排）；超過 lines 行就截斷加「…」
    const out = []; let cur = '', w = 0;   // 數字、金額、英文單字不從中間斷開（例：$165.05、Vera）
    for (const tk of String(s).match(/[A-Za-z0-9$.,%+\-−～~/:]+|[\s\S]/gu) || []) { const c = tw(tk); if (w + c > max && cur) { out.push(cur.replace(/\s+$/, '')); cur = ''; w = 0; if (tk === ' ') continue; } cur += tk; w += c; }
    if (cur) out.push(cur);
    if (lines && out.length > lines) { out.length = lines; out[lines - 1] = out[lines - 1].replace(/.$/, '…'); }
    return out;
  }
  function wrapB(s, max, lines) {   // 斷行後把各行調成差不多長（避免最後一行只剩一兩個字）
    const a = wrap(s, max, lines); if (a.length < 2) return a; const b = wrap(s, Math.min(max, tw(s) / a.length + 1.05), lines); return b.length === a.length ? b : a;
  }
  const fv = v => v == null || !isFinite(v) ? '—' : (v < 0 ? '−' : '') + (Math.abs(v) >= 1000 ? Math.round(Math.abs(v)).toLocaleString('en-US') : String(+Math.abs(v).toFixed(2)));
  const T = (x, y, s, sz, o) => '<text x="' + (+x).toFixed(1) + '" y="' + (+y).toFixed(1) + '" font-size="' + sz + '"' + (o && o.a ? ' text-anchor="' + o.a + '"' : '') + (o && o.w ? ' font-weight="' + o.w + '"' : '') + ' style="fill:' + ((o && o.f) || 'var(--ink)') + '">' + esc(s) + '</text>';
  const TL = (x, y, lines, sz, o) => lines.map((l, i) => T(x, y + i * sz * 1.32, l, sz, o)).join('');
  const PAL = ['var(--gold)', 'var(--pc-1)', 'var(--good)', 'var(--warn)', 'var(--bad)', 'var(--muted)'];
  const stage = (f, SG) => f == null ? null : { k: Math.floor(f / SG), t: E3((f % SG + 1) / SG) };

  function gBars(b, W0) {   // 橫條圖：{title, unit, items:[[名稱, 數值], …]}（可以有負值）；窄螢幕時名稱放在橫條上方
    const it = b.items || [], up = NAR && !W0, W = W0 || (up ? 430 : 760), bh = up ? 48 : 30, u = b.unit || '', L = up ? 6 : Math.min(270, Math.max(90, Math.max(...it.map(r => tw(r[0]))) * 13.6 + 18)), Rr = up ? 92 : 104, H = 8 + it.length * bh, SG = 8;
    const mn = Math.min(0, ...it.map(r => r[1])), mx = Math.max(0, ...it.map(r => r[1])), pl = mn < 0 ? 60 : 0, x = v => L + pl + (W - L - Rr - pl) * (v - mn) / ((mx - mn) || 1), by = up ? 21 : 5, bht = up ? 18 : bh - 10, ty = up ? 35 : bh / 2 + 4.5;
    const svg = f => { const fr = stage(f, SG); let s = mn < 0 ? '<line x1="' + x(0).toFixed(1) + '" x2="' + x(0).toFixed(1) + '" y1="2" y2="' + (H - 2) + '" stroke="var(--line)"/>' : '';
      it.forEach((r, i) => { const y = 4 + i * bh, g = fr && i === fr.k ? fr.t : 1; s += up ? T(L, y + 15, wrap(r[0], (W - 12) / 13.2, 1)[0], 13, { f: 'var(--ink-2)' }) : T(L - 8, y + ty, r[0], 13, { a: 'end', f: 'var(--ink-2)' }); if (fr && i > fr.k) return;
        const x0 = x(0), x1 = x0 + (x(r[1]) - x0) * g; s += '<rect x="' + Math.min(x0, x1).toFixed(1) + '" y="' + (y + by) + '" width="' + Math.max(1.5, Math.abs(x1 - x0)).toFixed(1) + '" height="' + bht + '" rx="2" style="fill:' + (r[1] < 0 ? 'var(--bad)' : 'var(--gold)') + '"/>';
        if (g >= 1) s += r[1] < 0 ? T(x1 - 6, y + ty, fv(r[1]) + u, 13, { a: 'end', w: 600 }) : T(x1 + 6, y + ty, fv(r[1]) + u, 13, { w: 600 }); });
      return s; };
    return { W, H, n: it.length * SG, ms: 45, svg, label: f => '逐一畫出（第 ' + (Math.floor(f / SG) + 1) + '／' + it.length + ' 項：' + it[Math.floor(f / SG)][0] + '）', aria: (b.title || '橫條圖') + '：' + it.map(r => r[0] + ' ' + fv(r[1]) + u).join('、') };
  }
  function gCols(v, W0) {   // 分組直條圖：{title, unit, series:[數列名稱…], items:[[標籤, 數值1, 數值2…], …]}
    const it = v.items || [], ns = Math.max(1, ...it.map(r => r.length - 1)), ser = v.series || [], W = W0 || (NAR ? 430 : 760), H = 300, L = 14, R = 14, top = 46, bot = 46, u = v.unit || '', SG = 8;
    const all = [].concat(...it.map(r => r.slice(1))), mn = Math.min(0, ...all), mx = Math.max(0, ...all), y = val => top + (H - top - bot) * (1 - (val - mn) / ((mx - mn) || 1)), gw = (W - L - R) / it.length, bw = Math.min(70, gw * 0.8 / ns);
    const svg = f => { const fr = stage(f, SG); let s = '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="var(--line)"/>' + (u ? T(W - R, 19, '單位：' + u, 12.5, { a: 'end', f: 'var(--ink-2)' }) : '');
      let lx = L + 2; ser.forEach((n, j) => { s += '<rect x="' + lx.toFixed(1) + '" y="8" width="13" height="13" rx="2" style="fill:' + PAL[j % PAL.length] + '"/>' + T(lx + 19, 19.5, n, 13, { f: 'var(--ink-2)' }); lx += 19 + tw(n) * 13.6 + 22; });
      it.forEach((r, i) => { const cx = L + gw * (i + 0.5); s += TL(cx, H - bot + 18, wrap(r[0], Math.max(4, gw / 13.4), 2), 12.5, { a: 'middle', f: 'var(--ink-2)' }); if (fr && i > fr.k) return; const g = fr && i === fr.k ? fr.t : 1;
        r.slice(1).forEach((val, j) => { const x0 = cx - bw * ns / 2 + j * bw, y0 = y(0), y1 = y0 + (y(val) - y0) * g;
          s += '<rect x="' + (x0 + 2).toFixed(1) + '" y="' + Math.min(y0, y1).toFixed(1) + '" width="' + (bw - 4).toFixed(1) + '" height="' + Math.max(1.5, Math.abs(y1 - y0)).toFixed(1) + '" rx="2" style="fill:' + PAL[j % PAL.length] + '"/>';
          if (g >= 1) s += T(x0 + bw / 2, val < 0 ? y1 + 15 : y1 - 5, fv(val), bw < 46 ? 11 : 12.5, { a: 'middle', w: 600 }); }); });
      return s; };
    return { W, H, n: it.length * SG, ms: 45, svg, label: f => '逐一畫出（第 ' + (Math.floor(f / SG) + 1) + '／' + it.length + ' 組：' + it[Math.floor(f / SG)][0] + '）', aria: (v.title || '直條圖') + '：' + it.map(r => r[0] + ' ' + r.slice(1).map((x, j) => (ser[j] ? ser[j] + ' ' : '') + fv(x) + u).join('、')).join('；') };
  }
  function gStack(v, W0) {   // 組成圖（一條 100% 橫條）：{title, unit, items:[[名稱, 數值], …]}
    const pal = v.pal || PAL, it = (v.items || []).map((r, i) => [r[0], r[1], pal[i % pal.length]]).filter(r => r[1] > 0), W = W0 || (NAR ? 430 : 760), L = 14, R = 14, tot = it.reduce((a, r) => a + r[1], 0) || 1, u = v.unit || '', per = W < 500 ? 1 : 2, H = 66 + Math.ceil(it.length / per) * 25 + 4, SG = 8, pct = r => (r[1] / tot * 100).toFixed(r[1] / tot < 0.1 ? 1 : 0) + '%';
    const svg = f => { const fr = stage(f, SG); let s = '', x = L;
      it.forEach((r, i) => { const w = (W - L - R) * r[1] / tot, g = fr ? (i < fr.k ? 1 : i === fr.k ? fr.t : 0) : 1;
        if (g > 0) { s += '<rect x="' + x.toFixed(1) + '" y="10" width="' + Math.max(1, w * g - 1.5).toFixed(1) + '" height="38" style="fill:' + r[2] + '"/>'; if (g >= 1 && w > 48) s += T(x + w / 2, 34, pct(r), 14, { a: 'middle', w: 700, f: 'var(--paper)' }); }
        x += w; const lx = L + (i % per) * (W - L - R) / per, ly = 66 + Math.floor(i / per) * 25;
        s += '<rect x="' + lx.toFixed(1) + '" y="' + (ly - 1) + '" width="13" height="13" rx="2" style="fill:' + r[2] + '"/>' + T(lx + 19, ly + 10.5, r[0] + '　' + fv(r[1]) + u + '（' + pct(r) + '）', 13, { f: 'var(--ink-2)' }); });
      return s; };
    return { W, H, n: it.length * SG, ms: 45, svg, label: f => '逐段畫出（第 ' + (Math.floor(f / SG) + 1) + '／' + it.length + ' 段：' + it[Math.floor(f / SG)][0] + '）', aria: (v.title || '組成圖') + '：' + it.map(r => r[0] + ' ' + fv(r[1]) + u + '（' + pct(r) + '）').join('、') };
  }
  function gFlow(v) {   // 流程圖：{title, steps:[[名稱, 說明], …], loop:true＝最後一步回到第一步}；超過 4 步排成兩列（第二列由右往左）
    const st = v.steps || [], n = st.length, per = NAR ? Math.min(2, n) : n <= 4 ? n : Math.ceil(n / 2), rows = Math.ceil(n / per), W = NAR ? 430 : 820, gap = NAR ? 28 : 34, bw = (W - 8 - gap * (per - 1)) / per, bh = 96, rg = 36, H = rows * bh + (rows - 1) * rg + 12 + (v.loop ? 44 : 6), SG = 8;
    const pos = i => { const r = Math.floor(i / per), c = i % per, cc = r % 2 ? per - 1 - c : c; return { x: 4 + cc * (bw + gap), y: 12 + r * (bh + rg), r }; };
    const box = (i, op) => { const p = pos(i), s = st[i], t1 = wrapB(s[0], (bw - 22) / 14.8, 2), t2 = s[1] ? wrapB(s[1], (bw - 20) / 12.8, 2) : [], th = t1.length * 19 + (t2.length ? 4 + t2.length * 16.5 : 0), ty = p.y + (bh - th) / 2 + 15;
      return '<g opacity="' + op.toFixed(2) + '"><rect x="' + p.x.toFixed(1) + '" y="' + p.y + '" width="' + bw.toFixed(1) + '" height="' + bh + '" rx="4" style="fill:var(--paper);stroke:var(--gold)" stroke-width="1.6"/>' +
        '<circle cx="' + (p.x + 17).toFixed(1) + '" cy="' + p.y + '" r="11" style="fill:var(--gold)"/>' + T(p.x + 17, p.y + 4.5, i + 1, 12.5, { a: 'middle', w: 700, f: 'var(--paper)' }) +
        TL(p.x + bw / 2, ty, t1, 14.5, { a: 'middle', w: 700 }) + TL(p.x + bw / 2, ty + t1.length * 19 + 3, t2, 12.5, { a: 'middle', f: 'var(--ink-2)' }) + '</g>'; };
    const head = (xe, ye, ang) => '<polygon points="' + [[xe, ye], [xe - 8 * Math.cos(ang - 0.5), ye - 8 * Math.sin(ang - 0.5)], [xe - 8 * Math.cos(ang + 0.5), ye - 8 * Math.sin(ang + 0.5)]].map(p => p[0].toFixed(1) + ',' + p[1].toFixed(1)).join(' ') + '" style="fill:var(--ink-2)"/>';
    const arrow = (i, t) => { const a = pos(i), b = pos(i + 1); let x1, y1, x2, y2;
      if (a.r === b.r) { const d = b.x > a.x ? 1 : -1; x1 = d > 0 ? a.x + bw + 4 : a.x - 4; x2 = d > 0 ? b.x - 5 : b.x + bw + 5; y1 = y2 = a.y + bh / 2; } else { x1 = x2 = a.x + bw / 2; y1 = a.y + bh + 4; y2 = b.y - 5; }
      const xe = x1 + (x2 - x1) * t, ye = y1 + (y2 - y1) * t;
      return '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + xe.toFixed(1) + '" y2="' + ye.toFixed(1) + '" stroke="var(--ink-2)" stroke-width="2"/>' + head(xe, ye, Math.atan2(y2 - y1, x2 - x1)); };
    const loop = op => { const a = pos(n - 1), b = pos(0), yb = H - 14, xa = a.x + bw / 2, xb = b.x + bw / 2 + (a.r === b.r ? 0 : -bw / 4);
      if (a.r !== b.r && Math.abs(a.x - b.x) > 1) return '<g opacity="' + op.toFixed(2) + '">' + T(W / 2, H - 10, '↺ 最後一步回到第 1 步，循環進行', 13, { a: 'middle', w: 600, f: 'var(--ink-2)' }) + '</g>';
      const d = a.r === b.r ? 'M' + xa.toFixed(1) + ' ' + (a.y + bh + 3) + ' V' + yb + ' H' + xb.toFixed(1) + ' V' + (b.y + bh + 9) : 'M' + (a.x + bw / 4).toFixed(1) + ' ' + (a.y - 4) + ' V' + (b.y + bh + 9), ex = a.r === b.r ? xb : a.x + bw / 4;
      return '<g opacity="' + op.toFixed(2) + '"><path d="' + d + '" fill="none" stroke="var(--ink-2)" stroke-width="2" stroke-dasharray="6 4"/>' + head(ex, b.y + bh + 5, -Math.PI / 2) + (a.r === b.r ? T((xa + xb) / 2, yb - 7, '循環', 12.5, { a: 'middle', w: 600, f: 'var(--ink-2)' }) : T(ex + 10, (a.y + b.y + bh) / 2 + 4, '循環', 12.5, { w: 600, f: 'var(--ink-2)' })) + '</g>'; };
    const N = n + (v.loop ? 1 : 0);
    const svg = f => { const fr = stage(f, SG); let s = '';
      for (let i = 0; i < n; i++) { if (fr && i > fr.k) break; const cur = fr && i === fr.k; if (i > 0) s += arrow(i - 1, cur ? Math.min(1, fr.t * 2) : 1); s += box(i, cur ? (i === 0 ? fr.t : Math.max(0, fr.t * 2 - 1)) : 1); }
      if (v.loop && (!fr || fr.k >= n)) s += loop(fr ? fr.t : 1);
      return s; };
    return { W, H, n: N * SG, ms: 60, svg, label: f => { const k = Math.floor(f / SG); return k >= n ? '最後一步回到第 1 步' : '第 ' + (k + 1) + '／' + n + ' 步：' + st[k][0]; }, aria: (v.title || '流程圖') + '：' + st.map((s, i) => (i + 1) + '. ' + s[0] + (s[1] ? '（' + s[1] + '）' : '')).join(' → ') + (v.loop ? ' → 回到第 1 步' : '') };
  }
  function gTime(v) {   // 時間軸：{title, items:[[日期, 事件, '+'｜'0'｜'-'], …]}（3～8 項，上下交錯）
    const it = v.items || [], n = it.length, W = 820, H = 232, L = 78, R = 78, my = 120, SG = 8, xs = i => n === 1 ? W / 2 : L + (W - L - R) * i / (n - 1), cpl = Math.max(5, Math.min(11, (W - L - R) / Math.max(1, n - 1) * 1.86 / 13)), col = { '+': 'var(--good)', '-': 'var(--bad)' };
    if (NAR) { const VW = 430, rh = 56, lx = 98, y0 = 26;
      const vsvg = f => { const fr = stage(f, SG), ye = fr ? y0 + rh * (Math.max(0, fr.k - 1) + (fr.k ? fr.t : 0)) : y0 + rh * (n - 1); let s = '<line x1="' + lx + '" x2="' + lx + '" y1="' + y0 + '" y2="' + ye.toFixed(1) + '" stroke="var(--ink-2)" stroke-width="2"/>';
        it.forEach((r, i) => { if (fr && i > fr.k) return; const op = fr && i === fr.k ? fr.t : 1, y = y0 + i * rh, c = col[r[2]] || 'var(--muted)', tc = col[r[2]] || 'var(--ink-2)', lines = wrapB(r[1], (VW - lx - 22) / 13.4, 2);
          s += '<g opacity="' + op.toFixed(2) + '"><circle cx="' + lx + '" cy="' + y + '" r="6.5" style="fill:' + c + ';stroke:var(--paper)" stroke-width="2"/>' + T(lx - 14, y + 4.5, r[0], 12.5, { a: 'end', w: 700, f: tc }) + TL(lx + 16, y + (lines.length > 1 ? -4 : 4.5), lines, 13) + '</g>'; });
        return s; };
      return { W: VW, H: y0 + rh * (n - 1) + 34, n: n * SG, ms: 60, svg: vsvg, label: f => { const k = Math.floor(f / SG); return it[k][0] + '：' + it[k][1]; }, aria: (v.title || '時間軸') + '：' + it.map(r => r[0] + ' ' + r[1]).join('；') }; }
    const svg = f => { const fr = stage(f, SG), xe = fr ? xs(Math.max(0, fr.k - 1)) + (xs(fr.k) - xs(Math.max(0, fr.k - 1))) * fr.t : xs(n - 1);
      let s = '<line x1="' + xs(0).toFixed(1) + '" x2="' + xe.toFixed(1) + '" y1="' + my + '" y2="' + my + '" stroke="var(--ink-2)" stroke-width="2"/>';
      it.forEach((r, i) => { if (fr && i > fr.k) return; const op = fr && i === fr.k ? fr.t : 1, x = xs(i), c = col[r[2]] || 'var(--muted)', tc = col[r[2]] || 'var(--ink-2)', lines = wrapB(r[1], cpl, 3), up = i % 2 === 0;
        s += '<g opacity="' + op.toFixed(2) + '"><line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (up ? my - 14 : my + 14) + '" y2="' + my + '" stroke="' + c + '" stroke-width="1.5"/><circle cx="' + x.toFixed(1) + '" cy="' + my + '" r="6.5" style="fill:' + c + ';stroke:var(--paper)" stroke-width="2"/>';
        if (up) { const y0 = my - 22 - (lines.length - 1) * 16.5; s += T(x, y0 - 18, r[0], 12.5, { a: 'middle', w: 700, f: tc }) + TL(x, y0, lines, 12.5, { a: 'middle' }); }
        else s += T(x, my + 31, r[0], 12.5, { a: 'middle', w: 700, f: tc }) + TL(x, my + 49, lines, 12.5, { a: 'middle' });
        s += '</g>'; });
      return s; };
    return { W, H, n: n * SG, ms: 60, svg, label: f => { const k = Math.floor(f / SG); return it[k][0] + '：' + it[k][1]; }, aria: (v.title || '時間軸') + '：' + it.map(r => r[0] + ' ' + r[1]).join('；') };
  }
  function gTiles(v) {   // 重點數字（動態導覽用的 SVG 版；頁面上用 tilesHTML）
    const it = v.items || [], n = it.length, per = NAR ? (n <= 3 ? 1 : 2) : n <= 3 ? Math.max(1, n) : n === 4 ? 2 : 3, rows = Math.ceil(n / per), W = NAR ? 430 : 820, gap = NAR ? 10 : 14, wd = (W - gap * (per - 1)) / per, th = NAR ? 108 : rows === 1 ? 168 : 130, H = rows * (th + gap) - gap, SG = 9, big = NAR ? (per === 1 ? 34 : 24) : rows === 1 ? 42 : 34, col = { '+': 'var(--good)', '-': 'var(--bad)' };
    const cnt = (s, t) => { const m = /^([^\d]*?)(\d[\d,]*\.?\d*)([\s\S]*)$/.exec(String(s)); if (!m || t >= 1) return String(s); const d = (m[2].split('.')[1] || '').length, x = parseFloat(m[2].replace(/,/g, '')) * t; return m[1] + (m[2].indexOf(',') >= 0 ? Math.round(x).toLocaleString('en-US') : x.toFixed(d)) + m[3]; };
    const svg = f => { const fr = stage(f, SG); let s = '';
      it.forEach((r, i) => { if (fr && i > fr.k) return; const t = fr && i === fr.k ? fr.t : 1, x = (i % per) * (wd + gap), y = Math.floor(i / per) * (th + gap), val = String(r[1]), sz = Math.max(14, Math.min(big, (wd - 40) / Math.max(1, tw(val)) / 1.02));
        s += '<g opacity="' + Math.min(1, t * 2).toFixed(2) + '"><rect x="' + x.toFixed(1) + '" y="' + y + '" width="' + wd.toFixed(1) + '" height="' + th + '" style="fill:var(--paper);stroke:var(--line)"/><rect x="' + x.toFixed(1) + '" y="' + y + '" width="5" height="' + th + '" style="fill:' + (col[r[3]] || 'var(--gold)') + '"/>' +
          T(x + 20, y + 32, wrap(r[0], (wd - 36) / 15.4, 1)[0], 15, { f: 'var(--ink-2)' }) + T(x + 20, y + th * 0.5 + sz * 0.36 + 6, cnt(val, t), sz.toFixed(1), { w: 700, f: col[r[3]] || 'var(--ink)' }) + (r[2] ? T(x + 20, y + th - 20, wrap(r[2], (wd - 36) / 14, 1)[0], 13.5, { f: 'var(--ink-2)' }) : '') + '</g>'; });
      return s; };
    return { W, H, n: n * SG, ms: 55, svg, label: f => it[Math.floor(f / SG)][0], aria: it.map(r => r[0] + ' ' + r[1]).join('、') };
  }
  const WHO = [['zero', '零持股・觀望中', '完全沒有持股，有意願投資', '零持股'], ['part', '部分持股', '已持有，占總資產不到 30%', '部分持股 <30%'], ['heavy', '重倉持股', '已大量持有，占總資產超過 50%', '重倉 >50%']];
  const zRange = (Z, i) => !Z ? '' : i === 0 ? '低於 ' + fp(Z.buyLo) : i === 1 ? fp(Z.buyLo) + '～' + fp(Z.buyHi) : i === 2 ? fp(Z.buyHi) + '～' + fp(Z.sellLo) : i === 3 ? fp(Z.sellLo) + '～' + fp(Z.sellHi) : '高於 ' + fp(Z.sellHi);
  function gMatrix(act, zi, Z) {   // 行動矩陣：三類投資人 × 五個價值區間；金框＝目前股價所在的區間
    const W = 820, L = 132, cwd = (W - L) / 5, hh = 54, rh = 60, H = hh + rh * 3 + 26, SG = 6, zc = ['rgba(31,122,58,.34)', 'rgba(31,122,58,.16)', 'rgba(183,121,31,.18)', 'rgba(179,38,30,.16)', 'rgba(179,38,30,.34)'];
    const lab = f => { const k = Math.floor(f / SG); return k < 5 ? '由低到高列出五個區間（' + ZN[k] + '）' : zi != null ? '目前股價落在「' + ZN[zi] + '」' : '五個區間的做法'; }, aria = '三類投資人在五個價值區間的做法：' + WHO.map(w => w[1] + '：' + ZN.map((z, i) => z + ' ' + ((act[w[0]] || [])[i] || '—')).join('、')).join('；');
    if (NAR) { const VW = 430, VL = 106, cw3 = (VW - VL) / 3, vh = 46, vr = 60;
      const vsvg = f => { const k = f == null ? 5 : Math.floor(f / SG), t = f == null ? 1 : E3((f % SG + 1) / SG); let s = '';
        WHO.forEach((w, c) => { const x = VL + c * cw3; s += T(x + cw3 / 2, 19, w[3].split(' ')[0], 13.5, { a: 'middle', w: 700 }) + T(x + cw3 / 2, 36, c === 0 ? '觀望中' : c === 1 ? '占總資產 <30%' : '占總資產 >50%', 10.5, { a: 'middle', f: 'var(--ink-2)' }); });
        for (let i = 0; i < 5 && i <= k; i++) { const y = vh + i * vr;
          s += '<g opacity="' + (i === k ? t : 1).toFixed(2) + '"><rect x="2" y="' + (y + 2) + '" width="' + (VL - 4) + '" height="' + (vr - 4) + '" style="fill:' + zc[i] + '"/>' + T(VL / 2, y + 26, ZN[i], 13, { a: 'middle', w: 700 }) + T(VL / 2, y + 43, zRange(Z, i), 10.5, { a: 'middle', f: 'var(--ink-2)' });
          WHO.forEach((w, c) => { const x = VL + c * cw3, lines = wrapB((act[w[0]] || [])[i] || '—', (cw3 - 10) / 13.2, 2); s += '<rect x="' + (x + 2).toFixed(1) + '" y="' + (y + 2) + '" width="' + (cw3 - 4).toFixed(1) + '" height="' + (vr - 4) + '" style="fill:var(--paper);stroke:var(--line)"/>' + TL(x + cw3 / 2, y + (lines.length > 1 ? 27 : 36), lines, 13, { a: 'middle', w: zi === i ? 700 : 400 }); });
          s += '</g>'; }
        if (zi != null && k >= 5) s += '<rect x="1.5" y="' + (vh + zi * vr + 1) + '" width="' + (VW - 3) + '" height="' + (vr - 2) + '" fill="none" stroke="var(--gold)" stroke-width="3.5" opacity="' + t.toFixed(2) + '"/>';
        return s; };
      return { W: VW, H: vh + vr * 5 + 4, n: 6 * SG, ms: 60, svg: vsvg, label: lab, aria }; }
    const svg = f => { const k = f == null ? 5 : Math.floor(f / SG), t = f == null ? 1 : E3((f % SG + 1) / SG); let s = '';
      WHO.forEach((w, r) => { const y = hh + r * rh; s += T(6, y + 27, w[3].split(' ')[0], 14.5, { w: 700 }) + T(6, y + 45, r === 0 ? '觀望、有意願' : r === 1 ? '占總資產 <30%' : '占總資產 >50%', 11.5, { f: 'var(--ink-2)' }); });
      for (let i = 0; i < 5 && i <= k; i++) { const op = i === k ? t : 1, x = L + i * cwd, on = zi === i;
        s += '<g opacity="' + op.toFixed(2) + '"><rect x="' + (x + 2).toFixed(1) + '" y="2" width="' + (cwd - 4).toFixed(1) + '" height="' + (hh - 6) + '" style="fill:' + zc[i] + '"/>' + T(x + cwd / 2, 22, ZN[i], 13.5, { a: 'middle', w: 700 }) + T(x + cwd / 2, 39, zRange(Z, i), 11.5, { a: 'middle', f: 'var(--ink-2)' });
        WHO.forEach((w, r) => { const y = hh + r * rh, lines = wrapB((act[w[0]] || [])[i] || '—', (cwd - 14) / 13.8, 2);
          s += '<rect x="' + (x + 2).toFixed(1) + '" y="' + (y + 2) + '" width="' + (cwd - 4).toFixed(1) + '" height="' + (rh - 4) + '" style="fill:var(--paper);stroke:var(--line)"/>' + TL(x + cwd / 2, y + (lines.length > 1 ? 26 : 35), lines, 13.5, { a: 'middle', w: on ? 700 : 400 }); });
        s += '</g>'; }
      if (zi != null && k >= 5) { const x = L + zi * cwd; s += '<g opacity="' + t.toFixed(2) + '"><rect x="' + (x + 1).toFixed(1) + '" y="1" width="' + (cwd - 2).toFixed(1) + '" height="' + (hh + rh * 3) + '" fill="none" stroke="var(--gold)" stroke-width="3.5"/>' + T(Math.max(L + 70, Math.min(W - 70, x + cwd / 2)), H - 7, '▲ 目前股價在這一欄', 12.5, { a: 'middle', w: 700 }) + '</g>'; }
      return s; };
    return { W, H, n: 6 * SG, ms: 60, svg, label: f => { const k = Math.floor(f / SG); return k < 5 ? '由低到高列出五個區間（' + ZN[k] + '）' : zi != null ? '目前股價落在「' + ZN[zi] + '」' : '五個區間的做法'; },
      aria: '三類投資人在五個價值區間的做法：' + WHO.map(w => w[1] + '：' + ZN.map((z, i) => z + ' ' + ((act[w[0]] || [])[i] || '—')).join('、')).join('；') };
  }
  function gZone(Z, P, zi, cur) {   // 把區間帶包成 G（動態導覽用）
    const ZS = 6, MS = 14, fr = f => f < 5 * ZS ? { z: Math.floor(f / ZS), t: 1 - Math.pow(1 - (f % ZS + 1) / ZS, 3), m: null } : { z: 4, t: 1, m: Math.min(1, 1 - Math.pow(1 - (f - 5 * ZS + 1) / MS, 3)) }, inner = s => s.replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '');
    return { W: 820, H: 132, n: 5 * ZS + MS, ms: 70, svg: f => inner(zoneSvg(Z, P, zi, cur, f == null ? null : fr(f))), label: () => '', aria: '' };
  }
  function gJoin(a, b, gap) {   // 上下兩張圖接成一幕：先畫 a、再畫 b
    const W = Math.max(a.W, b.W), kb = W / b.W, ka = W / a.W, H = a.H * ka + (gap || 22) + b.H * kb;
    return { W, H, n: a.n + b.n, ms: a.ms, label: f => f < a.n ? a.label(f) : b.label(f - a.n), aria: (a.aria || '') + ' ' + (b.aria || ''),
      svg: f => '<g transform="scale(' + ka.toFixed(4) + ')">' + a.svg(f == null || f >= a.n ? null : f) + '</g>' + (f != null && f < a.n ? '' : '<g transform="translate(0,' + (a.H * ka + (gap || 22)).toFixed(1) + ') scale(' + kb.toFixed(4) + ')">' + b.svg(f == null ? null : f - a.n) + '</g>') };
  }
  const figSvg = (G, f, extra) => '<svg' + (extra || '') + ' viewBox="0 0 ' + G.W + ' ' + G.H + '">' + G.svg(f) + '</svg>';
  function figHTML(G, title, note, cls) {
    const pk = BN.play && G.n >= 2 ? BN.play.reg({ n: G.n, ms: G.ms, frame: f => figSvg(G, f), label: G.label }) : '';
    return '<div class="fig dp-bar' + (G.W <= 500 ? ' nw' : '') + (cls ? ' ' + cls : '') + '">' + (title ? '<p class="ftitle">' + esc(title) + '</p>' : '') + figSvg(G, null, pk + ' role="img" aria-label="' + esc(G.aria || title || '') + '"') + (note ? '<p class="fnote">' + rich(note) + '</p>' : '') + '</div>';
  }
  const barsFig = b => figHTML(gBars(b), b.title, b.note);
  const tilesHTML = v => '<div class="dp-tiles">' + (v.items || []).map(r => '<div' + (r[3] === '+' ? ' class="p"' : r[3] === '-' ? ' class="m"' : '') + '><span>' + esc(r[0]) + '</span><b>' + esc(r[1]) + '</b>' + (r[2] ? '<small>' + esc(r[2]) + '</small>' : '') + '</div>').join('') + '</div>';
  function lightsG(ck) { const cn = lv => ck.filter(x => x.lv === lv).length; return gStack({ unit: ' 項', pal: ['var(--good)', 'var(--warn)', 'var(--bad)', 'var(--muted)'], items: [['正面', cn('g')], ['留意', cn('w')], ['警訊', cn('b')], ['中性', ck.length - cn('g') - cn('w') - cn('b')]] }); }
  const FIGK = { bars: gBars, cols: gCols, stack: gStack, flow: gFlow, time: gTime, tiles: gTiles };
  const more = (sum, html, cls) => '<details class="dp-more' + (cls ? ' ' + cls : '') + '"><summary><span>' + sum + '</span></summary><div>' + html + '</div></details>';
  // 動態導覽：把整份報告的圖串成一支短片（每一幕＝一句重點＋一張會動的圖）；海報＝第一幕的完成圖
  function tourFig(name, scenes) {
    const sc = scenes.filter(s => s && s.G && s.G.n >= 1); if (!sc.length || !BN.play) return '';
    const N = NAR, W = N ? 430 : 820, H = N ? 620 : 470, PX = N ? 12 : 22, FY = N ? 126 : 98, HOLD = 30, tot = sc.reduce((a, s) => a + s.G.n + HOLD, 0), AW = W - PX * 2, AH = H - FY - 30;
    const at = f => { let i = 0; while (i < sc.length - 1 && f >= sc[i].G.n + HOLD) { f -= sc[i].G.n + HOLD; i++; } return { i, f }; };
    const frame = (f, extra) => { const p = f == null ? { i: 0, f: null } : at(f), s = sc[p.i], G = s.G, inf = p.f == null || p.f >= G.n ? null : p.f, k = Math.min(AW / G.W, AH / G.H, 1.25), w = G.W * k, h = G.H * k, cap = wrapB(s.cap, N ? 21.5 : 39, N ? 3 : 2);
      let o = '<svg' + (extra || '') + ' viewBox="0 0 ' + W + ' ' + H + '"><rect width="' + W + '" height="' + H + '" style="fill:var(--band-2)"/>' + T(PX, 26, name + ' 動態導覽', 12.5, { f: 'var(--ink-2)' }) + T(W - PX, 26, (p.i + 1) + '／' + sc.length, 12.5, { a: 'end', f: 'var(--ink-2)' }) +
        TL(PX, N ? 52 : cap.length > 1 ? 54 : 64, cap, N ? 17.5 : 19.5, { w: 700 }) + '<g transform="translate(' + ((W - w) / 2).toFixed(1) + ',' + (FY + Math.min((AH - h) / 2, 40)).toFixed(1) + ') scale(' + k.toFixed(4) + ')">' + G.svg(inf) + '</g>';
      sc.forEach((x, i) => { const bw = (W - PX * 2 - 6 * (sc.length - 1)) / sc.length; o += '<rect x="' + (PX + i * (bw + 6)).toFixed(1) + '" y="' + (H - 14) + '" width="' + bw.toFixed(1) + '" height="4" rx="2" style="fill:' + (f != null && i <= p.i ? 'var(--gold)' : 'var(--line)') + '"/>'; });
      return o + '</svg>'; };
    const pk = BN.play.reg({ n: tot, ms: 55, txt: '▶ 播放動態導覽', frame: f => frame(f), label: f => { const p = at(f); return '第 ' + (p.i + 1) + '／' + sc.length + ' 幕：' + sc[p.i].cap; } });
    return '<div class="fig dp-bar dp-tour' + (N ? ' nw' : '') + '"><p class="ftitle">動態導覽：' + sc.length + ' 幕看完這份報告（約 ' + Math.round(tot * 55 / 1000) + ' 秒）</p>' + frame(null, pk + ' role="img" aria-label="' + esc(name + ' 動態導覽：' + sc.map(s => s.cap).join('；')) + '"') + '</div>';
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
    return { act: ACTQ,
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
  const ACTQ = { zero: ['先查證再分批', '分 3～4 批建立', '小額或等待', '觀望等回檔', '不追價'], part: ['理由還在才加碼', '可加碼到上限', '續抱', '分批調節', '降回目標比重'], heavy: ['不加碼先降風險', '續抱不加碼', '開始分散', '分批降到 30%', '優先大幅降低'] };
  function adviceHTML(adv, zi, R, Z) {
    const act = adv && adv.act, dd = R.dd5;
    let h = act && Z ? figHTML(gMatrix(act, zi, Z), '三類投資人 × 五個價值區間：各自怎麼做', '金色框＝目前股價所在的區間；每一類的完整說明在下方展開。') : '';
    if (dd != null) h += figHTML(gBars({ unit: '%', items: [['零持股：先買到總資產 10%', dd * 10], ['部分持股：占總資產 30%', dd * 30], ['重倉持股：占總資產 50%', dd * 50]] }), '風險試算：這檔重演近 5 年最大跌幅（−' + Math.round(-dd * 100) + '%）時，總資產少多少');
    h += WHO.map(([k, t, w]) => { const a = (adv && adv[k]) || [];
      return more('<b>' + t + '</b>（' + w + '）' + (zi == null ? '的做法' : '：目前「' + ZN[zi] + '」的完整做法'), zi == null ? '<p>' + rich(a[2] || '') + '</p>' : '<p><span class="dp-zone dp-z' + zi + '">' + ZN[zi] + '</span></p><p>' + rich(a[zi] || '') + '</p>' + a.map((x, i) => i === zi ? '' : '<p><b>' + ZN[i] + (Z ? '（' + zRange(Z, i) + '）' : '') + '</b>：' + rich(x) + '</p>').join(''), 'dp-who'); }).join('');
    return h + '<p class="small">以上是依「股價落在哪個價值區間」寫的通用做法，沒有考慮你的收入、負債、稅務與其他持股，不是針對個人的投資建議；本站不是持牌投資顧問。比重數字（30%、50%）沿用本頁對三類持股者的定義。</p>';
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
    const li = r => '<li><time>' + esc(r.d) + '</time><span class="ty">' + esc(r.ty) + '</span><div>' + (r.im ? '<span class="im ' + (r.im === '+' ? 'p' : r.im === '-' ? 'm' : '') + '">' + (r.im === '+' ? '偏多' : r.im === '-' ? '偏空' : '中性') + '</span>' : '') +
      (r.u && /^https:\/\//.test(r.u) ? '<a href="' + esc(r.u) + '" target="_blank" rel="noopener noreferrer">' + esc(r.ti) + '</a>' : esc(r.ti)) + (r.note ? '<small>' + rich(r.note) + '</small>' : r.src ? '<small>' + esc(r.src) + '</small>' : '') + '</div></li>';
    return '<ul class="dp-ev">' + rows.slice(0, 8).map(li).join('') + '</ul>' + (rows.length > 8 ? more('其餘 ' + (Math.min(rows.length, 40) - 8) + ' 則事件', '<ul class="dp-ev">' + rows.slice(8, 40).map(li).join('') + '</ul>') : '');
  }

  // ---------------------------------------------------------------- A 層：報告內文
  // 圖表優先：圖（橫條、直條、組成、流程、時間軸、重點數字）與短表直接顯示；長段文字、長表格收進「展開」裡。
  const numCell = c => /^[\s+\-−–~～約]*\$?\d[\d,.\s%～~$BMKx×倍億萬件年天+\-−–]*$/.test(String(c)) && String(c).length < 22;
  function tblHTML(v) { const cls = (c, i) => i && numCell(c) ? ' class="n"' : String(c).length > 40 ? ' class="w"' : '';   // 純數字的格子靠右不換行；長文字的格子給較寬的欄並自動換行
    return '<div class="tblwrap"><table class="tbl">' + (v.cap ? '<caption>' + esc(v.cap) + '</caption>' : '') + '<thead><tr>' + v.head.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' + v.rows.map(r => '<tr>' + r.map((c, i) => '<td' + cls(c, i) + '>' + rich(c) + '</td>').join('') + '</tr>').join('') + '</tbody></table></div>'; }
  const shortTbl = v => v.rows.length <= 10 && v.rows.every(r => r.every(c => String(c).length <= 26));
  function bodyHTML(body) {
    const out = []; let buf = [], n = 0, ph = null, bt = null, grp = [];   // grp＝連續的橫條／直條／組成圖：寬螢幕並排成兩欄，頁面不會被拉得太長
    const half = (k, v) => k !== 'bars' || Math.max(...v.items.map(r => tw(r[0]))) <= 10 ? 560 : 0;   // 並排時用較窄的畫布，字才不會縮得太小（名稱很長的橫條圖維持原寬）
    const gflush = () => { if (grp.length) out.push(grp.length > 1 ? '<div class="dp-g2">' + grp.map(([k, v], i) => figHTML(FIGK[k](v, grp.length % 2 && i === grp.length - 1 ? 0 : half(k, v)), v.title, v.note)).join('') + '</div>' : figHTML(FIGK[grp[0][0]](grp[0][1]), grp[0][1].title, grp[0][1].note)); grp = []; };
    const flush = () => { gflush(); if (buf.length) out.push(more(bt ? '<b>' + esc(bt) + '</b>' : '展開文字說明（約 ' + n + ' 字）', buf.join(''))); buf = []; n = 0; bt = null; };
    const show = html => { flush(); if (ph) { out.push('<h4>' + esc(ph) + '</h4>'); ph = null; } out.push(html); };
    (body || []).forEach(b => { const k = Object.keys(b)[0], v = b[k];
      if (k === 'h') { flush(); if (ph) out.push('<h4>' + esc(ph) + '</h4>'); ph = v; return; }
      if (k === 'bars' || k === 'cols' || k === 'stack') { if (buf.length || ph) show(''); grp.push([k, v]); return; }
      if (FIGK[k]) return show(k === 'tiles' ? tilesHTML(v) : figHTML(FIGK[k](v), v.title, v.note));
      if (k === 'note' && v.length <= 90) return show('<div class="note"><p>' + rich(v) + '</p></div>');
      if (k === 'p' && v.length <= 70) return show('<p>' + rich(v) + '</p>');   // 一兩句話的短段落照常顯示
      if (k === 'kv' && v.length <= 8 && v.every(r => String(r[1]).length <= 16)) return show(tilesHTML({ items: v }));
      if (k === 'tbl' && shortTbl(v) && !v.fold) return show(tblHTML(v));   // fold:true＝這張表已經畫成圖了，明細預設收起
      if (!buf.length) { if (ph) { bt = ph; ph = null; } else if (k === 'tbl' && v.cap) bt = v.cap; }
      n += k === 'p' || k === 'note' ? v.length : JSON.stringify(v).length;
      buf.push(k === 'p' ? '<p>' + rich(v) + '</p>' : k === 'note' ? '<div class="note"><p>' + rich(v) + '</p></div>' : k === 'ul' ? '<ul>' + v.map(t => '<li>' + rich(t) + '</li>').join('') + '</ul>' :
        k === 'kv' ? '<div class="tblwrap"><table class="tbl"><tbody>' + v.map(r => '<tr><td style="width:28%"><b>' + esc(r[0]) + '</b></td><td>' + rich(r[1]) + '</td></tr>').join('') + '</tbody></table></div>' : k === 'tbl' ? tblHTML(v) : ''); });
    flush(); if (ph) out.push('<h4>' + esc(ph) + '</h4>');
    return out.join('');
  }

  // ---------------------------------------------------------------- 主畫面
  let SEQ = 0;
  function lockHTML(code, name) {
    const back = location.pathname.split('/').pop() || 'index.html';
    try { sessionStorage.setItem('bn-deep-next', JSON.stringify({ code, at: Date.now(), page: back })); } catch (e) { }
    return '<div class="dp-lock">' + LOCK + '<h3>公司深度分析僅開放會員瀏覽</h3><p>' + esc(name || code) + ' 的專屬 AI Agent 每小時巡檢新聞、申報、財報與專利，並把結果整合進這份深度分析。登入後即可閱讀。</p>' +
      '<ul><li>價值買進區間與價值賣出區間（可逆向驗算）</li><li>零持股、部分持股、重倉三類投資人的做法</li><li>過去表現 → 市場定位與商業模式 → 未來展望與專案進度</li><li>每小時更新的事件整合</li><li>分析範圍：市值一兆新台幣以上的公司（美股依美元兌台幣匯率換算）</li></ul>' +
      '<p><a class="btn primary" href="login.html?next=' + encodeURIComponent(/^[a-z]+\.html$/.test(back) ? back : 'member.html') + '">會員登入</a></p><p class="small" style="margin:0">會員資格採邀請制，方案見 <a href="plans.html">會員方案</a>。</p></div>';
  }
  async function open(host, o) {
    css(); const code = String(o.code || '').toUpperCase(), my = ++SEQ, sess = sessNow();
    host.classList.add('dp-reader');
    if (!sess) { host.innerHTML = lockHTML(code, o.name); return; }
    guard(); host.innerHTML = '<p class="msg info">' + esc(o.name || code) + ' 的深度分析載入中…</p>';
    if (BN.liveq) BN.liveq.want([/^\d/.test(code) ? 'TW' : 'US']);
    const [D, F, TSY, IDX, ST, EV, LT] = await Promise.all([getJ('data/company/' + encodeURIComponent(code) + '.json', { cache: 'no-store' }), getJ('data/fund/' + encodeURIComponent(code) + '.json'), getJ('data/treasury.json'),
      branchJ(RAW_A, 'agents', 'index.json'), branchJ(RAW_L, 'agents-live', 'status.json'), getJ(RAW_L + 'ev/' + encodeURIComponent(code) + '.json', { cache: 'no-store' }), getJ('data/tw/latest.json')]);
    if (my !== SEQ) return;
    if (!D) { host.innerHTML = '<div class="panel"><p class="msg err" style="margin:0">' + esc(code) + ' 不在本站的公司資料範圍內（目前涵蓋美股 S&P 500、那斯達克 100、費城半導體成分股與台股上市、上櫃公司），所以還沒有專屬 Agent。</p></div>'; return; }
    const name = (F && F.name) || o.name || D.name || code, mk = D.market === 'TW' ? 'TW' : 'US', cur = D.cur || (mk === 'TW' ? 'TWD' : 'USD');
    // 2026-12-11 站主修正：「深度報告的篩選條件是市值一兆台幣以上」（取代 12-07 的「美股一兆美元」）。和排程（research_queue.py 的 eligible、gate.py）同一個算法：
    //   台股＝data/company 的 cap_bn（十億新台幣）；美股＝cap_bn（十億美元）× data/tw/latest.json 的美元兌台幣匯率（讀不到改用 agents 分支 index.json 的 fx）；≥ 門檻（index.json 的 min_cap.TWD，讀不到用 1000＝一兆）才分析。
    //   美股讀不到任何匯率時不擋（照常顯示），不猜匯率。
    { const T = (IDX && IDX.min_cap && +IDX.min_cap.TWD) || 1000, okR = x => x && +x.rate > 20 && +x.rate < 60, fx = okR(LT && LT.fx) ? LT.fx : okR(IDX && IDX.fx) ? IDX.fx : null;
      const cap = +D.cap_bn || 0, twd = mk === 'TW' ? cap : fx ? cap * +fx.rate : null;
      if (twd != null && !(twd >= T)) { const f = v => v >= 1000 ? (v / 1000).toFixed(2).replace(/\.?0+$/, '') + ' 兆' : Math.round(v * 10).toLocaleString('en-US') + ' 億';
        const conv = fx ? '美股以 1 美元＝' + (+fx.rate).toFixed(2) + ' 新台幣換算，約 ' + f(T / +fx.rate) + '美元以上' + (fx.date ? '（匯率 ' + esc(String(fx.date)) + '）' : '') : '';
        host.innerHTML = '<div class="panel" id="dp-cap"><p class="msg info" style="margin:0"><b>公司深度分析只做市值 ' + f(T) + '新台幣以上的公司</b>' + (conv ? '：' + conv : '') + '。' + esc(name) + '（' + esc(code) + '）' +
          (cap > 0 ? '目前市值約 ' + f(twd) + '新台幣' + (mk === 'TW' ? '' : '（約 ' + f(cap) + '美元）') + '，' : '') + '還沒到門檻，所以沒有深度分析；市值站上門檻後會自動排進製作。財報、估值與同業比較請看「個股詳細分析」。</p></div>'; return; } }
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
    const { host, code, name, mk, cur, D, F, TSY, ST, EV, REP, Peers, sess } = c, pn = priceNow(code, mk, F, D), P = pn ? pn.p : null; c.lastP = P;
    NAR = (host.clientWidth || window.innerWidth || 1280) < 640;
    const tourOn = TOUR || c.o.tour === true || /[?&]tour=1(?:&|$)/.test(location.search);
    const R = { dd5: (D.p5y || []).length > 6 ? maxDD(D.p5y.map(x => x[1])) : null };
    let Z = null, zi = null, LQ = null, q = null;
    if (REP && REP.val) { q = bands(REP.val, TSY); if (q) Z = { buyLo: q.p5, buyHi: q.p25, sellLo: q.p75, sellHi: q.p95 }; }
    else if (!REP) { const L = lenses(F, D); if (L) { const qC = bands(L.C, TSY), qO = bands(L.O, TSY); if (qC && qO) { LQ = { L, qC, qO }; Z = { buyLo: qC.p5, buyHi: qC.p25, sellLo: Math.max(qO.p75, qC.p25 * 1.0001), sellHi: Math.max(qO.p95, qC.p25 * 1.0002) }; } } }
    if (Z && P > 0) zi = zoneOf(P, Z);
    const adv = REP ? REP.advice : Z ? adviceQ(Z, R) : null, ck = REP ? null : checks(D, F, P, Peers, LQ);
    // --- 狀態列 ---
    const stOK = ST && ST.at && (Date.now() / 1000 - ST.at) < 3 * 3600, nEv = ((EV && EV.ev) || []).filter(e => Date.now() / 1000 - e[0] < 7 * 86400).length, pos = c.IDX && c.IDX.queue ? c.IDX.queue.indexOf(code) : -1;
    let h = watermark(sess) + '<div class="dp-top"><span><span class="dp-dot' + (stOK ? '' : ST ? ' warn' : ' off') + '"></span><b>' + esc(name) + ' 專屬 AI Agent</b>：每小時巡檢新聞、申報、財報、專利</span>' +
      '<span>上次巡檢 <b>' + (ST && ST.at ? tpe(ST.at) : '尚未開始') + '</b>（台北）</span><span>近 7 天新事件 <b>' + nEv + '</b> 則</span>' +
      '<span class="dp-tier">' + (REP ? 'AI 深度研究 第 ' + REP.ver + ' 版｜' + esc(String(REP.generated).slice(0, 10)) : '量化體檢' + (pos >= 0 ? '｜AI 深度研究排第 ' + (pos + 1) + ' 順位' : '｜AI 深度研究排程中')) + '</span></div>';
    if (c.repErr) h += '<p class="msg err">AI 深度研究報告暫時讀不到（' + esc(c.repErr) + '），先顯示量化體檢；重新整理可再試一次。</p>';
    // --- 結論：一句話＋四個數字＋區間帶（完整結論收在展開裡；動態導覽預設關閉）---
    const vq = Z && zi != null ? name + ' 目前股價 ' + fp(P) + ' ' + cur + '，落在量化估值的「' + ZN[zi] + '」：' + ['連保守假設算出的下緣都跌破，市場正在反映獲利會明顯衰退。', '用保守假設算仍低於合理價。', '沒有明顯折價，也沒有明顯溢價。', '用樂觀假設算也偏貴。', '已高於樂觀假設算出的上緣。'][zi] : name + ' 近四季沒有正的每股盈餘（或查無 EPS），本益比法不適用，以下只提供體檢與風險試算。';
    const head = REP ? (REP.headline || String(REP.verdict).split('。')[0] + '。') : vq;
    h += '<div class="panel dp-verdict"><p class="small" style="margin:0">' + (REP ? 'Agent 結論' : '量化結論（自動產生，尚未經 AI 逐項研究）') + '</p><p class="big">' + rich(head) + '</p>';
    if (Z && P > 0) {
      const up = Z.buyHi / P - 1, near = x => Math.abs(x) < 0.005 ? '不到 1%' : sg(x, 0);   // 剛好在交界時不要顯示「+0%」
      h += '<div class="dp-kpis"><div><span>目前股價（' + esc(pn.tag) + '）</span><b>' + fp(P) + ' ' + esc(cur) + '</b></div><div><span>價值買進區間</span><b>' + fp(Z.buyLo) + '～' + fp(Z.buyHi) + '</b></div><div><span>價值賣出區間</span><b>' + fp(Z.sellLo) + '～' + fp(Z.sellHi) + '</b></div>' +
        '<div><span>' + (zi <= 1 ? '離合理區下緣' : zi === 2 ? '離價值買進區間上緣' : '高於價值賣出區間下緣') + '</span><b>' + near(zi <= 2 ? up : P / Z.sellLo - 1) + '</b></div></div>';
    } else if (Z) h += '<p class="small">讀不到最新股價，暫時無法標示目前落在哪一段。</p>';
    const scenes = [];
    if (Z && P > 0) scenes.push({ cap: '目前股價 ' + fp(P) + ' ' + cur + '，落在「' + ZN[zi] + '」', G: gJoin(gZone(Z, P, zi, cur), gTiles({ items: [['價值買進區間', fp(Z.buyLo) + '～' + fp(Z.buyHi), '股價低於估值', '+'], ['價值賣出區間', fp(Z.sellLo) + '～' + fp(Z.sellHi), '股價高於估值', '-'], [zi <= 1 ? '離合理區下緣' : zi === 2 ? '離價值買進區間上緣' : '高於價值賣出區間下緣', Math.abs((zi <= 2 ? Z.buyHi / P : P / Z.sellLo) - 1) < 0.005 ? '不到 1%' : sg((zi <= 2 ? Z.buyHi / P : P / Z.sellLo) - 1, 0), '目前 ' + fp(P) + ' ' + cur]] })) });
    if (REP) { const flagged = REP.blocks.some(b => (b.body || []).some(x => { const k = Object.keys(x)[0]; return FIGK[k] && x[k].tour; }));   // 動態導覽選哪些圖：報告有標 tour:true 就用標的；沒有標就取每一章的第一張圖＋所有流程圖（最多 10 幕）
      REP.blocks.forEach(b => { let first = true; (b.body || []).forEach((x, i) => { const k = Object.keys(x)[0]; if (!FIGK[k] || scenes.length >= 11) return; if (flagged ? !x[k].tour : !(first || k === 'flow')) { if (!flagged) first = false; return; }
        scenes.push({ cap: (first && b.key) || x[k].title || b.key || b.h, G: FIGK[k](x[k]) }); first = false; }); }); }
    else if (ck && ck.length) { const cn = lv => ck.filter(x => x.lv === lv).length; scenes.push({ cap: '量化體檢 ' + ck.length + ' 項：' + cn('g') + ' 項正面、' + cn('w') + ' 項留意、' + cn('b') + ' 項警訊', G: lightsG(ck) }); }
    if (adv && adv.act && Z) scenes.push({ cap: '三類投資人：' + (zi != null ? '股價在「' + ZN[zi] + '」時各自怎麼做' : '五個區間各自怎麼做'), G: gMatrix(adv.act, zi, Z) });
    h += tourOn ? tourFig(name, scenes) : Z && P > 0 ? zoneFig(Z, P, zi, cur) : '';   // 預設：最上面放區間帶（圖），不放影片
    if (REP && REP.headline) h += more('完整結論', '<p>' + rich(REP.verdict) + '</p>');
    h += '</div>';
    // --- 價值區間（可逆向驗算）：區間帶＋計算流程＋重點數字；逐項假設收在展開裡 ---
    if (Z) {
      const row = (t, a, b) => '<tr><td>' + t + '</td><td class="n">' + a + '</td>' + (b == null ? '' : '<td class="n">' + b + '</td>') + '</tr>', V = REP ? REP.val : null;
      const ap = v => encodeURIComponent(btoa(JSON.stringify({ eps: +(+v.eps).toFixed(4), gLo: v.gLo, gHi: v.gHi, nLo: v.nLo, nHi: v.nHi, peLo: +(+v.peLo).toFixed(2), peHi: +(+v.peHi).toFixed(2), erp: v.erp == null ? 4 : v.erp })));
      const lnk = (v, t) => '<a href="valuation.html#code=' + encodeURIComponent(code) + '&v=an&ap=' + ap(v) + '" data-dp-ap="' + ap(v) + '">' + t + '</a>';
      const formula = '<p>公式和「個股目標價試算」相同：合理價＝EPS ×（1＋成長率）<sup>年數</sup> × 出場本益比 ÷（1＋折現率）<sup>年數</sup>；折現率＝最接近年數的美國公債殖利率＋股市風險溢價。成長率與出場本益比各取 11 點、年數每年一點，全部情境排序後取百分位。</p>';
      h += '<div class="dp-sec" id="dp-val"><h3>價值區間怎麼算的（可逆向驗算）</h3>' + (tourOn && P > 0 ? zoneFig(Z, P, zi, cur) : '');
      if (V) { const erp = V.erp == null ? 4 : V.erp;
        h += figHTML(gFlow({ steps: [['每股盈餘（EPS）', fp(V.eps) + ' ' + cur], ['成長 ' + V.nLo + '～' + V.nHi + ' 年', '每年 ' + V.gLo + '%～' + V.gHi + '%'], ['乘上出場本益比', V.peLo + '～' + V.peHi + ' 倍'], ['折現回今天', '每年 ' + (q.rM.r * 100).toFixed(2) + '%'], [q.n.toLocaleString() + ' 種情境排序', '取第 5、25、75、95 百分位']] }), '計算流程：五步算出價值區間') +
          tilesHTML({ items: [['價值買進區間', fp(q.p5) + '～' + fp(q.p25), '第 5～25 百分位', '+'], ['合理價中位數', fp(q.p50), '第 50 百分位'], ['價值賣出區間', fp(q.p75) + '～' + fp(q.p95), '第 75～95 百分位', '-']].concat(P > 0 ? [['股價隱含的每年成長', sg(impliedG(P, q)), '市場目前押的成長率']] : []) }) +
          more('逐項假設與理由（可自己驗算）', formula + '<div class="tblwrap"><table class="tbl"><thead><tr><th>假設</th><th class="n">數值</th></tr></thead><tbody>' + row('每股盈餘（EPS）', fp(V.eps) + ' ' + esc(cur)) + row('盈餘成長率（每年）', V.gLo + '%～' + V.gHi + '%') + row('成長期間', V.nLo + '～' + V.nHi + ' 年') + row('出場本益比', V.peLo + '～' + V.peHi + ' 倍') + row('折現率（中位年數 ' + q.nM + ' 年）', (q.rM.r * 100).toFixed(2) + '%（' + q.rM.code + ' 殖利率 ' + q.rM.y + '%＋風險溢價 ' + erp + '%）') +
            row('價值買進區間＝第 5～25 百分位', fp(q.p5) + '～' + fp(q.p25)) + row('合理價中位數', fp(q.p50)) + row('價值賣出區間＝第 75～95 百分位', fp(q.p75) + '～' + fp(q.p95)) + (P > 0 ? row('目前股價隱含的每年成長率', sg(impliedG(P, q))) : '') + '</tbody></table></div>' +
            '<ul>' + (V.why || []).map(t => '<li>' + rich(t) + '</li>').join('') + '</ul><p class="small">' + lnk(V, '在試算器套用這組假設，自己驗算') + '（' + q.n.toLocaleString() + ' 種情境；殖利率資料日 ' + esc(TSY.asof || '') + '，區間會隨殖利率與 EPS 更新而變動）。</p>'); }
      else { const { L, qC, qO } = LQ;
        h += tilesHTML({ items: [['價值買進區間', fp(qC.p5) + '～' + fp(qC.p25), '保守假設的第 5～25 百分位', '+'], ['價值賣出區間', fp(Z.sellLo) + '～' + fp(Z.sellHi), '樂觀假設的第 75～95 百分位', '-']].concat(P > 0 ? [['股價隱含的每年成長', sg(impliedG(P, qC)), '用保守假設反推']] : []) }) +
          '<div class="note"><p>保守算也便宜才算便宜，樂觀算也貴才算貴；兩者之間都算合理區。</p></div>' +
          more('保守與樂觀兩組假設（明細與驗算）', formula + '<div class="tblwrap"><table class="tbl"><thead><tr><th>假設</th><th class="n">保守</th><th class="n">樂觀（公開試算器的自動參數）</th></tr></thead><tbody>' + row('每股盈餘（EPS）', fp(L.C.eps) + (L.norm ? '（淨利率打回近年中位數）' : ''), fp(L.O.eps)) + row('盈餘成長率（每年）', L.C.gLo.toFixed(1) + '%～' + L.C.gHi.toFixed(1) + '%', L.O.gLo + '%～' + L.O.gHi + '%') + row('成長期間', L.C.nLo + '～' + L.C.nHi + ' 年', L.O.nLo + '～' + L.O.nHi + ' 年') +
            row('出場本益比', fp(L.C.peLo) + '～' + fp(L.C.peHi) + ' 倍', L.O.peLo + '～' + L.O.peHi + ' 倍') + row('第 5／25／50／75／95 百分位', [qC.p5, qC.p25, qC.p50, qC.p75, qC.p95].map(fp).join('／'), [qO.p5, qO.p25, qO.p50, qO.p75, qO.p95].map(fp).join('／')) + (P > 0 ? row('目前股價隱含的每年成長率', sg(impliedG(P, qC)), sg(impliedG(P, qO))) : '') + '</tbody></table></div>' +
            '<p><b>價值買進區間＝保守假設的第 5～25 百分位（' + fp(qC.p5) + '～' + fp(qC.p25) + '）；價值賣出區間＝樂觀假設的第 75～95 百分位（' + fp(Z.sellLo) + '～' + fp(Z.sellHi) + '）。</b></p>' +
            '<p class="small">驗算：' + lnk(L.C, '在試算器套用保守假設') + '、' + lnk(L.O, '套用樂觀假設') + '。保守假設的規則：成長率取樂觀的一半；出場本益比上限 25 倍、下限 15 倍（原本更低就用原本的）；' + (L.norm ? '近四季淨利率 ' + pc(L.norm.nmT) + ' 高於近年中位數 ' + pc(L.norm.nmM) + '，EPS 依比例打回中位數。' : '近四季淨利率沒有高於近年中位數，EPS 不調整。') + '這是規則自動產生的初估，沒有考慮這家公司的個別狀況；輪到 AI 深度研究後會換成逐項寫明理由的假設。</p>'); }
      h += '</div>';
    } else if (REP && REP.val_none) h += '<div class="dp-sec" id="dp-val"><h3>為什麼沒有價值區間</h3><p>' + rich(REP.val_none) + '</p></div>';
    // --- 三類投資人：行動矩陣＋風險試算；完整做法收在展開裡 ---
    if (adv) h += '<div class="dp-sec" id="dp-adv"><h3>三類投資人的做法</h3>' + adviceHTML(adv, zi, R, Z) + '</div>';
    // --- 內文 ---
    const acc = (cls, sum, body) => '<li><details><summary><i class="dp-li ' + cls + '"></i>' + sum + '</summary><div>' + body + '</div></details></li>';
    if (REP) {
      const toc = [['dp-val', '價值區間'], ['dp-adv', '三類投資人']].concat(REP.blocks.map(b => ['dp-b-' + b.id, b.h]), [['dp-pj', '專案進度'], ['dp-watch', '追蹤指標'], ['dp-ev', '最新事件整合'], ['dp-src', '來源與限制']]);
      h = h.replace('<div class="panel dp-verdict">', '<nav class="dp-toc" aria-label="報告章節">' + toc.map(t => '<a href="#' + t[0] + '" data-dp-go="' + t[0] + '">' + esc(String(t[1]).split(/[：:]/)[0]) + '</a>').join('') + '</nav><div class="panel dp-verdict">');
      REP.blocks.forEach(b => { h += '<div class="dp-sec" id="dp-b-' + esc(b.id) + '"><h3>' + esc(b.h) + '</h3>' + (b.key ? '<p class="dp-key">' + rich(b.key) + '</p>' : '') + bodyHTML(b.body) + '</div>'; });
      const LV = { g: 'g', a: 'w', r: 'b' }, pc2 = k => REP.projects.filter(p => p.lv === k).length;
      h += '<div class="dp-sec" id="dp-pj"><h3>各專案與目標的進度</h3>' + (REP.projects.some(p => LV[p.lv]) ? tilesHTML({ items: [['順利', pc2('g') + ' 項', '綠燈', '+'], ['留意', pc2('a') + ' 項', '黃燈'], ['受阻', pc2('r') + ' 項', '紅燈', '-']] }) : '') +
        '<ul class="dp-pj">' + REP.projects.map(p => acc(LV[p.lv] || '', '<b>' + esc(p.name) + '</b>' + (p.tag ? '<span class="tag">' + esc(p.tag) + '</span>' : ''), '<p><b>公司的說法：</b>' + rich(p.goal) + '</p><p><b>目前進度：</b>' + rich(p.status) + '</p><p><b>證據：</b>' + rich(p.evidence) + '</p><p><b>下一個檢查點：</b>' + rich(p.next) + '</p>')).join('') + '</ul></div>';
      h += '<div class="dp-sec" id="dp-watch"><h3>Agent 每小時在盯什麼（' + REP.watch.length + ' 項）</h3><ul class="dp-pj">' + REP.watch.map(w => acc('', '<b>' + esc(w.k) + '</b>', '<p><b>為什麼重要：</b>' + rich(w.why) + '</p><p><b>出現什麼就要改變看法：</b>' + rich(w.trigger) + '</p>')).join('') + '</ul></div>';
    } else {
      h += '<div class="dp-sec" id="dp-chk"><h3>量化體檢：十個問題</h3>' + (ck.length ? figHTML(lightsG(ck), '十項體檢的燈號', '綠＝正面、黃＝留意、紅＝警訊、灰＝中性；每一項都由本站的財報與股價資料即時算出（資料日 ' + esc(String(D.updated || '').slice(0, 10)) + '），點開看數字。') : '') +
        '<ul class="dp-pj dp-chk">' + ck.map(x => acc(x.lv, '<b>' + esc(x.h) + '</b>', '<p>' + esc(x.t) + '</p><p class="nums">' + esc(x.nums) + '</p>')).join('') + '</ul></div>';
      h += '<div class="note"><p><b>AI 深度研究排程中' + (pos >= 0 ? '（第 ' + (pos + 1) + ' 順位）' : '') + '。</b>輪到時，Agent 會讀財報原文與法說資料，補上商業模式流程圖、事件時間軸與逐項寫明理由的假設。</p></div>';
    }
    h += '<div class="dp-sec" id="dp-ev"><h3>' + (REP ? '最新事件整合' : '最新事件（每小時巡檢）') + '</h3>' + (REP ? '<p class="small">標「偏多／中性／偏空」＝Agent 已讀過並寫下影響；其餘是巡檢剛抓到、還沒整合的。點一下事件可展開說明。</p>' : '') + eventsHTML(EV, REP && REP.log) + '</div>';
    // --- 來源與限制（收在展開裡）---
    h += '<div class="dp-sec" id="dp-src"><h3>來源與限制</h3>';
    if (REP) h += more('來源（' + REP.sources.length + ' 筆）', '<ul>' + REP.sources.map(s => '<li><a href="' + esc(s.u) + '" target="_blank" rel="noopener noreferrer">' + esc(s.t) + '</a></li>').join('') + '</ul>') + more('這份報告的限制（' + REP.limits.length + ' 條）', '<ul>' + REP.limits.map(t => '<li>' + rich(t) + '</li>').join('') + '</ul>');
    else h += more('資料來源與限制', '<ul><li>財報與比率：本站公司分析資料（Yahoo Finance 財報、交易所公開資料；每週更新），算法見「個股詳細分析」的資料來源與算法。</li><li>股價：本站即時快照（盤中）或最新收盤。</li><li>殖利率：美國財政部每日公債殖利率（' + esc((TSY && TSY.asof) || '') + '）。</li></ul><h4>限制</h4><ul><li>量化體檢與價值區間是規則自動產生的，沒有讀財報原文、法說內容與產業資訊。</li><li>本益比法不適用於虧損、獲利劇烈波動與金融類公司。</li></ul>');
    h += '<p class="small">本頁是研究資料，不是投資建議，也不保證獲利；所有數字來自公開資料並可逆向驗算。內容僅供會員線上閱讀，不提供下載、列印與轉載。</p></div>';
    const y = host.contains(document.activeElement) ? null : window.scrollY;
    host.innerHTML = '<div class="dp">' + h + '</div>';
    if (BN.play) BN.play.scan(host);
    host.querySelectorAll('[data-dp-go]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); const el = document.getElementById(a.dataset.dpGo); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
    host.querySelectorAll('[data-dp-ap]').forEach(a => a.addEventListener('click', e => { if (typeof c.o.onApply === 'function') { e.preventDefault(); try { c.o.onApply(JSON.parse(atob(decodeURIComponent(a.dataset.dpAp)))); } catch (err) { } } }));
    host.querySelectorAll('.dp-ev li').forEach(li => li.addEventListener('click', e => { if (!e.target.closest('a')) li.classList.toggle('op'); }));
    if (y != null && Math.abs(window.scrollY - y) > 2) window.scrollTo(0, y);
    // 動態導覽：這份報告打開後自動播放一次（系統設定「減少動態效果」時不自動播；之後要再看按「▶ 播放動態導覽」）
    if (!c.toured) { c.toured = true; const b = host.querySelector('.dp-tour .fig-play'), calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (b && !calm && c.o.autoplay !== false) setTimeout(() => { if (b.isConnected && host.offsetParent !== null && b.getAttribute('aria-pressed') !== 'true') b.click(); }, 700); }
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
