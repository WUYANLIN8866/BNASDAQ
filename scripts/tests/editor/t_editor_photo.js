// 編輯者模式×照片格（2026-12-24）：關於頁創辦人照片，管理員可以換照片、移除、放回原本的。
// 先 python3 ../pwchange/make_test_site.py，再 node t_editor_photo.js
const L = require('../pwchange/lib.js'), fs = require('fs');
const { check, summary, SITE, BASE, MAIN } = L;
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const deploy = () => { const t = B.gh.get(MAIN, 'data/edits.json'); if (t) fs.writeFileSync(SITE + '/data/edits.json', t); return t ? JSON.parse(t) : null; };
  const saved = async p => { await p.click('.ed-save'); await p.waitForFunction(() => /已發布/.test(document.querySelector('.ed-msg').textContent) || document.querySelector('.ed-msg.err'), null, { timeout: 30000 }); return p.textContent('.ed-msg'); };
  const view = async () => { const c = await B.ctx({ lang: 'en' }), v = await B.page(c, 'v'); await v.goto(BASE + 'about.html'); await v.waitForFunction(() => window.BN && BN.edits && BN.edits.ready); await v.waitForTimeout(600);
    const r = await v.evaluate(() => { const f = document.querySelector('.founder'), im = f.querySelector('img'), l = document.querySelector('.lede'); return { hidden: f.hidden || getComputedStyle(f).display === 'none', src: im.getAttribute('src'), cap: f.querySelector('figcaption').textContent, below: f.getBoundingClientRect().top >= l.getBoundingClientRect().bottom, bar: !!document.querySelector('.ed-imgbar') }; }); await c.close(); return r; };
  fs.writeFileSync(SITE + '/data/edits.json', JSON.stringify({ schema: 'bnasdaq-edits/1', updated: '', nav: [], pages: {} }));
  const V0 = await view();
  check('訪客：照片在介紹詞正下方、說明是 Eric Wu／Founder、沒有編輯按鈕', !V0.hidden && V0.below && /^Eric Wu\s*Founder$/.test(V0.cap) && /founder-eric-wu\.jpg/.test(V0.src) && !V0.bar, V0);
  const ca = await B.ctx({ lang: 'zh' }), p = await B.page(ca, 'admin'); await B.login(p, 'ADMIN_T', 'AdminTest#2026x'); await p.goto(BASE + 'about.html'); await p.waitForSelector('.ed-go');
  await p.click('.ed-go'); await p.waitForSelector('.founder .ed-imgbar');
  check('管理員進編輯者模式：照片上有「換照片」「移除照片」', await p.evaluate(() => [...document.querySelectorAll('.founder .ed-imgbar button')].map(b => b.textContent).join('|')) === '換照片|移除照片');
  // ---- 換照片 ----
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'); fs.writeFileSync('/tmp/new-photo.png', png);
  const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('.founder .ed-imgbar [data-a="pick"]')]); await fc.setFiles('/tmp/new-photo.png');
  await p.waitForFunction(() => /^data:image/.test(document.querySelector('.founder img').src));
  let msg = await saved(p); check('換照片後儲存並發布成功', /已發布/.test(msg), msg);
  let D = deploy(); const path = D && D.pages['about.html'] && D.pages['about.html'].img && D.pages['about.html'].img.founder;
  check('data/edits.json 記下新照片路徑、照片檔已上傳', /^assets\/uploads\/\d{8}-[0-9a-f]{12}\.png$/.test(path || '') && B.gh.get(MAIN, path) != null, path);
  if (path) { fs.mkdirSync(SITE + '/assets/uploads', { recursive: true }); fs.writeFileSync(SITE + '/' + path, png); }
  let V = await view(); check('訪客看到新照片', !V.hidden && V.src === path, V);
  // ---- 移除 ----
  await p.reload(); await p.waitForSelector('.ed-go'); await p.click('.ed-go'); await p.waitForSelector('.founder .ed-imgbar');
  await p.click('.founder .ed-imgbar [data-a="rm"]'); await p.waitForFunction(() => /已移除/.test(document.querySelector('.founder .ed-imgbar').textContent));
  msg = await saved(p); D = deploy();
  check('移除後發布：img.founder 是空字串、上傳的照片檔被刪掉', /已發布/.test(msg) && D.pages['about.html'].img.founder === '' && B.gh.get(MAIN, path) == null, [msg, D.pages['about.html']]);
  V = await view(); check('訪客看不到照片（整塊藏起來）', V.hidden, V);
  // ---- 放回原本的 ----
  await p.reload(); await p.waitForSelector('.ed-go'); await p.click('.ed-go'); await p.waitForSelector('.founder .ed-imgbar');
  check('管理員編輯時仍看得到已移除的照片格（可放回）', await p.evaluate(() => { const f = document.querySelector('.founder'); return !f.hidden && !!f.querySelector('[data-a="orig"]'); }));
  await p.click('.founder .ed-imgbar [data-a="orig"]'); msg = await saved(p); D = deploy();
  check('放回原本的：edits.json 不再有 img', /已發布/.test(msg) && !(D.pages['about.html'] && D.pages['about.html'].img), [msg, D.pages]);
  V = await view(); check('訪客又看到原本的照片', !V.hidden && /founder-eric-wu\.jpg/.test(V.src), V);
  await B.close(); srv.close(); summary();
})().catch(e => { console.error(e); process.exit(1); });
