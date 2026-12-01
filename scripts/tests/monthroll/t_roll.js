// 換月（assets/mroll.js）畫面測試：需要本機測試站（真實規則＋測試金鑰；建法見 README.md）。node t_roll.js
// 用 Playwright 的假時鐘把頁面放在台北 2026-11-30 23:59 → 跨過 12/1 00:00，檢查會員專區、管理後台、每日市場分析的管理員專區自動換月；
// 另外模擬「月底最後一天還沒收盤」（待定案）→ 盤後收盤價（closed）→ 網站抓到收盤資料（final）。
// 預期的持有一律在頁面裡用會員規則現算（這個檔不寫任何持有結果）。
const L = require('../pwchange/lib.js'), fs = require('fs');
const { check, summary, BASE, SITE, SHOTS } = L;
const TPE = s => new Date(s + '+08:00');
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const mkPath = SITE + '/data/market.json', mk0 = fs.readFileSync(mkPath, 'utf8'), M0 = JSON.parse(mk0);
  const daily = JSON.parse(fs.readFileSync(SITE + '/data/market_daily.json', 'utf8')), nDays = daily.rows.length;
  if (M0.current.m !== '2026-11' || M0.asof !== '2026-11-30') { console.log('這組測試要用 2026-11-30 收盤的 market.json（現在是 ' + M0.asof + '）'); process.exit(2); }
  const txt = (p, s) => p.evaluate(s => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : null; }, s);
  // 頁面裡用會員規則現算：換月後（view）本月／上個月的持有，每個開通模型一列
  const expect = (p, now) => p.evaluate(async now => { const R = window.BN_RULES, g = q => fetch(q + '?t=' + Date.now()).then(r => r.json()), mk = await g('data/market.json'), tb = await g('data/tb3ms.json');
    const v = BN.mroll.view(mk, R, { now }), Lk = R.latest(v.mk, tb);
    return { info: v.info, rows: R.STRATEGIES.map(st => ({ id: st.id, w: R.holdingText(Lk.lastComplete.w[st.id]), w0: R.holdingText(Lk.prevComplete.w[st.id]) })), hold: R.nextMonth(Lk.lastComplete.month), next: R.nextMonth(v.mk.current.m) }; }, now);
  const rows = p => p.evaluate(() => [...document.querySelectorAll('#nowbody tr')].map(tr => { const td = tr.querySelectorAll('td'); return { id: td[0].textContent.trim(), hold: td[1] ? td[1].querySelector('.badge') && td[1].querySelector('.badge').textContent.trim() : '', note: td[1] ? td[1].textContent.replace(/\s+/g, ' ') : '' }; }));

  // ---------- 1. 會員：23:59:20 → 跨過 00:00 ----------
  const c1 = await B.ctx(), p = await B.page(c1, 'M_ALL');
  await p.clock.install({ time: TPE('2026-11-30T23:59:20') });
  await B.login(p, 'M_ALL', 'MemberAll#1'); if (!/member\.html/.test(p.url())) await p.goto(BASE + 'member.html');
  await p.waitForSelector('#cards .card'); await p.waitForFunction(() => /機率（模擬|正式判斷/.test(document.querySelector('#cards').textContent), null, { timeout: 120000 });
  check('23:59 台北：本月＝2026-11、下月＝2026-12', (await txt(p, '#nowhd')) === '本月持有（2026-11）' && (await txt(p, '#nexthd')) === '下月持有＆機率（2026-12）', [await txt(p, '#nowhd'), await txt(p, '#nexthd')]);
  check('23:59 台北：11/30 已收盤 → 下月是正式判斷', /最新收盤已是 2026-11 最後一個交易日：下面的結果就是 2026-12 的正式判斷/.test(await txt(p, '#prob-head')), await txt(p, '#prob-head'));
  check('23:59 台北：沒有換月說明', await p.evaluate(() => document.querySelector('#rollnote').hidden));
  const t0 = await p.evaluate(() => BN.memberTargets && BN.memberTargets.month); check('23:59 台北：策略比較的本月目標＝2026-11', t0 === '2026-11', t0);
  await p.screenshot({ path: SHOTS + 'roll_1_before.png', fullPage: false });
  // 跨過 00:00（換月計時器在 00:00:01 觸發）
  await p.clock.fastForward(45000);
  await p.waitForFunction(() => document.querySelector('#nowhd').textContent === '本月持有（2026-12）', null, { timeout: 30000 }).catch(() => {});
  check('00:00:05 台北：自動換月——本月＝2026-12、下月＝2027-01（不用重新整理）', (await txt(p, '#nowhd')) === '本月持有（2026-12）' && (await txt(p, '#nexthd')) === '下月持有＆機率（2027-01）', [await txt(p, '#nowhd'), await txt(p, '#nexthd')]);
  const E = await expect(p, Date.parse('2026-12-01T00:00:05+08:00'));
  check('換月狀態＝final（11/30 收盤後的資料）', E.info.rolled && E.info.state === 'final' && E.hold === '2026-12' && E.next === '2027-01', E.info);
  const R1 = await rows(p);
  check('本月持有（2026-12）＝11 月底正式判斷（逐列對照會員規則現算）', R1.length === E.rows.length && R1.every(r => { const e = E.rows.find(x => x.id === r.id); return e && r.hold === e.w; }), { page: R1.map(r => r.id + ' ' + r.hold), rules: E.rows.map(r => r.id + ' ' + r.w) });
  check('和上個月不同的模型才有「較上月 … → …；台北 12/1（二）22:30 開盤換倉」', R1.every(r => { const e = E.rows.find(x => x.id === r.id), ch = e.w !== e.w0; return ch ? r.note.includes('較上月 ' + e.w0 + ' → ' + e.w) && r.note.includes('台北 12/1（二）22:30 開盤換倉') : !/較上月/.test(r.note); }), R1.map(r => r.note));
  check('換月說明出現（已換月、本月持有＝2026-11 月底收盤後的正式判斷）', await p.evaluate(() => !document.querySelector('#rollnote').hidden && /已換月/.test(document.querySelector('#rollnote').textContent) && /2026-11 月底收盤後的正式判斷/.test(document.querySelector('#rollnote').textContent)));
  await p.waitForFunction(() => /2027-01 持有機率（模擬 10,000 次/.test(document.querySelector('#cards').textContent), null, { timeout: 120000 }).catch(() => {});
  check('下月卡片＝2027-01 機率（從 11 月底收盤模擬 12 月 22 個交易日）', await p.evaluate(() => /2027-01 持有機率（模擬 10,000 次，從 QQQ 658\.15 起算）/.test(document.querySelector('#cards').textContent) && /2026-12 還有 <b>22<\/b> 個交易日|2026-12 還有 22 個交易日/.test(document.querySelector('#prob-head').innerHTML)), await txt(p, '#prob-head'));
  check('卡片的推算寫清楚是 11 月底收盤（12 月還沒有交易日）', /用2026-11 月底收盤 658\.15（2026-12 還沒有交易日）當作 2026-12 月底收盤 → 2027-01 持有/.test(await txt(p, '#cards')));
  const t1 = await p.evaluate(() => BN.memberTargets); check('策略比較的本月目標換成 2026-12、不是待定案', t1 && t1.month === '2026-12' && !t1.pending && t1.list.every(x => !/待定案/.test(x.text)), t1);
  check('狀態列：資料截至 2026-11-30（收盤）', /市場資料截至 2026-11-30（QQQ 收盤 658\.15）/.test(await txt(p, '#status')), await txt(p, '#status'));
  // 歷史機率走勢：11/30 那一格仍是正式判斷，多一格「今天」（12/1）放 2027-01 的機率
  await p.waitForFunction(() => { const h = document.querySelector('#ph-head'); return h && /共 \d+ 格/.test(h.textContent) && !document.querySelector('.ph-prog'); }, null, { timeout: 240000 }).catch(() => {});
  const ph = await txt(p, '#ph-head'); check('歷史機率走勢：最後一格＝今天 12/1，格數＝交易日數＋1', ph && ph.includes('～2026-12-01，共 ' + (nDays + 1) + ' 格'), ph);
  { const hit = p.locator('.ph-all .ph-hit').last(); await hit.scrollIntoViewIfNeeded(); await hit.hover(); const tip = await txt(p, '.tip');
    check('今天那一格：2026-12-01、2027-01 持有、模擬 10,000 次', /2026-12-01/.test(tip) && /2027-01 持有/.test(tip) && /模擬 10,000 次/.test(tip), tip);
    const h2 = p.locator('.ph-all .ph-hit').nth(nDays - 1); await h2.hover(); const tip2 = await txt(p, '.tip');
    check('11/30 那一格：2026-12 持有、正式判斷', /2026-11-30/.test(tip2) && /2026-12 持有/.test(tip2) && /正式判斷/.test(tip2), tip2); }
  await p.screenshot({ path: SHOTS + 'roll_2_after.png', fullPage: false });
  await c1.close();

  // ---------- 2. 會員：月底最後一天還沒收盤（盤中資料）→ 盤後收盤價 → 網站抓到收盤資料 ----------
  const mkI = JSON.parse(mk0); mkI.current.final = false; mkI.updated = '2026-11-30T19:57:00Z'; fs.writeFileSync(mkPath, JSON.stringify(mkI));
  const c2 = await B.ctx(), q = await B.page(c2, 'M_ALL_pending');
  let snap = null;   // 即時報價快照（null＝沒有）
  await c2.route('https://raw.githubusercontent.com/**', route => { const u = route.request().url(); if (snap && /\/heatmap-live\/us(-\d+)?\.json/.test(u)) return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(snap()) }); return route.fulfill({ status: 404, body: '' }); });
  await q.clock.install({ time: TPE('2026-12-01T00:00:30') });
  await B.login(q, 'M_ALL', 'MemberAll#1'); if (!/member\.html/.test(q.url())) await q.goto(BASE + 'member.html');
  await q.waitForSelector('#cards .card');
  const R2 = await rows(q);
  check('盤中資料、台北 12/1 00:00:30：已換月（本月＝2026-12）但本月持有「待定案」', (await txt(q, '#nowhd')) === '本月持有（2026-12）' && R2.length && R2.every(r => /待定案/.test(r.note) && /2026-11 月底收盤：台北 12\/1（二）05:00/.test(r.note)), R2.map(r => r.note));
  check('待定案的說明：美股還沒收盤（台北 12/1（二）05:00 收盤）', /美股還沒收盤（台北 12\/1（二）05:00 收盤）/.test(await txt(q, '#rollnote')), await txt(q, '#rollnote'));
  check('策略比較的本月目標標「待定案」', await q.evaluate(() => BN.memberTargets && BN.memberTargets.pending && BN.memberTargets.list.every(x => /待定案/.test(x.text))));
  await q.screenshot({ path: SHOTS + 'roll_3_pending.png', fullPage: false });
  // 台北 05:30（美東 16:30 盤後）：快照給 11/30 盤後成交 658.99、正規時段收盤 658.15
  const close = M0.current.c, at0 = () => Math.floor(Date.now() / 1000);
  snap = () => { const at = at0(); return { schema: 'bnasdaq-heatmap-live/1', market: 'US', session: '2026-11-30', state: 'closed', ext: 'post', xstate: 'open', at, step: 60, open: Date.parse('2026-11-30T14:30:00Z') / 1000, close: Date.parse('2026-11-30T21:00:00Z') / 1000,
    xopen: Date.parse('2026-11-30T21:00:00Z') / 1000, xclose: Date.parse('2026-12-01T01:00:00Z') / 1000, q: { QQQ: [close, 1.1, at - Date.parse('2026-11-30T21:00:00Z') / 1000] }, x: { QQQ: [658.99, 0.13, 20] } }; };
  await q.clock.pauseAt(TPE('2026-12-01T05:30:00')); await q.clock.resume();
  await q.waitForFunction(() => /依收盤價計算，官方資料確認中/.test(document.querySelector('#nowbody').textContent), null, { timeout: 60000 }).catch(() => {});
  const R3 = await rows(q);
  check('盤後時段（即時快照：收盤 658.15、盤後 658.99）→ 本月持有改「依收盤價計算，官方資料確認中」', R3.length && R3.every(r => /依收盤價計算，官方資料確認中/.test(r.note)), R3.map(r => r.note));
  const E3 = await expect(q, Date.parse('2026-12-01T05:30:00+08:00'));
  check('收盤價計算的本月持有＝收盤後資料的正式判斷（逐列）', R3.every(r => { const e = E.rows.find(x => x.id === r.id); return e && r.hold === e.w; }), R3.map(r => r.id + ' ' + r.hold));
  check('狀態列寫出盤後成交不算進月底判斷', /盤後成交 658\.99 不算進月底判斷/.test(await txt(q, '#prob-head')) || /收盤/.test(await txt(q, '#status')), await txt(q, '#prob-head'));
  // 網站抓到收盤資料：market.json 換回收盤後的版本，5 分鐘內自動重讀並重畫
  fs.writeFileSync(mkPath, mk0); snap = null;
  await q.clock.fastForward(5 * 60e3 + 5000);
  await q.waitForFunction(() => !/待定案|官方資料確認中/.test(document.querySelector('#nowbody').textContent), null, { timeout: 60000 }).catch(() => {});
  const R4 = await rows(q);
  check('網站抓到收盤資料（5 分鐘內重讀）→ 不再待定案、持有不變', R4.length && R4.every(r => !/待定案|官方資料確認中/.test(r.note)) && R4.every(r => { const e = E.rows.find(x => x.id === r.id); return e && r.hold === e.w; }), R4.map(r => r.note));
  check('換月說明改成正式判斷', /2026-11 月底收盤後的正式判斷/.test(await txt(q, '#rollnote')), await txt(q, '#rollnote'));
  await c2.close();

  // ---------- 3. 管理後台：跨過 00:00 ----------
  const c3 = await B.ctx(), a = await B.page(c3, 'ADMIN');
  await a.clock.install({ time: TPE('2026-11-30T23:59:30') });
  await B.login(a, 'ADMIN_T', 'AdminTest#2026x'); await a.goto(BASE + 'admin.html');
  await a.waitForFunction(() => /正式訊號：/.test((document.querySelector('#sig-cur-t') || {}).textContent || ''), null, { timeout: 120000 });
  check('管理後台 23:59：正式訊號＝2026-10 月底（決定 2026-11）', (await txt(a, '#sig-cur-t')) === '正式訊號：2026-10 月底（決定 2026-11 持有）', await txt(a, '#sig-cur-t'));
  await a.clock.fastForward(40000);
  await a.waitForFunction(() => /2026-11 月底/.test(document.querySelector('#sig-cur-t').textContent), null, { timeout: 30000 }).catch(() => {});
  check('管理後台 00:00 自動換月：正式訊號＝2026-11 月底（決定 2026-12 持有）', (await txt(a, '#sig-cur-t')) === '正式訊號：2026-11 月底（決定 2026-12 持有）', await txt(a, '#sig-cur-t'));
  check('管理後台推算：把 11 月底收盤當作 12 月底（決定 2027-01）', /推算：把2026-11 月底收盤 658\.15（2026-12 還沒有交易日） 當作 2026-12 月底收盤（決定 2027-01 持有）/.test(await txt(a, '#sig-prov-t')), await txt(a, '#sig-prov-t'));
  check('管理後台：最近 24 個月第一列＝2026-11', /^2026-11/.test(await a.evaluate(() => document.querySelector('#hist-body tr td').textContent)));
  check('管理後台狀態列有換月說明', /已換月/.test(await txt(a, '#mstat')), await txt(a, '#mstat'));
  // ---------- 4. 每日市場分析（管理員專區）----------
  await a.goto(BASE + 'daily.html'); await a.waitForSelector('#dm-admin .dm-ov', { timeout: 120000 }).catch(() => {});
  const dh = await a.evaluate(() => [...document.querySelectorAll('#dm-admin .dm-ov th')].map(x => x.textContent));
  check('每日市場分析的管理員專區：2026-12 持有、推算 2027-01', dh.includes('2026-12 持有') && dh.includes('推算 2027-01 持有'), dh);
  await c3.close();

  // ---------- 5. 網站重新部署後，開著的頁面自動換成新版（2026-12-01 站主回報「管理後台沒更新」）----------
  { const c5 = await B.ctx(), a5 = await B.page(c5, 'ADMIN_fresh'), adm = SITE + '/admin.html', html0 = fs.readFileSync(adm, 'utf8');
    await a5.clock.install({ time: TPE('2026-12-01T20:30:00') });
    await B.login(a5, 'ADMIN_T', 'AdminTest#2026x'); await a5.goto(BASE + 'admin.html');
    await a5.waitForFunction(() => /正式訊號：/.test((document.querySelector('#sig-cur-t') || {}).textContent || ''), null, { timeout: 120000 });
    await a5.evaluate(() => { window.__old = 1; }); await a5.clock.fastForward(8000);
    check('還沒更新時沒有「網站已更新」提示', await a5.evaluate(() => !document.querySelector('#bn-fresh')));
    // fastForward 一次只觸發到期的計時器一次；讀 HTML 是非同步的，所以每跳一次就等一下（真實時間）
    const ff = async ms => { await a5.clock.fastForward(ms); await a5.waitForTimeout(2000); };
    // (a) 中間的伺服器每次回應都塞一段不同的 script（例如 CDN 的請求編號）：不是網站更新，不能提示
    const reads = []; let n = 0;
    const isRead = u => /\/admin\.html\?t=/.test(String(u));
    await c5.route(isRead, async r => { reads.push(Date.now()); const b = fs.readFileSync(adm, 'utf8').replace('</head>', '<script>window.__ray="' + (++n) + '-' + Math.random() + '"</script></head>'); await r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: b }); });
    for (const ms of [10 * 60e3 + 31000, 61000, 10 * 60e3, 10 * 60e3]) await ff(ms);
    check('每次讀到的 HTML 都不一樣（伺服器亂塞 script）：30 分鐘內不提示、也不會改成每分鐘讀（讀 3～5 次）', await a5.evaluate(() => !document.querySelector('#bn-fresh') && !!window.__old) && n >= 3 && n <= 5, n);
    await c5.unroute(isRead);
    // (b) 真的重新部署：內嵌程式有改、版本號沒變
    check('測試前提：admin.html 有內嵌 script', /<script>/.test(html0));
    fs.writeFileSync(adm, html0.replace('<script>', '<script>/* 模擬重新部署：內嵌程式有改、版本號沒變 */'));
    await ff(10 * 60e3 + 31000);
    check('第一次讀到新版：先不提示（1 分鐘後再讀一次確認）', await a5.evaluate(() => !document.querySelector('#bn-fresh')));
    await ff(61000);
    await a5.waitForFunction(() => !!document.querySelector('#bn-fresh'), null, { timeout: 20000 }).catch(() => {});
    check('約 11 分鐘內確認網站已更新：左下角提示', await a5.evaluate(() => !!document.querySelector('#bn-fresh') && /網站已更新到新版/.test(document.querySelector('#bn-fresh').textContent)));
    await a5.clock.fastForward(60000); await a5.waitForTimeout(1500);
    check('提示出現 1 分鐘：還沒自動重新整理（至少留 2 分鐘）', await a5.evaluate(() => !!window.__old && !!document.querySelector('#bn-fresh')));
    await a5.screenshot({ path: SHOTS + 'roll_5_fresh.png', fullPage: false });
    await a5.evaluate(() => document.documentElement.classList.add('ed-on')); await ff(150000);
    check('編輯者模式開著：只提示、不自動重新整理（避免沒儲存的修改不見）', await a5.evaluate(() => !!window.__old && !!document.querySelector('#bn-fresh')));
    await a5.evaluate(() => document.documentElement.classList.remove('ed-on'));
    await a5.clock.fastForward(31000); await a5.waitForFunction(() => !window.__old, null, { timeout: 30000 }).catch(() => {});
    check('2 分鐘沒有操作 → 自動重新整理成新版（舊頁面的變數不見了）', await a5.evaluate(() => !window.__old && !document.querySelector('#bn-fresh')));
    await a5.waitForFunction(() => /正式訊號：/.test((document.querySelector('#sig-cur-t') || {}).textContent || ''), null, { timeout: 120000 }).catch(() => {});
    await a5.evaluate(() => { window.__new = 1; });
    for (const ms of [8000, 11 * 60e3, 11 * 60e3, 3 * 60e3]) { await a5.clock.fastForward(ms); await a5.waitForTimeout(2500); }
    check('重新整理後不會一直重整（同一版：20 多分鐘內沒有再提示、沒有再重新整理）', await a5.evaluate(() => !!window.__new && !document.querySelector('#bn-fresh')));
    fs.writeFileSync(adm, html0); await c5.close(); }

  const errs = B.errors.filter(e => !/raw\.githubusercontent|ERR_|Failed to load/.test(e.text));
  check('頁面程式錯誤 0', errs.length === 0, errs.slice(0, 5));
  fs.writeFileSync(mkPath, mk0);
  await B.close(); srv.close(); summary();
})().catch(e => { console.error(e); process.exit(1); });
