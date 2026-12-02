/* BNASDAQ｜會員專區「歷史機率走勢」（2026-11-30 站主）：最上方一張所有模型的總圖＋一個模型一張折線圖，每一個點＝一個交易日，
   那一點＝「那一天收盤後，下個月持有各種資產的機率」；
   管理員（確認是本人）看到的個別模型圖改成「每個條件的每日判斷狀態」表（一列一個條件、一欄一個交易日）；會員不顯示任何判斷條件，維持機率折線圖。最後一格是今天（開盤期間＝即時價，和上方卡片同一份計算）。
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
  const N_HIST = 4000, MAXD = 120, VER = 3;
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
    const lam = fhs.lambda, sc = fhs.scale, K = fhs.z.length, last = R.length - 1;
    // 2026-12-02 站主「歷史機率走勢沒有更新到最新日期…徹底根除」：行情檔和波動檔是兩支程式分開抓的，盤中更新時兩邊最新一天的價格會差幾分鐘，
    //   也可能只有其中一個檔更新成功。以前只要最新一天對不上（或波動檔比行情檔新）就整段歷史都不畫；現在一律接得上：
    //   kEnd＝波動檔裡對應 R[iF] 那一天的位置、vN＝那一天之後的 σ²。波動檔自己的最新一天用它自己記錄的報酬還原 σ²：σ²＝σ²(次日)÷[λ＋(1−λ)×z²]。
    //   波動檔的 sig_asof＝最新一天當天的 σ（只由前一天以前的資料決定，和當天價格無關）→ 最新一天對不上時，更早的日子照樣逐位元接得上；
    //   舊格式的波動檔沒有這個欄位時，用它自己記錄的報酬還原：σ²＝σ²(次日)÷[λ＋(1−λ)×z²]（z 只有四位小數，往回推約一個月後可能對不上，那之前的日子不畫）。
    const peel = (vNext, zi) => { const z = fhs.z[zi] / sc; return vNext / (lam + (1 - lam) * z * z); };
    const fits = (r, v, zi) => v > 0 && zi >= 0 && Math.abs(fhs.z[zi] / sc * Math.sqrt(v) - r.l) <= Math.sqrt(v) * 0.6 / sc + 1e-12;
    const vA = fhs.sig_asof > 0 ? fhs.sig_asof * fhs.sig_asof : 0;   // 波動檔最新一天當天的 σ²
    let iF = R.findIndex(r => r.d === fhs.asof), kEnd = K - 1, vN = fhs.sig_next * fhs.sig_next, vF = vA, loose = false;
    if (iF < 0 && fhs.asof > R[last].d) {   // 波動檔比行情檔新（行情檔那一次沒抓成功）：把波動檔多出來的那幾天剝掉，找到對得上行情檔最新一天的位置
      let v2 = vN;
      for (let j = 0; j < 8 && K - 2 - j >= 0; j++) { v2 = j === 0 && vA ? vA : peel(v2, K - 1 - j); const zi = K - 2 - j, v = (v2 - (1 - lam) * R[last].l * R[last].l) / lam; if (fits(R[last], v, zi)) { iF = last; kEnd = zi; vN = v2; vF = 0; break; } }
    }
    if (iF < 0) { iF = last; loose = true; }   // 兩個檔完全接不上（不該發生）：仍然畫出每一天，波動用最新值往回推的近似值，抽樣用整份歷史
    R[iF].vNext = vN;
    // 往回逐日核對：對得上（差不到 0.6 個最小刻度）＝精確；最新一天對不上＝盤中時間差（見上）；過去的日子只差一點（往回推累積的進位誤差，不到 0.02σ）＝照用並標記；
    // 差很多（兩個檔的交易日對不齊）＝那一天與更早的日子改用近似（日內高低用收盤代替、抽樣用整份歷史）並標記。任何情況都不再把日子丟掉。
    const near = (r, v, zi) => v > 0 && zi >= 0 && Math.abs(fhs.z[zi] / sc * Math.sqrt(v) - r.l) <= Math.sqrt(v) * 200 / sc;
    for (let t = iF; t >= 0; t--) {
      const r = R[t], zi = kEnd - (iF - t); r.v = (r.vNext - (1 - lam) * r.l * r.l) / lam;
      if (!loose && !fits(r, r.v, zi)) {
        if (t === iF && zi >= 0) { r.v = vF || peel(r.vNext, zi); r.soft = true; r.vNext = lam * r.v + (1 - lam) * r.l * r.l; }   // 次日的 σ² 用行情檔這一天的報酬重算
        else if (near(r, r.v, zi)) r.soft = true;
        else loose = true;
      }
      if (loose) { if (!(r.v > 0)) r.v = r.vNext; r.zi = -1; r.hi = Math.max(r.U, r.pU); r.lo = Math.min(r.U, r.pU); r.noHL = true; r.soft = true; if (t > 0) R[t - 1].vNext = r.v; continue; }
      const s = Math.sqrt(r.v);
      r.zi = zi; r.hi = Math.max(r.pU * Math.exp(s * fhs.zh[zi] / sc), r.U); r.lo = Math.min(r.pU * Math.exp(s * fhs.zo[zi] / sc), r.U);
      if (t > 0) R[t - 1].vNext = r.v;
    }
    for (let t = iF + 1; t < R.length; t++) { const r = R[t]; r.v = R[t - 1].vNext; r.vNext = lam * r.v + (1 - lam) * r.l * r.l; r.zi = -1; r.hi = Math.max(r.U, r.pU); r.lo = Math.min(r.U, r.pU); r.noHL = true; }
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
  // withCond（只有管理員）：另外回傳 k＝{ 模型代號: { votes, of, w, rows: [[條件名稱, 目前數值, 是否成立]…] } }——把那一天的收盤當作月底收盤時，每個條件成不成立
  const condOf = e => e ? { votes: e.votes, of: e.of, w: e.w, rows: (e.rows || []).map(r => [String(r[0]), String(r[1] == null ? '' : r[1]), r[2] ? 1 : 0]) } : null;
  function point(rules, market, R, t, fhs, ids, n, withCond) {
    const r = R[t], m = r.d.slice(0, 7), left = rules.tradingDaysLeft(r.d, m), out = { d: r.d, c: r.c, m, p: {}, fin: false, n: n };
    const st = rules.STRATEGIES.filter(s => ids.indexOf(s.id) >= 0);
    if (left === 0 && market.current && m < market.current.m) {   // 已經過完的月份的最後一個交易日：正式判斷
      const S = rules.series(market), i = S.M.indexOf(m);
      if (i >= 0) { const e = rules.evaluate(S, i); st.forEach(s => { if (e.w[s.id] != null) out.p[s.id] = s.levels.map(w => [w, w === e.w[s.id] ? 1 : 0]); }); out.fin = true; out.n = 1;
        if (withCond) { out.k = {}; let prov = null;   // 正式判斷的條件明細；定案紀錄沒有逐項明細的模型，改用「回到那一天」重算的明細（成立數與持有仍以正式判斷為準）
          st.forEach(s => { const d = e.detail[s.id]; if (!d) return; let k = condOf(d);
            if (!k.rows.length) { if (!prov) { const A = asOf(market, R, t, fhs), S2 = rules.series(A.mk); prov = rules.provisional(S2, A.mk.current.U, A.mk.current, rules.prepCurrent(S2, A.mk.current)); } const d2 = prov.detail[s.id]; if (d2) k.rows = condOf(d2).rows; }
            out.k[s.id] = k; }); }
        return out; }
    }
    const A = asOf(market, R, t, fhs), S = rules.series(A.mk), all = rules.prepCurrent(S, A.mk.current), preps = {};
    st.forEach(s => { if (all[s.id]) preps[s.id] = all[s.id]; });
    const F = rules.forecast(A.mk, A.fhs, { n: left === 0 ? 1 : n, preps });
    st.forEach(s => { if (preps[s.id]) out.p[s.id] = F.probs[s.id].map(x => [x.w, x.p]); });
    if (withCond) { const pv = rules.provisional(S, A.mk.current.U, A.mk.current, preps); out.k = {}; st.forEach(s => { if (pv.detail[s.id]) out.k[s.id] = condOf(pv.detail[s.id]); }); }
    // 月底最後一個交易日：收盤後的資料才是正式判斷（網站盤中抓到的當天價格不算；2026-12-01）
    if (left === 0) { out.fin = r.d < (market.asof || '') || !(typeof window !== 'undefined' && window.BN && BN.mroll) || BN.mroll.closed(market); out.n = 1; }
    return out;
  }
  // 美股「現在這個交易日」（2026-12-02 站主：圖要到最新日期）：美東 16:00 收盤以前＝今天（如果是交易日），收盤以後＝下一個交易日；週末與休市日往後找。
  //   交易日曆用會員規則的 tradingDaysLeft（和換月 assets/mroll.js 同一個判斷）。回傳 YYYY-MM-DD（美東日期）。
  const addDay = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const isTD = (rules, d) => { const wd = new Date(d + 'T00:00:00Z').getUTCDay(); if (wd === 0 || wd === 6) return false; try { return rules.tradingDaysLeft(addDay(d, -1), d.slice(0, 7)) - rules.tradingDaysLeft(d, d.slice(0, 7)) === 1; } catch (e) { return true; } };
  function session(rules, ms) {
    let d, h = 0;
    try { const o = {}; new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).forEach(p => { o[p.type] = p.value; }); d = o.year + '-' + o.month + '-' + o.day; h = +o.hour % 24; }
    catch (e) { const t = new Date(ms - 5 * 36e5); d = t.toISOString().slice(0, 10); h = t.getUTCHours(); }
    if (h >= 16) d = addDay(d, 1);
    for (let k = 0; k < 12 && !isTD(rules, d); k++) d = addDay(d, 1);
    return d;
  }
  // 最近一個「已經收盤」的交易日（收盤後多等 grace 分鐘，給網站抓資料的時間）：資料沒到這一天＝落後
  function lastClosed(rules, ms, grace) { let d = addDay(session(rules, ms - (grace || 0) * 6e4), -1); for (let k = 0; k < 12 && !isTD(rules, d); k++) d = addDay(d, -1); return d; }
  BN.probhist = { core: { rows, asOf, point, condOf, N_HIST, session, lastClosed, isTD } };
  if (typeof document === 'undefined') return;

  // ---------- 畫面 ----------
  const cls = w => w >= 1 ? 'qld' : w <= 0 ? 'shv' : 'half', pc = x => (x * 100).toFixed(1) + '%';
  let S = null;   // { host, head, rules, market, VIS, sess, R, fhs, pts: Map(d → point), live, todo, T }
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ckey = () => 'bn-ph:' + S.sess.user, cver = () => [VER, N_HIST, S.rules.built, (S.rules.spec && S.rules.spec.b_ver) || '', S.admin ? 'k' : ''].join('|');
  async function loadCache() {
    try { const e = JSON.parse(localStorage.getItem(ckey()) || 'null'); if (!e) return;
      const o = JSON.parse(dec.decode(await BN.auth.aesDec(BN.auth.b64.dec(S.sess.ck), e.iv, e.ct)));
      if (o.ver !== cver()) return;
      const newest = (S.market && S.market.asof) || '';   // 最新的那一天每次重算（盤中資料→收盤後、換月後改用正式判斷）
      for (const d in o.days) { const r = S.R.find(x => x.d === d), p = o.days[d]; if (r && !r.soft && d < newest && p.u === r.U.toFixed(4)) S.pts.set(d, p.pt); }
    } catch (e) { /* 解不開或格式不對：重算 */ }
  }
  async function saveCache() {
    try { const days = {}; S.pts.forEach((pt, d) => { const r = S.R.find(x => x.d === d); if (r && !r.soft) days[d] = { u: r.U.toFixed(4), pt }; });   // 兩個檔暫時對不上時算出來的近似值不存，下次重算
      localStorage.setItem(ckey(), JSON.stringify(await BN.auth.aesEnc(BN.auth.b64.dec(S.sess.ck), enc.encode(JSON.stringify({ ver: cver(), days })))));
    } catch (e) { /* 這台不能存（無痕模式）：下次重算 */ }
  }
  const ids = () => S.VIS.map(s => s.id);
  const have = d => { const pt = S.pts.get(d); return !!pt && ids().every(id => pt.p[id] || pt.miss) && (!S.admin || !!pt.k || pt.miss); };
  // 要畫的格子：逐日收盤（最多 MAXD 天）＋今天的即時那一格
  function cols() {
    const L = S.live, out = S.R.slice(-MAXD).map(r => ({ d: r.d, c: r.c, m: r.d.slice(0, 7), pt: S.pts.get(r.d) || null }));
    if (L) { const last = out[out.length - 1];
      if (last && last.d === L.d) { last.pt = L; last.c = L.c; last.live = L.live; last.now = true; }
      else if (!last || L.d > last.d) out.push({ d: L.d, c: L.c, m: L.d.slice(0, 7), pt: L, live: L.live, zero: !!L.zero, now: true }); }
    // 今天那一格（2026-12-02 站主：「歷史機率走勢沒有更新到最新日期」）：台北已經是美股下一個交易日、但那一天還沒有報價時（台北 05:00～盤前開始），
    //   以前最後一格停在前一個美股交易日，看起來像沒更新。現在固定多一格「今天」＝上方卡片現在的機率（用最新價格從前一個交易日收盤之後模擬）；
    //   前一個交易日那一格改回它自己收盤後的結果。盤前一有報價，上方卡片的資料日期就變成今天，兩格自動合成一格。換月（新月份還沒有交易日）另由 zero 那一格處理。
    if (L && !L.zero && S.rules) { try { const t = now(), T = session(S.rules, t), last = out[out.length - 1];
      if (last && T > last.d && T <= tpeDay(t) && T.slice(0, 7) === L.m) {
        if (last.now) { const r = S.R.find(x => x.d === last.d); last.now = false; last.live = false; if (r) { last.c = r.c; last.pt = S.pts.get(r.d) || null; } }
        out.push({ d: T, c: L.c, m: L.m, pt: L, live: L.live, pre: true, from: last.d, now: true }); } } catch (e) { /* 算不出交易日：照舊 */ } }
    return out;
  }
  const md = d => +d.slice(5, 7) + '/' + +d.slice(8, 10);
  const now = () => (BN.mroll && BN.mroll.clock ? BN.mroll.clock() : Date.now()), tpeDay = ms => new Date(ms + 8 * 36e5).toISOString().slice(0, 10);
  // ---- 折線圖（2026-11-30 站主：改折線圖，最上方加一張所有模型的總圖）----
  // L＝[{ cl: 線的 class, color: 線色（總圖用）, dash, val: c => 0～1 或 null }]；每一個交易日一個點
  const COLS = ['var(--s-fund)', 'var(--s-sat)', 'var(--s-sat2)', 'var(--s-sat3)', 'var(--pc-5)', 'var(--pc-6)', 'var(--pc-7)', 'var(--pc-8)'];
  const DASH = w => w >= 1 ? '' : w <= 0 ? '6 4' : '2 3';   // 總圖：實線＝100% QLD、虛線＝100% SHV、點線＝半倉
  const pOf = (c, id, w) => { const p = c.pt && c.pt.p[id]; if (!p) return null; const a = p.find(x => x[0] === w); return a ? a[1] : 0; };
  function geo(n, big) {
    const nar = !!(S && S.host && S.host.clientWidth && S.host.clientWidth < 560), W = nar ? 400 : big ? 1100 : 720, H = nar ? (big ? 270 : 232) : big ? 330 : 236, pl = nar ? 38 : 44, pr = nar ? 8 : 14, pt = 12, pb = 40;   // 手機：座標範圍縮小，字才夠大
    const iw = W - pl - pr, ih = H - pt - pb, step = iw / Math.max(n, 1);
    return { W, H, pl, pr, pt, pb, iw, ih, step, x: i => pl + (i + 0.5) * step, y: v => pt + ih * (1 - v) };
  }
  function lineSvg(label, C, L, upto, big) {
    const n = C.length, G = geo(n, big), m = upto == null ? n : Math.min(upto, n), f = v => v.toFixed(1);
    let h = '<svg viewBox="0 0 ' + G.W + ' ' + G.H + '" role="img" aria-label="' + esc(label) + '，共 ' + n + ' 個交易日">';
    [0, 0.5, 1].forEach(g => { h += '<line class="ph-grid" x1="' + G.pl + '" x2="' + (G.W - G.pr) + '" y1="' + f(G.y(g)) + '" y2="' + f(G.y(g)) + '"/><text class="ph-ax" x="' + (G.pl - 6) + '" y="' + f(G.y(g) + 4) + '" text-anchor="end">' + (g * 100) + '%</text>'; });
    // 月份：分隔線＋月份名稱（那個月的點＝判斷下個月的持有）
    let a = 0;
    for (let i = 1; i <= n; i++) if (i === n || C[i].m !== C[a].m) {
      const x0 = G.pl + a * G.step, x1 = G.pl + i * G.step, mm = C[a].m;
      if (a > 0) h += '<line class="ph-sep" x1="' + f(x0) + '" x2="' + f(x0) + '" y1="' + G.pt + '" y2="' + (G.H - 6) + '"/>';
      if (x1 - x0 > 96) h += '<text class="ph-ax" x="' + f((x0 + x1) / 2) + '" y="' + (G.H - 22) + '" text-anchor="middle">' + (+mm.slice(5, 7)) + ' 月的每個交易日</text><text class="ph-ax ph-ax2" x="' + f((x0 + x1) / 2) + '" y="' + (G.H - 8) + '" text-anchor="middle">→ ' + esc(ymAdd(mm, 1)) + ' 持有機率</text>';
      a = i;
    }
    const iNow = C.findIndex(c => c.now);
    if (iNow >= 0 && iNow < m) h += '<line class="ph-now" x1="' + f(G.x(iNow)) + '" x2="' + f(G.x(iNow)) + '" y1="' + (G.pt - 2) + '" y2="' + (G.pt + G.ih + 2) + '"/>';
    const dots = n <= 70;
    L.forEach(ln => {
      let d = '', pen = false, pts = '';
      for (let i = 0; i < m; i++) { const v = ln.val(C[i]); if (v == null) { pen = false; continue; } const x = f(G.x(i)), y = f(G.y(v)); d += (pen ? 'L' : 'M') + x + ' ' + y; pen = true;
        if (dots || C[i].now) pts += '<circle class="ph-pt' + (C[i].now ? ' ph-ptnow' : '') + ' ' + (ln.cl || '') + '" cx="' + x + '" cy="' + y + '" r="' + (C[i].now ? 3.6 : big ? 1.9 : 2.2) + '"' + (ln.color ? ' style="fill:' + ln.color + '"' : '') + '/>'; }
      if (d) h += '<path class="ph-line ' + (ln.cl || '') + '" d="' + d + '"' + (ln.color ? ' style="stroke:' + ln.color + '"' : '') + (ln.dash ? ' stroke-dasharray="' + ln.dash + '"' : '') + '/>';
      h += pts;
    });
    C.forEach((c, i) => { h += '<rect class="ph-hit" data-i="' + i + '" x="' + (G.pl + i * G.step).toFixed(2) + '" y="' + G.pt + '" width="' + G.step.toFixed(2) + '" height="' + G.ih + '" tabindex="-1"/>'; });
    return h + '</svg>';
  }
  const linesOf = st => st.levels.slice().sort((a, b) => b - a).map(w => ({ cl: 'ph-l-' + cls(w), val: c => pOf(c, st.id, w) }));
  // 總圖可以勾選要顯示哪些模型、哪些持有資產（2026-11-30 站主）；選擇記在這台瀏覽器（bn-ph-ui:<帳號>）
  const UI = { m: {}, w: {} };
  const uiKey = () => 'bn-ph-ui:' + S.sess.user;
  function uiLoad() { try { const o = JSON.parse(localStorage.getItem(uiKey()) || 'null'); if (o && o.m && o.w) { UI.m = o.m; UI.w = o.w; } } catch (e) { /* 略過 */ } }
  function uiSave() { try { localStorage.setItem(uiKey(), JSON.stringify(UI)); } catch (e) { /* 略過 */ } }
  const showM = id => UI.m[id] !== 0, showW = w => UI.w[cls(w)] !== 0;
  const linesAll = () => { const L = []; S.VIS.forEach((st, k) => showM(st.id) && st.levels.slice().sort((a, b) => b - a).forEach(w => showW(w) && L.push({ color: COLS[S.colorOf ? S.colorOf(st, k) : k % COLS.length], dash: DASH(w), val: c => pOf(c, st.id, w) }))); return L; };
  const tipHead = c => '<b>' + esc(c.d) + (c.now ? (c.pre ? '（今天；美股這個交易日還沒開盤）' : c.live ? '（今天，即時價）' : c.zero ? '（今天；' + esc(c.m) + ' 還沒有交易日）' : '（最新）') : '') + '</b><br>QQQ ' + (c.pre ? (c.live ? '最新成交 ' : esc(md(c.from)) + ' 收盤 ') : c.live ? '即時 ' : c.zero ? esc(ymAdd(c.m, -1)) + ' 月底收盤 ' : '收盤 ') + (+c.c).toFixed(2) + '<br>' + esc(ymAdd(c.m, 1)) + ' 持有：';
  function tipOf(st, c) {
    const T = S.rules.holdingText, p = c.pt && c.pt.p[st.id];
    let h = tipHead(c);
    if (!p) return h + '計算中…';
    h += (c.pt.fin ? '<b>正式判斷</b>' : c.pt.n === 1 ? '把這一天的價格當作月底推算' : '模擬 ' + (c.pt.n || 0).toLocaleString('en-US') + ' 次');
    st.levels.forEach(w => { const q = (p.find(a => a[0] === w) || [w, 0])[1]; h += '<br><span class="ph-dot ph-' + cls(w) + '"></span>' + esc(T(w)) + ' <b>' + pc(q) + '</b>'; });
    return h;
  }
  function tipAll(c) {
    const T = S.rules.holdingText; let h = tipHead(c) + (c.pt ? (c.pt.fin ? '<b>正式判斷</b>' : c.pt.n === 1 ? '把這一天的價格當作月底推算' : '模擬 ' + (c.pt.n || 0).toLocaleString('en-US') + ' 次') : '計算中…');
    S.VIS.forEach((st, k) => { if (!showM(st.id)) return; const p = c.pt && c.pt.p[st.id]; h += '<br><span class="ph-dot" style="background:' + COLS[S.colorOf ? S.colorOf(st, k) : k % COLS.length] + '"></span><b>' + esc(st.id) + '</b>　' + (p ? st.levels.slice().sort((a, b) => b - a).map(w => esc(T(w)) + ' ' + pc((p.find(a => a[0] === w) || [w, 0])[1])).join('｜') : '計算中…'); });
    return h;
  }
  // 管理員：一個模型一張「每個條件的每日判斷狀態」表（2026-11-30 站主）：一列一個條件、一欄一個交易日；藍＝成立、灰＝不成立
  function condHtml(st, C, upto) {
    const T = S.rules.holdingText, n = C.length, m = upto == null ? n : Math.min(upto, n), kOf = c => c.pt && c.pt.k && c.pt.k[st.id];
    let names = []; for (let i = n - 1; i >= 0 && !names.length; i--) { const k = kOf(C[i]); if (k && k.rows.length) names = k.rows.map(r => r[0]); }
    const of = (() => { for (let i = n - 1; i >= 0; i--) { const k = kOf(C[i]); if (k) return k.of; } return names.length; })();
    // 2026-11-30 站主：「每個條件的圖表右邊新增顯示更新頻率及下次更新時間，這個時間要跟我管理後台的資訊同步」。
    //   S.nx＝BN.sigpie.next 的結果（和 admin.html 訊號明細的「下次更新」同一支函式、同一份 release-calendar／daily-topics／macro-status）；讀不到就不加這兩欄
    const X = S.nx || null, xOf = nm => { if (!X) return null; const mac = X.isMacro(nm), inf = mac && X.N.infoOf ? X.N.infoOf(nm) : null;
      return mac ? ['每月一次' + (inf && inf.name ? '｜' + inf.name : '｜官方公布'), (X.N.macroOf && X.N.macroOf(nm)) || X.N.macro || X.N.price || '—'] : ['每個交易日｜跟著 QQQ 價格', X.N.price || '—']; };
    const xh = X ? '<th class="ph-cx" rowspan="2">更新頻率</th><th class="ph-cx" rowspan="2">下次更新（同管理後台）</th>' : '', xf = X ? '<td class="ph-cx"></td><td class="ph-cx"></td>' : '';
    let h = '<div class="ph-cw"><table class="ph-ct"><thead><tr><th class="ph-cn">條件＼交易日</th>';
    let a = 0; for (let i = 1; i <= n; i++) if (i === n || C[i].m !== C[a].m) { h += '<th class="ph-cm" colspan="' + (i - a) + '">' + (+C[a].m.slice(5, 7)) + ' 月' + (i - a >= 5 ? '（→ ' + esc(ymAdd(C[a].m, 1)) + ' 持有）' : '') + '</th>'; a = i; }
    h += xh + '</tr><tr><th class="ph-cn"></th>' + C.map((c, i) => '<th class="ph-cd' + (c.now ? ' now' : '') + (i && C[i - 1].m !== c.m ? ' ms' : '') + '">' + (+c.d.slice(8, 10)) + '</th>').join('') + '</tr></thead><tbody>';
    const cell = (i, j, x, cl) => '<td class="' + cl + (C[i].now ? ' now' : '') + (i && C[i - 1].m !== C[i].m ? ' ms' : '') + '" data-i="' + i + '" data-j="' + j + '">' + x + '</td>';
    names.forEach((nm, j) => {
      h += '<tr' + (j === of ? ' class="ph-xr"' : '') + '><th class="ph-cn" title="' + esc(nm) + '">' + esc(nm) + (j >= of ? ' <small>（不計分）</small>' : '') + '</th>';
      for (let i = 0; i < n; i++) { const k = kOf(C[i]), r = k && k.rows[j]; h += i >= m ? cell(i, j, '', 'ph-c0') : !r ? cell(i, j, '', 'ph-cq') : cell(i, j, '<span class="sr-only">' + (r[2] ? '成立' : '不成立') + '</span>', r[2] ? 'ph-on' : 'ph-off'); }
      const x = xOf(nm); if (x) h += '<td class="ph-cx" title="' + esc(x[0]) + '">' + esc(x[0]) + '</td><td class="ph-cx ph-cxn" title="' + esc(x[1]) + '">' + esc(x[1]) + '</td>';
      h += '</tr>';
    });
    h += '</tbody><tfoot><tr><th class="ph-cn">成立項數（共 ' + of + ' 項計分）</th>' + C.map((c, i) => { const k = kOf(c); return cell(i, -1, i >= m || !k || k.votes == null ? '' : k.votes, 'ph-cv'); }).join('') + xf + '</tr>'
      + '<tr><th class="ph-cn">把當天收盤當月底 → 下月持有</th>' + C.map((c, i) => { const k = kOf(c); return cell(i, -2, '', i >= m || !k ? 'ph-c0' : 'ph-h ph-' + cls(k.w)); }).join('') + xf + '</tr></tfoot></table></div>';
    return h;
  }
  function tipCond(st, c, j) {
    const T = S.rules.holdingText, k = c.pt && c.pt.k && c.pt.k[st.id]; let h = '<b>' + esc(c.d) + (c.now ? (c.pre ? '（今天；美股還沒開盤）' : c.live ? '（今天，即時價）' : '（最新）') : '') + '</b>　QQQ ' + (+c.c).toFixed(2);
    if (!k) return h + '<br>計算中…';
    if (j >= 0 && k.rows[j]) h += '<br>' + esc(k.rows[j][0]) + '<br>數值 ' + esc(k.rows[j][1]) + ' → <b>' + (k.rows[j][2] ? '成立' : '不成立') + '</b>';
    return h + '<br>成立 ' + (k.votes == null ? '—' : k.votes) + '／' + k.of + ' 項 → ' + esc(ymAdd(c.m, 1)) + ' ' + esc(T(k.w)) + (c.pt.fin ? '（正式判斷）' : '（把這一天的' + (c.live ? '即時價' : '收盤') + '當月底）');
  }
  // 圖有沒有到最新日期，直接寫在說明列（2026-12-02 站主）：正常＝一句「資料到哪一天」；落後＝紅字寫明應該到哪一天、已經改讀哪個備援來源
  function statusNote(last) {
    try { const t = now(), need = lastClosed(S.rules, t, 25), have = S.R.length ? S.R[S.R.length - 1].d : '', T = session(S.rules, t), today = tpeDay(t), src = S.src || {};
      const via = Object.keys(src).filter(k => src[k] === 'main').length ? '（網站部署落後，這一頁已自動改讀 GitHub 上的最新資料）' : '';
      const soft = S.R.filter(r => r.soft).length;
      let h = '';
      if (have && have < need) h += ' <span class="msg err ph-stale">資料落後：美股 ' + esc(md(need)) + ' 已收盤，逐日資料只到 ' + esc(md(have)) + '；系統會自動補抓，補上後這張圖自動更新（最後一格仍是上方卡片的最新結果）。</span>';
      else h += ' <span class="ph-ok">收盤資料已到最新（美股 ' + esc(md(have)) + '）' + via + '。</span>';
      if (!last.pre && !last.zero && T > last.d && T > today) h += ' 美股下一個交易日是 ' + esc(md(T)) + '（今天台北 ' + esc(md(today)) + ' 美股沒有新的交易日）。';
      if (soft > 1) h += ' <span class="small">（行情檔與波動檔暫時不同步，' + soft + ' 個交易日用近似的波動計算，同步後自動重算）</span>';
      return h; } catch (e) { return ''; }
  }
  function draw() {
    if (!S || !S.host || !S.fhs) return; const C = cols(), T = S.rules.holdingText, done = S.R.slice(-MAXD).filter(r => have(r.d)).length, tot = Math.min(S.R.length, MAXD);
    if (!C.length) { S.host.innerHTML = '<p class="small">目前沒有可用的逐日資料，暫時無法畫出歷史走勢。</p>'; S.head.textContent = ''; return; }
    const last = C[C.length - 1];
    S.head.innerHTML = '最上方是<b>所有模型的總圖</b>' + (S.admin ? '，下面一個模型一張表：<b>每個條件的每日判斷狀態</b>（把當天的價格當作月底收盤，那個條件成不成立；只有管理員看得到）' : '，下面一個模型一張折線圖') + '；<b>每一格是一個交易日</b>（' + esc(C[0].d) + '～' + esc(last.d) + '，共 ' + C.length + ' 格）：那一天收盤後，下個月持有各種資產的機率。最後一個點是'
      + (last.pre ? '<b>今天</b>（美股 ' + esc(md(last.d)) + ' 這個交易日還沒開盤：用' + (last.live ? '最新成交價' : esc(md(last.from)) + ' 收盤') + '模擬，和上方卡片同一份計算；開盤後跟著 QQQ 即時價更新）' : last.live ? '今天的<b>即時</b>機率（和上方卡片同一份計算，開盤期間跟著 QQQ 即時價更新）' : last.zero ? '<b>今天</b>（已換月，' + esc(last.m) + ' 還沒有交易日：從 ' + esc(ymAdd(last.m, -1)) + ' 月底收盤模擬 ' + esc(ymAdd(last.m, 1)) + ' 持有的機率，和上方卡片同一份計算）' : '最新一個交易日') + '；每個月最後一個交易日那一點是正式判斷。每天自動多一個點。'
      + (done < tot ? ' <span class="ph-prog">過去的日子計算中 ' + done + '／' + tot + '…</span>' : '') + statusNote(last);
    if (S.host.querySelector('.fig') && BN.play && [...S.host.querySelectorAll('.fig')].some(f => BN.play.busy(f))) return;   // 正在播放動態走勢：播完再重畫
    const lv = [...new Set([].concat.apply([], S.VIS.map(st => st.levels)))].sort((a, b) => b - a);
    const all = S.VIS.length < 2 ? '' : '<div class="fig ph-fig ph-all" data-k="all"><p class="ftitle">所有模型的機率走勢</p><p class="fsub">顏色＝模型、線型＝持有的資產；同一個模型的各條線合計 100%</p>'
      + lineSvg('所有模型的歷史機率走勢', C, linesAll(), null, true)
      + '<p class="ph-leg ph-pick"><span class="ph-pk">勾選要顯示的模型：</span>' + S.VIS.map((st, k) => '<label><input type="checkbox" data-m="' + esc(st.id) + '"' + (showM(st.id) ? ' checked' : '') + '><span class="ph-dot" style="background:' + COLS[S.colorOf ? S.colorOf(st, k) : k % COLS.length] + '"></span>' + esc(st.id) + '</label>').join('')
      + '<button type="button" class="ph-allbtn" data-all="1">全選</button><button type="button" class="ph-allbtn" data-all="0">全不選</button></p>'
      + '<p class="ph-leg ph-pick"><span class="ph-pk">持有的資產：</span>' + lv.map(w => '<label><input type="checkbox" data-w="' + cls(w) + '"' + (showW(w) ? ' checked' : '') + '><svg class="ph-ls" viewBox="0 0 30 8" aria-hidden="true"><line x1="1" x2="29" y1="4" y2="4"' + (DASH(w) ? ' stroke-dasharray="' + DASH(w) + '"' : '') + '/></svg>' + esc(T(w)) + '</label>').join('') + '<span><span class="ph-dot ph-nowdot"></span>今天</span></p></div>';
    S.host.innerHTML = '<div class="ph-list">' + all + S.VIS.map((st, k) => {
      const p = last.pt && last.pt.p[st.id], best = p ? p.slice().sort((a, b) => b[1] - a[1])[0] : null;
      if (S.admin) { const kk = last.pt && last.pt.k && last.pt.k[st.id];
        return '<div class="fig ph-fig ph-one ph-condfig" data-k="' + k + '"><p class="ftitle">' + esc(st.id) + '｜每個條件的每日判斷狀態</p><p class="fsub">' + (kk ? '最新（' + esc(last.d) + (last.live ? ' 即時' : '') + '）：成立 ' + (kk.votes == null ? '—' : kk.votes) + '／' + kk.of + ' 項 → ' + esc(ymAdd(last.m, 1)) + ' ' + esc(T(kk.w)) : '計算中…') + (best ? '；模擬機率最可能 ' + esc(T(best[0])) + '（' + pc(best[1]) + '）' : '') + '</p>'
          + condHtml(st, C) + '<p class="ph-leg"><span><span class="ph-dot ph-on"></span>成立</span><span><span class="ph-dot ph-off"></span>不成立</span>' + st.levels.slice().sort((a, b) => b - a).map(w => '<span><span class="ph-dot ph-' + cls(w) + '"></span>' + esc(T(w)) + '</span>').join('') + '<span><span class="ph-dot ph-nowdot"></span>今天</span><span>只有管理員看得到這張表</span></p></div>'; }
      return '<div class="fig ph-fig ph-one" data-k="' + k + '"><p class="ftitle">' + esc(st.id) + '</p><p class="fsub">' + (best ? '最新（' + esc(last.d) + (last.live ? ' 即時' : '') + '）：' + esc(ymAdd(last.m, 1)) + ' 最可能 ' + esc(T(best[0])) + '（' + pc(best[1]) + '）' : '計算中…') + '</p>'
        + lineSvg(st.id + ' 歷史機率走勢', C, linesOf(st)) + '<p class="ph-leg">' + st.levels.slice().sort((a, b) => b - a).map(w => '<span><span class="ph-dot ph-' + cls(w) + '"></span>' + esc(T(w)) + '</span>').join('') + '<span><span class="ph-dot ph-nowdot"></span>今天' + '</span></p></div>';
    }).join('') + '</div><p class="small">說明：每一個點都是「回到那一天」用當天為止的價格與波動重新模擬（過去的日子每天 ' + N_HIST.toLocaleString('en-US') + ' 次，抽樣誤差最多約 ±0.8 個百分點；今天那一點和上方卡片相同）。用到金融環境數列的模型，過去月中的點是用現在已公布的數值重算，可能和當天畫面略有不同；月底那一點是正式判斷。這是估計，不是保證。</p>';
    S.host.querySelectorAll('.ph-fig').forEach(fig => {
      const isAll = fig.dataset.k === 'all', st = isAll ? null : S.VIS[+fig.dataset.k], svg = fig.querySelector('.ph-leg') ? fig.querySelector(':scope > svg') : fig.querySelector('svg'), ct = fig.querySelector('.ph-cw');
      if (isAll) {
        fig.addEventListener('change', e => { const b = e.target; if (!b || b.type !== 'checkbox') return; if (b.dataset.m) UI.m[b.dataset.m] = b.checked ? 1 : 0; else if (b.dataset.w) UI.w[b.dataset.w] = b.checked ? 1 : 0; else return; uiSave(); if (BN.play) BN.play.stop(); draw(); });
        fig.addEventListener('click', e => { const b = e.target.closest && e.target.closest('.ph-allbtn'); if (!b) return; S.VIS.forEach(x => { UI.m[x.id] = +b.dataset.all; }); uiSave(); if (BN.play) BN.play.stop(); draw(); });
      }
      if (ct) {   // 條件狀態表
        const showC = e => { const td = e.target.closest && e.target.closest('td[data-i]'); if (!td || !BN.tip) return; const pt = e.touches ? e.touches[0] : e; BN.tip.show(tipCond(st, C[+td.dataset.i], +td.dataset.j), pt.clientX, pt.clientY); };
        fig.addEventListener('mousemove', showC); fig.addEventListener('touchstart', showC, { passive: true }); fig.addEventListener('mouseleave', () => BN.tip && BN.tip.hide());
        if (BN.play && C.length >= 2) { try { BN.play.attach(fig, { n: C.length, target: () => fig.querySelector('.ph-cw'), frame: i => condHtml(st, C, i + 1), label: i => C[i].d + '（第 ' + (i + 1) + '／' + C.length + ' 個交易日）' }); } catch (e) { /* 播放功能出錯不影響原表 */ } }
        return;
      }
      const show = e => { const r = e.target.closest && e.target.closest('.ph-hit'); if (!r || !BN.tip) return; const pt = e.touches ? e.touches[0] : e; BN.tip.show(isAll ? tipAll(C[+r.dataset.i]) : tipOf(st, C[+r.dataset.i]), pt.clientX, pt.clientY); };
      fig.addEventListener('mousemove', show); fig.addEventListener('touchstart', show, { passive: true }); fig.addEventListener('mouseleave', () => BN.tip && BN.tip.hide());
      if (BN.play && C.length >= 2) { try { BN.play.attach(fig, { n: C.length, target: svg, frame: i => isAll ? lineSvg('', C, linesAll(), i + 1, true) : lineSvg('', C, linesOf(st), i + 1), label: i => C[i].d + '（第 ' + (i + 1) + '／' + C.length + ' 個交易日）' }); } catch (e) { /* 播放功能出錯不影響原圖 */ } }
    });
  }
  // 過去的日子：由新到舊，一次算一天（不卡住畫面），每算完幾天重畫一次並存檔
  function work() {
    if (!S) return; const my = S;
    const t = (() => { for (let i = S.R.length - 1, k = 0; i >= 0 && k < MAXD; i--, k++) if (!have(S.R[i].d)) return i; return -1; })();
    if (t < 0) { saveCache(); draw(); return; }
    if (document.hidden) { S.T = setTimeout(work, 2000); return; }
    try { const pt = BN.probhist.core.point(S.rules, S.market, S.R, t, S.fhs, ids(), N_HIST, !!S.admin); ids().forEach(id => { if (!pt.p[id]) pt.miss = true; }); S.pts.set(S.R[t].d, pt); }
    catch (e) { S.pts.set(S.R[t].d, { d: S.R[t].d, c: S.R[t].c, m: S.R[t].d.slice(0, 7), p: {}, miss: true, n: 0 }); }
    S.todo = (S.todo || 0) + 1;
    if (S.todo % 4 === 0) { draw(); saveCache(); }
    S.T = setTimeout(() => { if (S === my) work(); }, 20);
  }
  // 管理員本人才看得到每個條件（2026-11-22 站主：只有管理員可以看到模型的判斷條件）：和每日市場分析的管理員專區同一套核對——
  // 帳號檔裡是管理員，而且這次登入的個人金鑰解得開「查看密碼」的私鑰；會員把瀏覽器裡的身分改成管理員過不了這一關
  async function isAdmin(s) {
    try { if (!s || s.role !== 'admin') return false;
      const db = await BN.auth.fetchAccounts(), rec = (db.accounts || []).find(a => a.user === s.user);
      if (!rec || rec.role !== 'admin' || rec.active === false) return false;
      const v = db.view; if (!v || !v.priv) return true; if (v.owner !== s.user || !s.uk) return false;
      await BN.auth.aesDec(BN.auth.b64.dec(s.uk), v.priv.iv, v.priv.ct); return true;
    } catch (e) { return false; }
  }
  // 條件表右邊的「更新頻率／下次更新」（只有管理員）：資料和算法都和管理後台訊號明細相同；開著的時候每 2 分鐘重讀一次（官方公布後網站抓到了沒），每分鐘重算一次文字
  async function loadNext(my) {
    if (!my.admin || !BN.sigpie || !BN.sigpie.next) return;
    const get = p => fetch(p + '?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
    const [tj, cal, st] = await Promise.all([get('data/daily-topics.json'), get('data/release-calendar.json'), get('data/macro-status.json')]);
    if (S !== my) return;
    if (!tj || !Array.isArray(tj.topics)) { if (!my.nxSrc) my.nx = null; return; }   // 分類表讀不到就分不出哪些是官方數據：不顯示這兩欄（有舊的就沿用），不亂標
    const topics = tj.topics, re = topics.filter(x => x && x.rule).map(x => { try { return new RegExp(x.rule); } catch (e) { return null; } }).filter(Boolean);
    my.nxSrc = { cal, topics, status: st, re };
    calcNext(my);
  }
  function calcNext(my) {
    const o = my.nxSrc; if (!o) return;
    try { const N = BN.sigpie.next(my.rules, my.market, { cal: o.cal, topics: o.topics, status: o.status }); my.nx = { N, isMacro: l => o.re.some(r => r.test(l)) }; } catch (e) { my.nx = null; }
  }
  // 會員專區呼叫：o＝{ host, head, rules, market, VIS, sess }
  BN.probhist.mount = async function (o) {
    if (S && S.T) clearTimeout(S.T);
    if (S && S.NT) clearInterval(S.NT);
    if (S && S.CT) clearInterval(S.CT);
    const keep = S && S.live;
    S = Object.assign({ pts: new Map(), live: keep || null, R: [] }, o);
    if (!o.VIS.length) { o.host.innerHTML = ''; o.head.textContent = '—'; return; }
    o.head.textContent = '載入逐日資料…';
    try {
      const get = p => fetch(p + '?t=' + Date.now(), { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error(p + ' ' + r.status); return r.json(); });
      const getF = p => (BN.freshJSON ? BN.freshJSON(p) : get(p));   // 網站那一份和 GitHub main 那一份取比較新的
      const [daily, fhs] = await Promise.all([getF('data/market_daily.json'), getF('data/qqq_fhs.json')]);
      S.src = { daily: daily.__src, fhs: fhs.__src, market: o.market && o.market.__src };
      S.fhs = fhs; S.R = rows(o.market, daily, fhs);
      try { const reg = await BN.auth.strategies(), ix = { fund: 0, sat: 1, sat2: 2, sat3: 3 }; S.colorOf = (st, k) => { const r = reg.find(x => x.code === st.id); return r && ix[r.role] != null ? ix[r.role] : 4 + k % 4; }; } catch (e) { /* 讀不到登記：照順序配色 */ }
      // 已有的那些日子的機率，只留這個帳號看得到的模型
      S.admin = await isAdmin(o.sess); uiLoad();
      await loadCache(); S.pts.forEach(pt => { for (const id in pt.p) if (ids().indexOf(id) < 0) delete pt.p[id]; });
      draw(); S.T = setTimeout(work, 400);
      // 每分鐘看一次要不要多一格（台北換日、美股收盤後「今天」變成下一個交易日）：格子的日期有變才重畫
      { const my = S, sig = () => { const C = cols(); return C.length + '|' + (C.length ? C[C.length - 1].d + (C[C.length - 1].pre ? 'p' : '') : ''); }; let was = sig();
        if (S.CT) clearInterval(S.CT);
        my.CT = setInterval(() => { if (S !== my) { clearInterval(my.CT); return; } if (document.hidden) return; const s = sig(); if (s !== was) { was = s; draw(); } }, 60000); }
      if (S.admin) { const my = S; let tick = 0;
        loadNext(my).then(() => { if (S === my) draw(); });
        my.NT = setInterval(() => { if (S !== my) { clearInterval(my.NT); return; } if (document.hidden) return;
          if (++tick % 2 === 0) loadNext(my).then(() => { if (S === my) draw(); }); else { calcNext(my); draw(); } }, 60000); }
    } catch (e) { o.host.innerHTML = '<p class="msg err">歷史機率走勢載入失敗：' + esc(e.message || e) + '</p>'; o.head.textContent = ''; }
  };
  // 上方卡片每次算出新的機率就呼叫：F＝rules.forecast 的結果（或正式判斷），mk＝當時用的市場資料，lv＝即時報價（沒有就是最新收盤）
  BN.probhist.live = function (F, mk, lv, fin, detail) {
    if (!mk || !mk.current || !F) return;
    const p = {}; for (const id in F.probs) p[id] = F.probs[id].map(x => [x.w, x.p]);
    // 換月後新月份還沒有交易日（assets/mroll.js）：這一格是「今天」（台北日期），不蓋掉上個月最後一個交易日那一格（那一格是正式判斷）
    const d = mk.current.days === 0 && mk.roll && mk.roll.today ? mk.roll.today : mk.asof;
    const L = { d, c: mk.current.c, m: mk.current.m, p, n: F.n, fin: !!fin, live: !!(lv && lv.ph !== 'close'), zero: mk.current.days === 0 };
    if (detail) { L.k = {}; for (const id in detail) L.k[id] = condOf(detail[id]); }   // 只有管理員的畫面會用到
    if (S && S.host) { S.live = L; draw(); } else S = { live: L };
  };
})();
