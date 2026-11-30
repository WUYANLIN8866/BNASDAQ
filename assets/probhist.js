/* BNASDAQ｜會員專區「歷史機率走勢」（2026-11-30 站主）：一個模型一張圖，每一格＝一個交易日，
   那一格＝「那一天收盤後，下個月持有各種資產的機率」；最後一格是今天（開盤期間＝即時價，和上方卡片同一份計算）。
   公開檔，不含任何策略內容：只呼叫登入後解密的會員規則（rules.series／prepCurrent／forecast／evaluate／tradingDaysLeft）。
   做法（每一天都「回到那一天」重算一次，和當天會員專區看到的算法相同）：
     逐日收盤＝data/market_daily.json（基準月之後的每個交易日）＋ market.json 本月逐日
     那一天的市場資料＝只留到那一天為止：本月最高／最低只算到那一天（日內高低由波動檔還原：日高＝前一日收盤 × exp(σ × zh)）
     那一天的波動＝由 data/qqq_fhs.json 的最新波動往回推（EWMA：σ²(t)＝[σ²(t+1) −(1−λ)×報酬²]÷λ），抽樣用的歷史只到那一天
     每一天還原後會核對「報酬 ÷ σ」等於波動檔記錄的值；對不上的日子（與更早的）不畫，不拿估計值頂替
     已經過完的月份的最後一個交易日＝正式判斷（rules.evaluate，和月底定案結果相同）
   限制：BNASDAQ-26112／26113 用到的金融環境數列，過去的日子是用「現在已公布」的數值重算（網站沒有逐日存檔），
        所以月中的格子可能和當天畫面差一點；月底那一格是正式判斷，不受影響。
   速度：過去的每一天模擬 N_HIST 次（抽樣誤差最多約 ±0.8 個百分點），算過的日子用會員主金鑰加密後記在這台裝置，之後每天只要補算新的一天。 */
