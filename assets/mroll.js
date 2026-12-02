/* BNASDAQ｜換月（2026-12-01 站主：「為何跨月沒有更新本月持有及下月預測，我要每個月的第一天的 00:00 自動更新跟模型持有資產有關的所有網站顯示」）
   原因：data/market.json 的「進行中月份」(current) 要等下個月第一個交易日的資料進來才換（scripts/fetch_market.py：完整月＝資料裡已出現下一個月的交易日），
        會員專區、管理後台、每日市場分析的「本月／下月」都跟著它，所以月底收盤後到下個月第一個交易日收盤前（約 1～3 天）還把上個月當「本月」。
   做法（在瀏覽器裡看台北時間，不靠排程）：台北時間一進入新的月份（每月 1 日 00:00）就換月，開著的頁面也會在那一刻自動重畫——
     state＝'final'  ：資料月份 M 的最後一個交易日已收盤，而且網站資料是收盤後抓的（market.json 的 current.final；舊檔沒有這個欄位時看 updated 是否在那一天美東 16:10 之後）
                       → M 接成完整月；本月＝M＋1（持有＝M 月底的正式判斷）、下個月＝M＋2（從 M 月底收盤模擬 M＋1 的每一個交易日）。
     state＝'closed' ：即時報價顯示 M 最後一個交易日已收盤，網站資料還沒抓到（收盤後 10～15 分鐘）→ 用正規時段收盤價算；資料到了自動變 'final'。
     state＝'pending'：M 最後一個交易日還沒收盤（月底最後一天是交易日時，台北 1 日 00:00 到美股收盤：夏令 04:00、冬令 05:00）
                       → 同樣換月，但 M＋1 的持有標「待定案」：用最新價格（開盤期間＝QQQ 即時價）當作 M 月底收盤推算，收盤後自動定案。
     state＝'stale'  ：網站資料停在兩個月以前（停更）→ 不換月，頁面提醒資料停更。
     state＝'none'   ：還在資料的月份裡（平常的日子）→ 和以前一樣。
   換月後給會員規則用的 market 是複本：ext 多接 M、current＝M＋1 而且還沒有交易日（days 0；H＝0、L＝最大值＝「還沒有高低點」——
     規則的 provisional／flips／forecast 都用 max(H, 價格)、min(L, 價格)，所以第一個價格就是高低點；daily 保留 M 的逐日收盤，模擬的起始波動才接得上）。
   月底最後一個交易日收盤後的美股盤後時段：月底收盤＝正規時段收盤價，盤後成交不算進月底判斷（平常的日子照舊用盤後成交當最新價格）。
   公開檔，不含任何策略內容：只用到登入後解密的會員規則的 tradingDaysLeft（交易日曆）。
   用法：
     BN.mroll.view(market, rules, { live, now }) → { mk, info }
       mk：給 rules.latest／forecast 用的市場資料；info：{ rolled, state, month（本月＝資料月份或換月後的新月份）, from, last（M 最後一個交易日）,
             closeAt（那一天美股收盤的毫秒）, first／execAt（新月份第一個交易日與開盤換倉時間）, missing（M 還沒進資料的交易日數）, fin（沒換月時：最新一天已收盤定案）, today }
     BN.mroll.closed(market)        market.json 最新一天是不是收盤後抓的
     BN.mroll.watch(fn)             台北換月那一刻（每月 1 日 00:00:01）＋每 60 秒＋回到頁面時呼叫 fn（呼叫端自己比對有沒有變）
     BN.mroll.poll(cur, fn)         每 5 分鐘重讀 data/market.json，比 cur() 新就呼叫 fn(新資料)
     BN.mroll.key(info, market)     畫面要不要整個重畫的比對字串
     BN.mroll.say(info)             給畫面用的一句話說明（換月、待定案…）；沒換月回 ''
     BN.mroll.tpe(ms)／md(日期)／ym(月份, k)／firstTD(rules, 月份)／lastTD(rules, 月份) */
