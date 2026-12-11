// 公司深度分析（會員專屬）的瀏覽器測試：個股頁標題右邊的按鈕、會員專區的深度報告搜尋、加密報告的解密與顯示、量化體檢、不可下載。
// 用法：python3 scripts/tests/agents/make_deep_site.py && node scripts/tests/agents/t_deep.js
// 測試站、金鑰、報告都是假的（make_deep_site.py 產生，放在 repo 外）；raw.githubusercontent.com 的 agents／agents-live 分支由這裡攔截後回假資料。
const path = require('path'), fs = require('fs');
const L = require('../pwchange/lib.js'), { chromium } = require(process.env.BN_PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const { serve, FakeGH, SEC, MAIN, BASE, SITE, PORT, T, check, summary } = L;
const SHOTS = (process.env.BN_SHOTS || path.join(__dirname, 'shots')).replace(/\/?$/, '/'); fs.mkdirSync(SHOTS, { recursive: true });
const EXP = JSON.parse(fs.readFileSync(T + '/expect.json', 'utf8'));
const RAW = 'https://raw.githubusercontent.com/WUYANLIN8866/BNASDAQ/';
const num = t => +String(t).replace(/[^\d.\-]/g, '');
const near = (a, b, tol) => Math.abs(a - b) <= (tol == null ? 0.006 : tol) + Math.abs(b) * 1e-9;

(async () => {
  const srv = await serve(SITE, PORT), gh = new FakeGH(); gh.add(MAIN, { write: [SEC.pat] }); gh.put(MAIN, 'data/accounts.json', fs.readFileSync(T + '/accounts.json', 'utf8'));
  const browser = await chromium.launch({ args: ['--no-sandbox'] }), errors = [], rawHits = [];
  async function ctx(o) {
    const c = await browser.newContext(Object.assign({ viewport: { width: 1280, height: 900 }, locale: 'zh-TW', reducedMotion: 'reduce' }, o || {}));
    await c.route('**/*', route => { const u = route.request().url();
      if (u.startsWith(BASE)) return route.continue();
      if (u.startsWith('https://api.github.com/')) return gh.handle(route);
      for (const br of ['agents-live', 'agents']) if (u.startsWith(RAW + br + '/')) { const f = path.join(T, br, decodeURIComponent(u.slice((RAW + br + '/').length).split('?')[0])); rawHits.push(br + '/' + path.relative(path.join(T, br), f));
        return fs.existsSync(f) ? route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(f) }) : route.fulfill({ status: 404, headers: { 'access-control-allow-origin': '*' }, body: '404' }); }
      return route.abort(); });
    return c;
  }
  async function page(c, tag) { const p = await c.newPage(); p.on('pageerror', e => errors.push({ tag, text: e.message })); p.on('console', m => { if (m.type() === 'error' && !/net::ERR_FAILED|Failed to load resource/.test(m.text())) errors.push({ tag, text: m.text() }); }); return p; }
  async function login(p, user) { await p.goto(BASE + 'login.html'); await p.fill('#u', user); await p.fill('#p', SEC.pw[user]); await p.click('#go'); await p.waitForURL(/(member|admin)\.html/); }
  const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

  // ---------- 1. 未登入：按鈕在標題右邊；按下去只看到「會員專屬」，報告檔沒有被讀取 ----------
  console.log('【1】未登入');
  { const c = await ctx(), p = await page(c, 'guest'); await p.goto(BASE + 'valuation.html#code=NVDA'); await p.waitForSelector('#dpBtn');
    const g = await p.evaluate(() => { const h = document.querySelector('.pagehead h1').getBoundingClientRect(), b = document.getElementById('dpBtn').getBoundingClientRect(); return { right: b.left >= h.right - 1, sameRow: Math.abs((b.top + b.bottom) / 2 - (h.top + h.bottom) / 2) < h.height * 0.6, txt: document.getElementById('dpBtn').textContent, h1: document.querySelector('.pagehead h1').textContent }; });
    check('按鈕在標題右邊、同一列', g.right && g.sameRow, g); check('按鈕文字＝公司深度分析＋會員專屬', /公司深度分析/.test(g.txt) && /會員專屬/.test(g.txt), g.txt); check('預設仍是即時資訊', /即時資訊/.test(g.h1), g.h1);
    await p.screenshot({ path: SHOTS + '1_guest_head.png', clip: { x: 0, y: 0, width: 1280, height: 420 } });
    rawHits.length = 0; await p.click('#dpBtn'); await p.waitForSelector('#dpv .dp-lock');
    const t = await p.textContent('#dpv'); check('未登入顯示會員專屬與登入連結', /僅開放會員瀏覽/.test(t) && await p.locator('#dpv a[href^="login.html"]').count() === 1);
    check('未登入：畫面沒有報告內容', !/測試/.test(t) && await p.locator('#dpv .dp').count() === 0); check('未登入：沒有去讀報告檔', !rawHits.some(x => /deep\//.test(x)), rawHits);
    check('標題與網址換成公司深度分析', /公司深度分析/.test(await p.textContent('.pagehead h1')) && /v=dp/.test(p.url()));
    await p.screenshot({ path: SHOTS + '1_guest_lock.png' });
    await p.click('.snav a[data-v="rt"]'); check('可以切回即時資訊', await p.locator('#dpv').isHidden() && !(await p.locator('#rtv').isHidden()));
    await p.goto(BASE + 'valuation.html'); check('沒有代號（純試算器）時不顯示按鈕', await p.locator('#dpBtn').count() === 0);
    check('未登入的頁面沒有錯誤', errors.length === 0, errors); await c.close(); }

  // ---------- 2. 會員：AI 深度研究（加密報告）----------
  console.log('【2】會員看 AI 深度研究');
  const c = await ctx(), p = await page(c, 'member'); await login(p, 'M_DEF');
  { await p.goto(BASE + 'valuation.html#code=NVDA&v=dp'); await p.waitForSelector('#dpv .dp-verdict');
    const t = await p.textContent('#dpv'); check('解開並顯示報告結論', /結論句會顯示在最上方/.test(t)); check('狀態列：AI 深度研究第 3 版', /AI 深度研究 第 3 版/.test(t));
    check('章節齊全', ['過去表現', '現在的市場定位與商業模式', '未來展望與目標', '十四個面向的深度解讀', '多維度觀點', '各專案與目標的進度', 'Agent 每小時在盯什麼', '最新事件整合', '來源與限制'].every(h => t.includes(h)));
    const k = await p.$$eval('#dpv .dp-kpis div', ds => ds.map(d => d.textContent));
    const buy = k[1].match(/([\d.,]+)～([\d.,]+)/), sell = k[2].match(/([\d.,]+)～([\d.,]+)/), E = EXP.NVDA;
    check('價值買進區間＝Python 引擎的第 5～25 百分位', near(num(buy[1]), E.p5) && near(num(buy[2]), E.p25), { buy, E }); check('價值賣出區間＝Python 引擎的第 75～95 百分位', near(num(sell[1]), E.p75) && near(num(sell[2]), E.p95), { sell, E });
    const P = num(k[0].match(/([\d.,]+) USD/)[1]), zi = P < E.p5 ? 0 : P < E.p25 ? 1 : P <= E.p75 ? 2 : P <= E.p95 ? 3 : 4, ZN = ['超跌區', '價值買進區', '合理區', '價值賣出區', '過熱區'];
    const adv = await p.$$eval('#dpv details.dp-who', ds => ds.map(d => ({ z: d.querySelector('.dp-zone').textContent, t: d.querySelector('div p:nth-of-type(2)').textContent, n: d.querySelectorAll('div p').length, open: d.open })));
    const mx = await p.$eval('#dp-adv .dp-bar svg', el => ({ t: el.textContent, gold: el.querySelectorAll('rect[stroke="var(--gold)"]').length })); check('行動矩陣：15 格短語齊全、金框標出目前區間', ['測零一', '測零五', '測部三', '測重五'].every(x => mx.t.includes(x)) && mx.gold === 1 && mx.t.includes('目前股價在這一欄'), mx);
    check('三類投資人的完整做法預設收起', adv.every(a => !a.open && a.n === 6), adv);
    check('三類投資人都依目前區間顯示對應的做法', adv.length === 3 && adv.every(a => a.z === ZN[zi]) && adv[0].t.includes('零持股・' + ZN[zi]) && adv[1].t.includes('部分持股・' + ZN[zi]) && adv[2].t.includes('重倉・' + ZN[zi]), { P, zi, adv });
    check('其他四個區間的做法收在展開區', adv.every(a => a.n === 6));
    check('報告裡的 HTML 只當文字顯示、不執行', await p.evaluate(() => !window.__xss) && await p.locator('#dpv img[src="x"]').count() === 0 && /<img src=x/.test(t));
    check('最上面是一句話結論、完整結論收在展開裡（粗體語法有轉換）', (await p.textContent('#dpv .dp-verdict .big')).includes('一句話結論放最上面') && await p.locator('#dpv .dp-verdict details.dp-more b').count() === 1 && !(await p.locator('#dpv .dp-verdict details.dp-more > div').isVisible()));
    const ev = await p.$$eval('#dpv .dp-ev li', ls => ls.map(l => l.textContent)); check('事件：已整合的標影響、同一連結不重複、巡檢新抓到的也列出', ev.length === 2 && ev.some(x => /偏多/.test(x) && /已整合的事件/.test(x)) && ev.some(x => /巡檢抓到的新聞/.test(x)), ev);
    check('事件標題的 HTML 也只當文字', await p.locator('#dpv .dp-ev b').count() === 0);
    check('有圖表與動態走勢按鈕', await p.locator('#dpv .dp-bar svg').count() >= 2 && await p.locator('#dpv .fig-play').count() >= 2);
    await p.screenshot({ path: SHOTS + '2_member_A_top.png' }); await p.screenshot({ path: SHOTS + '2_member_A_full.png', fullPage: true });
    // 動態走勢播完回到原圖
    const before = await p.locator('#dp-val .dp-bar svg').first().innerHTML(); await p.locator('#dp-val .fig-play').first().click(); await p.waitForTimeout(600);
    check('動態走勢播放中圖有變化', await p.locator('#dp-val .dp-bar svg').first().innerHTML() !== before); await p.waitForTimeout(3600); check('播完回到原圖', await p.locator('#dp-val .dp-bar svg').first().innerHTML() === before);
    // 圖表優先（2026-11-30 站主：大量減少文字，文不如表、表不如圖、圖不如影）
    const vz = await p.evaluate(() => { const q = s => document.querySelector(s), tx = s => (q(s) || {}).textContent || '', n = s => document.querySelectorAll(s).length;
      return { key: n('#dpv .dp-key'), cols: tx('#dp-b-past .dp-bar svg'), flow: (document.querySelectorAll('#dp-b-now .dp-bar svg')[1] || {}).textContent || '', dash: n('#dp-b-now .dp-bar svg path[stroke-dasharray]'), stack: ((document.querySelectorAll('#dp-b-now .dp-bar svg')[2] || document).querySelectorAll('rect') || []).length, dots: n('#dp-b-future .dp-bar svg circle'), neg: n('#dp-b-dims .dp-bar svg rect[style*="--bad"]'), tiles: n('#dp-b-multi .dp-tiles > div'), tone: n('#dp-b-multi .dp-tiles > div.p') + n('#dp-b-multi .dp-tiles > div.m'),
        more: [...document.querySelectorAll('#dp-b-dims details.dp-more')].map(d => ({ open: d.open, sum: d.querySelector('summary').textContent, len: d.querySelector('div').textContent.length })), tour: tx('#dpv .dp-tour .ftitle'), btn: tx('#dpv .dp-tour .fig-play'), pressed: (q('#dpv .dp-tour .fig-play') || { getAttribute() { } }).getAttribute('aria-pressed'),
        pj: [...document.querySelectorAll('#dp-pj .dp-pj > li')].map(li => ({ lv: li.querySelector('.dp-li').className, tag: (li.querySelector('.tag') || {}).textContent, open: li.querySelector('details').open })), pjTiles: tx('#dp-pj .dp-tiles'), watch: n('#dp-watch .dp-pj > li'), src: [...document.querySelectorAll('#dp-src details.dp-more')].map(d => d.open) }; });
    check('每一章標題下有一句話重點', vz.key === 5, vz.key); check('直條圖：圖例與單位', /營收/.test(vz.cols) && /淨利/.test(vz.cols) && /單位：億/.test(vz.cols), vz.cols);
    check('流程圖：步驟、編號與循環箭頭', /測試步驟一/.test(vz.flow) && /測試步驟三/.test(vz.flow) && /循環/.test(vz.flow) && vz.dash === 1, vz.flow); check('組成圖有三段', vz.stack >= 6, vz.stack); check('時間軸有四個事件點', vz.dots === 4, vz.dots);
    check('橫條圖：負值畫成紅色', vz.neg === 1, vz.neg); check('重點數字方塊（含正負色）', vz.tiles === 3 && vz.tone === 2, vz); check('長段落與長表格預設收起（短句照常顯示）', vz.more.length === 1 && !vz.more[0].open && vz.more[0].len > 150 && /展開文字說明（約 \d+ 字）/.test(vz.more[0].sum), vz.more);
    check('預設沒有動態導覽（站主：不要影片），最上面的圖是區間帶', vz.tour === '' && await p.locator('#dpv .dp-tour').count() === 0 && /目前股價落在哪一段/.test(await p.textContent('#dpv .dp-verdict .ftitle')) && /計算流程/.test(await p.locator('#dp-val .ftitle').first().textContent()), vz.tour); check('專案進度：燈號、標籤、預設收起', vz.pj.length >= 2 && / g$/.test(vz.pj[0].lv) && / w$/.test(vz.pj[1].lv) && vz.pj.every(x => x.tag === '測試標籤' && !x.open) && /順利/.test(vz.pjTiles), vz.pj);
    check('追蹤指標收成清單、來源與限制預設收起', vz.watch >= 3 && vz.src.length === 2 && vz.src.every(x => !x), vz);
    await p.click('#dp-b-dims details.dp-more summary'); check('按一下展開文字', await p.locator('#dp-b-dims details.dp-more > div').first().isVisible());
  }
  // ---------- 3. 不可下載 ----------
  console.log('【3】不可下載');
  { const r = await p.evaluate(() => { const el = document.querySelector('#dpv .dp-sec p'), out = {};
      for (const ev of ['copy', 'cut', 'contextmenu', 'dragstart', 'selectstart']) { const e = new Event(ev, { bubbles: true, cancelable: true }); el.dispatchEvent(e); out[ev] = e.defaultPrevented; }
      for (const k of ['p', 's']) { const e = new KeyboardEvent('keydown', { key: k, ctrlKey: true, bubbles: true, cancelable: true }); document.dispatchEvent(e); out['ctrl+' + k] = e.defaultPrevented; }
      out.sel = getComputedStyle(document.querySelector('#dpv .dp')).userSelect; out.dl = document.querySelectorAll('#dpv a[download], #dpv .csvdl, #dpv [href^="blob:"], #dpv [href^="data:"]').length; out.wm = !!document.querySelector('#dpv .dp-wm') && /M_DEF/.test(decodeURIComponent(document.querySelector('#dpv .dp-wm').style.backgroundImage));
      const o = new Event('copy', { bubbles: true, cancelable: true }); document.querySelector('.pagehead h1').dispatchEvent(o); out.outside = o.defaultPrevented; return out; });
    check('複製、剪下、右鍵、拖曳、選取都被擋下', r.copy && r.cut && r.contextmenu && r.dragstart && r.selectstart, r); check('Ctrl+P、Ctrl+S 被擋下', r['ctrl+p'] && r['ctrl+s'], r); check('閱讀區不能選取文字', r.sel === 'none', r.sel);
    check('沒有任何下載或匯出連結', r.dl === 0); check('有帳號浮水印', r.wm); check('報告以外的地方照常可以複製', r.outside === false);
    await p.emulateMedia({ media: 'print' }); const pr = await p.evaluate(() => ({ dp: getComputedStyle(document.querySelector('#dpv')).display, msg: getComputedStyle(document.querySelector('.dp-print')).display })); await p.emulateMedia({ media: 'screen' });
    check('列印時報告整塊隱藏、只印出提示', pr.dp === 'none' && pr.msg === 'block', pr); }
  // ---------- 4. 套用假設到試算器（逆向驗算）----------
  console.log('【4】逆向驗算');
  { await p.evaluate(() => document.querySelectorAll('#dpv details').forEach(d => { d.open = true; })); await p.click('#dpv [data-dp-ap]'); await p.waitForFunction(() => !document.getElementById('anv').hidden && /已套用公司深度分析的假設/.test(document.getElementById('cMsg').textContent));
    const f = await p.evaluate(() => ['eps', 'gLo', 'gHi', 'nLo', 'nHi', 'peLo', 'peHi', 'erp'].map(i => +document.getElementById(i).value)); check('表單帶入報告的假設', JSON.stringify(f) === JSON.stringify([8.34, 4, 16, 4, 7, 14, 24, 4.5]), f);
    const rows = await p.$$eval('#vTable tbody tr', rs => rs.map(r => r.children[1].textContent)), E = EXP.NVDA, a = rows[1].match(/([\d.,]+) ～ ([\d.,]+)/), b = rows[3].match(/([\d.,]+) ～ ([\d.,]+)/);
    check('試算器（網頁原本的引擎）算出同樣的區間', near(num(a[1]), E.p5) && near(num(a[2]), E.p25) && near(num(b[1]), E.p75) && near(num(b[2]), E.p95), { rows, E });
    check('情境數相同', (await p.textContent('#vTable tfoot')).includes(E.n.toLocaleString() + ' 種情境')); }
  // ---------- 5. 會員：量化體檢（還沒有 AI 深度研究的公司）----------
  console.log('【5】量化體檢');
  for (const code of ['2330', 'AAPL', '2317']) { await p.goto(BASE + 'valuation.html#code=' + code + '&v=dp'); await p.waitForSelector('#dpv .dp-chk'); const E = EXP[code], t = await p.textContent('#dpv');
    const k = await p.$$eval('#dpv .dp-kpis div', ds => ds.map(d => d.textContent)), buy = k[1].match(/([\d.,]+)～([\d.,]+)/), sell = k[2].match(/([\d.,]+)～([\d.,]+)/), tol = code === 'AAPL' ? 0.006 : 0.51;
    check(code + '：價值買進／賣出區間＝Python 引擎', near(num(buy[1]), E.buyLo, tol) && near(num(buy[2]), E.buyHi, tol) && near(num(sell[1]), E.sellLo, tol) && near(num(sell[2]), E.sellHi, tol), { buy, sell, E });
    const n = await p.locator('#dpv .dp-chk > li').count(); check(code + '：體檢項目 ≥ 8 項', n >= 8, n); check(code + '：標示量化體檢與排程順位', /量化體檢/.test(t) && /AI 深度研究排第 \d+ 順位/.test(t));
    check(code + '：三類投資人齊全（矩陣＋三段展開）', await p.locator('#dpv details.dp-who').count() === 3 && await p.locator('#dp-adv .dp-bar svg').count() >= 1 && /燈號/.test(await p.textContent('#dp-chk .ftitle')) && await p.locator('#dpv .dp-tour').count() === 0); }
  { const t = await p.textContent('#dp-ev'); check('2317 沒有事件檔時顯示沒有新事件', /沒有抓到這家公司的新事件/.test(t)); await p.goto(BASE + 'valuation.html#code=2330&v=dp'); await p.waitForSelector('#dpv .dp-ev li');
    check('2330：狀態列只算近 7 天的事件（1 則）', /近 7 天新事件 1 則/.test((await p.textContent('#dpv .dp-top')).replace(/\s+/g, ' ')));
    await p.screenshot({ path: SHOTS + '5_member_Q_full.png', fullPage: true }); }
  // ---------- 6. 解不開的報告：退回量化體檢並說明 ----------
  console.log('【6】例外');
  { await p.goto(BASE + 'valuation.html#code=MSFT&v=dp'); await p.waitForSelector('#dpv .dp-chk'); const t = await p.textContent('#dpv'); check('報告解不開：顯示原因並退回量化體檢', /AI 深度研究報告暫時讀不到/.test(t) && /量化體檢/.test(t));
    await p.goto(BASE + 'valuation.html#code=0050&v=dp'); await p.waitForSelector('#dpv .msg.err'); check('不在公司範圍（ETF）：說明沒有專屬 Agent', /不在本站的公司資料範圍內/.test(await p.textContent('#dpv')));
    // 2026-12-11 站主修正：門檻＝市值一兆新台幣（美股用 data/tw/latest.json 的匯率換算）。GIS（約 179 億美元）、2345（約 8,782 億新台幣）沒到；AMD（約 7,472 億美元）到了
    const fxR = JSON.parse(fs.readFileSync(path.join(SITE, 'data/tw/latest.json'), 'utf8')).fx.rate, capOf = c => JSON.parse(fs.readFileSync(path.join(SITE, 'data/company/' + c + '.json'), 'utf8')).cap_bn;
    check('測試前提：GIS×匯率 < 1000、2345 < 1000、AMD×匯率 ≥ 1000（十億新台幣）', capOf('GIS') * fxR < 1000 && capOf('2345') < 1000 && capOf('AMD') * fxR >= 1000, { fxR, GIS: capOf('GIS'), s2345: capOf('2345'), AMD: capOf('AMD') });
    for (const [code, re] of [['GIS', /市值 1 兆新台幣以上[\s\S]*美股以 1 美元＝[\d.]+ 新台幣換算[\s\S]*億新台幣（約 [\d,]+ 億美元）/], ['2345', /市值 1 兆新台幣以上[\s\S]*目前市值約 [\d,]+ 億新台幣，/]]) { await p.goto(BASE + 'valuation.html#code=' + code + '&v=dp'); await p.waitForSelector('#dpv #dp-cap'); const tc = await p.textContent('#dpv');
      check(code + ' 市值沒到一兆新台幣：只顯示門檻說明，沒有報告也沒有量化體檢', re.test(tc) && /還沒到門檻/.test(tc) && await p.locator('#dpv .dp-chk, #dpv .dp-verdict, #dpv .dp-kpis').count() === 0, tc); }
    { await p.goto(BASE + 'valuation.html#code=AMD&v=dp'); await p.waitForSelector('#dpv .dp-top'); const ta = await p.textContent('#dpv');
      check('AMD 市值換成新台幣超過一兆：不顯示門檻說明、有量化體檢', await p.locator('#dpv #dp-cap').count() === 0 && /量化體檢/.test(ta), ta.slice(0, 200)); }
    await p.goto(BASE + 'valuation.html#code=TSLA&v=dp'); await p.waitForSelector('#dpv .dp-top'); const t2 = await p.textContent('#dpv'); check('TSLA 有畫面且沒有錯誤', /三類投資人的做法|本益比法不適用/.test(t2)); }
  // ---------- 7. 會員專區：深度報告搜尋 ----------
  console.log('【7】會員專區搜尋');
  { await p.goto(BASE + 'member.html'); await p.waitForSelector('#deepF');
    const g = await p.evaluate(() => { const h = document.querySelector('.pagehead h1').getBoundingClientRect(), b = document.getElementById('deepF').getBoundingClientRect(); return { right: b.left >= h.right - 1, sameRow: Math.abs((b.top + b.bottom) / 2 - (h.top + h.bottom) / 2) < h.height * 0.6 }; });
    check('搜尋框在「會員專區」標題右邊、同一列', g.right && g.sameRow, g); check('還沒搜尋時不顯示閱讀區', await p.locator('#deepReader').isHidden());
    await p.screenshot({ path: SHOTS + '7_member_head.png', clip: { x: 0, y: 0, width: 1280, height: 420 } });
    await p.fill('#deepQ', 'nvda'); await p.click('#deepF button'); await p.waitForSelector('#deepBody .dp-verdict');
    check('輸入代號（小寫也可以）→ 顯示報告', /結論句會顯示在最上方/.test(await p.textContent('#deepBody')) && /NVDA/.test(await p.textContent('#deepTitle')) && /#deep=NVDA/.test(p.url()));
    check('會員專區的報告同樣不可選取、沒有下載連結', await p.evaluate(() => getComputedStyle(document.querySelector('#deepBody .dp')).userSelect === 'none' && document.querySelectorAll('#deepBody a[download], #deepBody [href^="blob:"]').length === 0));
    await p.screenshot({ path: SHOTS + '7_member_reader.png' });
    await p.fill('#deepQ', '台積電'); await p.press('#deepQ', 'Enter'); await p.waitForSelector('#deepBody .dp-chk'); check('輸入公司名稱 → 找到代號', /2330/.test(await p.textContent('#deepTitle')) && /量化體檢/.test(await p.textContent('#deepBody')));
    await p.fill('#deepQ', '這不是股票'); await p.click('#deepF button'); await p.waitForSelector('#deepMsg:not([hidden])'); check('找不到時顯示提示', /找不到/.test(await p.textContent('#deepMsg')));
    await p.click('#deepClose'); check('關閉報告', await p.locator('#deepReader').isHidden() && !/deep=/.test(p.url()));
    await p.goto(BASE + 'member.html#deep=NVDA'); await p.waitForSelector('#deepBody .dp-verdict'); check('網址 #deep=代號 直接開啟', true);
    const href = await p.getAttribute('#deepBody [data-dp-ap]', 'href'); await p.goto(BASE + href); await p.waitForFunction(() => /已套用公司深度分析的假設/.test(document.getElementById('cMsg').textContent));
    check('從會員專區點「套用假設」→ 個股頁試算器帶入假設', await p.evaluate(() => +document.getElementById('gHi').value === 16 && +document.getElementById('peHi').value === 24 && !document.getElementById('anv').hidden)); }
  // ---------- 8. 手機、深色、登出後 ----------
  console.log('【8】版面與登出');
  { const m = await ctx({ viewport: { width: 390, height: 800 }, isMobile: true, colorScheme: 'dark' }), q = await page(m, 'mobile'); await login(q, 'M_DEF');
    await q.goto(BASE + 'valuation.html#code=NVDA&v=dp'); await q.waitForSelector('#dpv .dp-verdict'); check('手機：個股頁深度分析沒有橫向溢出', await overflow(q) <= 1, await overflow(q)); await q.screenshot({ path: SHOTS + '8_mobile_A.png', fullPage: true });
    { const mv = await q.evaluate(() => { const vb = s => { const e = document.querySelector(s); return e ? e.getAttribute('viewBox') : null; }, wide = [...document.querySelectorAll('#dpv .dp-bar.nw svg')].filter(e => e.getBoundingClientRect().width > e.parentElement.clientWidth + 1).length;
        return { tour: vb('#dpv .dp-tour svg'), mx: vb('#dp-adv .dp-bar svg'), mxTxt: (document.querySelector('#dp-adv .dp-bar svg') || {}).textContent || '', nw: document.querySelectorAll('#dpv .dp-bar.nw').length, all: document.querySelectorAll('#dpv .dp-bar').length, wide, flow: vb('#dp-b-now .dp-bar.nw svg') }; });
      check('手機：預設沒有動態導覽', mv.tour === null, mv.tour); check('手機：行動矩陣轉成直式（區間在左、三類投資人在上）', /^0 0 430 /.test(mv.mx || '') && /占總資產 <30%/.test(mv.mxTxt) && /目前|測零三/.test(mv.mxTxt), mv.mx);
      check('手機：圖改用窄畫布、不必左右滑（只剩區間帶可以滑）', mv.nw >= mv.all - 1 && mv.wide === 0, mv); }
    await q.goto(BASE + 'valuation.html?tour=1#code=NVDA&v=dp'); await q.waitForSelector('#dpv .dp-tour svg'); check('手機：網址加 tour=1 時動態導覽用直式畫布', await q.getAttribute('#dpv .dp-tour svg', 'viewBox') === '0 0 430 620');
    await q.goto(BASE + 'valuation.html#code=2330&v=dp'); await q.waitForSelector('#dpv .dp-chk'); check('手機：量化體檢沒有橫向溢出', await overflow(q) <= 1, await overflow(q));
    await q.goto(BASE + 'member.html#deep=2330'); await q.waitForSelector('#deepBody .dp-chk'); check('手機：會員專區沒有橫向溢出', await overflow(q) <= 1, await overflow(q)); await q.screenshot({ path: SHOTS + '8_mobile_member.png' }); await m.close();
    await p.goto(BASE + 'valuation.html#code=NVDA&v=dp'); await p.waitForSelector('#dpv .dp-verdict'); await p.evaluate(() => sessionStorage.removeItem('bn-session')); await p.click('.snav a[data-v="rt"]'); await p.click('#dpBtn'); await p.waitForSelector('#dpv .dp-lock');
    check('登出後再點按鈕：回到會員專屬畫面、內容清掉', !/測試/.test(await p.textContent('#dpv'))); }
  // ---------- 9. 登入後回到剛才那一檔 ----------
  { const c2 = await ctx(), q = await page(c2, 'return'); await q.goto(BASE + 'valuation.html#code=NVDA&v=dp'); await q.waitForSelector('#dpv .dp-lock'); await q.click('#dpv a[href^="login.html"]'); await q.waitForURL(/login\.html/);
    await q.fill('#u', 'M_DEF'); await q.fill('#p', SEC.pw.M_DEF); await q.click('#go'); await q.waitForURL(/valuation\.html/); await q.waitForSelector('#dpv .dp-verdict');
    check('未登入點登入 → 登入後自動回到那一檔的深度分析', /NVDA/.test(await q.textContent('.pagehead h1')) && /結論句/.test(await q.textContent('#dpv'))); await c2.close(); }
  check('全程沒有頁面錯誤', errors.length === 0, errors);
  // ---------- 動態導覽自動播放（一般設定：打開報告就自動播一次） ----------
  console.log('【動態導覽】預設關閉；網址加 ?tour=1 才出現');
  { const c = await ctx({ reducedMotion: 'no-preference' }), p = await page(c, 'tour'); await login(p, 'M_DEF'); await p.goto(BASE + 'valuation.html?tour=1#code=NVDA&v=dp'); await p.waitForSelector('#dpv .dp-tour .fig-play');
    await p.waitForFunction(() => document.querySelector('#dpv .dp-tour .fig-play').getAttribute('aria-pressed') === 'true', null, { timeout: 5000 }).catch(() => { });
    check('網址加 tour=1：出現動態導覽並自動播放', await p.getAttribute('#dpv .dp-tour .fig-play', 'aria-pressed') === 'true'); await p.waitForTimeout(1500); await p.screenshot({ path: SHOTS + '9_tour_playing.png' });
    await p.click('#dpv .dp-tour .fig-play'); check('自動播放可以按暫停', await p.getAttribute('#dpv .dp-tour .fig-play', 'aria-pressed') === 'false');
    { const tb = p.locator('#dpv .dp-tour .fig-play'); await tb.click(); await p.waitForTimeout(6600); const t1 = await p.locator('#dpv .dp-tour svg').textContent(), sub = await p.textContent('#dpv .dp-tour .fsub');
      check('動態導覽：播放中換到下一幕並顯示字幕', /2／\d+/.test(t1) && /第 2／\d+ 幕/.test(sub), { sub }); await tb.click(); check('動態導覽：可以暫停', await tb.getAttribute('aria-pressed') === 'false' && /繼續播放/.test(await tb.textContent())); }
    await p.goto(BASE + 'valuation.html?tour=1#code=2330&v=dp'); await p.waitForSelector('#dpv .dp-chk'); await p.waitForFunction(() => { const b = document.querySelector('#dpv .dp-tour .fig-play'); return b && b.getAttribute('aria-pressed') === 'true'; }, null, { timeout: 5000 }).catch(() => { });
    check('量化體檢加 tour=1 也有動態導覽', await p.getAttribute('#dpv .dp-tour .fig-play', 'aria-pressed') === 'true'); await c.close(); }
  await browser.close(); srv.close(); process.exit(summary() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