(function () {
  'use strict';
  const BN = window.BN = window.BN || {};
  const N_HIST = 4000, MAXD = 120, VER = 1;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ymAdd = (m, k) => { const t = +m.slice(0, 4) * 12 + (+m.slice(5, 7)) - 1 + k; return String(Math.floor(t / 12)).padStart(4, '0') + '-' + String(t % 12 + 1).padStart(2, '0'); };

  // ---------- 核心（不碰畫面，Node 也能跑：scripts/tests/probhist/）----------
  // 每個交易日一列：{ d, U, c, pU 前一日還原收盤, l 對數報酬, v 當日 σ², vNext 次日 σ², zi 波動檔位置（−1＝波動檔還沒有這一天）, hi, lo }
  function rows(market, daily, fhs) {
    const map = new Map();
    ((daily && daily.rows) || []).forEach(r => map.set(r.d, { d: r.d, U: +r.U, c: +r.c }));
    const cur = market.current; ((cur && cur.daily) || []).forEach(r => map.set(r.d, { d: r.d, U: +r.U, c: +r.c }));
    let R = [...map.values()].filter(r => r.U > 0 && r.c > 0).sort((a, b) => a.d < b.d ? -1 : 1);
    if (cur && cur.asof) R = R.filter(r => r.d <= cur.asof);
    if (!R.length || !fhs || !fhs.z) return [];
    const all = market.months.concat(market.ext || []), m0 = R[0].d.slice(0, 7), prev = all.filter(x => x.m < m0).pop();
    if (!prev || prev.m !== ymAdd(m0, -1)) return [];   // 第一天之前要接得上「上個月底」
    let pU = prev.U; R.forEach(r => { r.pU = pU; r.l = Math.log(r.U / pU); pU = r.U; });
    const lam = fhs.lambda, sc = fhs.scale, K = fhs.z.length, iF = R.findIndex(r => r.d === fhs.asof);
    if (iF < 0) return [];
    R[iF].vNext = fhs.sig_next * fhs.sig_next;
    for (let t = iF + 1; t < R.length; t++) { const r = R[t]; r.v = R[t - 1].vNext; r.vNext = lam * r.v + (1 - lam) * r.l * r.l; r.zi = -1; r.hi = Math.max(r.U, r.pU); r.lo = Math.min(r.U, r.pU); r.noHL = true; }
    let first = 0;
    for (let t = iF; t >= 0; t--) {
      const r = R[t], zi = K - 1 - (iF - t); r.v = (r.vNext - (1 - lam) * r.l * r.l) / lam;
      const s = Math.sqrt(r.v);
      if (zi < 0 || !(r.v > 0) || Math.abs(fhs.z[zi] / sc * s - r.l) > s * 0.6 / sc + 1e-12) { first = t + 1; break; }   // 對不上：這一天與更早的都不用
      r.zi = zi; r.hi = Math.max(r.pU * Math.exp(s * fhs.zh[zi] / sc), r.U); r.lo = Math.min(r.pU * Math.exp(s * fhs.zo[zi] / sc), r.U);
      if (t > 0) R[t - 1].vNext = r.v;
    }
    R = R.slice(first);
    // 第一個月要從該月第一個交易日開始（不然本月最高／最低不完整）
    if (first > 0 && R.length) { const m = R[0].d.slice(0, 7); R = R.filter(r => r.d.slice(0, 7) !== m); }
    return R;
  }
  // 回到 R[t] 那一天：{ mk：只到那一天的市場資料, fhs：只到那一天的波動檔 }
  function asOf(market, R, t, fhs) {
    const r = R[t], m = r.d.slice(0, 7), md = []; for (let i = t; i >= 0 && R[i].d.slice(0, 7) === m; i--) md.unshift(R[i]);
    const cur = { m, U: r.U, c: r.c, H: Math.max.apply(null, md.map(x => x.hi)), L: Math.min.apply(null, md.map(x => x.lo)), days: md.length, asof: r.d, daily: md.map(x => ({ d: x.d, c: x.c, U: x.U })) };
    const mk = { months: market.months, ext: (market.ext || []).filter(x => x.m < m), k: market.k, asof: r.d, current: cur };
    const cut = a => r.zi >= 0 ? a.slice(0, r.zi + 1) : a;
    return { mk, fhs: { lambda: fhs.lambda, scale: fhs.scale, from: fhs.from, asof: r.d, sig_next: Math.sqrt(r.vNext), z: cut(fhs.z), zh: cut(fhs.zh), zo: cut(fhs.zo) } };
  }
  // 那一天的機率：{ 模型代號: [[持有比例, 機率]…] }；fin＝那一格是正式判斷
  function point(rules, market, R, t, fhs, ids, n) {
    const r = R[t], m = r.d.slice(0, 7), left = rules.tradingDaysLeft(r.d, m), out = { d: r.d, c: r.c, m, p: {}, fin: false, n: n };
    const st = rules.STRATEGIES.filter(s => ids.indexOf(s.id) >= 0);
    if (left === 0 && market.current && m < market.current.m) {   // 已經過完的月份的最後一個交易日：正式判斷
      const S = rules.series(market), i = S.M.indexOf(m);
      if (i >= 0) { const e = rules.evaluate(S, i); st.forEach(s => { if (e.w[s.id] != null) out.p[s.id] = s.levels.map(w => [w, w === e.w[s.id] ? 1 : 0]); }); out.fin = true; out.n = 1; return out; }
    }
    const A = asOf(market, R, t, fhs), S = rules.series(A.mk), all = rules.prepCurrent(S, A.mk.current), preps = {};
    st.forEach(s => { if (all[s.id]) preps[s.id] = all[s.id]; });
    const F = rules.forecast(A.mk, A.fhs, { n: left === 0 ? 1 : n, preps });
    st.forEach(s => { if (preps[s.id]) out.p[s.id] = F.probs[s.id].map(x => [x.w, x.p]); });
    if (left === 0) { out.fin = true; out.n = 1; }
    return out;
  }
  BN.probhist = { core: { rows, asOf, point, N_HIST } };
  if (typeof document === 'undefined') return;

  // ---------- 畫面 ----------
  const cls = w => w >= 1 ? 'qld' : w <= 0 ? 'shv' : 'half', pc = x => (x * 100).toFixed(1) + '%';
  let S = null;   // { host, head, rules, market, VIS, sess, R, fhs, pts: Map(d → point), live, todo, T }
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ckey = () => 'bn-ph:' + S.sess.user, cver = () => [VER, N_HIST, S.rules.built, (S.rules.spec && S.rules.spec.b_ver) || ''].join('|');
  async function loadCache() {
    try { const e = JSON.parse(localStorage.getItem(ckey()) || 'null'); if (!e) return;
      const o = JSON.parse(dec.decode(await BN.auth.aesDec(BN.auth.b64.dec(S.sess.ck), e.iv, e.ct)));
      if (o.ver !== cver()) return;
      for (const d in o.days) { const r = S.R.find(x => x.d === d), p = o.days[d]; if (r && p.u === r.U.toFixed(4)) S.pts.set(d, p.pt); }
    } catch (e) { /* 解不開或格式不對：重算 */ }
  }
  async function saveCache() {
    try { const days = {}; S.pts.forEach((pt, d) => { const r = S.R.find(x => x.d === d); if (r) days[d] = { u: r.U.toFixed(4), pt }; });
      localStorage.setItem(ckey(), JSON.stringify(await BN.auth.aesEnc(BN.auth.b64.dec(S.sess.ck), enc.encode(JSON.stringify({ ver: cver(), days })))));
    } catch (e) { /* 這台不能存（無痕模式）：下次重算 */ }
  }
  const ids = () => S.VIS.map(s => s.id);
  const have = d => { const pt = S.pts.get(d); return !!pt && ids().every(id => pt.p[id] || pt.miss); };
  // 要畫的格子：逐日收盤（最多 MAXD 天）＋今天的即時那一格
  function cols() {
    const L = S.live, out = S.R.slice(-MAXD).map(r => ({ d: r.d, c: r.c, m: r.d.slice(0, 7), pt: S.pts.get(r.d) || null }));
    if (L) { const last = out[out.length - 1];
      if (last && last.d === L.d) { last.pt = L; last.c = L.c; last.live = L.live; last.now = true; }
      else if (!last || L.d > last.d) out.push({ d: L.d, c: L.c, m: L.d.slice(0, 7), pt: L, live: L.live, now: true }); }
    return out;
  }
  const md = d => +d.slice(5, 7) + '/' + +d.slice(8, 10);
  function svgFor(st, C, upto) {
    const nar = !!(S && S.host && S.host.clientWidth && S.host.clientWidth < 560), W = nar ? 400 : 720, H = nar ? 232 : 236, pl = nar ? 38 : 44, pr = nar ? 4 : 10, pt = 12, pb = 40,   // 手機：座標範圍縮小，字才夠大
      n = C.length, iw = W - pl - pr, ih = H - pt - pb, step = iw / Math.max(n, 1), bw = Math.max(1, step * (n > 60 ? 0.92 : 0.84));
    const lv = st.levels.slice().sort((a, b) => b - a);   // 由下往上：QLD、（半倉）、SHV
    let h = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(st.id) + ' 歷史機率走勢，共 ' + n + ' 個交易日">';
    [0, 0.5, 1].forEach(g => { const y = pt + ih * (1 - g); h += '<line class="ph-grid" x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '"/><text class="ph-ax" x="' + (pl - 6) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end">' + (g * 100) + '%</text>'; });
    C.forEach((c, i) => {
      const x = pl + i * step + (step - bw) / 2, p = c.pt && c.pt.p[st.id];
      if (upto != null && i >= upto) return;
      if (!p) { h += '<rect class="ph-wait" x="' + x.toFixed(2) + '" y="' + pt + '" width="' + bw.toFixed(2) + '" height="' + ih + '"/>'; return; }
      let y = pt + ih;
      lv.forEach(w => { const q = (p.find(a => a[0] === w) || [w, 0])[1]; if (q <= 0) return; const hh = ih * q; y -= hh; h += '<rect class="ph-' + cls(w) + '" x="' + x.toFixed(2) + '" y="' + y.toFixed(2) + '" width="' + bw.toFixed(2) + '" height="' + hh.toFixed(2) + '"/>'; });
      if (c.now) h += '<rect class="ph-now" x="' + (x - 1).toFixed(2) + '" y="' + (pt - 1) + '" width="' + (bw + 2).toFixed(2) + '" height="' + (ih + 2) + '"/>';
    });
    // 月份：分隔線＋月份名稱（那個月的格子＝判斷下個月的持有）
    let a = 0;
    for (let i = 1; i <= n; i++) if (i === n || C[i].m !== C[a].m) {
      const x0 = pl + a * step, x1 = pl + i * step, m = C[a].m;
      if (a > 0) h += '<line class="ph-sep" x1="' + x0.toFixed(1) + '" x2="' + x0.toFixed(1) + '" y1="' + pt + '" y2="' + (H - 6) + '"/>';
      if (x1 - x0 > 96) h += '<text class="ph-ax" x="' + ((x0 + x1) / 2).toFixed(1) + '" y="' + (H - 22) + '" text-anchor="middle">' + (+m.slice(5, 7)) + ' 月的每個交易日</text><text class="ph-ax ph-ax2" x="' + ((x0 + x1) / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">→ ' + esc(ymAdd(m, 1)) + ' 持有機率</text>';
      a = i;
    }
    C.forEach((c, i) => { h += '<rect class="ph-hit" data-i="' + i + '" x="' + (pl + i * step).toFixed(2) + '" y="' + pt + '" width="' + step.toFixed(2) + '" height="' + ih + '" tabindex="-1"/>'; });
    return h + '</svg>';
  }
  function tipOf(st, c) {
    const T = S.rules.holdingText, p = c.pt && c.pt.p[st.id];
    let h = '<b>' + esc(c.d) + (c.now ? (c.live ? '（今天，即時價）' : '（最新）') : '') + '</b><br>QQQ ' + (c.live ? '即時 ' : '收盤 ') + (+c.c).toFixed(2) + '<br>' + esc(ymAdd(c.m, 1)) + ' 持有：';
    if (!p) return h + '計算中…';
    h += (c.pt.fin ? '<b>正式判斷</b>' : '模擬 ' + (c.pt.n || 0).toLocaleString('en-US') + ' 次');
    st.levels.forEach(w => { const q = (p.find(a => a[0] === w) || [w, 0])[1]; h += '<br><span class="ph-dot ph-' + cls(w) + '"></span>' + esc(T(w)) + ' <b>' + pc(q) + '</b>'; });
    return h;
  }
  function draw() {
    if (!S || !S.host || !S.fhs) return; const C = cols(), T = S.rules.holdingText, done = S.R.slice(-MAXD).filter(r => have(r.d)).length, tot = Math.min(S.R.length, MAXD);
    if (!C.length) { S.host.innerHTML = '<p class="small">目前沒有可用的逐日資料，暫時無法畫出歷史走勢。</p>'; S.head.textContent = ''; return; }
    const last = C[C.length - 1];
    S.head.innerHTML = '一個模型一張圖，<b>每一格是一個交易日</b>（' + esc(C[0].d) + '～' + esc(last.d) + '，共 ' + C.length + ' 格）：那一天收盤後，下個月持有各種資產的機率。最後一格是'
      + (last.live ? '今天的<b>即時</b>機率（和上方卡片同一份計算，開盤期間跟著 QQQ 即時價更新）' : '最新一個交易日') + '；每個月最後一個交易日那一格是正式判斷。每天自動多一格。'
      + (done < tot ? ' <span class="ph-prog">過去的日子計算中 ' + done + '／' + tot + '…</span>' : '');
    if (S.host.querySelector('.fig') && BN.play && [...S.host.querySelectorAll('.fig')].some(f => BN.play.busy(f))) return;   // 正在播放動態走勢：播完再重畫
    S.host.innerHTML = '<div class="ph-list">' + S.VIS.map((st, k) => {
      const p = last.pt && last.pt.p[st.id], best = p ? p.slice().sort((a, b) => b[1] - a[1])[0] : null;
      return '<div class="fig ph-fig" data-k="' + k + '"><p class="ftitle">' + esc(st.id) + '</p><p class="fsub">' + (best ? '最新（' + esc(last.d) + (last.live ? ' 即時' : '') + '）：' + esc(ymAdd(last.m, 1)) + ' 最可能 ' + esc(T(best[0])) + '（' + pc(best[1]) + '）' : '計算中…') + '</p>'
        + svgFor(st, C) + '<p class="ph-leg">' + st.levels.slice().sort((a, b) => b - a).map(w => '<span><span class="ph-dot ph-' + cls(w) + '"></span>' + esc(T(w)) + '</span>').join('') + '<span><span class="ph-dot ph-nowdot"></span>今天' + '</span></p></div>';
    }).join('') + '</div><p class="small">說明：每一格都是「回到那一天」用當天為止的價格與波動重新模擬（過去的日子每天 ' + N_HIST.toLocaleString('en-US') + ' 次，抽樣誤差最多約 ±0.8 個百分點；今天那一格和上方卡片相同）。用到金融環境數列的模型，過去月中的格子是用現在已公布的數值重算，可能和當天畫面略有不同；月底那一格是正式判斷。這是估計，不是保證。</p>';
    S.host.querySelectorAll('.ph-fig').forEach(fig => {
      const st = S.VIS[+fig.dataset.k], svg = fig.querySelector('svg');
      const show = e => { const r = e.target.closest && e.target.closest('.ph-hit'); if (!r || !BN.tip) return; const pt = e.touches ? e.touches[0] : e; BN.tip.show(tipOf(st, C[+r.dataset.i]), pt.clientX, pt.clientY); };
      fig.addEventListener('mousemove', show); fig.addEventListener('touchstart', show, { passive: true }); fig.addEventListener('mouseleave', () => BN.tip && BN.tip.hide());
      if (BN.play && C.length >= 2) { try { BN.play.attach(fig, { n: C.length, target: svg, frame: i => svgFor(st, C, i + 1), label: i => C[i].d + '（第 ' + (i + 1) + '／' + C.length + ' 個交易日）' }); } catch (e) { /* 播放功能出錯不影響原圖 */ } }
    });
  }
  // 過去的日子：由新到舊，一次算一天（不卡住畫面），每算完幾天重畫一次並存檔
  function work() {
    if (!S) return; const my = S;
    const t = (() => { for (let i = S.R.length - 1, k = 0; i >= 0 && k < MAXD; i--, k++) if (!have(S.R[i].d)) return i; return -1; })();
    if (t < 0) { saveCache(); draw(); return; }
    if (document.hidden) { S.T = setTimeout(work, 2000); return; }
    try { const pt = BN.probhist.core.point(S.rules, S.market, S.R, t, S.fhs, ids(), N_HIST); ids().forEach(id => { if (!pt.p[id]) pt.miss = true; }); S.pts.set(S.R[t].d, pt); }
    catch (e) { S.pts.set(S.R[t].d, { d: S.R[t].d, c: S.R[t].c, m: S.R[t].d.slice(0, 7), p: {}, miss: true, n: 0 }); }
    S.todo = (S.todo || 0) + 1;
    if (S.todo % 4 === 0) { draw(); saveCache(); }
    S.T = setTimeout(() => { if (S === my) work(); }, 20);
  }
  // 會員專區呼叫：o＝{ host, head, rules, market, VIS, sess }
  BN.probhist.mount = async function (o) {
    if (S && S.T) clearTimeout(S.T);
    const keep = S && S.live;
    S = Object.assign({ pts: new Map(), live: keep || null, R: [] }, o);
    if (!o.VIS.length) { o.host.innerHTML = ''; o.head.textContent = '—'; return; }
    o.head.textContent = '載入逐日資料…';
    try {
      const get = p => fetch(p + '?t=' + Date.now(), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); });
      const [daily, fhs] = await Promise.all([get('data/market_daily.json'), get('data/qqq_fhs.json')]);
      S.fhs = fhs; S.R = rows(o.market, daily, fhs);
      // 已有的那些日子的機率，只留這個帳號看得到的模型
      await loadCache(); S.pts.forEach(pt => { for (const id in pt.p) if (ids().indexOf(id) < 0) delete pt.p[id]; });
      draw(); S.T = setTimeout(work, 400);
    } catch (e) { o.host.innerHTML = '<p class="msg err">歷史機率走勢載入失敗：' + esc(e.message || e) + '</p>'; o.head.textContent = ''; }
  };
  // 上方卡片每次算出新的機率就呼叫：F＝rules.forecast 的結果（或正式判斷），mk＝當時用的市場資料，lv＝即時報價（沒有就是最新收盤）
  BN.probhist.live = function (F, mk, lv, fin) {
    if (!mk || !mk.current || !F) return;
    const p = {}; for (const id in F.probs) p[id] = F.probs[id].map(x => [x.w, x.p]);
    const L = { d: mk.asof, c: mk.current.c, m: mk.current.m, p, n: F.n, fin: !!fin, live: !!(lv && lv.ph !== 'close') };
    if (S && S.host) { S.live = L; draw(); } else S = { live: L };
  };
})();
