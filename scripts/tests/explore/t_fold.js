// 收合（2026-12-02 站主）：①「最新策略探索進度的所有區塊都改成可以收合」②「每個功能的 本頁內容 也要可以收合」。
// 用法：node scripts/tests/explore/t_fold.js（需要 Playwright，路徑同其他測試）
const { chromium } = require(process.env.BN_PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path'), http = require('http'), os = require('os');
const REPO = path.resolve(__dirname, '../../..'), PORT = +(process.env.BN_PORT || 8793);
let fails = 0, n = 0;
const check = (name, ok, info) => { n++; if (!ok) fails++; console.log((ok ? 'PASS ' : 'FAIL ') + name + (ok || info === undefined ? '' : '  → ' + JSON.stringify(info))); };
const SITE = fs.mkdtempSync(path.join(os.tmpdir(), 'xfold-'));
for (const f of fs.readdirSync(REPO)) if (f !== 'data' && f !== '.git') fs.symlinkSync(path.join(REPO, f), path.join(SITE, f));
fs.mkdirSync(path.join(SITE, 'data'));
for (const f of fs.readdirSync(path.join(REPO, 'data'))) if (f !== 'explore-live.json') fs.symlinkSync(path.join(REPO, 'data', f), path.join(SITE, 'data', f));
const d = JSON.parse(fs.readFileSync(path.join(__dirname, 'snap_20261202_0221.json'), 'utf8'));
const now = new Date(Date.now() + 8 * 36e5).toISOString().slice(0, 19); d.updated_at = now.slice(0, 16) + '+08:00'; d.generated_at = now + '+08:00';
fs.writeFileSync(path.join(SITE, 'data', 'explore-live.json'), JSON.stringify(d));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const srv = http.createServer((q, s) => { let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html'; const f = path.join(SITE, p); if (!f.startsWith(SITE)) { s.writeHead(403); return s.end(); }
  fs.readFile(f, (e, b) => { if (e) { s.writeHead(404); return s.end('404'); } s.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); s.end(b); }); });
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const browser = await chromium.launch(), ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } }), errors = [];
  await ctx.route(/fonts\.googleapis|fonts\.gstatic|api\.github\.com|raw\.githubusercontent/, r => r.abort());
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String(e))); page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const U = p => `http://127.0.0.1:${PORT}/${p}`;
  await page.goto(U('explore.html')); await page.waitForSelector('#xp-srv .xp-sv');

  // ---- ① 探索頁：每個 h2 區塊（與頂部整體進度）都有可以收合的框 ----
  const info = await page.evaluate(() => {
    const out = []; let cur = null;
    for (const el of document.querySelector('.cols > div').children) {
      if (el.tagName === 'H2') { cur = { h: el.id, boxes: [] }; out.push(cur); }
      else if (el.matches('details.xp-box')) (cur || (out[0] && out[0].h === 'top-area' ? out[0] : (out.unshift(cur = { h: 'top-area', boxes: [] }), cur))).boxes.push(el.id);
    }
    return out;
  });
  const ids = Object.fromEntries(info.map(x => [x.h, x.boxes]));
  check('① 每個區塊都有收合框：整體進度、Server Status、初步達標候選、最佳候選的變化、各階段進度、5 關全過、門檻',
    JSON.stringify(ids) === JSON.stringify({ 'top-area': ['xp-kv-box'], servers: ['xp-srv-box'], cands: ['xp-cands-box'], trend: ['xp-trend-box'], stages: ['xp-stages-box'], top: ['xp-top-box'], bar: ['xp-bar-box'] }), ids);
  const sums = await page.evaluate(() => ({ kv: document.querySelector('#xp-kv-count').textContent, top: document.querySelector('#xp-top-count').textContent, srv: document.querySelector('#xp-srv-count').textContent }));
  check('① 收合列摘要：整體進度（本階段 87.7%・最佳候選年化 52.11%）、5 關全過（目前 0 組）、Server Status（10／10 台運算中…）',
    sums.kv === '（本階段 87.7%・最佳候選年化 52.11%）' && sums.top === '（目前 0 組）' && /^（10／10 台運算中・本輪 87\.7%）$/.test(sums.srv), sums);
  // 全部收合 → 全部關、每一個都記住；重新整理後仍收合
  await page.click('#xp-all-close'); await sleep(300);
  let st = await page.evaluate(() => [...document.querySelectorAll('details.xp-box')].map(b => [b.id, b.open, localStorage.getItem(b.id)]));
  check('① 「全部區塊收合」：7 個框都收起來，而且都記在這台瀏覽器', st.length === 7 && st.every(([, o, v]) => o === false && v === 'closed'), st);
  await page.reload(); await page.waitForSelector('#xp-srv .fig', { state: 'attached' }); await sleep(300);
  st = await page.evaluate(() => [...document.querySelectorAll('details.xp-box')].map(b => [b.id, b.open]));
  check('① 重新整理後仍然全部收合', st.every(([, o]) => o === false), st);
  // 新版 Chrome 收合的 <details> 內容用 content-visibility 藏起來（offsetHeight 仍算得出來），所以量框本身的高度＝只剩摘要列
  const vis = await page.evaluate(() => [...document.querySelectorAll('details.xp-box')].map(b => ({ id: b.id, box: Math.round(b.getBoundingClientRect().height), sum: Math.round(b.querySelector(':scope > summary').getBoundingClientRect().height), seen: b.querySelector(':scope > :not(summary)').checkVisibility() }))
    .concat([{ id: 'xp-status', box: document.querySelector('#xp-status').offsetHeight }]));
  check('① 收合時每個框只剩摘要列（內容看不到）、頂部狀態列仍看得到', vis.slice(0, -1).every(v => v.box - v.sum <= 4 && v.seen === false) && vis[vis.length - 1].box > 0, vis);
  // 展開走勢圖：重畫一次（圖的寬度、文字都正常）
  await page.click('#xp-trend-box > summary'); await sleep(500);
  const ch = await page.evaluate(() => { const s = document.querySelector('#c-best svg'); const r = s && s.getBoundingClientRect(); return { w: r ? Math.round(r.width) : 0, open: document.querySelector('#xp-trend-box').open, stored: localStorage.getItem('xp-trend-box') }; });
  check('① 單獨展開「最佳候選的變化」：圖正常顯示（寬度 > 500px），只有這一塊記成展開', ch.open && ch.w > 500 && ch.stored === 'open', ch);
  await page.click('#xp-all-open'); await sleep(300);
  st = await page.evaluate(() => [...document.querySelectorAll('details.xp-box')].map(b => [b.id, b.open, localStorage.getItem(b.id)]));
  check('① 「全部區塊展開」：7 個框都打開並記住', st.every(([, o, v]) => o === true && v === 'open'), st);
  const cand = await page.evaluate(() => !!document.querySelector('#xp-cand-all-open') && document.querySelector('#xp-cands-box').dataset.wired === '1');
  check('① 初步達標候選那一塊的「全部展開說明」照舊接在 render() 裡', cand);

  // ---- ② 每一頁的「本頁內容」都可以收合 ----
  const pages = fs.readdirSync(REPO).filter(f => f.endsWith('.html') && /class="side toc"/.test(fs.readFileSync(path.join(REPO, f), 'utf8')));
  const bad = [];
  const skipped = [];
  for (const p of pages) {
    await page.goto(U(p), { waitUntil: 'load' }); await page.waitForSelector('.side.toc .toc-fold', { state: 'attached', timeout: 10000 }).catch(() => {});
    if (!(await page.evaluate(() => document.querySelector('.side.toc').checkVisibility()))) { skipped.push(p); continue; }   // 例：個股目標價試算的目錄平常是 hidden，選了個股才出現
    const a = await page.evaluate(() => { const b = document.querySelector('.side.toc .toc-fold'), ul = document.querySelector('.side.toc > ul'); return { btn: !!b, txt: b && b.textContent, exp: b && b.getAttribute('aria-expanded'), ul: ul && ul.offsetHeight }; });
    await page.click('.side.toc .toc-fold'); await sleep(150);
    const b = await page.evaluate(() => { const b = document.querySelector('.side.toc .toc-fold'), ul = document.querySelector('.side.toc > ul'), h = document.querySelector('.side.toc > h3'); return { txt: b.textContent, exp: b.getAttribute('aria-expanded'), ul: ul.offsetHeight, h: h.offsetHeight, key: localStorage.getItem('bn-toc:' + (location.pathname.split('/').pop())) }; });
    await page.reload({ waitUntil: 'load' }); await page.waitForSelector('.side.toc .toc-fold', { timeout: 10000 }).catch(() => {});
    const c = await page.evaluate(() => ({ off: document.querySelector('.side.toc').classList.contains('toc-off'), ul: document.querySelector('.side.toc > ul').offsetHeight }));
    await page.click('.side.toc > h3', { position: { x: 12, y: 10 } });   // 點標題文字（左邊）；標題列右側是兩顆按鈕 await sleep(150);
    const e = await page.evaluate(() => ({ off: document.querySelector('.side.toc').classList.contains('toc-off'), key: localStorage.getItem('bn-toc:' + (location.pathname.split('/').pop())) }));
    if (!(a.btn && a.txt === '收合' && a.exp === 'true' && a.ul > 0 && b.txt === '展開' && b.exp === 'false' && b.ul === 0 && b.h > 0 && b.key === 'closed' && c.off && c.ul === 0 && !e.off && e.key === null)) bad.push({ p, a, b, c, e });
  }
  check(`② ${pages.length - skipped.length} 個看得到「本頁內容」的頁面（另 ${skipped.length} 頁平常隱藏：${skipped.join('、')}）：收合鈕、收合後只留標題、記住（重新整理仍收合）、點標題也能展開`, pages.length >= 13 && pages.length - skipped.length >= 12 && bad.length === 0, bad.slice(0, 3));
  // 平常隱藏的目錄（valuation.html）：按鈕照樣接好，出現時就能用
  await page.goto(U('valuation.html')); await page.waitForSelector('.side.toc .toc-fold', { state: 'attached' });
  const hid = await page.evaluate(() => { const t = document.querySelector('.side.toc'); t.hidden = false; const b = t.querySelector('.toc-fold'); b.click(); return { off: t.classList.contains('toc-off'), txt: b.textContent }; });
  check('② 平常隱藏的目錄（個股目標價試算）：按鈕已接好，顯示出來後可以收合', hid.off && hid.txt === '展開', hid);
  await page.evaluate(() => localStorage.removeItem('bn-toc:valuation.html'));
  // 一頁收合不影響別頁
  await page.goto(U('research.html')); await page.waitForSelector('.side.toc .toc-fold'); await page.click('.side.toc .toc-fold'); await sleep(150);
  await page.goto(U('faq.html')); await page.waitForSelector('.side.toc .toc-fold');
  const other = await page.evaluate(() => document.querySelector('.side.toc').classList.contains('toc-off'));
  check('② 每頁各自記住：研究與回測收合，常見問題仍展開', other === false, other);
  // 管理員編輯者模式（html.ed-on）：點標題是改字，不收合
  await page.evaluate(() => document.documentElement.classList.add('ed-on'));
  await page.click('.side.toc > h3', { position: { x: 12, y: 10 } });   // 點標題文字（左邊）；標題列右側是兩顆按鈕 await sleep(150);
  const ed = await page.evaluate(() => document.querySelector('.side.toc').classList.contains('toc-off'));
  check('② 編輯者模式時點標題不會收合（收合鈕照樣可用）', ed === false, ed);
  // ---- ③ 寬度收合（2026-12-02 02:54 站主：「本頁內容 可收合 也要可以寬度的收合」）----
  await page.evaluate(() => document.documentElement.classList.remove('ed-on'));
  await page.goto(U('explore.html')); await page.waitForSelector('#xp-srv .xp-sv');
  const W0 = await page.evaluate(() => ({ main: Math.round(document.querySelector('.cols > div').getBoundingClientRect().width), aside: Math.round(document.querySelector('.cols > aside').getBoundingClientRect().width), cols: getComputedStyle(document.querySelector('#xp-srv .xp-srv-grid')).gridTemplateColumns.split(' ').length }));
  await page.click('.side.toc .toc-wide'); await sleep(700);
  const W1 = await page.evaluate(() => ({ main: Math.round(document.querySelector('.cols > div').getBoundingClientRect().width), aside: Math.round(document.querySelector('.cols > aside').getBoundingClientRect().width),
    rail: document.querySelector('.side-rail').checkVisibility(), toc: document.querySelector('.side.toc').checkVisibility(), rel: [...document.querySelectorAll('.cols > aside > .side')].some(x => x.checkVisibility()),
    key: localStorage.getItem('bn-tocw:explore.html'), cols: getComputedStyle(document.querySelector('#xp-srv .xp-srv-grid')).gridTemplateColumns.split(' ').length, focus: document.activeElement && document.activeElement.className }));
  check('③ 桌機按「收起側欄」：右側欄縮成 40px 的直條、主內容變寬（多 290px 以上）、記住', W1.aside === 40 && W1.main - W0.main >= 290 && W1.rail && !W1.toc && !W1.rel && W1.key === 'rail' && W1.focus === 'side-rail', { W0, W1 });
  check('③ 主內容變寬後 Server Status 一排放得下更多台', W1.cols > W0.cols, [W0.cols, W1.cols]);
  await page.reload(); await page.waitForSelector('.side-rail', { state: 'attached' }); await sleep(300);
  const W2 = await page.evaluate(() => ({ railed: document.querySelector('.cols').classList.contains('cols-railed'), aside: Math.round(document.querySelector('.cols > aside').getBoundingClientRect().width) }));
  check('③ 重新整理後仍是收起的側欄', W2.railed && W2.aside === 40, W2);
  await page.goto(U('research.html')); await page.waitForSelector('.side.toc .toc-wide');
  const other2 = await page.evaluate(() => document.querySelector('.cols').classList.contains('cols-railed'));
  check('③ 每頁各自記住：探索頁收起側欄，研究與回測仍是展開', other2 === false, other2);
  await page.goto(U('explore.html')); await page.waitForSelector('.side-rail');
  await page.click('.side-rail'); await sleep(700);
  const W3 = await page.evaluate(() => ({ railed: document.querySelector('.cols').classList.contains('cols-railed'), aside: Math.round(document.querySelector('.cols > aside').getBoundingClientRect().width), toc: document.querySelector('.side.toc').checkVisibility(), key: localStorage.getItem('bn-tocw:explore.html') }));
  check('③ 點細邊展開：側欄回到 300px、本頁內容看得到、不再記成收起', !W3.railed && W3.aside === 300 && W3.toc && W3.key === null, W3);
  // 上下收合與寬度收合互不影響
  await page.click('.side.toc .toc-fold'); await sleep(150); await page.click('.side.toc .toc-wide'); await sleep(500); await page.click('.side-rail'); await sleep(500);
  const W4 = await page.evaluate(() => ({ off: document.querySelector('.side.toc').classList.contains('toc-off'), railed: document.querySelector('.cols').classList.contains('cols-railed') }));
  check('③ 先上下收合再收起側欄，展開側欄後仍維持上下收合（兩種收合各自記住）', W4.off && !W4.railed, W4);
  await page.click('.side.toc .toc-fold'); await sleep(150);
  // 12 頁都有「收起側欄」，而且收起後主內容都變寬
  const badW = [];
  for (const p of pages.filter(x => !skipped.includes(x))) {
    await page.goto(U(p), { waitUntil: 'load' }); await page.waitForSelector('.side.toc .toc-wide', { timeout: 10000 }).catch(() => {});
    const a0 = await page.evaluate(() => { const m = document.querySelector('.cols > div, .cols > main, .cols > :first-child'); return m ? Math.round(m.getBoundingClientRect().width) : 0; });
    const ok = await page.$('.side.toc .toc-wide'); if (!ok) { badW.push([p, 'no button']); continue; }
    await page.click('.side.toc .toc-wide'); await sleep(500);
    const a1 = await page.evaluate(() => { const m = document.querySelector('.cols > :first-child'); return { w: Math.round(m.getBoundingClientRect().width), sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth }; });
    if (!(a1.w - a0 >= 290 && a1.sw <= a1.cw)) badW.push([p, a0, a1]);
    await page.click('.side-rail'); await sleep(300);
  }
  check('③ 12 頁都能收起側欄：主內容變寬 290px 以上、沒有橫向溢出，再展開回來', badW.length === 0, badW.slice(0, 3));
  // 手機：目錄在頁面下方，同樣可以收合
  const m = await browser.newContext({ viewport: { width: 390, height: 844 } }); await m.route(/fonts\.googleapis|fonts\.gstatic|api\.github\.com|raw\.githubusercontent/, r => r.abort());
  const mp = await m.newPage(); await mp.goto(U('explore.html')); await mp.waitForSelector('.side.toc .toc-fold');
  await mp.click('.side.toc .toc-fold'); await sleep(150);
  const mm = await mp.evaluate(() => ({ off: document.querySelector('.side.toc').classList.contains('toc-off'), ul: document.querySelector('.side.toc > ul').offsetHeight, w: document.documentElement.scrollWidth, wide: document.querySelector('.side.toc .toc-wide').checkVisibility() }));
  check('② 手機：可以收合、頁面沒有被撐寬；單欄版面不顯示「收起側欄」', mm.off && mm.ul === 0 && mm.w <= 390 && mm.wide === false, mm);
  await mp.evaluate(() => localStorage.setItem('bn-tocw:explore.html', 'rail')); await mp.reload(); await mp.waitForSelector('.side.toc .toc-fold');
  const mr = await mp.evaluate(() => ({ toc: document.querySelector('.side.toc').checkVisibility(), rail: document.querySelector('.side-rail').checkVisibility() }));
  check('② 手機：就算在桌機收起過側欄，手機上側欄內容照常顯示（不會只剩細邊）', mr.toc && !mr.rail, mr);
  await m.close();

  check('整個測試過程沒有 JavaScript 錯誤', errors.length === 0, errors.slice(0, 5));
  await browser.close(); srv.close(); fs.rmSync(SITE, { recursive: true, force: true });
  console.log(`\n${n - fails}／${n} 通過`); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
