// 管理員編輯者模式：改文字、拖曳區塊、插入區塊（文字＋圖片）、拖曳主選單；訪客端套用與白名單。先 python3 ../pwchange/make_test_site.py，再 node t_editor.js
const L = require('../pwchange/lib.js'), fs = require('fs'), zlib = require('zlib');
const { check, summary, SITE, SHOTS, BASE, MAIN } = L;
// 小 PNG（40×30 純色）
function png(w, h) { const crc = b => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of b) x = t[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const ch = (ty, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(ty), d]), c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 42; raw[o + 1] = 120; raw[o + 2] = 214; }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]); }
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  fs.writeFileSync('/tmp/ed_test.png', png(40, 30));
  const deploy = () => { const t = B.gh.get(MAIN, 'data/edits.json'); if (t) fs.writeFileSync(SITE + '/data/edits.json', t); Object.keys(B.gh.repos[MAIN.toLowerCase()].files).filter(k => k.startsWith('assets/uploads/')).forEach(k => { fs.mkdirSync(SITE + '/assets/uploads', { recursive: true }); fs.writeFileSync(SITE + '/' + k, png(40, 30)); }); return t ? JSON.parse(t) : null; };
  const visitor = async (url, o) => { const c = await B.ctx(o), v = await B.page(c, 'visitor'); await v.goto(BASE + url); await v.waitForFunction(() => window.BN && BN.edits && BN.edits.ready); await v.waitForTimeout(250); return { c, v }; };
  const saved = async p => { await p.click('.ed-save'); await p.waitForFunction(() => /已發布/.test(document.querySelector('.ed-msg').textContent) || document.querySelector('.ed-msg.err'), null, { timeout: 30000 }); return p.textContent('.ed-msg'); };
  // ---- 訪客、會員：沒有編輯工具 ----
  { const { c, v } = await visitor('index.html'); check('訪客：沒有編輯者模式按鈕、沒載入編輯程式', await v.evaluate(() => !document.querySelector('.ed-top') && !window.BN.editor && ![...document.scripts].some(s => /editor\.js/.test(s.src)))); await c.close(); }
  { const c = await B.ctx(), m = await B.page(c, 'member'); await B.login(m, 'M_ALL', 'MemberAll#1'); await m.goto(BASE + 'index.html'); await m.waitForTimeout(600); check('會員：沒有編輯者模式按鈕', await m.evaluate(() => !document.querySelector('.ed-top'))); await c.close(); }
  // ---- 管理員 ----
  const ca = await B.ctx(), p = await B.page(ca, 'admin'); await B.login(p, 'ADMIN_T', 'AdminTest#2026x'); await p.goto(BASE + 'index.html'); await p.waitForSelector('.ed-go');
  check('管理員：每一頁右下角有「編輯者模式」按鈕', (await p.textContent('.ed-go')).includes('編輯者模式'));
  const heroBefore = await p.evaluate(() => ({ h1: document.querySelector('.hero h1').textContent, save: document.querySelector('#hero-save').textContent, svgs: document.querySelectorAll('main svg').length }));
  await p.click('.ed-go'); await p.waitForSelector('html.ed-on .ed-t');
  const ec = await p.evaluate(() => ({ n: document.querySelectorAll('.ed-t').length, h1: document.querySelector('.hero h1').isContentEditable, dyn: ['#hero-save', '#hero-big', '[data-acct]'].map(s => { const e = document.querySelector(s); return !!(e && (e.isContentEditable)); }), figs: [...document.querySelectorAll('.fig *')].some(e => e.isContentEditable), bars: document.querySelectorAll('.ed-bar').length, saveDis: document.querySelector('.ed-save').disabled }));
  check('進入編輯者模式：靜態文字可以直接改（' + ec.n + ' 段）', ec.n > 20 && ec.h1, ec);
  check('程式算出來的數字、圖表、登入連結不能改', ec.dyn.every(x => !x) && !ec.figs, ec);
  check('每個區塊都有工具列；還沒改之前「儲存並發布」不能按', ec.bars >= 4 && ec.saveDis, ec);
  // 1. 改文字
  const h1 = p.locator('.hero h1'); await h1.click(); await p.keyboard.press('Control+A'); await p.keyboard.type('三十年信任 <b>測試</b>');
  check('打字後出現「已改 1 段文字」、可以儲存', /已改 1 段文字/.test(await p.textContent('.ed-n')) && !(await p.evaluate(() => document.querySelector('.ed-save').disabled)), await p.textContent('.ed-n'));
  const lk = p.locator('.hero .cta a.btn').first(); const url0 = p.url(); await lk.click(); await p.keyboard.press('End'); await p.keyboard.type('！');
  check('編輯中點按鈕文字不會跳頁、可以改按鈕上的字', p.url() === url0 && (await lk.textContent()).endsWith('！'));
  let msg = await saved(p);
  check('儲存並發布成功', /已發布/.test(msg), msg);
  let D = deploy();
  check('寫進 data/edits.json：這一頁 2 段文字，內容是純文字（打的 <b> 不會變成標籤）', D && Object.keys(D.pages['index.html'].text).length === 2 && Object.values(D.pages['index.html'].text).some(v => v.includes('&lt;b&gt;測試')), D && D.pages);
  { const { c, v } = await visitor('index.html'); const r = await v.evaluate(() => ({ h1: document.querySelector('.hero h1').textContent, btn: document.querySelector('.hero .cta a.btn').textContent, href: document.querySelector('.hero .cta a.btn').getAttribute('href'), save: document.querySelector('#hero-save').textContent, b: !!document.querySelector('.hero h1 b') }));
    check('訪客看到新文字；連結網址與程式算的數字不變', r.h1 === '三十年信任 <b>測試</b>' && !r.b && r.btn.endsWith('！') && r.href === 'daily.html' && r.save === heroBefore.save, r);
    await v.reload(); await v.waitForFunction(() => window.BN && BN.edits && BN.edits.ready); check('訪客第二次開：一載入就是新文字（用上次存的版本，不閃一下）', (await v.evaluate(() => document.querySelector('.hero h1').textContent)) === '三十年信任 <b>測試</b>'); await c.close(); }
  // 2. 區塊順序（research.html：h2 段落）
  await p.goto(BASE + 'research.html'); await p.waitForSelector('.ed-go'); await p.waitForTimeout(800);
  const h2s = pg => pg.evaluate(() => [...document.querySelectorAll('main h2')].filter(h => !h.closest('.ed-block') || true).map(h => h.id || (h.getAttribute('data-ed-o') || h.textContent).trim().slice(0, 12)));
  const o0 = await h2s(p), svg0 = await p.evaluate(() => document.querySelectorAll('main svg').length);
  await p.click('.ed-go'); await p.waitForSelector('.ed-bar');
  await p.locator('.ed-bar').nth(0).locator('[data-a=down]').click(); await p.waitForTimeout(200);
  let o1 = await h2s(p);
  check('按 ↓：第 1 個區塊移到第 2 個', o1[0] === o0[1] && o1[1] === o0[0] && o1.slice(2).join() === o0.slice(2).join(), { o0, o1 });
  // 拖曳：最後一個拖到最上面
  const grips = p.locator('.ed-bar .ed-grip'), n = await grips.count(); const gb = await grips.nth(n - 1).boundingBox(); await grips.nth(n - 1).scrollIntoViewIfNeeded(); const g2 = await grips.nth(n - 1).boundingBox();
  await p.mouse.move(g2.x + 6, g2.y + 6); await p.mouse.down(); await p.mouse.move(g2.x + 6, g2.y - 40, { steps: 4 });
  await p.mouse.move(g2.x + 6, 30, { steps: 3 }); await p.waitForFunction(() => window.scrollY === 0, null, { timeout: 20000 });   // 停在上緣不動：畫面自己一路捲到頂
  const firstTop = await p.evaluate(() => document.querySelector('.ed-bar').parentElement.getBoundingClientRect().top); await p.mouse.move(g2.x + 6, Math.max(2, firstTop - 20), { steps: 3 });
  const lineOn = await p.evaluate(() => getComputedStyle(document.querySelector('.ed-line')).display); await p.mouse.up(); await p.waitForTimeout(250);
  const o2 = await h2s(p);
  check('拖曳時有藍色落點線；最後一個區塊拖到最上面', lineOn === 'block' && o2[0] === o1[o1.length - 1] && o2.slice(1).join() === o1.slice(0, -1).join(), { o1, o2, lineOn });
  check('區塊只是搬位置：圖表數量不變', (await p.evaluate(() => document.querySelectorAll('main svg').length)) === svg0);
  // 3. 插入區塊（文字＋圖片）：插在第 1、2 個區塊之間
  await p.evaluate(() => scrollTo(0, 0)); await p.locator('.ed-bar').nth(0).locator('[data-a=adda]').click(); await p.waitForSelector('dialog.ed-dlg[open]');
  await p.fill('#ed-f-t', '管理員插入的區塊'); await p.fill('#ed-f-b', '第一段文字。\n同一段第二行\n\n第二段 <script>alert(1)</script>'); await p.setInputFiles('#ed-f-i', '/tmp/ed_test.png'); await p.fill('#ed-f-c', '測試圖片說明'); await p.click('#ed-f-ok');
  await p.waitForSelector('.ed-block');
  const ins = await p.evaluate(() => { const b = document.querySelector('.ed-block'), hs = [...document.querySelectorAll('main h2')].filter(h => !h.closest('.ed-block')), kids = [...b.parentElement.children]; return { h2: b.querySelector('h2').textContent, ps: [...b.querySelectorAll('p')].map(x => x.innerHTML), img: !!b.querySelector('img'), prevIsFirstGroup: kids.indexOf(b) > kids.indexOf(hs[0]) && kids.indexOf(b) < kids.indexOf(hs[1]), script: !!b.querySelector('script'), loaded: b.querySelector('img').naturalWidth }; });
  check('插入的區塊出現在第 1、2 個區塊之間，有標題、兩段文字、圖片預覽', ins.h2 === '管理員插入的區塊' && ins.ps.length === 2 && ins.ps[0].includes('<br>') && ins.img && ins.prevIsFirstGroup && ins.loaded === 40, ins);
  check('內文裡的 <script> 只會變成文字', !ins.script && ins.ps[1].includes('&lt;script&gt;'), ins.ps[1]);
  await p.locator('.ed-block').screenshot({ path: SHOTS + 'ed_block.png' }).catch(() => { }); await p.screenshot({ path: SHOTS + 'ed_mode.png' });
  msg = await saved(p); check('儲存並發布（含圖片上傳）成功', /已發布/.test(msg), msg);
  const up = Object.keys(B.gh.repos[MAIN.toLowerCase()].files).filter(k => k.startsWith('assets/uploads/'));
  D = deploy(); const R = D.pages['research.html'];
  check('圖片上傳到 assets/uploads/，edits.json 記下順序與插入的區塊', up.length === 1 && /^assets\/uploads\/\d{8}-[0-9a-f]{12}\.png$/.test(up[0]) && R.add.length === 1 && R.add[0].html.includes(up[0]) && R.order.length >= o0.length + 1, { up, R });
  check('其他頁的修改還在（首頁的文字沒被蓋掉）', Object.keys(D.pages['index.html'].text).length === 2);
  { const { c, v } = await visitor('research.html'); await v.waitForTimeout(800);
    const r = await v.evaluate(() => { const b = document.querySelector('.ed-block'); return { order: [...document.querySelectorAll('main h2')].map(h => h.closest('.ed-block') ? 'X' : (h.id || (h.getAttribute('data-ed-o') || h.textContent).trim().slice(0, 12))), img: b && b.querySelector('img') && b.querySelector('img').getAttribute('src'), cap: b && b.querySelector('figcaption').textContent, tools: document.querySelectorAll('.ed-ui').length, edit: document.querySelectorAll('[contenteditable]').length, svgs: document.querySelectorAll('main svg').length }; });
    check('訪客：區塊順序＝管理員排的順序，插入的區塊在第 1、2 個之間', r.order.filter(x => x !== 'X').join() === o2.join() && r.order.indexOf('X') === 1, r);
    check('訪客：看得到圖片與說明，沒有任何編輯工具、沒有可編輯的地方，圖表照常', /^assets\/uploads\//.test(r.img) && r.cap === '測試圖片說明' && r.tools === 0 && r.edit === 0 && r.svgs >= svg0 - 2, r);
    await v.locator('.ed-block').scrollIntoViewIfNeeded(); await v.waitForTimeout(400); check('訪客：圖片讀得到', (await v.evaluate(() => document.querySelector('.ed-block img').naturalWidth)) === 40); await v.screenshot({ path: SHOTS + 'ed_visitor.png' }); await c.close(); }
  // 修改、刪除插入的區塊
  await p.reload(); await p.waitForSelector('.ed-go'); await p.waitForTimeout(600); await p.click('.ed-go'); await p.waitForSelector('.ed-block .ed-bar, .ed-bar');
  await p.locator('.ed-block p').first().click(); await p.keyboard.press('End'); await p.keyboard.type('（直接改）');
  await p.locator('.ed-block .ed-bar [data-a=edit]').click(); await p.waitForSelector('dialog.ed-dlg[open]');
  const pre = await p.evaluate(() => ({ t: document.querySelector('#ed-f-t').value, b: document.querySelector('#ed-f-b').value }));
  check('「修改」會帶出原本的標題與內文（含剛剛直接改的字）', pre.t === '管理員插入的區塊' && pre.b.includes('（直接改）') && pre.b.includes('<script>alert(1)</script>'), pre);
  await p.fill('#ed-f-t', '改過的標題'); await p.click('#ed-f-ok'); await p.waitForFunction(() => document.querySelector('.ed-block h2').textContent === '改過的標題');
  msg = await saved(p); D = deploy(); check('修改後存檔：圖片還在、標題更新', /已發布/.test(msg) && D.pages['research.html'].add[0].html.includes('改過的標題') && D.pages['research.html'].add[0].html.includes(up[0]), D.pages['research.html'].add);
  // 4. 主選單順序
  const nav = pg => pg.evaluate(() => [...document.querySelectorAll('#mainmenu > li > a')].map(a => a.getAttribute('href')));
  const n0 = await nav(p); await p.evaluate(() => scrollTo(0, 0));
  const src = p.locator('#mainmenu > li').nth(n0.indexOf('faq.html')), dst = p.locator('#mainmenu > li').nth(1); const sb = await src.boundingBox(), db = await dst.boundingBox();
  await p.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2); await p.mouse.down(); await p.mouse.move(sb.x + sb.width / 2 - 20, sb.y + sb.height / 2, { steps: 3 }); await p.mouse.move(db.x + 4, db.y + db.height / 2, { steps: 12 }); await p.mouse.up(); await p.waitForTimeout(200);
  const n1 = await nav(p);
  check('拖曳主選單：「常見問題」拖到第 2 個，登入連結仍在最後，沒有跳頁', n1[1] === 'faq.html' && n1[0] === n0[0] && n1[n1.length - 1] === n0[n0.length - 1] && n1.length === n0.length && /research\.html/.test(p.url()), { n0, n1 });
  msg = await saved(p); D = deploy(); check('主選單順序存進 edits.json', /已發布/.test(msg) && D.nav[1] === 'faq.html' && D.nav.length === n0.length - 1, D.nav);
  { const { c, v } = await visitor('about.html'); const nv = await nav(v); check('訪客在別的頁面（關於）：主選單是新順序', nv.slice(0, -1).join() === n1.slice(0, -1).join(), nv); await c.close(); }
  { const { c, v } = await visitor('index.html', { viewport: { width: 390, height: 800 } }); check('手機訪客：沒有橫向捲動、選單順序相同', await v.evaluate(() => document.documentElement.scrollWidth <= innerWidth) && (await nav(v)).slice(0, -1).join() === n1.slice(0, -1).join()); await c.close(); }
  // 頁首頁尾的文字＝全站共用
  await p.locator('footer li a').first().scrollIntoViewIfNeeded(); const f0 = await p.locator('footer li').first().textContent(); await p.locator('footer li').first().click(); await p.keyboard.press('End'); await p.keyboard.type('★');
  msg = await saved(p); D = deploy(); check('頁尾文字存成全站共用', /已發布/.test(msg) && D.pages['*'] && Object.keys(D.pages['*'].text).length === 1, D.pages['*']);
  { const { c, v } = await visitor('faq.html'); check('訪客在別的頁面也看到頁尾的新文字，連結不變', await v.evaluate(f => { const li = document.querySelector('footer li'); return li.textContent === f + '★' && !!li.querySelector('a[href]'); }, f0)); await c.close(); }
  // 還原這一頁
  await p.click('.ed-reset'); await p.waitForLoadState('load'); await p.waitForTimeout(800); D = deploy();
  check('還原這一頁：research.html 的修改移除，首頁文字、主選單、頁尾還在', !D.pages['research.html'] && D.pages['index.html'] && D.nav.length && D.pages['*'], Object.keys(D.pages));
  { const { c, v } = await visitor('research.html'); await v.waitForTimeout(500); check('訪客：研究頁回到原本的順序、沒有插入的區塊', (await h2s(v)).join() === o0.join() && !(await v.evaluate(() => document.querySelector('.ed-block')))); await c.close(); }
  // ---- 檔案被竄改也放不進程式 ----（2026-12-24：關於頁只剩一個段落、沒有可插入區塊的位置，改用研究頁驗）
  const evil = { schema: 'bnasdaq-edits/1', updated: '2099-01-01T00:00:00Z', nav: ['javascript:alert(1)'], pages: { 'research.html': { text: {}, add: [{ id: 'bevil01', near: null, html: '<img src=x onerror="window.__x=1"><script>window.__x=2</script><a href="javascript:window.__x=3">a</a><iframe src="//e"></iframe><p onclick="window.__x=4" style="position:fixed">ok</p><img src="https://evil.example/a.png">' }] } } };
  { const c0 = await B.ctx(), v0 = await B.page(c0, 'k'); await v0.goto(BASE + 'research.html'); await v0.waitForFunction(() => window.BN && BN.edits && BN.edits.ready);
    const K = await v0.evaluate(() => { const ks = BN.edits.keyed(document).filter(k => k.scope !== '*'), bl = BN.edits.blocks(); return { key: ks[0].key, text: ks[0].el.textContent, near: bl.length ? bl[0].key : null, n: bl.length }; }); await c0.close();
    evil.pages['research.html'].text[K.key] = '<img src=x onerror="window.__x=5">改<b onmouseover="window.__x=6">過</b><script>window.__x=7</script>'; evil.pages['research.html'].text['p:zzzz:1'] = '對不上的鍵';
    evil.pages['research.html'].add[0].near = K.near; fs.writeFileSync(SITE + '/data/edits.json', JSON.stringify(evil));
    const { c, v } = await visitor('research.html'); await v.waitForTimeout(500);
    const r = await v.evaluate(() => { const b = document.querySelector('.ed-block'), t = document.querySelector('[data-ed-t]'); return { x: window.__x, b: b ? b.innerHTML : null, t: t ? t.innerHTML : null, bad: document.querySelectorAll('main iframe, [onerror], [onmouseover], .ed-block [onclick], .ed-block [style], [data-ed-t] [onclick], a[href^="javascript"], .ed-block script, [data-ed-t] script').length, imgs: b ? b.querySelectorAll('img').length : -1, stray: document.body.textContent.includes('對不上的鍵') }; });
    check('被竄改的 edits.json：沒有任何程式執行，事件屬性、script、iframe、javascript: 連結、站外圖片全部被濾掉', r.x === undefined && r.bad === 0 && r.imgs === 0 && r.t === '改<b>過</b>' && r.b && !/script|iframe|onerror|style=|href=/.test(r.b), r);
    check('鍵對不上的文字不會套用到任何地方', !r.stray); await c.close(); }
  fs.writeFileSync(SITE + '/data/edits.json', JSON.stringify({ schema: 'bnasdaq-edits/1', updated: '', nav: [], pages: {} }));
  // ---- 每一頁進得去編輯者模式、沒有錯誤 ----
  const pages = ['index.html', 'about.html', 'daily.html', 'taiwan.html', 'valuation.html', 'lookthrough.html', 'research.html', 'dca.html', 'calculator.html', 'explore.html', 'risk.html', 'plans.html', 'faq.html', 'news.html', 'data.html', 'member.html', 'admin.html'];
  const cb = await B.ctx(), q = await B.page(cb, 'sweep'); await B.login(q, 'ADMIN_T', 'AdminTest#2026x'); const bad = [];
  for (const u of pages) { await q.goto(BASE + u); try { await q.waitForSelector('.ed-go', { timeout: 15000 }); await q.click('.ed-go'); await q.waitForSelector('html.ed-on', { timeout: 15000 }); await q.waitForTimeout(300);
      const r = await q.evaluate(() => ({ t: document.querySelectorAll('.ed-t').length, err: !!document.querySelector('.ed-msg.err'), ov: document.documentElement.scrollWidth > innerWidth + 1, inp: [...document.querySelectorAll('input,select,textarea,button:not(.ed-ui):not(.fsbtn)')].some(e => e.isContentEditable && e.closest('.ed-t')) })); if (!r.t || r.err || r.ov || r.inp) bad.push([u, r]); } catch (e) { bad.push([u, String(e).slice(0, 80)]); } }
  check('17 頁都進得去編輯者模式：有可改的文字、沒有錯誤訊息、沒有橫向溢出、表單元件不會變成可編輯', bad.length === 0, bad);
  await cb.close(); await ca.close();
  check('全程沒有程式錯誤', B.errors.length === 0, B.errors.slice(0, 6));
  await B.close(); srv.close(); process.exit(summary() ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
