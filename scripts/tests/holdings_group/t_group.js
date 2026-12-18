// 會員持有資產輸入表：隱藏單一列、群組（改名、收合、整組不列入計算、解除、整組移動）、焦點列下方新增／複製。先 python3 ../pwchange/make_test_site.py，再 node t_group.js
const L = require('../pwchange/lib.js');
const { check, summary, SITE, SHOTS } = L;
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const c1 = await B.ctx(), p = await B.page(c1, 'dev1');
  const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await B.login(p, 'M_ALL', 'MemberAll#1'); await p.waitForSelector('#mh-rows tr'); await p.waitForFunction(() => !document.querySelector('#mh').inert);
  const codes = () => p.evaluate(() => [...document.querySelectorAll('#mh-rows tr[data-i] .code')].map(i => i.value));
  const settle = async () => { await p.waitForTimeout(900); await p.waitForSelector('#mh-p-alloc .p3-tbl'); };
  const legend = () => p.evaluate(() => [...document.querySelectorAll('#mh-p-alloc .p3-tbl tbody tr')].map(tr => tr.querySelector('td').textContent.trim()));
  const total = () => p.evaluate(() => document.querySelector('#mh-out .tile .s').textContent);
  const set = async (i, code, v) => { await p.fill('#mc' + i, code); await p.fill('#mv' + i, String(v)); };
  const heads = () => p.evaluate(() => [...document.querySelectorAll('#mh-rows tr.gh')].map(t => ({ g: t.dataset.g, name: t.querySelector('.gn').value, sub: t.querySelector('.gs').textContent, off: t.querySelector('.goff').checked })));
  await set(0, 'SHV', 10); await set(1, 'QLD', 100); await set(2, '現金', 300000); await settle();
  // ---- 3. 焦點列下方新增／複製 ----
  check('還沒點任何一列：複製、隱藏不能按，新增＝最下方', await p.evaluate(() => { document.activeElement.blur(); return true; }) && /最下方|焦點列下方/.test(await p.textContent('#mh-ins')));
  await p.click('#mc0');
  check('點第 1 列 → 它是焦點列（有標示、工具列寫出來）', await p.evaluate(() => document.querySelector('#mh-rows tr[data-i="0"]').classList.contains('cur')) && /第 1 列（SHV）/.test(await p.textContent('#mh-cur')) && !(await p.isDisabled('#mh-dup')));
  await p.click('#mh-ins');
  check('在焦點列下方新增：空白列插在第 2 列，游標在它的代號欄', (await codes()).join() === 'SHV,,QLD,現金' && await p.evaluate(() => document.activeElement.id === 'mc1'), await codes());
  await set(1, 'QQQ', 5); await settle();
  await p.click('#mc2'); await p.click('#mh-dup'); await settle();
  check('複製焦點列到下方：QLD 100 股多一列在正下方', (await codes()).join() === 'SHV,QQQ,QLD,QLD,現金' && (await p.inputValue('#mv3')) === '100', await codes());
  check('複製後焦點在新的那一列', await p.evaluate(() => document.querySelector('#mh-rows tr[data-i="3"]').classList.contains('cur')));
  const t0 = await total();
  // ---- 1. 隱藏單一列 ----
  await p.click('#mc3'); await p.click('#mh-hide'); await settle();
  check('隱藏焦點列：輸入表少一列', (await codes()).join() === 'SHV,QQQ,QLD,現金', await codes());
  check('隱藏只是不顯示：總市值不變', (await total()) === t0, [t0, await total()]);
  check('摘要寫出已隱藏 1 筆、出現「顯示已隱藏的 1 筆」', /1 筆已隱藏/.test(await p.textContent('#mh-sum')) && /顯示已隱藏的 1 筆/.test(await p.textContent('#mh-showhid')) && !(await p.evaluate(() => document.querySelector('#mh-showhid').hidden)));
  await p.click('#mh-showhid');
  check('顯示已隱藏的列：回到 5 列，隱藏的那列有標示', (await codes()).length === 5 && await p.evaluate(() => document.querySelector('#mh-rows tr[data-i="3"]').classList.contains('hid') && /已隱藏/.test(document.querySelector('#mi3').textContent)));
  await p.click('#mh-showhid');
  // ---- 2. 群組 ----
  check('只勾 1 列不能設群組', await (async () => { await p.check('#mh-rows tr[data-i="0"] .pick'); return p.isDisabled('#mh-grp'); })());
  await p.check('#mh-rows tr[data-i="2"] .pick'); await p.click('#mh-grp'); await settle();
  let H = await heads();
  check('勾 SHV、QLD 設成群組：出現一個群組標題列「群組 1」，兩列排在一起', H.length === 1 && H[0].name === '群組 1' && (await codes()).join() === 'SHV,QLD,QQQ,現金', [H, await codes()]);
  check('群組標題列有「本群不列入計算」「解除群組」', await p.evaluate(() => { const h = document.querySelector('#mh-rows tr.gh'); return /本群不列入計算/.test(h.textContent) && /解除群組/.test(h.textContent); }));
  check('群組標題列寫出筆數與小計', /2 筆/.test(H[0].sub) && /小計 [\d,]+ 元（占 [\d.]+%）/.test(H[0].sub), H[0].sub);
  await p.fill('#mg0', '美股核心<b>'); await p.press('#mg0', 'Enter'); await settle(); H = await heads();
  check('群組改名（HTML 會被跳脫）', H.length === 1 && H[0].name === '美股核心<b>' && !(await p.evaluate(() => document.querySelector('#mh-rows tr.gh b'))), H);
  await p.fill('#mg0', '   '); await p.press('#mg0', 'Enter');
  check('名稱清空不會把群組弄丟', (await heads())[0].name === '美股核心<b>');
  const tOn = await total();
  await p.click('#mh-rows tr.gh .gtog'); await settle();
  const tOff = await total(); H = await heads();
  check('點「本群不列入計算」：兩列都關掉、總市值變小、圓餅沒有 SHV（另一筆隱藏中的 QLD 不在組內，照算）', H[0].off && tOff !== tOn && await p.evaluate(() => [0, 1].every(i => document.querySelector('#mh-rows tr[data-i="' + i + '"] input.off').checked)) && !(await legend()).some(t => /^SHV/.test(t)), [tOn, tOff, await legend()]);
  await p.click('#mh-rows tr[data-i="0"] .tog'); await settle();
  check('組內單獨打開一列：群組開關變成「部分」', await p.evaluate(() => { const c = document.querySelector('#mh-rows tr.gh .goff'); return !c.checked && c.indeterminate; }));
  await p.click('#mh-rows tr.gh .gtog'); await settle(); await p.click('#mh-rows tr.gh .gtog'); await settle();
  check('再點兩次：整組恢復列入計算、總市值回來', (await total()) === tOn && !(await heads())[0].off, [tOn, await total()]);
  // 收合
  await p.click('#mh-rows tr.gh .gtg');
  check('收起群組：只剩標題列＋其他列', (await codes()).join() === 'QQQ,現金' && (await heads()).length === 1, await codes());
  check('收起不影響計算', (await total()) === tOn);
  await p.reload(); await p.waitForSelector('#mh-p-alloc .p3-tbl'); await p.waitForFunction(() => !document.querySelector('#mh').inert);
  check('重新整理：群組、名稱、收合狀態、隱藏都還在', (await heads())[0].name === '美股核心<b>' && (await codes()).join() === 'QQQ,現金' && /1 筆已隱藏/.test(await p.textContent('#mh-sum')), [await heads(), await codes()]);
  await p.click('#mh-rows tr.gh .gtg');
  // 在組內焦點列下方新增 → 同一組
  await p.click('#mc0'); await p.click('#mh-ins'); await set(1, 'TSLA', 3); await settle();
  check('在組內的焦點列下方新增：新列屬於同一組', (await codes()).join() === 'SHV,TSLA,QLD,QQQ,現金' && /3 筆/.test((await heads())[0].sub), [await codes(), await heads()]);
  // 整組往下
  await p.click('#mh-rows tr.gh .gdn'); await settle();
  check('整組往下移一格：QQQ 排到群組前面', (await codes()).join() === 'QQQ,SHV,TSLA,QLD,現金', await codes());
  // 把一列加入既有群組：勾現金＋組內一列
  const pick = async code => p.check('#mh-rows tr[data-i="' + await p.evaluate(c => [...document.querySelectorAll('#mh-rows tr[data-i]')].find(t => t.querySelector('.code').value === c).dataset.i, code) + '"] .pick');
  await pick('現金'); await pick('SHV'); await p.click('#mh-grp'); await settle();
  check('勾「現金＋組內一列」：現金加入那一組，沒有多出新群組', (await heads()).length === 1 && /4 筆/.test((await heads())[0].sub), await heads());
  // 鍵盤把最後一列移出群組
  await p.locator('#mh-rows tr[data-i="0"] .grip').focus(); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await settle();
  check('把組外的列移到同組兩列之間：加入群組', /5 筆/.test((await heads())[0].sub), [await heads(), await codes()]);
  await p.screenshot({ path: SHOTS + 'hg_desktop.png', fullPage: false });
  await p.locator('#mh').screenshot({ path: SHOTS + 'hg_table.png' });
  // 同步到另一台
  await p.waitForFunction(() => /已同步/.test(document.querySelector('#mh-saved').textContent), null, { timeout: 30000 });
  const c2 = await B.ctx(), q = await B.page(c2, 'dev2'); await B.login(q, 'M_ALL', 'MemberAll#1'); await q.waitForSelector('#mh-p-alloc .p3-tbl', { timeout: 30000 });
  const s2 = await q.evaluate(() => ({ g: [...document.querySelectorAll('#mh-rows tr.gh .gn')].map(i => i.value), sum: document.querySelector('#mh-sum').textContent, n: document.querySelectorAll('#mh-rows tr[data-i]').length }));
  check('另一台裝置登入：群組與隱藏都同步', s2.g.join() === '美股核心<b>' && /1 筆已隱藏/.test(s2.sum) && s2.n === 5, s2);
  await c2.close();
  // 解除群組
  const before = (await codes()).join();
  await p.click('#mh-rows tr.gh .gun'); await settle();
  check('解除群組：標題列消失、列都還在、順序不變', (await heads()).length === 0 && (await codes()).join() === before, await codes());
  // 取消隱藏
  await p.click('#mh-showhid'); await p.click('#mh-rows tr.hid .code'); await p.click('#mh-hide'); await settle();
  check('取消隱藏：沒有隱藏的列了', !/已隱藏/.test(await p.textContent('#mh-sum')) && await p.evaluate(() => document.querySelector('#mh-showhid').hidden) && (await codes()).length === 6, await codes());
  // ---- 4. 主圖／副圖 ----
  const charts = () => p.evaluate(() => ({ h: [...document.querySelectorAll('#mh-out h3')].map(x => x.textContent).filter(t => /資產配置/.test(t)), a: [...document.querySelectorAll('#mh-p-alloc .p3-tbl tbody tr')].map(tr => tr.querySelector('td').textContent.trim()), b: [...document.querySelectorAll('#mh-p-alloc2 .p3-tbl tbody tr')].map(tr => tr.querySelector('td').textContent.trim()), heads: [...document.querySelectorAll('#mh-p-alloc2 .p3-tbl thead th')].map(t => t.textContent) }));
  let C = await charts();
  check('預設每一筆都在主圖：只有一張「資產配置」，沒有副圖', C.h.join() === '資產配置' && C.b.length === 0 && await p.evaluate(() => [...document.querySelectorAll('#mh-rows .pchart')].every(x => x.value === '')), C);
  const nAll = C.a.length, iT = await p.evaluate(() => [...document.querySelectorAll('#mh-rows tr[data-i]')].find(t => t.querySelector('.code').value === 'TSLA').dataset.i);
  await p.selectOption('#ms' + iT, '1'); await settle(); C = await charts();
  check('TSLA 改副圖：出現「主圖」「副圖」兩張，TSLA 只在副圖', C.h.join() === '資產配置（主圖）,資產配置（副圖）' && C.b.length === 1 && /^TSLA/.test(C.b[0]) && !C.a.some(t => /^TSLA/.test(t)) && C.a.length === nAll - 1, C);
  check('副圖的表有「占副圖」與「占總資產」兩欄', C.heads.includes('占副圖') && C.heads.includes('占總資產'), C.heads);
  await p.reload(); await p.waitForSelector('#mh-p-alloc2 .p3-tbl'); await p.waitForFunction(() => !document.querySelector('#mh').inert);
  check('重新整理後副圖設定還在', (await p.inputValue('#ms' + iT)) === '1' && (await charts()).b.length === 1);
  { const g = await p.evaluate(() => { const b = id => document.getElementById(id).closest('.mh-fill > div').getBoundingClientRect(), a = b('mh-p-alloc'), s2 = b('mh-p-alloc2'), m = b('mh-p-mix'), t = b('mh-p-top'), f = document.querySelector('.mh-fill').getBoundingClientRect();
      return { row1: Math.abs(a.top - s2.top) < 2 && s2.left > a.right, row2: Math.abs(m.top - t.top) < 2 && t.left > m.right && m.top >= a.bottom, fill: Math.abs(a.left - f.left) < 2 && Math.abs(s2.right - f.right) < 2 && Math.abs(t.right - f.right) < 2 }; });
    check('有副圖時左右排滿：主圖｜副圖 同一列、資產全貌｜透視 同一列，左右都貼齊', g.row1 && g.row2 && g.fill, g); }
  await p.locator('.mh-fill').scrollIntoViewIfNeeded(); await p.locator('.mh-fill').screenshot({ path: SHOTS + 'hg_charts.png' });
  await p.selectOption('#ms' + iT, ''); await settle(); C = await charts();
  check('改回主圖：回到一張圖', C.h.join() === '資產配置' && C.a.length === nAll, C);
  check('沒有副圖時：資產配置｜資產全貌 同一列，透視佔滿整列', await p.evaluate(() => { const b = id => document.getElementById(id).closest('.mh-fill > div').getBoundingClientRect(), a = b('mh-p-alloc'), m = b('mh-p-mix'), t = b('mh-p-top'), f = document.querySelector('.mh-fill').getBoundingClientRect(); return Math.abs(a.top - m.top) < 2 && m.left > a.right && Math.abs(t.width - f.width) < 2; }));
  await p.locator('.mh-fill').screenshot({ path: SHOTS + 'hg_charts1.png' });
  // 手機
  const c3 = await B.ctx({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }), m = await B.page(c3, 'phone'); await B.login(m, 'M_ALL', 'MemberAll#1'); await m.waitForSelector('#mh-p-alloc .p3-tbl', { timeout: 30000 });
  await m.check('#mh-rows tr[data-i="0"] .pick'); await m.check('#mh-rows tr[data-i="1"] .pick'); await m.click('#mh-grp'); await m.waitForTimeout(900);
  const ph = await m.evaluate(() => ({ w: document.documentElement.scrollWidth, vw: innerWidth, gh: document.querySelectorAll('#mh-rows tr.gh').length, fit: [...document.querySelectorAll('#mh-rows tr.gh button, #mh-tools button, .mh-tools button')].every(b => { const r = b.getBoundingClientRect(); return b.hidden || (r.left >= 0 && r.right <= innerWidth + 1); }) }));
  check('手機 390：可設群組、按鈕都在畫面內、整頁沒有被撐寬', ph.gh === 1 && ph.fit && ph.w <= ph.vw + 1, ph);
  await m.locator('#mh').screenshot({ path: SHOTS + 'hg_phone.png' });
  await c3.close();
  // 中等寬度（大手機橫放、平板、手機的電腦版網站）：數字要看得到完整
  for (const w of [700, 820, 1000, 1280]) { const cw = await B.ctx({ viewport: { width: w, height: 900 } }), t = await B.page(cw, 'w' + w); await B.login(t, 'M_ALL', 'MemberAll#1'); await t.waitForSelector('#mh-p-alloc .p3-tbl', { timeout: 30000 });
    await t.fill('#mc0', '00670L'); await t.fill('#mv0', '123456.789'); await t.fill('#mk0', '1234.56');
    const r = await t.evaluate(() => ({ fit: ['mc0', 'mv0', 'mk0'].map(id => { const e = document.getElementById(id); return e.scrollWidth <= e.clientWidth + 1 ? Math.round(e.clientWidth) : -Math.round(e.clientWidth); }), sw: document.documentElement.scrollWidth, vw: innerWidth }));
    check('寬 ' + w + '：代號、數量、成本看得到完整數字，整頁沒有被撐寬', r.fit.every(x => x > 0) && r.sw <= r.vw + 1, r);
    if (w === 820) await t.locator('#mh').screenshot({ path: SHOTS + 'hg_w820.png' });
    await cw.close(); }
  check('整個流程 0 程式錯誤', errs.length === 0, errs);
  await B.close(); srv.close(); summary();
})().catch(e => { console.error(e); process.exit(1); });