(function () {
  'use strict';
  const BN = window.BN = window.BN || {};
  if (BN.mroll) return;
  const p2 = v => String(v).padStart(2, '0');
  const ym = (m, k) => { const t = +m.slice(0, 4) * 12 + (+m.slice(5, 7)) - 1 + k; return String(Math.floor(t / 12)).padStart(4, '0') + '-' + p2(t % 12 + 1); };
  const addDay = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const tpeDay = ms => new Date(ms + 8 * 36e5).toISOString().slice(0, 10);
  const WD = '日一二三四五六';
  const tpe = ms => { const z = new Date(ms + 8 * 36e5); return (z.getUTCMonth() + 1) + '/' + z.getUTCDate() + '（' + WD[z.getUTCDay()] + '）' + p2(z.getUTCHours()) + ':' + p2(z.getUTCMinutes()); };
  const md = s => { const d = new Date(s + 'T00:00:00Z'); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + '（' + WD[d.getUTCDay()] + '）'; };
  const clock = () => (BN.liveq && BN.liveq.now ? BN.liveq.now() : Date.now());   // 即時報價讀到伺服器時間時會校正本機時鐘
  function etOffset(ms) {   // 美東時間比 UTC 慢幾小時（冬令 5、夏令 4）
    try { const s = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' }).formatToParts(new Date(ms)).find(p => p.type === 'timeZoneName').value; const m = s.match(/GMT([+-]\d+)/); return m ? -(+m[1]) : 5; } catch (e) { return 5; }
  }
  const etMs = (d, h, mi) => { const [y, mo, dd] = d.split('-').map(Number), g = Date.UTC(y, mo - 1, dd, h, mi || 0); return g + etOffset(g) * 36e5; };   // 美東 d 那一天 h:mi 的 UTC 毫秒
  const isTD = (rules, s) => { const wd = new Date(s + 'T00:00:00Z').getUTCDay(); if (wd === 0 || wd === 6) return false; try { return rules.tradingDaysLeft(addDay(s, -1), s.slice(0, 7)) - rules.tradingDaysLeft(s, s.slice(0, 7)) === 1; } catch (e) { return true; } };
  const lastTD = (rules, m) => { const [y, mm] = m.split('-').map(Number); let s = new Date(Date.UTC(y, mm, 0)).toISOString().slice(0, 10); for (let k = 0; k < 10 && !isTD(rules, s); k++) s = addDay(s, -1); return s; };
  const firstTD = (rules, m) => { let s = m + '-01'; for (let k = 0; k < 10 && !isTD(rules, s); k++) s = addDay(s, 1); return s; };

  // market.json 最新一天的收盤是不是已經定案（收盤後才抓的）：fetch_market.py 寫的 current.final；舊檔沒有這個欄位時，看抓資料的時間是否在那一天美東 16:10 之後
  function closed(market) {
    const cu = market && market.current; if (!cu || !market.asof) return false;
    if (cu.final === true || cu.final === false) return cu.final;
    const up = Date.parse(market.updated || ''); return up === up && up >= etMs(market.asof, 16, 10);
  }
  // 即時報價換進 market（BN.liveq.qqqMarket）；月底最後一個交易日已收盤時，月底收盤用正規時段收盤價（盤後時段 get() 回的是盤後成交）
  function liveOf(market, rules, last) {
    const LQ = BN.liveq; if (!LQ || !LQ.qqqMarket) return null;
    try {
      const q = LQ.get ? LQ.get('QQQ', 'US') : null;
      if (q && q.ses === last && (q.ph === 'post' || q.ph === 'close')) {
        const c = q.ph === 'close' ? q : LQ.closeOf ? LQ.closeOf('QQQ', 'US') : null;
        if (!c || c.ses !== last || !(c.p > 0)) return null;
        const mk = LQ.qqqMarket(market, { q: Object.assign({}, c, { ph: 'close' }) }); if (mk && q.ph === 'post') mk.live.post = q.p;   // 盤後成交只拿來顯示
        return mk;
      }
      // 即時報價已經是下個月第一個交易日（網站還沒抓到月底收盤）：它的「前一交易日收盤」就是月底收盤
      if (q && q.ses > last && q.ref > 0 && q.ses === firstTD(rules, ym(last.slice(0, 7), 1)))
        return LQ.qqqMarket(market, { q: { code: 'QQQ', mk: 'US', p: q.ref, ref: q.ref, chg: 0, t: q.t, at: q.at, ses: last, ph: 'close', src: (q.src || '') + '（前一交易日收盤）' } });
      return LQ.qqqMarket(market);
    } catch (e) { return null; }
  }
  // M 接成完整月、current＝nm 而且還沒有交易日（見檔頭）
  function roll(m, nm, last) {
    const cu = m.current, mk = Object.assign({}, m);
    mk.ext = (m.ext || []).concat([{ m: cu.m, U: cu.U, H: cu.H, L: cu.L, o: cu.o, c: cu.c, src: cu.src, days: cu.days }]);
    mk.current = { m: nm, U: cu.U, H: 0, L: Number.MAX_VALUE, o: cu.c, c: cu.c, src: cu.src, days: 0, asof: last, daily: (cu.daily || []).map(x => ({ d: x.d, c: x.c, U: x.U })) };
    mk.asof = last;
    return mk;
  }
  function view(market, rules, opt) {
    opt = opt || {};
    const t = opt.now != null ? +opt.now : clock(), cu = market && market.current, today = tpeDay(t);
    if (!cu || !cu.m || !rules || typeof rules.tradingDaysLeft !== 'function') return { mk: market, info: { rolled: false, state: 'none', today } };
    const M = cu.m, nm = ym(M, 1), tm = today.slice(0, 7), last = lastTD(rules, M), lv = opt.live ? liveOf(market, rules, last) : null;
    if (tm <= M || tm > nm) {   // 還在資料的月份裡（或資料停更：不換月）
      const mk = lv || market, left = rules.tradingDaysLeft(mk.asof, M), fin = left === 0 && (mk.live ? mk.live.ph === 'close' : closed(market));
      return { mk, info: { rolled: false, state: tm > nm ? 'stale' : 'none', month: M, last, closeAt: etMs(last, 16), fin, left, today } };
    }
    let base = market, src = 'data', state = 'pending';
    if (market.asof >= last && closed(market)) state = 'final';
    else if (lv && lv.current && lv.current.m === M) { base = lv; src = 'live'; if (lv.asof >= last && lv.live && lv.live.ph === 'close') state = 'closed'; }
    const first = firstTD(rules, nm), info = { rolled: true, state, src, from: M, month: nm, last, closeAt: etMs(last, 16), first, execAt: etMs(first, 9, 30), missing: rules.tradingDaysLeft(base.asof, M), today };
    let mk = roll(base, nm, last);
    if (state === 'final') delete mk.live;
    mk.roll = info;
    if (state === 'final' && opt.live && BN.liveq && BN.liveq.qqqMarket) { try { const m2 = BN.liveq.qqqMarket(mk); if (m2) mk = m2; } catch (e) { /* 照舊 */ } }   // 新月份已經有即時成交（1 日美股盤前起）
    return { mk, info };
  }
  // 要不要整頁重畫：換月、定案狀態、資料換到新的一天、最新一天變成收盤後的資料（同一天的盤中更新不算）
  const key = (info, market) => [info.rolled ? 1 : 0, info.state, info.month, market && market.asof, closed(market) ? 1 : 0].join('|');
  // 一句話說明（沒換月、平常的日子回 ''）
  function say(info) {
    if (!info) return '';
    if (info.state === 'stale') return '市場資料停在 ' + (info.month || '') + '，網站資料更新後才會換月；下面仍是 ' + (info.month || '') + ' 的結果。';
    if (!info.rolled) return '';
    const M = info.from, N = info.month, cl = '台北 ' + tpe(info.closeAt);
    if (info.state === 'final') return '已換月（台北 ' + N + ' 起）：本月持有＝' + M + ' 月底收盤後的正式判斷，下個月＝' + ym(N, 1) + '。';
    if (info.state === 'closed') return '已換月：' + M + ' 最後一個交易日（' + md(info.last) + '）已收盤，本月持有先用收盤價計算；網站抓到官方收盤資料後自動確認（通常收盤後 15 分鐘內）。';
    const px = info.src === 'live' ? ' QQQ 即時價' : '網站最新價格';
    if (clock() >= info.closeAt + 6e5) return '已換月：' + M + ' 最後一個交易日（' + md(info.last) + '）已在 ' + cl + ' 收盤，網站正在抓收盤資料；抓到前本月持有「待定案」，先用' + px + '推算。';
    return '已換月：' + M + ' 最後一個交易日（' + md(info.last) + '）美股還沒收盤（' + cl + ' 收盤），所以本月持有「待定案」——先用' + px + '當作 ' + M + ' 月底收盤推算，收盤後自動定案。'
      + (info.missing > 0 ? '（網站資料還差 ' + info.missing + ' 個交易日）' : '');
  }
  // 網站重新部署後，開著的頁面還在跑舊程式（2026-12-01 站主回報「管理後台沒更新」：那一頁是部署前載入的）。
  //   每 10 分鐘讀一次這一頁的 HTML，和這一頁實際載入的程式比對：帶版本號（?v=，scripts/stamp_assets.py）的 script／樣式表、
  //   內嵌 script 的內容；HTML 其他部分和這一頁開啟後第一次讀到的不同也算；1 分鐘後再讀一次確認 → 網站已更新
  //   → 左下角提示，提示出現後至少 2 分鐘、而且 2 分鐘沒有操作才自動重新整理（頁面在背景時，回到頁面就重新整理）；
  //   編輯者模式或對話框開著時只提示、不自動重新整理。同一版已經重新整理過一次還是舊的（快取）就不再重整，避免一直重新整理。
  function fresh() {
    if (fresh.on || typeof document === 'undefined' || !document.scripts || typeof DOMParser === 'undefined') return; fresh.on = true;
    const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
    const V = /^assets\/[^"?]+\?v=[0-9a-f]+$/;
    // 一份文件用到的程式：版本號 script、版本號樣式表、每一段內嵌 script 的內容雜湊
    const sig = d => [...new Set([
      ...[...d.querySelectorAll('script[src]')].map(x => x.getAttribute('src') || '').filter(x => V.test(x)),
      ...[...d.querySelectorAll('link[rel="stylesheet"][href]')].map(x => x.getAttribute('href') || '').filter(x => V.test(x)),
      ...[...d.querySelectorAll('script:not([src])')].map(x => (x.textContent || '').trim()).filter(Boolean).map(t => 'inline:' + hash(t))])].sort();
    // HTML 寫的每一項，這一頁都有＝程式是新的；頁面自己後來加進來的 script（編輯者模式、預先載入規則）不算
    const has = list => { const d = new Set(sig(document)); return list.every(x => d.has(x)); };
    if (!sig(document).some(x => V.test(x))) return;
    let act = Date.now(), base = '', stale = null, last = 0, shown = 0, pend = '', qAt = -1e15;
    ['pointerdown', 'keydown', 'input', 'scroll'].forEach(ev => addEventListener(ev, () => { act = Date.now(); }, { passive: true, capture: true }));
    const busy = () => document.documentElement.classList.contains('ed-on') || !!document.querySelector('dialog[open]');
    const go = () => { try { sessionStorage.setItem('bn-fresh', JSON.stringify(stale)); } catch (e) { /* 略過 */ } location.reload(); };
    const read = async () => { const r = await fetch(location.pathname + '?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); const h = await r.text(); return { v: sig(new DOMParser().parseFromString(h, 'text/html')), h: hash(h) }; };
    const tried = () => { try { return JSON.parse(sessionStorage.getItem('bn-fresh') || 'null'); } catch (e) { return null; } };
    const tick = async () => {
      if (stale) { if (!busy() && (document.hidden || Date.now() - Math.max(act, shown) > 120e3)) go(); return; }
      if (document.hidden || Date.now() - last < 10 * 6e4) return; last = Date.now();
      try {
        const g = await read(); if (!g.v.some(x => V.test(x))) return;
        if (!base) base = g.h;
        if (has(g.v) && g.h === base) { pend = ''; return; }
        const k = hash(g.v.join('|')) + '#' + g.h, t = tried();
        if (t && t.k === k) return;                  // 這一版已經重新整理過一次（拿到的還是舊的）→ 不再重整
        // 1 分鐘後再讀一次，兩次一樣才算更新（每次讀都不一樣的內容，例如中間的伺服器每次塞不同的 script，不算更新、也不會改成每分鐘讀）
        if (k !== pend) { pend = k; if (Date.now() - qAt > 10 * 6e4) { qAt = Date.now(); last = Date.now() - 10 * 6e4 + 60e3; } return; }   // 1 分鐘確認：每 10 分鐘最多一次
        stale = { k, v: g.v }; shown = Date.now();
        const box = document.createElement('p'); box.className = 'msg ok'; box.id = 'bn-fresh'; box.setAttribute('role', 'status');
        box.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:9999;max-width:min(560px,calc(100% - 24px));margin:0;box-shadow:0 4px 18px rgba(0,0,0,.25);background:linear-gradient(rgba(31,122,58,.07),rgba(31,122,58,.07)),var(--paper,#fff)';   // 不透明：不要和底下的字疊在一起
        box.innerHTML = '網站已更新到新版：2 分鐘沒有操作會自動重新整理。 <button type="button" class="btn line">立刻重新整理</button>';
        box.querySelector('button').addEventListener('click', go); document.body.appendChild(box);
      } catch (e) { /* 下一次再試 */ }
    };
    { const t = tried(); if (t && Array.isArray(t.v) && has(t.v)) try { sessionStorage.removeItem('bn-fresh'); } catch (e) { /* 略過 */ } }   // 已經是新版
    last = Date.now() - 10 * 6e4 + 5000;   // 開啟 5 秒後先讀一次
    setInterval(tick, 30000); setTimeout(tick, 5500);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { if (stale && !busy()) go(); else tick(); } });
  }
  // 下一個「台北每月 1 日 00:00」
  const nextStart = t => { const z = new Date(t + 8 * 36e5); return Date.UTC(z.getUTCFullYear(), z.getUTCMonth() + 1, 1) - 8 * 36e5; };
  function watch(fn, every) {
    fresh();
    const fire = () => { try { fn(); } catch (e) { /* 下一次再試 */ } };
    let tm = 0;
    const arm = () => { clearTimeout(tm); const t = clock(), ms = nextStart(t) - t + 1000; if (ms < 20 * 864e5) tm = setTimeout(() => { fire(); setTimeout(arm, 5000); }, Math.max(1000, ms)); else tm = setTimeout(arm, 10 * 864e5); };
    setInterval(() => { if (!document.hidden) fire(); }, every || 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { fire(); arm(); } });
    arm();
  }
  // 開著的頁面每 5 分鐘重讀 data/market.json：比目前的新（月底收盤、或新的一天）才回呼
  function poll(cur, fn, every) {
    let busy = false;
    const tick = async () => {
      if (busy || document.hidden) return; busy = true;
      try { const m = BN.freshJSON ? await BN.freshJSON('data/market.json') : await fetch('data/market.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null), o = cur() || {};   // 網站那一份和 GitHub main 那一份取比較新的（部署卡住時也換得到新的一天）
        if (m && m.current && m.asof && ((m.asof > (o.asof || '')) || (m.asof === o.asof && (m.updated || '') > (o.updated || '')))) fn(m); } catch (e) { /* 下一次再試 */ } finally { busy = false; }
    };
    setInterval(tick, every || 5 * 6e4);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
    return tick;
  }
  BN.mroll = { view, closed, watch, poll, key, say, tpe, md, ym, firstTD, lastTD, etMs, today: () => tpeDay(clock()), clock };
})();
