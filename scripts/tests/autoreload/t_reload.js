// 新版自動重新載入：HTML 變了、且沒有在輸入時才重新載入；行情資料變不算。先 python3 ../pwchange/make_test_site.py，再 node t_reload.js
const fs = require('fs'), path = require('path');
const L = require('../pwchange/lib.js');
const { check, summary, SITE } = L;
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const bump = f => fs.appendFileSync(path.join(SITE, f), '\n<!-- new build ' + Date.now() + ' -->\n');
  const loads = p => p.evaluate(() => performance.timeOrigin);
  const ready = p => p.waitForFunction(() => window.BN && BN.ver && BN.ver.state().base !== null, null, { timeout: 30000 });
  const fast = p => p.evaluate(() => { BN.ver.cfg.quiet = 1500; });
  // ---- 1. 一般頁面：HTML 變了就換 ----
  const c1 = await B.ctx(), p = await B.page(c1, 'guest'); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(L.BASE + 'daily.html'); await p.waitForSelector('#hm-box .tl', { timeout: 60000 }); await p.evaluate(() => BN.ver.check()); await ready(p);
  let t0 = await loads(p);
  check('載入後有基準、沒有要換版', await p.evaluate(() => { const s = BN.ver.state(); return !!s.base && !s.want; }));
  await p.evaluate(() => BN.ver.check()); await p.waitForTimeout(800);
  check('HTML 沒變：再檢查一次也不重新載入', (await loads(p)) === t0);
  fs.writeFileSync(path.join(SITE, 'data', '_probe.json'), '{"t":' + Date.now() + '}');
  await p.evaluate(() => BN.ver.check()); await p.waitForTimeout(800);
  check('只有 data/ 變（行情、日報）：不重新載入', (await loads(p)) === t0);
  // 全螢幕看熱力圖時換版 → 換完回到全螢幕
  await p.evaluate(() => document.querySelector('#heatmap .fsbtn').click()); await p.waitForTimeout(600);
  bump('daily.html');
  await Promise.all([p.waitForNavigation({ timeout: 20000 }), p.evaluate(() => { BN.ver.check(); })]);
  await p.waitForSelector('#hm-box .tl', { timeout: 60000 });
  check('HTML 變了：自動重新載入', (await loads(p)) !== t0);
  await p.waitForTimeout(800);
  const fsr = await p.evaluate(() => ({ on: document.documentElement.classList.contains('fs-on'), keep: !!document.querySelector('#heatmap.fs-keep'), h: document.getElementById('hm-box').offsetHeight, ih: innerHeight }));
  check('換版前在熱力圖全螢幕：換完還在全螢幕而且滿版', fsr.on && fsr.keep && fsr.h >= fsr.ih - 60, fsr);
  t0 = await loads(p); await p.evaluate(() => BN.ver.check()); await ready(p); await p.evaluate(() => BN.ver.check()); await p.waitForTimeout(1000);
  check('換完之後不會一直重載', (await loads(p)) === t0 && !(await p.evaluate(() => BN.ver.state().want)));
  await c1.close();
  // ---- 2. 會員專區：正在輸入持有資產時不換 ----
  const c2 = await B.ctx(), m = await B.page(c2, 'member'); m.on('pageerror', e => errs.push(String(e)));
  await B.login(m, 'M_ALL', 'MemberAll#1'); await m.waitForSelector('#mh-rows tr'); await m.waitForFunction(() => !document.querySelector('#mh').inert);
  await m.evaluate(() => BN.ver.check()); await ready(m); await fast(m);
  let m0 = await loads(m);
  await m.click('#mc0'); await m.keyboard.type('QQ');
  bump('member.html'); await m.evaluate(() => BN.ver.check()); await m.waitForTimeout(2500);
  let st = await m.evaluate(() => BN.ver.state());
  check('游標在持有輸入表：偵測到新版但不重新載入', (await loads(m)) === m0 && !!st.want && st.blocked === '游標在輸入欄位', st);
  check('輸入到一半的內容還在', (await m.inputValue('#mc0')).endsWith('QQ'));
  await m.keyboard.type('Q'); await m.fill('#mv0', '5');
  await Promise.all([m.waitForNavigation({ timeout: 40000 }), m.evaluate(() => { document.activeElement.blur(); })]);
  await m.waitForSelector('#mh-rows tr'); await m.waitForFunction(() => !document.querySelector('#mh').inert);
  check('離開欄位、停手、同步完成之後才重新載入', (await loads(m)) !== m0);
  check('重新載入後剛輸入的持有資產還在（已儲存）', (await m.inputValue('#mv0')) === '5' && /QQQ$/.test(await m.inputValue('#mc0')), [await m.inputValue('#mc0'), await m.inputValue('#mv0')]);
  check('整個流程 0 程式錯誤', errs.length === 0, errs);
  await B.close(); srv.close(); summary();
})().catch(e => { console.error(e); process.exit(1); });
