// 推算與機率「不一樣」（2026-12-01 站主）：會員專區卡片的價位帶與說明、管理後台推算上方的對照表。需要真實規則的本機測試站（見 README.md）。node t_band.js
// 情境：台北 2026-12-01 22:30（美股開盤），QQQ 即時價 661.99。預期一律在頁面裡用會員規則現算，這個檔不寫任何持有結果。
const L = require('../pwchange/lib.js'), fs = require('fs');
const { check, summary, BASE, SITE, SHOTS } = L;
const NOW = new Date('2026-12-01T22:30:30+08:00'), PX = 661.99, AT = Date.parse('2026-12-01T14:30:10Z') / 1000;
const snap = { schema: 'bnasdaq-heatmap-live/1', market: 'US', session: '2026-12-01', state: 'open', at: AT, step: 60, open: Date.parse('2026-12-01T14:30:00Z') / 1000, close: Date.parse('2026-12-01T21:00:00Z') / 1000, q: { QQQ: [PX, 0.58, 10] } };
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const M0 = JSON.parse(fs.readFileSync(SITE + '/data/market.json', 'utf8'));
  if (M0.current.m !== '2026-11' || M0.asof !== '2026-11-30') { console.log('這組測試要用 2026-11-30 收盤的 market.json（現在是 ' + M0.asof + '）'); process.exit(2); }
  const ctx = async () => { const c = await B.ctx(); await c.route('https://raw.githubusercontent.com/**', r => /\/heatmap-live\/us(-\d+)?\.json/.test(r.request().url()) ? r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(snap) }) : r.fulfill({ status: 404, body: '' })); return c; };

  // ---------- 會員專區：每一張卡片 ----------
  const c1 = await ctx(), p = await B.page(c1, 'M_ALL'); await p.clock.install({ time: NOW });
  await B.login(p, 'M_ALL', 'MemberAll#1'); if (!/member\.html/.test(p.url())) await p.goto(BASE + 'member.html');
  await p.waitForFunction(() => /模擬 10,000 次/.test((document.querySelector('#cards') || {}).textContent || ''), null, { timeout: 180000 });
  const M = await p.evaluate(async () => {
    const R = window.BN_RULES, g = q => fetch(q + '?t=' + Date.now()).then(r => r.json()), mk0 = await g('data/market.json'), tb = await g('data/tb3ms.json');
    const mk = BN.mroll.view(mk0, R, { live: true }).mk, Lk = R.latest(mk, tb), cu = mk.current, k = mk.k, T = R.holdingText;
    const wAt = (id, x) => { const u = x * k; return Lk.preps[id].w(u, Math.max(cu.H, u), Math.min(cu.L, u)); };
    return [...document.querySelectorAll('#cards .card')].map(cd => {
      const id = cd.querySelector('h4').textContent.trim(), pv = Lk.provisional.w[id], best = (cd.querySelector('.hold') || {}).textContent || '';
      const segs = [...cd.querySelectorAll('.pband-t tr')].map(tr => { const td = tr.querySelectorAll('td'), m = td[1].textContent.match(/([\d.]+)～([\d.]+)/); return { h: td[0].textContent.trim(), a: +m[1], b: +m[2], now: tr.classList.contains('now') }; });
      const ends = segs.every(s => T(wAt(id, s.a)) === s.h && T(wAt(id, s.b)) === s.h);
      const cont = segs.every((s, i) => i === 0 || Math.abs(s.a - segs[i - 1].b - 0.01) < 0.0001);
      const now = segs.filter(s => s.now);
      const mostLikely = (best.match(/最可能：(.+)（([\d.]+%)）/) || []).slice(1);
      const whatIf = cd.querySelectorAll('.next .hold')[0] ? cd.querySelectorAll('.next .hold')[0].textContent.trim() : '';
      return { id, pv: T(pv), whatIf, mostLikely, n: segs.length, ends, cont, nowOk: now.length === 1 && now[0].h === T(pv) && now[0].a <= cu.c + 0.005 && now[0].b >= cu.c - 0.005, why: !!cd.querySelector('.why'), lbl: /如果 2026-12 月底收盤＝/.test(cd.textContent) };
    });
  });
  check('會員：每張卡片都有「如果 2026-12 月底收盤＝…」與價位帶', M.length > 0 && M.every(c => c.lbl && c.n >= 1), M.map(c => c.id + ' ' + c.n));
  check('會員：推算的持有＝會員規則現算', M.every(c => c.whatIf === c.pv), M.map(c => [c.id, c.whatIf, c.pv]));
  check('會員：價位帶每一段標出來的兩端價格，用規則算都是那一段的持有', M.every(c => c.ends), M.map(c => c.id + ' ' + c.ends));
  check('會員：價位帶一段接一段（下一段＝上一段終點加 1 分）', M.every(c => c.cont), M.map(c => c.id + ' ' + c.cont));
  check('會員：「← 現在」那一段包含現在價格，持有＝推算', M.every(c => c.nowOk), M.map(c => c.id + ' ' + c.nowOk));
  check('會員：推算和「最可能」不同 ⇔ 出現「為什麼和上面的『最可能』不同？」', M.every(c => c.why === (c.mostLikely[0] !== c.pv)), M.map(c => [c.id, c.pv, c.mostLikely[0], c.why]));
  check('會員：這個情境至少有一個模型推算和最可能不同（站主截圖的情況）', M.some(c => c.why), M.map(c => c.id + ' ' + c.why));
  await p.screenshot({ path: SHOTS + 'band_member.png', fullPage: false }); await c1.close();

  // ---------- 管理後台：推算上方的對照表 ----------
  const c2 = await ctx(), a = await B.page(c2, 'ADMIN'); await a.clock.install({ time: NOW });
  await B.login(a, 'ADMIN_T', 'AdminTest#2026x'); await a.goto(BASE + 'admin.html');
  await a.waitForFunction(() => /最可能/.test((document.querySelector('#prov-sum') || {}).textContent || ''), null, { timeout: 180000 });
  const A = await a.evaluate(() => [...document.querySelectorAll('#prov-sum tbody tr')].filter(tr => tr.querySelector('td b')).map(tr => {
    const td = tr.querySelectorAll('td'), id = td[0].textContent.trim(), m = td[2].textContent.match(/最可能 (.+?) ([\d.]+%)/);
    return { id, whatIf: td[1].querySelector('.badge').textContent.trim(), mostLikely: m ? [m[1].trim(), m[2]] : [], diff: /和左邊不同/.test(td[2].textContent) };
  }));
  check('管理後台：對照表每個模型一列', A.length === M.length, [A.length, M.length]);
  check('管理後台：「如果現在價格就是月底收盤」＝會員專區同一個模型的推算', A.every(x => { const m = M.find(c => c.id === x.id); return m && m.whatIf === x.whatIf; }), A.map(x => [x.id, x.whatIf]));
  check('管理後台：「模擬到月底的機率」＝會員專區同一個模型的「最可能」（同一個起算價 661.99，持有與機率都相同）', A.every(x => { const m = M.find(c => c.id === x.id); return m && m.mostLikely[0] === x.mostLikely[0] && m.mostLikely[1] === x.mostLikely[1]; }), A.map(x => [x.id, x.mostLikely, (M.find(c => c.id === x.id) || {}).mostLikely]));
  check('管理後台：兩欄不同時標「和左邊不同」', A.every(x => x.diff === (x.mostLikely[0] !== x.whatIf)), A.map(x => [x.id, x.diff]));
  const el = await a.$('#prov-sum'); if (el) { await el.scrollIntoViewIfNeeded(); await el.screenshot({ path: SHOTS + 'band_admin.png' }); }
  await c2.close();

  const errs = B.errors.filter(e => !/raw\.githubusercontent|ERR_|Failed to load/.test(e.text));
  check('沒有頁面錯誤', errs.length === 0, errs.slice(0, 3));
  await B.close(); srv.close(); summary();
})().catch(e => { console.error(e); process.exit(1); });
