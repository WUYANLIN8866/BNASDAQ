// 會員專區「歷史機率走勢」畫面測試：需要本機測試站（真實規則＋測試金鑰；建法見 README.md）
// node t_page.js   （BN_SITE、BN_T、BN_PLAYWRIGHT 同 ../pwchange）
const L = require('../pwchange/lib.js'), fs = require('fs');
const { check, summary, BASE, SITE, SHOTS } = L;
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const daily = JSON.parse(fs.readFileSync(SITE + '/data/market_daily.json', 'utf8')), nDays = daily.rows.length, lastD = daily.rows[nDays - 1].d;
  const done = p => p.waitForFunction(() => { const h = document.querySelector('#ph-head'); return h && /共 \d+ 格/.test(h.textContent) && !document.querySelector('.ph-prog') && !document.querySelector('.ph-wait'); }, null, { timeout: 240000 });
  const info = p => p.evaluate(() => [...document.querySelectorAll('.ph-fig.ph-one')].map(f => ({ id: f.querySelector('.ftitle').textContent, cols: f.querySelectorAll('.ph-hit').length, now: f.querySelectorAll('.ph-now').length, wait: 0, lines: f.querySelectorAll('path.ph-line').length, sub: f.querySelector('.fsub').textContent, play: !!f.querySelector('.fig-play'), w: f.getBoundingClientRect().width })));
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
  check('是折線圖：每個模型的線數＝持有種類數（3、2、2、2），沒有長條', I.map(x => x.lines).join() === '3,2,2,2' && await p.evaluate(() => !document.querySelector('#ph rect.ph-qld,#ph rect.ph-shv,#ph rect.ph-half')), I.map(x => x.lines));
  const A = await p.evaluate(() => { const f = document.querySelector('#ph .ph-fig'), a = document.querySelector('#ph .ph-all'); return { first: f === a, title: a && a.querySelector('.ftitle').textContent, lines: a ? a.querySelectorAll('path.ph-line').length : 0, cols: a ? a.querySelectorAll('.ph-hit').length : 0, leg: a ? a.querySelector('.ph-leg').textContent : '', colors: a ? new Set([...a.querySelectorAll('path.ph-line')].map(x => x.style.stroke)).size : 0, full: a ? a.getBoundingClientRect().width >= document.querySelector('.ph-list').getBoundingClientRect().width - 2 : false, play: !!(a && a.querySelector('.fig-play')) }; });
  check('最上方是所有模型的總圖：9 條線（3＋2＋2＋2）、4 種模型顏色、每個交易日一格、佔滿整排', A.first && A.lines === 9 && A.colors === 4 && A.cols === nDays && A.full && A.play, A);
  { const q = () => p.evaluate(() => ({ lines: document.querySelectorAll('.ph-all path.ph-line').length, colors: new Set([...document.querySelectorAll('.ph-all path.ph-line')].map(x => x.style.stroke)).size, boxes: document.querySelectorAll('.ph-all input[type=checkbox]').length, one: document.querySelectorAll('.ph-one').length }));
    const b0 = await q(); await p.locator('.ph-all input[data-m="BNASDAQ-26110"]').uncheck(); const b1 = await q();
    check('總圖可以勾選模型：4 個模型＋3 種資產共 7 個勾選框；取消 BNASDAQ-26110 → 少 3 條線、剩 3 種顏色，下面個別模型的圖不受影響', b0.boxes === 7 && b0.lines === 9 && b1.lines === 6 && b1.colors === 3 && b1.one === 4, { b0, b1 });
    await p.locator('.ph-all .ph-hit').last().hover(); const tH = await p.evaluate(() => document.querySelector('.tip').innerText); await p.mouse.move(5, 5);
    check('取消勾選的模型也不出現在提示框', !tH.includes('BNASDAQ-26110') && tH.includes('BNASDAQ-26113'), tH);
    await p.locator('.ph-all input[data-w="shv"]').uncheck(); const b2 = await q(); check('取消「100% SHV」→ 只剩 QLD 的 3 條線', b2.lines === 3, b2);
    await p.reload(); await p.waitForSelector('#cards .card'); await done(p); const b3 = await q(); check('重新整理後記得勾選狀態', b3.lines === 3 && !(await p.locator('.ph-all input[data-m="BNASDAQ-26110"]').isChecked()), b3);
    await p.locator('.ph-all .ph-allbtn[data-all="0"]').click(); const b4 = await q(); await p.locator('.ph-all .ph-allbtn[data-all="1"]').click(); await p.locator('.ph-all input[data-w="shv"]').check(); const b5 = await q();
    check('全不選 → 0 條線；全選＋勾回 SHV → 9 條線', b4.lines === 0 && b5.lines === 9, { b4, b5 }); }
  const A2 = await p.evaluate(() => document.querySelector('#ph .ph-all').textContent); A.leg = A2;
  check('總圖圖例列出四個模型與三種線型', ['BNASDAQ-26110', 'BNASDAQ-26111', 'BNASDAQ-26112', 'BNASDAQ-26113', '100% QLD', '100% SHV', '50% QLD'].every(k => A.leg.includes(k)), A.leg);
  { const hit = p.locator('.ph-all .ph-hit').last(); await hit.scrollIntoViewIfNeeded(); await hit.hover(); const tA = await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '));
    const okA = cmp => cmp.every(c => c.ps.every(s => { const m = s.match(/^(.*?) ?([\d.]+%)$/); return m && tA.includes(m[1].trim() + ' ' + m[2]); }) && tA.includes(c.id));
    const cards0 = await p.evaluate(() => [...document.querySelectorAll('#cards .card')].map(c => ({ id: c.querySelector('h4').textContent, ps: [...c.querySelectorAll('.plist li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()) })));
    check('總圖最後一個點的提示＝四個模型上方卡片的機率', okA(cards0), tA); }
  // 最後一格＝上方卡片
  const cmp = await p.evaluate(() => { const cards = [...document.querySelectorAll('#cards .card')].map(c => ({ id: c.querySelector('h4').textContent, ps: [...c.querySelectorAll('.plist li')].map(li => li.textContent.replace(/\s+/g, ' ').trim()) }));
    return cards; });
  const tips = [];
  for (let k = 0; k < 4; k++) { const hit = p.locator('.ph-fig.ph-one').nth(k).locator('.ph-hit').last(); await hit.scrollIntoViewIfNeeded(); await hit.hover(); tips.push(await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '))); }
  const same = cmp.every((c, k) => c.ps.every(s => { const m = s.match(/^(.*?) ?([\d.]+%)$/); return m && tips[k].includes(m[1].trim() + ' ' + m[2]); }));
  check('最後一格的機率＝上方卡片的機率（四個模型）', same, { cards: cmp, tips });
  check('最後一格的日期＝市場資料最新交易日', tips.every(t => t.includes(lastD)), tips[0]);
  // 月底那一格＝正式判斷
  const iOct = daily.rows.map(r => r.d.slice(0, 7)).lastIndexOf('2026-10');
  const hitO = p.locator('.ph-fig.ph-one').nth(3).locator('.ph-hit').nth(iOct); await hitO.hover(); const tO = await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '));
  check('10 月最後一個交易日那一格＝正式判斷', /2026-10-30/.test(tO) && /正式判斷/.test(tO) && /100% QLD 100\.0%/.test(tO), tO);
  const hitM = p.locator('.ph-fig.ph-one').nth(0).locator('.ph-hit').nth(iOct + 4); await hitM.hover(); const tM = await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '));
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
  await p.locator('.ph-fig.ph-one').nth(1).locator('.ph-hit').last().hover(); const tL = await p.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '));
  check('今天那一格：即時價與機率', /今天，即時價/.test(tL) && /即時 655\.55/.test(tL) && /60\.0%/.test(tL), tL);
  await p.evaluate(() => BN.probhist.live({ n: 10000, probs: { 'BNASDAQ-26111': [{ w: 1, p: .7 }, { w: 0, p: .3 }] } }, { asof: '2026-11-30', current: { m: '2026-11', c: 660 } }, { ph: 'open' }, false));
  I = await info(p); check('即時價再更新：格數不變（同一天換掉、不重複）', I.every(x => x.cols === nDays + 1), I.map(x => x.cols));
  // 動態走勢
  await p.mouse.move(5, 5); const btn = p.locator('.ph-fig.ph-one').nth(0).locator('.fig-play'); await btn.click(); await p.waitForTimeout(700);
  const mid = await p.evaluate(() => ({ t: document.querySelector('.ph-one .fig-play').textContent, sub: document.querySelector('.ph-one .fsub').textContent }));
  check('動態走勢：一格一格畫出來', mid.t === '暫停' && /個交易日/.test(mid.sub), mid);
  await p.waitForFunction(() => document.querySelector('.ph-one .fig-play').textContent === '動態走勢', null, { timeout: 60000 });
  check('動態走勢播完回到原圖', (await info(p))[0].cols === nDays + 1);
  // 重新整理：用這台裝置存的結果（加密），不用重算
  const raw = await p.evaluate(() => localStorage.getItem('bn-ph:M_ALL'));
  check('算過的日子加密存在這台裝置（沒有明文機率、沒有模型代號）', !!raw && /"iv"/.test(raw) && !/BNASDAQ|26113|"p"/.test(raw), raw && raw.slice(0, 60));
  const t1 = Date.now(); await p.reload(); await p.waitForSelector('#cards .card'); await done(p); const againMs = Date.now() - t1;
  check('重新整理後不用重算（比第一次快）', againMs < firstMs && againMs < 15000, { firstMs, againMs });
  // 手機、深色
  await p.setViewportSize({ width: 390, height: 800 }); await p.waitForTimeout(300);
  check('手機 390：沒有橫向捲動、圖一欄', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth && new Set([...document.querySelectorAll('.ph-fig.ph-one')].map(f => Math.round(f.getBoundingClientRect().left))).size === 1));
  await p.locator('#phist').scrollIntoViewIfNeeded(); await p.screenshot({ path: SHOTS + 'ph_mobile.png' });
  await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark')); await p.setViewportSize({ width: 1280, height: 900 }); await p.locator('.ph-list').screenshot({ path: SHOTS + 'ph_dark.png' });
  await c1.close();
  // ---- 只開通入門模型的會員：只有一張圖，快取裡也只有那一個模型 ----
  const c2 = await B.ctx(), q = await B.page(c2, 'M_DEF'); await B.login(q, 'M_DEF', 'MemberDef#1'); await q.waitForSelector('#cards .card'); await done(q);
  check('會員畫面沒有任何條件：沒有條件狀態表、沒有條件名稱', await q.evaluate(() => !document.querySelector('.ph-ct') && !/成立|條件/.test(document.querySelector('#ph').textContent + document.querySelector('#ph-head').textContent)));
  const I2 = await info(q); check('只開通 BNASDAQ-26110 的會員：只有一張圖（一個模型不需要總圖）', !(await q.evaluate(() => document.querySelector('.ph-all'))) && I2.length === 1 && I2[0].id === 'BNASDAQ-26110' && I2[0].cols === nDays, I2.map(x => x.id));
  check('沒開通的模型不出現在這一區', !(await q.evaluate(() => document.querySelector('#ph').textContent + document.querySelector('#ph-head').textContent)).match(/2611[123]/));
  await c2.close();
  // ---- 兩個模型 ----
  const c3 = await B.ctx(), r = await B.page(c3, 'M_TWO'); await B.login(r, 'M_TWO', 'MemberTwo#1'); await r.waitForSelector('#cards .card'); await done(r);
  const I3 = await info(r); check('開通兩個模型（26110＋26112）：總圖 5 條線＋兩張圖', I3.length === 2 && (await r.evaluate(() => document.querySelectorAll('.ph-all path.ph-line').length)) === 5, I3.map(x => x.id)); await c3.close();
  // ---- 管理員 ----
  const c4 = await B.ctx(), a = await B.page(c4, 'ADMIN'); await B.login(a, 'ADMIN_T', 'AdminTest#2026x'); await a.goto(BASE + 'member.html'); await a.waitForSelector('#cards .card'); await done(a);
  const AD = await a.evaluate(() => { const R = window.BN_RULES; return { figs: document.querySelectorAll('.ph-condfig').length, lines: document.querySelectorAll('.ph-one path.ph-line').length, all: document.querySelectorAll('.ph-all path.ph-line').length,
    t: [...document.querySelectorAll('.ph-condfig')].map(f => ({ title: f.querySelector('.ftitle').textContent, rows: f.querySelectorAll('tbody tr').length, cols: f.querySelectorAll('thead tr:last-child th.ph-cd').length, now: f.querySelectorAll('thead th.ph-cd.now').length, q: f.querySelectorAll('td.ph-cq').length,
      last: [...f.querySelectorAll('tbody tr')].map(tr => tr.lastElementChild.classList.contains('ph-on') ? 1 : 0).join(''), votes: f.querySelector('tfoot tr td:last-child').textContent, hold: f.querySelector('tfoot tr:last-child td:last-child').className, names: [...f.querySelectorAll('tbody th')].map(th => th.getAttribute('title')), play: !!f.querySelector('.fig-play') })) }; });
  const REF = await a.evaluate(async () => { const R = window.BN_RULES, g = p => fetch(p).then(r => r.json()), mk = await g('data/market.json'), tb = await g('data/tb3ms.json'), L = R.latest(mk, tb); return R.STRATEGIES.map(s => ({ id: s.id, last: L.provisional.detail[s.id].rows.map(r => r[2] ? 1 : 0).join(''), votes: String(L.provisional.detail[s.id].votes), w: L.provisional.w[s.id], names: L.provisional.detail[s.id].rows.map(r => r[0]), oct: L.lastComplete.detail[s.id].votes })); });
  check('管理員：總圖還在（9 條線），個別模型改成 4 張條件狀態表、沒有個別折線圖', AD.all === 9 && AD.figs === 4 && AD.lines === 0, { all: AD.all, figs: AD.figs, lines: AD.lines });
  check('條件狀態表：一列一個條件（7、6、6、20 列）、一欄一個交易日（' + nDays + '）、沒有還在計算的格子', AD.t.map(x => x.rows).join() === '7,6,6,20' && AD.t.every(x => x.cols === nDays && x.now === 1 && x.q === 0 && x.play), AD.t.map(x => [x.rows, x.cols, x.now, x.q]));
  check('條件名稱＝規則的條件名稱', AD.t.every((x, i) => JSON.stringify(x.names) === JSON.stringify(REF[i].names)), AD.t[0].names);
  check('最後一欄每個條件的成立與否、成立數、持有＝規則用最新收盤推算的明細', AD.t.every((x, i) => x.last === REF[i].last && x.votes === REF[i].votes && x.hold.includes('ph-' + (REF[i].w >= 1 ? 'qld' : REF[i].w <= 0 ? 'shv' : 'half'))), { page: AD.t.map(x => [x.last, x.votes, x.hold]), ref: REF.map(x => [x.last, x.votes, x.w]) });
  { const iO = daily.rows.map(r => r.d.slice(0, 7)).lastIndexOf('2026-10'); const oc = await a.evaluate(i => [...document.querySelectorAll('.ph-condfig')].map(f => f.querySelectorAll('tfoot tr:first-child td')[i].textContent), iO);
    check('10 月最後一個交易日那一欄的成立數＝正式判斷', oc.every((v, i) => v === String(REF[i].oct)), { oc, ref: REF.map(x => x.oct) });
    const td = a.locator('.ph-condfig').nth(3).locator('tbody tr').nth(2).locator('td').nth(iO); await td.scrollIntoViewIfNeeded(); await td.hover(); const tc = await a.evaluate(() => document.querySelector('.tip').innerText.replace(/\s+/g, ' '));
    check('移到格子：日期、條件、數值、成立與否、成立數', /2026-10-30/.test(tc) && tc.includes(AD.t[3].names[2]) && /不成立/.test(tc) && /13／20/.test(tc) && /正式判斷/.test(tc), tc); }
  await a.mouse.move(5, 5); await a.locator('.ph-condfig').nth(3).scrollIntoViewIfNeeded(); await a.locator('.ph-condfig').nth(3).screenshot({ path: SHOTS + 'ph_cond.png' }); await a.locator('.ph-all').screenshot({ path: SHOTS + 'ph_all.png' });
  await a.locator('.ph-condfig').nth(0).locator('.fig-play').click(); await a.waitForTimeout(600);
  check('條件狀態表也能播放動態走勢', await a.evaluate(() => document.querySelector('.ph-condfig .fig-play').textContent === '暫停' && document.querySelector('.ph-condfig td.ph-c0') !== null));
  await a.waitForFunction(() => document.querySelector('.ph-condfig .fig-play').textContent === '動態走勢', null, { timeout: 60000 });
  check('手機 390（管理員）：沒有橫向捲動（表格自己可左右滑）', await (async () => { await a.setViewportSize({ width: 390, height: 800 }); await a.waitForTimeout(300); return a.evaluate(() => document.documentElement.scrollWidth <= innerWidth); })());
  await c4.close();
  // ---- 會員把瀏覽器裡的身分改成管理員：看不到條件 ----
  const c5 = await B.ctx(), f = await B.page(c5, 'FAKE'); await B.login(f, 'M_ALL', 'MemberAll#1');
  await f.evaluate(() => { const s = JSON.parse(sessionStorage.getItem('bn-session')); s.role = 'admin'; sessionStorage.setItem('bn-session', JSON.stringify(s)); }); await f.goto(BASE + 'member.html'); await f.waitForSelector('#cards .card'); await done(f);
  check('會員自己把身分改成管理員：仍然沒有條件狀態表', await f.evaluate(() => !document.querySelector('.ph-ct') && document.querySelectorAll('.ph-one path.ph-line').length === 9)); await c5.close();
  check('頁面沒有程式錯誤', B.errors.length === 0, B.errors.slice(0, 5));
  await B.close(); srv.close(); process.exit(summary() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
