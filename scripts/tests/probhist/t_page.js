// 會員專區「歷史機率走勢」畫面測試：需要本機測試站（真實規則＋測試金鑰；建法見 README.md）
// node t_page.js   （BN_SITE、BN_T、BN_PLAYWRIGHT 同 ../pwchange）
const L = require('../pwchange/lib.js'), fs = require('fs');
const { check, summary, BASE, SITE, SHOTS } = L;
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const daily = JSON.parse(fs.readFileSync(SITE + '/data/market_daily.json', 'utf8')), nDays = daily.rows.length, lastD = daily.rows[nDays - 1].d;
  const done = p => p.waitForFunction(() => { const h = document.querySelector('#ph-head'); return h && /共 \d+ 格/.test(h.textContent) && !document.querySelector('.ph-prog') && !document.querySelector('.ph-wait'); }, null, { timeout: 240000 });
  const info = p => p.evaluate(() => [...document.querySelectorAll('.ph-fig')].map(f => ({ id: f.querySelector('.ftitle').textContent, cols: f.querySelectorAll('.ph-hit').length, now: f.querySelectorAll('.ph-now').length, wait: f.querySelectorAll('.ph-wait').length, sub: f.querySelector('.fsub').textContent, play: !!f.querySelector('.fig-play'), w: f.getBoundingClientRect().width })));
  // ---- 全部模型的會員 ----
  const c1 = await B.ctx(), p = await B.page(c1, 'M_ALL');
  await B.login(p, 'M_ALL', 'MemberAll#1'); await p.waitForSelector('#cards .card');
  const order = await p.evaluate(() => [...document.querySelectorAll('#main h2')].map(h => h.id));
  check('標題在「下月持有資產＆機率」的下一個', order.indexOf('phist') === order.indexOf('prob') + 1, order);
  check('圖在機率卡片下方', await p.evaluate(() => document.querySelector('#ph').getBoundingClientRect().top > document.querySelector('#cards').getBoundingClientRect().bottom - 1));
  const t0 = Date.now(); await done(p); const firstMs = Date.now() - t0;
  let I = await info(p);
  check('一個模型一張圖（4 個模型 4 張）', I.length === 4 && I.map(x => x.id).join() === 'BNASDAQ-26110,BNASDAQ-26111,BNASDAQ-26112,BNASDAQ-26113', I.map(x => x.id));
  check('每一格是一個交易日：格數＝逐日資料的交易日數（' + nDays + '）', I.every(x => x.cols === nDays), I.map(x => x.cols));
  check('每張圖恰好一格標成今天／最新、沒有還在計算的格子', I.every(x => x.now === 1 && x.wait === 0));
  check('每張圖都有「動態走勢」按鈕', I.every(x => x.play));
  // 最後一格＝上方卡片
  const cmp = await p.evaluate(() => { const cards = [...document.querySelectorAll('#cards .card')].map(c => ({ id: c.querySelector('h4').textContent, ps: [...c.querySelectorAll('.plist li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()) }));
    return cards; });
  const tips = [];
  for (let k = 0; k < 4; k++) { const hit = p.locator('.ph-fig').nth(k).locator('.ph-hit').last(); await hit.scrollIntoViewIfNeeded(); await hit.hover(); tips.push(await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '))); }
  const same = cmp.every((c, k) => c.ps.every(s => { const m = s.match(/^(.*?) ?([\d.]+%)$/); return m && tips[k].includes(m[1].trim() + ' ' + m[2]); }));
  check('最後一格的機率＝上方卡片的機率（四個模型）', same, { cards: cmp, tips });
  check('最後一格的日期＝市場資料最新交易日', tips.every(t => t.includes(lastD)), tips[0]);
  // 月底那一格＝正式判斷
  const iOct = daily.rows.map(r => r.d.slice(0, 7)).lastIndexOf('2026-10');
  const hitO = p.locator('.ph-fig').nth(3).locator('.ph-hit').nth(iOct); await hitO.hover(); const tO = await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '));
  check('10 月最後一個交易日那一格＝正式判斷', /2026-10-30/.test(tO) && /正式判斷/.test(tO) && /100% QLD 100\.0%/.test(tO), tO);
  const hitM = p.locator('.ph-fig').nth(0).locator('.ph-hit').nth(iOct + 4); await hitM.hover(); const tM = await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '));
  check('月中的格子寫明模擬次數與三種持有的機率', /模擬 4,000 次/.test(tM) && /2026-12 持有/.test(tM) && (tM.match(/%/g) || []).length >= 5, tM);
  await p.mouse.move(5, 5);
  check('沒有橫向捲動（1280）', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await p.locator('#phist').scrollIntoViewIfNeeded(); await p.screenshot({ path: SHOTS + 'ph_desktop.png', fullPage: false });
  await p.locator('.ph-list').screenshot({ path: SHOTS + 'ph_list.png' });
  // 今天的即時那一格：模擬「新的交易日開盤、即時價」
  await p.evaluate(() => { const ids = ['BNASDAQ-26110', 'BNASDAQ-26111', 'BNASDAQ-26112', 'BNASDAQ-26113'], probs = {}; ids.forEach((id, i) => probs[id] = i === 0 ? [{ w: 1, p: .2 }, { w: .5, p: .3 }, { w: 0, p: .5 }] : [{ w: 1, p: .6 }, { w: 0, p: .4 }]);
    BN.probhist.live({ n: 10000, probs }, { asof: '2026-11-30', current: { m: '2026-11', c: 655.55 } }, { ph: 'open', p: 655.55, ses: '2026-11-30' }, false); });
  I = await info(p);
  check('即時價進來：多一格（今天）、標成今天的還是只有一格', I.every(x => x.cols === nDays + 1 && x.now === 1), I.map(x => [x.cols, x.now]));
  check('副標寫今天即時', I.every(x => /2026-11-30 即時/.test(x.sub)), I[0].sub);
  await p.locator('.ph-fig').nth(1).locator('.ph-hit').last().hover(); const tL = await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '));
  check('今天那一格：即時價與機率', /今天，即時價/.test(tL) && /即時 655\.55/.test(tL) && /60\.0%/.test(tL), tL);
  await p.evaluate(() => BN.probhist.live({ n: 10000, probs: { 'BNASDAQ-26111': [{ w: 1, p: .7 }, { w: 0, p: .3 }] } }, { asof: '2026-11-30', current: { m: '2026-11', c: 660 } }, { ph: 'open' }, false));
  I = await info(p); check('即時價再更新：格數不變（同一天換掉、不重複）', I.every(x => x.cols === nDays + 1), I.map(x => x.cols));
  // 動態走勢
  await p.mouse.move(5, 5); const btn = p.locator('.ph-fig').nth(0).locator('.fig-play'); await btn.click(); await p.waitForTimeout(700);
  const mid = await p.evaluate(() => ({ t: document.querySelector('.ph-fig .fig-play').textContent, bars: document.querySelector('.ph-fig svg').querySelectorAll('.ph-qld,.ph-half,.ph-shv').length, sub: document.querySelector('.ph-fig .fsub').textContent }));
  check('動態走勢：一格一格畫出來', mid.t === '暫停' && /個交易日/.test(mid.sub), mid);
  await p.waitForFunction(() => document.querySelector('.ph-fig .fig-play').textContent === '動態走勢', null, { timeout: 60000 });
  check('動態走勢播完回到原圖', (await info(p))[0].cols === nDays + 1);
  // 重新整理：用這台裝置存的結果（加密），不用重算
  const raw = await p.evaluate(() => localStorage.getItem('bn-ph:M_ALL'));
  check('算過的日子加密存在這台裝置（沒有明文機率、沒有模型代號）', !!raw && /"iv"/.test(raw) && !/BNASDAQ|26113|"p"/.test(raw), raw && raw.slice(0, 60));
  const t1 = Date.now(); await p.reload(); await p.waitForSelector('#cards .card'); await done(p); const againMs = Date.now() - t1;
  check('重新整理後不用重算（比第一次快）', againMs < firstMs && againMs < 15000, { firstMs, againMs });
  // 手機、深色
  await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(300);
  check('手機 390：沒有橫向捲動、圖一欄', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && new Set([...document.querySelectorAll('.ph-fig')].map(f => Math.round(f.getBoundingClientRect().left))).size === 1));
  await p.locator('#phist').scrollIntoViewIfNeeded(); await p.screenshot({ path: SHOTS + 'ph_mobile.png' });
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await p.setViewportSize({ width: 1280, height: 900 }); await p.locator('.ph-list').screenshot({ path: SHOTS + 'ph_dark.png' });
  await c1.close();
  // ---- 只開通入門模型的會員：只有一張圖，快取裡也只有那一個模型 ----
  const c2 = await B.ctx(), q = await B.page(c2, 'M_DEF'); await B.login(q, 'M_DEF', 'MemberDef#1'); await q.waitForSelector('#cards .card'); await done(q);
  const I2 = await info(q); check('只開通 BNASDAQ-26110 的會員：只有一張圖', I2.length === 1 && I2[0].id === 'BNASDAQ-26110' && I2[0].cols === nDays, I2.map(x => x.id));
  check('沒開通的模型不出現在這一區', !(await q.evaluate(() => document.querySelector('#ph').textContent + document.querySelector('#ph-head').textContent)).match(/2611[123]/));
  await c2.close();
  // ---- 兩個模型 ----
  const c3 = await B.ctx(), r = await B.page(c3, 'M_TWO'); await B.login(r, 'M_TWO', 'MemberTwo#1'); await r.waitForSelector('#cards .card'); await done(r);
  const I3 = await info(r); check('開通兩個模型：兩張圖', I3.length === 2, I3.map(x => x.id)); await c3.close();
  // ---- 管理員 ----
  const c4 = await B.ctx(), a = await B.page(c4, 'ADMIN'); await B.login(a, 'ADMIN_T', 'AdminTest#2026x'); await a.goto(BASE + 'member.html'); await a.waitForSelector('#cards .card'); await done(a);
  check('管理員：4 張圖', (await info(a)).length === 4); await c4.close();
  check('頁面沒有程式錯誤', B.errors.length === 0, B.errors.slice(0, 5));
  await B.close(); srv.close(); process.exit(summary() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
