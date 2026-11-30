// 會員持有資產：拖曳排序（圓餅同步）＋圓餅顏色與顯示文字。先 python3 ../pwchange/make_test_site.py，再 node t_order.js
const L = require('../pwchange/lib.js');
const { check, summary, SITE, SHOTS } = L;
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const c1 = await B.ctx(), p = await B.page(c1, 'dev1');
  await B.login(p, 'M_ALL', 'MemberAll#1'); await p.waitForSelector('#mh-rows tr'); await p.waitForFunction(() => !document.querySelector('#mh').inert);
  const codes = () => p.evaluate(() => [...document.querySelectorAll('#mh-rows .code')].map(i => i.value));
  const legend = () => p.evaluate(() => [...document.querySelectorAll('#mh-p-alloc .p3-tbl tbody tr')].map(tr => ({ t: tr.querySelector('td').textContent.trim(), c: tr.querySelector('.sw').style.background, pct: tr.children[1].textContent })));
  const settle = async () => { await p.waitForTimeout(900); await p.waitForSelector('#mh-p-alloc .p3-tbl'); };
  const set = async (i, code, v) => { await p.fill('#mc' + i, code); await p.fill('#mv' + i, String(v)); };
  await set(0, 'SHV', 10); await set(1, 'QLD', 100); await set(2, '現金', 300000); await settle();
  let lg = await legend();
  check('預設（沒排過）：圓餅依市值由大到小，和改版前一樣', lg.length === 3 && parseFloat(lg[0].pct) >= parseFloat(lg[1].pct) && parseFloat(lg[1].pct) >= parseFloat(lg[2].pct), lg);
  check('預設不顯示「恢復預設順序」', await p.evaluate(() => document.querySelector('#mh-ord').hidden));
  check('每一列有拖曳把手、顏色、顯示文字', await p.evaluate(() => [...document.querySelectorAll('#mh-rows tr')].every(tr => tr.querySelector('.grip') && tr.querySelector('.pcol') && tr.querySelector('.plabel'))));
  const byValue = lg.map(x => x.t);
  // 拖曳：第 3 列（現金）拖到最上面
  const drag = async (from, to, after) => { const a = await p.locator('#mh-rows tr').nth(from).locator('.grip').boundingBox(), b = await p.locator('#mh-rows tr').nth(to).boundingBox();
    await p.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await p.mouse.down(); await p.mouse.move(a.x + a.width / 2, b.y + (after ? b.height - 3 : 3), { steps: 8 });
    const mark = await p.evaluate(() => document.querySelectorAll('#mh-rows .drop-a,#mh-rows .drop-b').length); await p.mouse.up(); return mark; };
  const mk = await drag(2, 0, false); await settle();
  check('拖曳中有落點指示線', mk === 1);
  check('拖曳後輸入表順序：現金、SHV、QLD', (await codes()).join() === '現金,SHV,QLD', await codes());
  lg = await legend();
  check('圓餅順序同步＝輸入表順序', /現金|台幣/.test(lg[0].t) && /^SHV/.test(lg[1].t) && /^QLD/.test(lg[2].t), lg);
  check('持有明細也照這個順序', (await p.evaluate(() => [...document.querySelectorAll('#mh-out .tbl')][0].querySelectorAll('tbody tr td:first-child').length)) === 3 && (await p.evaluate(() => [...[...document.querySelectorAll('#mh-out .tbl')][0].querySelectorAll('tbody tr td:first-child')].map(t => t.textContent).join())).endsWith('SHV,QLD'));
  check('出現「恢復預設順序（依市值）」', !(await p.evaluate(() => document.querySelector('#mh-ord').hidden)));
  await drag(0, 2, true); await settle();
  check('往下拖到最後：SHV、QLD、現金', (await codes()).join() === 'SHV,QLD,現金', await codes());
  // 鍵盤
  await p.locator('#mh-rows tr').nth(2).locator('.grip').focus(); await p.keyboard.press('ArrowUp'); await settle();
  check('鍵盤 ↑：SHV、現金、QLD，焦點跟著走', (await codes()).join() === 'SHV,現金,QLD' && await p.evaluate(() => document.activeElement.closest('tr').dataset.i === '1'), await codes());
  // 顏色與文字
  await p.evaluate(() => { const c = document.querySelector('#mp0'); c.value = '#ff00aa'; c.dispatchEvent(new Event('input', { bubbles: true })); });
  await p.fill('#ml2', '我的核心<b>部位'); await settle();
  lg = await legend();
  check('自訂顏色套到圓餅圖例與切片', /255, 0, 170|#ff00aa/i.test(lg[0].c) && await p.evaluate(() => [...document.querySelectorAll('#mh-p-alloc svg path')].some(x => x.getAttribute('fill') === '#ff00aa')), lg[0]);
  check('自訂文字顯示在圓餅（HTML 會被跳脫）', lg[2].t === '我的核心<b>部位' && !(await p.evaluate(() => document.querySelector('#mh-p-alloc b'))), lg[2]);
  check('沒自訂的維持自動配色', /var\(--pc-/.test(lg[1].c), lg[1]);
  { const nm = await p.evaluate(() => ({ names: [...document.querySelectorAll('#mh-p-alloc .p3-name')].map(t => t.textContent), leads: document.querySelectorAll('#mh-p-alloc .p3-lead').length, vis: [...document.querySelectorAll('#mh-p-alloc .p3-name')].every(t => { const r = t.getBoundingClientRect(), s = t.ownerSVGElement.getBoundingClientRect(); return r.width > 10 && r.left >= s.left - 1 && r.right <= s.right + 1 && r.top >= s.top - 1 && r.bottom <= s.bottom + 1 && parseFloat(getComputedStyle(t).fontSize) * s.width / 600 >= 11; }), overlap: (() => { const R = [...document.querySelectorAll('#mh-p-alloc .p3-name')].map(t => t.getBoundingClientRect()); return R.some((a, i) => R.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1)); })(), others: document.querySelectorAll('#mh-out .pie3d:not(.p3-named) .p3-name').length }));
    check('圓餅圖上直接標出每一塊的文字（不用滑鼠靠近）：3 塊 3 個名稱＋引線，含自訂文字，字都在圖內、不重疊、夠大', nm.names.length === 3 && nm.leads === 3 && nm.names.some(t => t.startsWith('我的核心')) && nm.vis && !nm.overlap, nm); }
  check('圓餅 aria 與提示用自訂文字', await p.evaluate(() => document.querySelector('#mh-p-alloc svg').getAttribute('aria-label').includes('我的核心')));
  await p.locator('#mh-p-alloc').scrollIntoViewIfNeeded(); await p.locator('#mh-p-alloc').screenshot({ path: SHOTS + 'ho_pie.png' });
  // 等同步上傳，換一台裝置登入
  await p.waitForFunction(() => /已同步/.test(document.querySelector('#mh-saved').textContent), null, { timeout: 30000 });
  const c2 = await B.ctx(), q = await B.page(c2, 'dev2'); await B.login(q, 'M_ALL', 'MemberAll#1'); await q.waitForSelector('#mh-p-alloc .p3-tbl', { timeout: 30000 });
  const st2 = await q.evaluate(() => ({ codes: [...document.querySelectorAll('#mh-rows .code')].map(i => i.value), col: document.querySelector('#mp0').value, auto: document.querySelector('#mp1').classList.contains('auto'), lab: document.querySelector('#ml2').value, lg: [...document.querySelectorAll('#mh-p-alloc .p3-tbl tbody tr')].map(tr => tr.querySelector('td').textContent.trim()) }));
  check('另一台裝置登入：順序、顏色、文字都同步', st2.codes.join() === 'SHV,現金,QLD' && st2.col === '#ff00aa' && st2.auto && st2.lab === '我的核心<b>部位' && st2.lg[2] === '我的核心<b>部位' && /^SHV/.test(st2.lg[0]), st2);
  await c2.close();
  // 重新整理仍在
  await p.reload(); await p.waitForSelector('#mh-p-alloc .p3-tbl');
  check('重新整理後順序、顏色、文字都還在', (await codes()).join() === 'SHV,現金,QLD' && (await p.inputValue('#mp0')) === '#ff00aa' && (await p.inputValue('#ml2')) === '我的核心<b>部位');
  // 顏色改回自動
  await p.locator('#mh-rows tr').nth(0).locator('.pauto').click(); await settle(); lg = await legend();
  check('按「自動」：顏色回到自動配色', /var\(--pc-/.test(lg[0].c) && await p.evaluate(() => document.querySelector('#mp0').classList.contains('auto') && document.querySelector('#mh-rows tr .pauto').hidden), lg[0]);
  // 新增一列：排過順序後，新列排在最後也照輸入順序
  await p.click('#mh-add'); await set(3, 'QQQ', 1000); await settle(); lg = await legend();
  check('排過順序後新增的資產排在最後（圓餅也是）', /^QQQ/.test(lg[3].t), lg.map(x => x.t));
  // 恢復預設
  await p.click('#mh-ord'); await settle(); lg = await legend();
  const pcts = lg.map(x => parseFloat(x.pct));
  check('恢復預設順序：圓餅回到依市值由大到小、按鈕消失、輸入表順序不變', pcts.every((v, i) => !i || pcts[i - 1] >= v) && await p.evaluate(() => document.querySelector('#mh-ord').hidden) && (await codes()).join() === 'SHV,現金,QLD,QQQ', lg);
  // 手機：觸控拖曳
  await c1.close();
  const c3 = await B.ctx({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }), m = await B.page(c3, 'mobile'); await B.login(m, 'M_ALL', 'MemberAll#1'); await m.waitForSelector('#mh-p-alloc .p3-tbl', { timeout: 30000 });
  check('手機 390：沒有橫向捲動，每列看得到把手、顏色、文字', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('#mh-rows tr')].every(tr => ['.grip', '.pcol', '.plabel'].every(s => { const r = tr.querySelector(s).getBoundingClientRect(); return r.width > 20 && r.right <= innerWidth; }))));
  const before = await m.evaluate(() => [...document.querySelectorAll('#mh-rows .code')].map(i => i.value));
  await m.locator('#mh-rows tr').nth(0).locator('.grip').scrollIntoViewIfNeeded(); await m.evaluate(() => scrollBy(0, -120)); await m.waitForTimeout(300);
  const cdp = await c3.newCDPSession(m); const a = await m.locator('#mh-rows tr').nth(0).locator('.grip').boundingBox(), b2 = await m.locator('#mh-rows tr').nth(1).boundingBox();
  const tp = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await tp('touchStart', a.x + 12, a.y + 15); for (let k = 1; k <= 6; k++) await tp('touchMove', a.x + 12, a.y + 15 + (b2.y + b2.height - 4 - a.y - 15) * k / 6); await tp('touchEnd');
  await m.waitForTimeout(900);
  const after = await m.evaluate(() => [...document.querySelectorAll('#mh-rows .code')].map(i => i.value));
  check('手機用手指拖曳：第 1 列移到第 2 列', after[0] === before[1] && after[1] === before[0], { before, after });
  // 很多項（10 項）時名稱仍不重疊
  await m.evaluate(() => scrollTo(0, 0));
  { const codes = ['QQQ', 'SPY', 'AAPL', 'MSFT', 'NVDA', 'TSLA', '0050', '2330']; for (let i = 0; i < codes.length; i++) { await m.click('#mh-add'); const k = await m.evaluate(() => document.querySelectorAll('#mh-rows tr').length - 1); await m.fill('#mc' + k, codes[i]); await m.fill('#mv' + k, String(5 + i * 3)); await m.fill('#ml' + k, '自訂名稱很長很長的資產第' + (i + 1) + '號'); } await m.waitForTimeout(1500);
    const mm = await m.evaluate(() => { const T = [...document.querySelectorAll('#mh-p-alloc .p3-name')], R = T.map(t => t.getBoundingClientRect()), s = T[0].ownerSVGElement.getBoundingClientRect(); return { n: T.length, ell: T.filter(t => t.textContent.includes('…')).length, inside: R.every(r => r.left >= s.left - 1 && r.right <= s.right + 1 && r.bottom <= s.bottom + 2 && r.top >= s.top - 2), overlap: R.some((a, i) => R.some((b, j) => j > i && a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1)), px: Math.min(...T.map(t => t.getBoundingClientRect().height)), ov: document.documentElement.scrollWidth > innerWidth }; });
    check('手機、很多項（9 塊）：每一塊都有名稱，太長會截斷加…，不重疊、不超出圖、字高至少 11px、沒有橫向捲動', mm.n === 9 && mm.ell > 0 && mm.inside && !mm.overlap && mm.px >= 11 && !mm.ov, mm);
    await m.locator('#mh-p-alloc').scrollIntoViewIfNeeded(); await m.locator('#mh-p-alloc .p3-svg').screenshot({ path: SHOTS + 'ho_pie_mobile.png' }); }
  await m.locator('#mh').scrollIntoViewIfNeeded(); await m.screenshot({ path: SHOTS + 'ho_mobile.png' });
  await c3.close();
  check('頁面沒有程式錯誤', B.errors.length === 0, B.errors.slice(0, 5));
  await B.close(); srv.close(); process.exit(summary() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
