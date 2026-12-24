// 編輯者模式×語言（2026-12-24）：英文畫面可以直接編輯、編輯中可以切換語言、另一種語言靠 data/edits.tr.json 顯示翻譯。
// 先 python3 ../pwchange/make_test_site.py，再 node t_editor_lang.js
const L = require('../pwchange/lib.js'), fs = require('fs'), { execSync } = require('child_process');
const { check, summary, SITE, BASE, MAIN } = L;
(async () => {
  const srv = await L.serve(SITE, L.PORT), B = await L.boot();
  const deploy = () => { const t = B.gh.get(MAIN, 'data/edits.json'); if (t) fs.writeFileSync(SITE + '/data/edits.json', t); return t ? JSON.parse(t) : null; };
  const saved = async p => { await p.click('.ed-save'); await p.waitForFunction(() => /已發布/.test(document.querySelector('.ed-msg').textContent) || document.querySelector('.ed-msg.err'), null, { timeout: 30000 }); return p.textContent('.ed-msg'); };
  const view = async (lang) => { const c = await B.ctx({ lang }), v = await B.page(c, 'v' + lang); await v.goto(BASE + 'about.html'); await v.waitForFunction(() => window.BN && BN.edits && BN.edits.ready); await v.waitForTimeout(900); const t = await v.evaluate(() => document.querySelector('.lede').textContent); await c.close(); return t; };
  fs.writeFileSync(SITE + '/data/edits.json', JSON.stringify({ schema: 'bnasdaq-edits/1', updated: '', nav: [], pages: {} })); fs.writeFileSync(SITE + '/data/edits.tr.json', JSON.stringify({ t: {} }));
  const EN0 = await view('en'), ZH0 = await view('zh');
  check('還沒編輯：英文畫面是英文介紹詞、中文畫面是中文介紹詞', /^Our laboratory team/.test(EN0) && /^本實驗室團隊/.test(ZH0), [EN0.slice(0, 40), ZH0.slice(0, 20)]);
  // ---- 管理員在英文畫面編輯 ----
  const ca = await B.ctx({ lang: 'en' }), p = await B.page(ca, 'admin'); await B.login(p, 'ADMIN_T', 'AdminTest#2026x'); await p.goto(BASE + 'about.html'); await p.waitForSelector('.ed-go');
  await p.click('.ed-go'); await p.waitForSelector('html.ed-on .ed-t'); await p.waitForTimeout(1500);
  check('英文畫面進入編輯者模式：不會被切回中文', await p.evaluate(() => document.documentElement.lang === 'en' && document.documentElement.classList.contains('ed-on') && /^Our laboratory team/.test(document.querySelector('.lede').textContent)));
  const lede = p.locator('.lede'); await lede.click(); await p.keyboard.press('Control+A'); await p.keyboard.type('Our lab trains AI models with AI models. Tested with 3 real accounts.');
  await p.waitForTimeout(600);
  check('英文畫面打的字不會被翻譯程式改掉', (await lede.textContent()) === 'Our lab trains AI models with AI models. Tested with 3 real accounts.', await lede.textContent());
  let msg = await saved(p); check('英文畫面儲存並發布成功', /已發布/.test(msg), msg);
  let D = deploy(); const txt = D && D.pages['about.html'] && Object.values(D.pages['about.html'].text || {});
  check('data/edits.json 存的是打的英文', txt && txt.length === 1 && txt[0] === 'Our lab trains AI models with AI models. Tested with 3 real accounts.', txt);
  check('還沒翻譯：英文畫面是新英文；中文畫面先留原本的中文介紹詞（不露出還沒翻的英文）', /^Our lab trains/.test(await view('en')) && /^本實驗室團隊/.test(await view('zh')));
  // ---- 排程補翻譯（這裡直接跑同一支程式）----
  const run = a => execSync('python3 -I - ' + a, { input: "import sys;sys.path.insert(0,'" + __dirname + "/../../i18n');import edits_tr as m;m.SRC='" + SITE + "/data/edits.json';m.OUT='" + SITE + "/data/edits.tr.json';sys.argv=['x']+sys.argv[1:];sys.exit(m.main())" }).toString();
  let out = run('--todo /tmp/edtr_todo.json'); const todo = JSON.parse(fs.readFileSync('/tmp/edtr_todo.json', 'utf8')), k1 = Object.keys(todo)[0];
  check('翻譯程式列出 1 段、方向是英→中', Object.keys(todo).length === 1 && todo[k1].to === 'zh', out);
  fs.writeFileSync('/tmp/edtr_done.json', JSON.stringify({ [k1]: 'Still English' })); let bad = ''; try { run('--apply /tmp/edtr_done.json'); } catch (e) { bad = String(e.stdout); }
  check('該翻成中文卻交英文：不寫入', /沒有中文字/.test(bad), bad);
  fs.writeFileSync('/tmp/edtr_done.json', JSON.stringify({ [k1]: '本實驗室用 AI 模型訓練 AI 模型，並以 3 個實際帳戶測試。' })); out = run('--apply /tmp/edtr_done.json');
  check('翻譯寫進 data/edits.tr.json', /共 1 段/.test(out), out);
  check('翻譯後：中文畫面顯示中文翻譯、英文畫面仍是打的英文', /^本實驗室用 AI 模型訓練/.test(await view('zh')) && /^Our lab trains/.test(await view('en')));
  // ---- 編輯中切換語言 → 回到編輯者模式；改中文 ----
  await p.reload(); await p.waitForSelector('.ed-go'); await p.click('.ed-go'); await p.waitForSelector('html.ed-on .ed-t');
  await p.click('.langbtn'); await p.waitForFunction(() => document.documentElement.lang !== 'en' && document.documentElement.classList.contains('ed-on') && document.querySelector('.ed-t'), null, { timeout: 20000 });
  check('編輯者模式中按語言鈕：換成中文畫面，而且自動回到編輯者模式', await p.evaluate(() => /^本實驗室用 AI 模型訓練/.test(document.querySelector('.lede').textContent)), await p.evaluate(() => document.querySelector('.lede').textContent));
  const l2 = p.locator('.lede'); await l2.click(); await p.keyboard.press('Control+A'); await p.keyboard.type('中文版新介紹，共 4 個模型。');
  msg = await saved(p); check('中文畫面儲存並發布成功', /已發布/.test(msg), msg); D = deploy();
  check('還沒翻譯：中文畫面是新中文；英文畫面先留原本的英文介紹詞（不露出還沒翻的中文）', /^中文版新介紹/.test(await view('zh')) && /^Our laboratory team/.test(await view('en')));
  run('--todo /tmp/edtr_todo.json'); const t2 = JSON.parse(fs.readFileSync('/tmp/edtr_todo.json', 'utf8')), k2 = Object.keys(t2)[0];
  check('翻譯程式列出 1 段、方向是中→英', Object.keys(t2).length === 1 && t2[k2].to === 'en', t2);
  fs.writeFileSync('/tmp/edtr_done.json', JSON.stringify({ [k2]: 'New intro, 4 models in total.' })); out = run('--apply /tmp/edtr_done.json');
  check('舊的那一段翻譯已清掉，只留現在這一段', /共 1 段/.test(out), out);
  check('翻譯後：英文畫面顯示英文翻譯、中文畫面是打的中文', /^New intro, 4 models/.test(await view('en')) && /^中文版新介紹/.test(await view('zh')));
  await ca.close(); await B.close(); srv.close(); summary();
})().catch(e => { console.error(e); process.exit(1); });
