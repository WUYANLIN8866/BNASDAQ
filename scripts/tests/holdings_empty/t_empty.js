// 會員持有資產：三個分析區塊（透視、產業分布、策略比較）沒有內容時的顯示（2026-11-30 站主回報「壞掉了」）。
// 先 python3 ../pwchange/make_test_site.py，再 node t_empty.js。會員規則在測試站解不開，所以策略本月目標用 bn:targets 事件送假資料（MODEL-A／B／C）。
const L = require('../pwchange/lib.js');
const { check, summary, SITE, SHOTS } = L;
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const c1 = await B.ctx({ viewport: { width: 1425, height: 800 }, deviceScaleFactor: 4 / 3, colorScheme: 'dark' });   // 站主的螢幕：1920 寬、133% 縮放、深色
  await c1.addInitScript(() => { try { localStorage.setItem('bn-theme', 'dark'); } catch (e) { } });
  const p = await B.page(c1, 'dev1');
  await B.login(p, 'M_ALL', 'MemberAll#1'); await p.waitForSelector('#mh-rows tr'); await p.waitForFunction(() => !document.querySelector('#mh').inert);
  const settle = async () => { await p.waitForTimeout(900); await p.waitForSelector('#mh-p-alloc .p3-tbl'); };
  const setRows = async rows => {   // 重填整張輸入表
    const n = await p.evaluate(() => document.querySelectorAll('#mh-rows tr').length);
    for (let i = n; i < rows.length; i++) await p.click('#mh-add');
    const m = await p.evaluate(() => document.querySelectorAll('#mh-rows tr').length);
    for (let i = 0; i < m; i++) { const r = rows[i] || ['', '']; await p.fill('#mc' + i, r[0]); await p.fill('#mv' + i, String(r[1])); }
    await settle();
  };
  const st = () => p.evaluate(() => {
    const out = document.querySelector('#mh-out'), h3 = [...out.querySelectorAll('h3')].map(h => h.textContent.trim());
    const xr = [...out.querySelectorAll('h3')].find(h => /^透視/.test(h.textContent)), why = xr && xr.parentElement.querySelector('.mh-why');
    const two = [...out.querySelectorAll('.mh-two')];
    return { h3, text: out.innerText, why: why ? why.innerText : null, li: why ? [...why.querySelectorAll('li')].map(x => x.innerText) : [], top: !!out.querySelector('#mh-p-top svg'), sec: !!out.querySelector('#mh-p-sec svg'),
      solo: two[1] ? two[1].classList.contains('mh-solo') : null, kids: two[1] ? two[1].children.length : null, undec: (out.querySelector('.mh-undec') || {}).innerText || null,
      dash: [...out.querySelectorAll('.mh-two p')].some(x => x.textContent.trim() === '—'), wi: !!out.querySelector('#mh-wi-amt'), strat: !!out.querySelector('#mh-p-strat svg'), sw: document.documentElement.scrollWidth, iw: innerWidth };
  });
  const send = list => p.evaluate(list => document.dispatchEvent(new CustomEvent('bn:targets', { detail: { month: '2026-11', list } })), list);
  const TG = [{ id: 'MODEL-A', w: 1, text: '100% QLD' }, { id: 'MODEL-B', w: 0.5, text: '50% QLD＋50% SHV' }, { id: 'MODEL-C', w: 0, text: '100% SHV' }];
  const num = s => +String(s).replace(/[^\d.-]/g, '');

  // ---- 1. 站主截圖的情境：票券型 ETF＋台幣現金＋美元現金（沒有任何股票）----
  await setRows([['BOXX', 96414], ['現金', 23700000], ['美元', 2164080]]);
  let s = await st();
  check('不再只顯示「沒有可拆解的股票部位」「—」「沒有策略使用的商品…所以不計算差額」', !/沒有可拆解的股票部位/.test(s.text) && !/所以不計算差額/.test(s.text) && !s.dash, { dash: s.dash });
  check('透視：說明框逐類寫出原因（BOXX＝票券型沒有股票；現金不拆解）', s.why && s.li.length === 2 && /^BOXX：.*沒有股票/.test(s.li[0]) && /^現金（台幣）、現金（美元）：現金不拆解/.test(s.li[1]) && !s.top, s.li);
  check('產業分布：沒有股票曝險時整塊不顯示，那一排只剩策略比較', !s.h3.some(t => /產業分布/.test(t)) && s.solo === true && s.kids === 1 && !s.sec, { h3: s.h3, solo: s.solo, kids: s.kids });
  check('資產全貌的圖例不再出現內部代碼（_bond），改列 ETF 代號與占比', !/_bond|_other|_undec/.test(s.text) && /BOXX 79\.9%/.test(s.text));
  check('規則還沒載入時，策略比較說明原因並預告會列出本月目標', /沒有策略使用的商品（多方：QLD 或台股 00670L；避險：SHV）/.test(s.text) && /會員規則載入後/.test(s.text) && !s.wi);
  await p.locator('#mh-out').screenshot({ path: SHOTS + 'he_1_before_targets.png' });

  // ---- 2. 規則載入後（有開通模型）：列出各模型本月目標＋試算 ----
  await send(TG); await settle(); s = await st();
  const D = await p.evaluate(async () => { const d = await BN.mh.data(), R = await BN.mh.compute([...document.querySelectorAll('#mh-rows tr')].map(tr => ({ code: tr.querySelector('.code').value, v: tr.querySelector('.v').value })));
    return { total: R.total, fx: d.FX.rate, qld: d.U.get('QLD').p, tw: d.U.get('00670L').p }; });
  const rows = () => p.evaluate(() => [...document.querySelectorAll('#mh-wi-body tr')].map(tr => [...tr.children].map(td => td.innerText.replace(/\s+/g, ' ').trim())));
  let r = await rows();
  const B0 = Math.round(D.total), shQ = v => Math.round(v / (D.qld * D.fx)), shT = v => Math.round(v / D.tw);
  check('策略比較：一個模型一列，寫出本月目標', s.wi && r.length === 3 && r[0][0] === 'MODEL-A' && r[0][1] === '100% QLD' && r[1][1] === '50% QLD＋50% SHV' && r[2][1] === '100% SHV', r);
  check('試算金額預設＝總市值；多方應有＝目標比例 × 金額、避險應有＝其餘（三列逐值驗算）',
    num(r[0][2].split(' 元')[0]) === B0 && num(r[0][3]) === 0 && Math.abs(num(r[1][2].split(' 元')[0]) - B0 / 2) <= 1 && Math.abs(num(r[1][3]) - B0 / 2) <= 1 && num(r[2][2]) === 0 && num(r[2][3]) === B0, { B0, r });
  const m0 = r[0][2].match(/約 ([\d,]+) 股 QLD 或約 ([\d,]+) 股 00670L/);
  check('多方應有換算成股數：QLD＝金額 ÷（美元價 × 匯率）、00670L＝金額 ÷ 台幣價（逆向驗算）', m0 && num(m0[1]) === shQ(B0) && num(m0[2]) === shT(B0), { got: m0 && m0.slice(1), want: [shQ(B0), shT(B0)], D });
  check('目標是 100% SHV 的那一列不列股數', !/股/.test(r[2][2]), r[2]);
  await p.fill('#mh-wi-amt', '379,200,000'); await p.waitForTimeout(150); r = await rows();
  const say = await p.textContent('#mh-wi-say');
  check('改試算金額（可以打千分位逗號）：整張表跟著改', num(r[0][2].split(' 元')[0]) === 379200000 && num(r[1][3]) === 189600000 && num(r[2][3]) === 379200000 && /3\.79 億/.test(say) && /你輸入的金額/.test(say), { r, say });
  // 打字中遇到重畫（即時報價每 30～60 秒一次；這裡用再送一次目標來觸發）：輸入框不會跳掉
  await p.focus('#mh-wi-amt'); await p.keyboard.press('End'); await p.keyboard.type('0'); await send(TG); await p.waitForTimeout(900);
  const fo = await p.evaluate(() => ({ id: document.activeElement && document.activeElement.id, v: document.querySelector('#mh-wi-amt').value }));
  r = await rows();
  check('重畫後輸入框仍在輸入中、內容與金額都保留', fo.id === 'mh-wi-amt' && fo.v === '379,200,0000' && num(r[0][2].split(' 元')[0]) === 3792000000, { fo, r0: r[0] });
  await p.fill('#mh-wi-amt', ''); await p.waitForTimeout(150); r = await rows();
  check('清空試算金額：回到總市值', num(r[0][2].split(' 元')[0]) === B0 && /預設＝你的總市值/.test(await p.textContent('#mh-wi-say')), r[0]);
  await p.locator('#mh-out').scrollIntoViewIfNeeded(); await p.locator('#mh-out').screenshot({ path: SHOTS + 'he_2_whatif.png' });

  // ---- 3. 009800 中信NASDAQ（和 QQQ 同指數）：拆得出公司與產業 ----
  await setRows([['009800', 1000000], ['現金', 23700000], ['美元', 2164080]]); s = await st();
  check('009800 拆得出公司：透視與產業分布都有圓餅，版面回到兩欄', s.top && s.sec && s.solo === false && s.kids === 2 && !s.why && /AAPL|NVDA|MSFT/.test(s.text), { top: s.top, sec: s.sec, solo: s.solo });
  check('009800 是 1 倍，不是策略商品：策略比較仍是試算', s.wi && !s.strat);

  // ---- 4. 還沒有成分股資料的股票型 ETF ----
  await setRows([['009800', 1000000], ['NVDL', 1000], ['現金', 100000]]); s = await st();
  check('有圓餅但有 ETF 沒拆進去：圓餅下面寫明是哪一檔、占多少', s.top && s.undec && /另有 1 檔 ETF 還沒有成分股資料.*NVDL.*合計占總資產 [\d.]+%/.test(s.undec), s.undec);
  await setRows([['NVDL', 1000], ['現金', 100000], ['', '']]); s = await st();
  check('只有拆不出來的 ETF：說明寫「還沒有成分股資料」，不說成沒有股票', s.why && /^NVDL：這檔 ETF 還沒有成分股資料/.test(s.li[0]) && /現金不拆解/.test(s.li[1]), s.li);

  // ---- 5. 只有反向 ETF ----
  await setRows([['SQQQ', 1000], ['現金', 100000], ['', '']]); s = await st();
  check('只有反向 ETF：說明是放空曝險', s.why && s.li.some(x => /^SQQQ：反向 ETF 是放空曝險/.test(x)), s.li);

  // ---- 6. 有策略商品時維持原本的差額表（回歸）----
  await setRows([['QLD', 1000], ['SHV', 100], ['現金', 100000]]); s = await st();
  const diff = await p.evaluate(() => { const t = [...document.querySelectorAll('#mh-out h3')].find(h => /本月目標比較/.test(h.textContent)).parentElement; return { rows: t.querySelectorAll('table.tbl:not(.p3-tbl) tbody tr').length, txt: t.innerText }; });
  check('持有 QLD／SHV：照舊顯示策略部位圓餅與差額表，沒有試算框', s.strat && !s.wi && diff.rows === 3 && /差額＝本月目標多方比例/.test(diff.txt) && /多方增加|多方減少|已一致/.test(diff.txt), diff.txt.slice(0, 160));
  check('持有 QLD：透視、產業分布照舊', s.top && s.sec && s.solo === false && !s.why);
  check('桌機沒有橫向捲動', s.sw <= s.iw, { sw: s.sw, iw: s.iw });
  await c1.close();

  // ---- 7. 手機 ----
  const c3 = await B.ctx({ viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }), m = await B.page(c3, 'mobile');
  await B.login(m, 'M_ALL', 'MemberAll#1'); await m.waitForSelector('#mh-rows tr'); await m.waitForFunction(() => !document.querySelector('#mh').inert);
  for (const [i, r] of [['BOXX', 96414], ['現金', 23700000], ['美元', 2164080]].entries()) { await m.fill('#mc' + i, r[0]); await m.fill('#mv' + i, String(r[1])); }
  await m.waitForTimeout(1200); await m.evaluate(list => document.dispatchEvent(new CustomEvent('bn:targets', { detail: { month: '2026-11', list } })), TG); await m.waitForTimeout(1200);
  const mm = await m.evaluate(() => { const i = document.querySelector('#mh-wi-amt').getBoundingClientRect(), w = document.querySelector('#mh-out .mh-why').getBoundingClientRect(); return { sw: document.documentElement.scrollWidth, iw: innerWidth, inp: i.width > 100 && i.right <= 390, why: w.width > 200 && w.right <= 390, rows: document.querySelectorAll('#mh-wi-body tr').length,
      over: [...document.querySelectorAll('#mh-out h3, #mh-out p, #mh-out .mh-why, #mh-out .tblwrap, #mh-out .fig')].filter(e => e.getBoundingClientRect().right > 391).length }; });
  check('手機 390：說明框與試算框都在畫面內、整頁沒有被寬表格撐寬（版面寬度仍是 390）', mm.iw <= 391 && mm.sw <= 391 && mm.inp && mm.why && mm.rows === 3 && mm.over === 0, mm);
  await m.locator('#mh-out').screenshot({ path: SHOTS + 'he_3_mobile.png' });
  await c3.close();
  check('頁面沒有程式錯誤', B.errors.length === 0, B.errors.slice(0, 5));
  await B.close(); srv.close();
  process.exit(summary() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
